# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""
Fill an empty ledger with a made-up household, for screenshots, trying the
app out, and testing by hand.

    docker compose exec -u app backend python manage.py demo_household

The household: two paychecks a month, rent, utilities, groceries, a
credit card paid off each month, savings, a retirement account and a car.
Months of history up to today, budgets that are mostly met (a few run
close or over, so every bar colour shows), recurring bills coming up, a
few renaming rules, and a bank file waiting in the Import Inbox.

Every name is invented. It only runs on a ledger with no accounts and no
transactions, so it can never mix with or change real data.

To start again in development, --replace first clears the ledger (accounts,
transactions, budgets, recurring bills, rules and the Import Inbox), keeping
users, settings, categories and receipts (those linked to a deleted
transaction are left unmatched). It only runs with DEBUG on, and asks first:

    docker exec -it finance-backend python manage.py demo_household --replace
"""
import sys
import calendar
import random
from datetime import date, timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction as db_transaction
from django.utils import timezone

from finance.balances import mark_included
from finance.models import (
    Account, AssetDetail, BalanceEntry, BankImport, Budget, Category, RecurringTransaction, StagedTransaction,
    SubCategory, Transaction, TransactionRule, TransactionSplit,
)
from finance.recurring import next_due

CENTS = Decimal('0.01')

# (category, type, subcategory): monthly budget. Expenses are budgeted as
# positive amounts, the same as the Budget page enters them.
BUDGETS = {
    ('Income', 'INC', 'Salary'): 5300,
    ('Income', 'INC', 'Interest Income'): 25,
    ('Home', 'EXP', 'Rent'): 1850,
    ('Home', 'EXP', 'Home Insurance'): 18,
    ('Home', 'EXP', 'Home Supplies'): 60,
    ('Bills & Utilities', 'EXP', 'Electricity'): 140,
    ('Bills & Utilities', 'EXP', 'Natural Gas'): 75,
    ('Bills & Utilities', 'EXP', 'Water & Sewer'): 50,
    ('Bills & Utilities', 'EXP', 'Internet'): 65,
    ('Bills & Utilities', 'EXP', 'Mobile Phone'): 85,
    ('Bills & Utilities', 'EXP', 'TV & Streaming'): 25,
    ('Food & Dining', 'EXP', 'Groceries'): 650,
    ('Food & Dining', 'EXP', 'Restaurants'): 200,
    ('Food & Dining', 'EXP', 'Coffee Shops'): 50,
    ('Auto & Transport', 'EXP', 'Gas & Fuel'): 175,
    ('Auto & Transport', 'EXP', 'Auto Insurance'): 112,
    ('Health & Fitness', 'EXP', 'Gym & Fitness'): 40,
    ('Health & Fitness', 'EXP', 'Pharmacy'): 25,
    ('Entertainment', 'EXP', 'Movies & Events'): 60,
    ('Entertainment', 'EXP', 'Music'): 11,
    ('Shopping', 'EXP', 'Clothing'): 80,
    ('Pets', 'EXP', 'Pet Food & Supplies'): 60,
    ('Personal Care', 'EXP', 'Hair'): 30,
    ('Gifts & Donations', 'EXP', 'Charity'): 25,
    ('Gifts & Donations', 'EXP', 'Gifts Given'): 50,
}
TRANSFERS = {'card': ('Transfers', 'XFR', 'Credit Card Payment'), 'savings': ('Transfers', 'XFR', 'To Savings')}

# Renaming rules: what the bank calls it, the clean name, and where it goes
RULES = [
    ('NORTHSIDE GROCERY', 'Northside Grocery', ('Food & Dining', 'EXP', 'Groceries')),
    ('CORNER COFFEE', 'Corner Coffee', ('Food & Dining', 'EXP', 'Coffee Shops')),
    ('QUICKFUEL', 'QuickFuel', ('Auto & Transport', 'EXP', 'Gas & Fuel')),
    ('RIVERBEND APTS', 'Riverbend Apartments', ('Home', 'EXP', 'Rent')),
    ('CITY POWER', 'City Power & Light', ('Bills & Utilities', 'EXP', 'Electricity')),
    ('ACME CORP PAYROLL', 'Acme Corp Payroll', ('Income', 'INC', 'Salary')),
]


def money(value):
    return Decimal(str(value)).quantize(CENTS)


def month_starts(first, last):
    day = first
    while day <= last:
        yield day
        day = (day.replace(day=28) + timedelta(days=4)).replace(day=1)


class Command(BaseCommand):
    help = 'Fill an empty ledger with a made-up household (for screenshots and trying the app out).'

    def add_arguments(self, parser):
        parser.add_argument('--months', type=int, default=6, help='Months of history before this one (default 6).')
        parser.add_argument('--seed', type=int, default=1, help='Change for a different, equally made-up household.')
        parser.add_argument('--replace', action='store_true',
                            help='Development only: clear the ledger first (users, settings and categories are kept).')
        parser.add_argument('--yes', action='store_true', help='With --replace: do not ask first.')

    def handle(self, *args, **options):
        months = options['months']
        if not 1 <= months <= 36:
            raise CommandError('--months must be between 1 and 36.')
        if options['replace']:
            self.confirm_replace(options['yes'])
        elif Account.objects.exists() or Transaction.objects.exists():
            raise CommandError(
                'This ledger already has accounts or transactions. The demo household only goes into an empty '
                'ledger, so it can never mix with real data: use a fresh install or database, or in '
                'development, --replace.')
        self.rng = random.Random(options['seed'])
        self.today = timezone.localdate()
        first = self.today.replace(day=1)
        for _ in range(months):
            first = (first - timedelta(days=1)).replace(day=1)
        self.first = first
        with db_transaction.atomic():
            if options['replace']:
                self.clear_ledger()
            self.build()
        self.stdout.write(self.style.SUCCESS(
            f'Demo household added: {Transaction.objects.count()} transactions from {first:%B %Y} to today, '
            f'{Account.objects.count()} accounts, budgets, recurring bills, rules and a file in the Import Inbox.'))

    # --- Replacing a development ledger ------------------------------------

    def confirm_replace(self, yes):
        if not settings.DEBUG:
            raise CommandError('--replace only runs in development (DEBUG=True): it deletes the whole ledger.')
        if not (Account.objects.exists() or Transaction.objects.exists()):
            return
        if yes:
            return
        if not sys.stdin.isatty():
            raise CommandError('--replace deletes the whole ledger. Run it with docker exec -it to be asked, or add --yes.')
        self.stdout.write(self.style.WARNING(
            f'This deletes every account ({Account.objects.count()}) and transaction ({Transaction.objects.count()}), '
            'with budgets, recurring bills, rules and the Import Inbox. Users, settings and categories stay.'))
        if input('Type REPLACE to go ahead: ').strip() != 'REPLACE':
            raise CommandError('Nothing changed.')

    def clear_ledger(self):
        """Everything the demo household adds, and whatever else hangs off accounts."""
        StagedTransaction.objects.all().delete()
        BankImport.objects.all().delete()
        Transaction.objects.all().delete()       # split lines and loan payment parts go with them
        RecurringTransaction.objects.all().delete()
        Budget.objects.all().delete()
        TransactionRule.objects.all().delete()
        Account.objects.all().delete()           # aliases, assets, loans and balance entries go with them

    # --- Building blocks ---------------------------------------------------

    def sub(self, key):
        """The subcategory, made if a customised or blank ledger doesn't have it."""
        group, kind, name = key
        found = SubCategory.objects.filter(name__iexact=name, category__type=kind).order_by('id').first()
        if found:
            return found
        category = Category.objects.filter(name__iexact=group, type=kind).first() \
            or Category.objects.create(name=group, type=kind, sort_order=Category.objects.count() + 1)
        return SubCategory.objects.create(category=category, name=name)

    def add(self, account, day, amount, name, key=None, memo=''):
        """One transaction: not posted yet if it's from the last few days."""
        if day > self.today or day < self.first:
            return None
        subcategory = self.subs[key] if key else None
        self.serial += 1
        row = Transaction(
            account=account, dtposted=day, trnamt=money(amount), name=name, bank_memo=memo,
            subcategory=subcategory, type=subcategory.category.type if subcategory else 'Uncategorized',
            fitid=f'DEMO{self.serial:06d}',
            status=Transaction.STATUS_PENDING if (self.today - day).days < 3 else Transaction.STATUS_CLEARED,
        )
        self.rows.append(row)
        return row

    def transfer(self, source, target, day, amount, name, key):
        """Both sides of a transfer between the household's own accounts, linked."""
        if day > self.today or day < self.first:
            return
        subcategory = self.subs[key]
        sides = []
        for account, signed in ((source, -amount), (target, amount)):
            self.serial += 1
            sides.append(Transaction.objects.create(
                account=account, dtposted=day, trnamt=money(signed), name=name, subcategory=subcategory,
                type='XFR', is_transfer=True, fitid=f'DEMO{self.serial:06d}',
                status=Transaction.STATUS_PENDING if (self.today - day).days < 3 else Transaction.STATUS_CLEARED))
        sides[0].linked_transaction, sides[1].linked_transaction = sides[1], sides[0]
        for side in sides:
            side.save(update_fields=['linked_transaction'])

    def some_days(self, month, count):
        last = calendar.monthrange(month.year, month.month)[1]
        return sorted(month.replace(day=d) for d in self.rng.sample(range(1, last + 1), min(count, last)))

    def around(self, amount, spread):
        return amount * (1 + self.rng.uniform(-spread, spread))

    # --- The household -----------------------------------------------------

    def build(self):
        self.rows, self.split_rows, self.serial = [], [], 0
        self.subs = {key: self.sub(key) for key in list(BUDGETS) + list(TRANSFERS.values()) + [r[2] for r in RULES]}

        checking = Account.objects.create(
            name='Everyday Checking', institution='Demo Community Bank', account_type='CHECKING',
            account_number='DEMO-1001', show_forecast=True)
        savings = Account.objects.create(
            name='Rainy Day Savings', institution='Demo Community Bank', account_type='SAVINGS',
            account_number='DEMO-1002', interest_rate=Decimal('4.00'))
        card = Account.objects.create(
            name='Rewards Card', institution='Demo Card Services', account_type='CREDIT CARD',
            account_number='DEMO-2001', is_liability=True, credit_limit=Decimal('8000'), due_day=20)
        openings = {checking: Decimal('3200'), savings: Decimal('8000'), card: Decimal('0')}

        for month in month_starts(self.first, self.today):
            self.month(month, checking, savings, card)

        Transaction.objects.bulk_create(self.rows)
        self.splits()

        # Each account's balance as its bank would report it today: the
        # opening figure plus everything that has posted
        for account, opening in openings.items():
            posted = Transaction.objects.filter(account=account).exclude(status=Transaction.STATUS_PENDING)
            account.last_balance = opening + sum((t.trnamt for t in posted), Decimal('0'))
            account.current_balance = account.last_balance
            account.balance_date = self.today
            account.last_tx_date = self.today
            account.total_tx_count = Transaction.objects.filter(account=account).count()
            account.save()
            mark_included(account)

        self.assets()
        self.budgets()
        self.recurring(checking, savings, card)
        self.rules()
        self.import_inbox(checking, card)

    def month(self, month, checking, savings, card):
        rng, around = self.rng, self.around
        winter = month.month in (11, 12, 1, 2, 3)

        # Income
        for day in (1, 15):
            self.add(checking, month.replace(day=day), 2650, 'Acme Corp Payroll', BUDGETS_KEY['Salary'], 'DIRECT DEP')
        self.add(savings, month.replace(day=calendar.monthrange(month.year, month.month)[1]),
                 around(27, 0.1), 'Interest Paid', BUDGETS_KEY['Interest Income'])

        # Bills from checking
        self.add(checking, month.replace(day=1), -1850, 'Riverbend Apartments', BUDGETS_KEY['Rent'])
        self.add(checking, month.replace(day=3), -18, 'Homestead Renters Insurance', BUDGETS_KEY['Home Insurance'])
        self.add(checking, month.replace(day=8), -around(150 if winter else 105, 0.12), 'City Power & Light',
                 BUDGETS_KEY['Electricity'])
        self.add(checking, month.replace(day=9), -around(85 if winter else 38, 0.15), 'Valley Gas Co',
                 BUDGETS_KEY['Natural Gas'])
        self.add(checking, month.replace(day=12), -around(46, 0.08), 'Metro Water', BUDGETS_KEY['Water & Sewer'])
        self.add(checking, month.replace(day=14), -65, 'FiberNet Internet', BUDGETS_KEY['Internet'])
        self.add(checking, month.replace(day=18), -around(84, 0.03), 'Lumen Mobile', BUDGETS_KEY['Mobile Phone'])
        self.add(checking, month.replace(day=5), -112, 'Safeway Auto Insure', BUDGETS_KEY['Auto Insurance'])
        self.add(checking, month.replace(day=10), -25, 'Neighbors Food Bank', BUDGETS_KEY['Charity'])
        self.transfer(checking, savings, month.replace(day=1), Decimal('500'), 'Transfer to Rainy Day Savings',
                      TRANSFERS['savings'])

        # Day to day, on the card
        for day in self.some_days(month, 5):
            self.add(card, day, -around(106, 0.25), 'Northside Grocery', BUDGETS_KEY['Groceries'])
        for day in self.some_days(month, rng.randint(3, 4)):
            self.add(card, day, -around(42, 0.35), rng.choice(['Lucky Noodle', 'The Green Fork', 'Taqueria Sol',
                                                                'Bella Pizza']), BUDGETS_KEY['Restaurants'])
        for day in self.some_days(month, rng.randint(7, 9)):
            self.add(card, day, -around(5.5, 0.2), 'Corner Coffee', BUDGETS_KEY['Coffee Shops'])
        for day in self.some_days(month, 3):
            self.add(card, day, -around(44, 0.15), 'QuickFuel', BUDGETS_KEY['Gas & Fuel'])
        self.add(card, month.replace(day=4), -15.99, 'Streamflix', BUDGETS_KEY['TV & Streaming'])
        self.add(card, month.replace(day=6), -10.99, 'Tunebox Music', BUDGETS_KEY['Music'])
        self.add(card, month.replace(day=7), -40, 'Ironworks Gym', BUDGETS_KEY['Gym & Fitness'])
        self.add(card, self.some_days(month, 1)[0], -around(46, 0.1), 'Happy Paws Pet Supply',
                 BUDGETS_KEY['Pet Food & Supplies'])
        if rng.random() < 0.6:
            self.add(card, self.some_days(month, 1)[0], -around(18, 0.4), 'Main St Pharmacy', BUDGETS_KEY['Pharmacy'])
        if rng.random() < 0.7:
            self.add(card, self.some_days(month, 1)[0], -around(42, 0.3), 'Starlight Cinema',
                     BUDGETS_KEY['Movies & Events'])
        for day in self.some_days(month, rng.randint(0, 2)):
            self.add(card, day, -around(55, 0.4), 'Threads Clothing Co', BUDGETS_KEY['Clothing'])
        if month.month % 2 == 0:
            self.add(card, self.some_days(month, 1)[0], -30, 'Clip Joint Salon', BUDGETS_KEY['Hair'])
        # Gifts: now and then, and more in December
        for day in self.some_days(month, 3 if month.month == 12 else rng.randint(0, 1)):
            self.add(card, day, -around(60, 0.3), rng.choice(['Paper Crane Gifts', 'Maple Street Books']),
                     BUDGETS_KEY['Gifts Given'])
        # One shop a month split between groceries and household supplies
        split = self.add(card, self.some_days(month, 1)[0], -around(95, 0.2), 'Big Box Store')
        if split:
            self.split_rows.append(split)

        # Pay off last month's card charges on the 20th
        last_month = (month - timedelta(days=1)).replace(day=1)
        owed = -sum((r.trnamt for r in self.rows if r.account is card and r.trnamt < 0
                     and last_month <= r.dtposted < month), Decimal('0'))
        if owed:
            self.transfer(checking, card, month.replace(day=20), owed, 'Rewards Card Payment', TRANSFERS['card'])

    def splits(self):
        groceries, supplies = self.subs[BUDGETS_KEY['Groceries']], self.subs[BUDGETS_KEY['Home Supplies']]
        for row in self.split_rows:
            row.refresh_from_db()
            supplies_part = money(row.trnamt * Decimal('0.55'))
            TransactionSplit.objects.create(transaction=row, subcategory=supplies, amount=supplies_part,
                                            memo='Cleaning and paper goods')
            TransactionSplit.objects.create(transaction=row, subcategory=groceries, amount=row.trnamt - supplies_part)
            row.type = 'EXP'
            row.save(update_fields=['type'])

    def assets(self):
        retirement = Account.objects.create(name='Retirement 401(k)', institution='Demo Investments',
                                            account_type='INVESTMENT', account_number='DEMO-3001')
        AssetDetail.objects.create(account=retirement, kind=AssetDetail.Kind.INVESTMENT)
        car = Account.objects.create(name='2021 Hatchback', account_type='VEHICLE')
        # No purchase date or price: its history starts with the first value
        AssetDetail.objects.create(account=car, kind=AssetDetail.Kind.VEHICLE, vehicle_year=2021, make='Demo', model='Hatchback')
        value, worth = Decimal('41000'), Decimal('18200')
        for month in month_starts(self.first, self.today):
            BalanceEntry.objects.create(account=retirement, date=month, amount=money(value), source='Statement')
            BalanceEntry.objects.create(account=car, date=month, amount=money(worth), source='Estimate')
            value += Decimal('650') + money(value * Decimal(str(self.rng.uniform(-0.012, 0.018))))
            worth -= Decimal('140')

    def budgets(self):
        """The same budget every month, through the end of this year."""
        rows = []
        for month in month_starts(self.first, date(self.today.year, 12, 1)):
            for key, amount in BUDGETS.items():
                rows.append(Budget(subcategory=self.subs[key], year=month.year, month=month.month,
                                   amount=Decimal(amount)))
        Budget.objects.bulk_create(rows)

    def recurring(self, checking, savings, card):
        """Bills and pay to come, each from its next due date (the past is already in the ledger)."""
        def after_today(day, frequency):
            while day <= self.today:
                day = next_due(day, frequency)
            return day
        monthly = RecurringTransaction.Frequency.MONTHLY
        plan = [
            ('Acme Corp Payroll', 2650, checking, RecurringTransaction.Frequency.SEMI_MONTHLY, 1, 'Salary'),
            ('Riverbend Apartments', 1850, checking, monthly, 1, 'Rent'),
            ('Safeway Auto Insure', 112, checking, monthly, 5, 'Auto Insurance'),
            ('City Power & Light', 140, checking, monthly, 8, 'Electricity'),
            ('FiberNet Internet', 65, checking, monthly, 14, 'Internet'),
            ('Lumen Mobile', 85, checking, monthly, 18, 'Mobile Phone'),
            ('Streamflix', 15.99, card, monthly, 4, 'TV & Streaming'),
            ('Ironworks Gym', 40, card, monthly, 7, 'Gym & Fitness'),
        ]
        for name, amount, account, frequency, day, sub in plan:
            RecurringTransaction.objects.create(
                name=name, amount=money(amount), account=account, frequency=frequency,
                start_date=after_today(self.first.replace(day=day), frequency), subcategory=self.subs[BUDGETS_KEY[sub]])

    def rules(self):
        for position, (match, clean, key) in enumerate(RULES):
            TransactionRule.objects.create(
                rule_name=clean, clean_merchant_name=clean, subcategory=self.subs[key], position=position,
                conditions=[{'field': 'name', 'operator': 'contains', 'value': match}],
                hit_count=Transaction.objects.filter(name=clean).count())

    def import_inbox(self, checking, card):
        """
        A card statement that has just been dropped in, waiting for review.
        The last few days' card purchases become entries typed in by hand
        (pending), and the statement carries the bank's copy of them, so the
        Import Inbox shows them as matches, beside two new purchases: one a
        rule has sorted, and one it hasn't.
        """
        entered = list(Transaction.objects.filter(account=card, status=Transaction.STATUS_PENDING, is_transfer=False)
                       .order_by('dtposted', 'id')[:3])
        Transaction.objects.filter(id__in=[tx.id for tx in entered]).update(is_manual=True, fitid='')
        waiting = [(min(tx.dtposted + timedelta(days=1), self.today), tx.trnamt, tx.name, tx.subcategory)
                   for tx in entered]
        waiting += [
            (self.today - timedelta(days=1), money(-23.00), 'SQ *HILLTOP FARMSTAND', None),
            (self.today, money(-61.37), 'QuickFuel', self.subs[BUDGETS_KEY['Gas & Fuel']]),
        ]
        batch = BankImport.objects.create(filename='rewards_card_statement.qfx', status='Success', account=card,
                                          transactions_created=len(waiting))
        for number, (day, amount, name, subcategory) in enumerate(waiting):
            StagedTransaction.objects.create(batch=batch, account=card, fitid=f'DEMOINBOX{number}', date=day,
                                             amount=amount, name=name, subcategory=subcategory)


# Subcategory name to its BUDGETS key
BUDGETS_KEY = {key[2]: key for key in BUDGETS}
