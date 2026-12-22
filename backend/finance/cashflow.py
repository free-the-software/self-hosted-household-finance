# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""
Cash flow: every movement of money into or out of the cash accounts
(checking, savings and cash) between two dates, as inflows and outflows by
category and sub-category, between the cash held at the start and the end.
Shown on Reports as a flow diagram, like the Income Statement.

How each movement is grouped (the user's choices):
- Income and expense categories: as they are, by category and sub-category.
  Loan interest and escrowed taxes and insurance are expense categories.
- Credit card payments (a transfer to a card): "Credit card payments", by
  card. Charges on the card aren't cash.
- Loan principal (the split line a loan payment records): "Loan principal",
  by loan. A loan payment not split into principal and interest is
  "Loan payments", by loan; money borrowed is "Borrowing".
- Escrow deposits: "Escrow". Transfers to or from investment, retirement and
  brokerage accounts: "Investments", by account. Transfers between two cash
  accounts aren't cash flows at all.

Only money that has moved counts: pending and future-dated transactions are
left out. Beginning and ending cash come from the same balance history as
the Net Worth page; anything the transactions don't explain (a balance the
bank corrected, a gap in imports) is reported as `unexplained`.
"""
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from .models import Account, Transaction
from .networth import group_of, history

ZERO = Decimal('0.00')
CASH_GROUPS = ('checking', 'savings')


def is_cash(account):
    return account is not None and group_of(account) in CASH_GROUPS


def _after(memo, prefix, fallback):
    """The account name a loan payment's split line carries ("Principal: Mortgage"), or the fallback."""
    memo = memo or ''
    return memo[len(prefix):].strip() or fallback if memo.startswith(prefix) else fallback


def _group(tx, subcategory, amount, memo=''):
    """(category, sub-category) for one movement of cash, or None if it isn't a cash flow."""
    if subcategory is not None:
        kind = subcategory.category.type
        if kind in ('INC', 'EXP'):
            return subcategory.category.name, subcategory.name
        if subcategory.role == 'loan_principal':
            return 'Loan principal', _after(memo, 'Principal:', subcategory.name)
        if subcategory.role == 'escrow':
            return 'Escrow', _after(memo, 'Escrow:', subcategory.name)
    other = tx.linked_transaction.account if tx.linked_transaction_id and tx.linked_transaction else None
    if other is None:
        if subcategory is not None:
            return subcategory.category.name, subcategory.name
        return 'Uncategorized', 'Uncategorized'
    if is_cash(other):
        return None
    if (other.account_type or '').upper() == 'ESCROW':
        return 'Escrow', other.name
    group = group_of(other)
    if group == 'credit_cards':
        return 'Credit card payments', other.name
    if group == 'investments':
        return 'Investments', other.name
    if group == 'loans':
        return ('Loan payments' if amount < 0 else 'Borrowing'), other.name
    return 'Other accounts', other.name


def _rows(groups, sign):
    """Categories moving money one way (sign 1 in, -1 out), largest first, amounts positive."""
    rows = []
    for category, subs in groups.items():
        net = sum(subs.values(), ZERO) * sign
        if net <= 0:
            continue
        rows.append({
            'category': category, 'amount': net,
            'subcategories': sorted(({'name': name, 'amount': value * sign} for name, value in subs.items() if value * sign > 0),
                                    key=lambda item: (-item['amount'], item['name'])),
        })
    rows.sort(key=lambda row: (-row['amount'], row['category']))
    total = sum((row['amount'] for row in rows), ZERO)
    for row in rows:
        row['share'] = round(row['amount'] / total * 100, 1) if total > 0 else None
    return rows, total


def statement(start, end, today=None):
    today = today or date.today()
    end = min(end, today)
    accounts = [account for account in Account.objects.select_related('asset_details', 'loan_details') if is_cash(account)]
    cash_ids = {account.pk for account in accounts}

    # Cash at the close of the day before the start, and at the end
    balances = history(today=today, start=start - timedelta(days=1), end=end) if accounts else {'points': []}
    points = balances['points']
    opening = {int(pk): value for pk, value in (points[0]['accounts'] if points else {}).items()}
    closing = {int(pk): value for pk, value in (points[-1]['accounts'] if points else {}).items()}
    if points and points[0]['date'] > start - timedelta(days=1):
        # The history starts later (no balances before): nothing was held yet
        opening = {}
    beginning = sum((opening.get(pk, ZERO) for pk in cash_ids), ZERO)
    ending = sum((closing.get(pk, ZERO) for pk in cash_ids), ZERO)

    # category → sub-category → signed total; each category then counts as an
    # inflow or an outflow by which way its money moved overall
    groups = defaultdict(lambda: defaultdict(Decimal))
    moved = Transaction.objects.filter(
        account_id__in=cash_ids, dtposted__gte=start, dtposted__lte=end,
    ).exclude(status=Transaction.STATUS_PENDING).select_related(
        'subcategory__category', 'linked_transaction__account',
    ).prefetch_related('splits__subcategory__category')
    for tx in moved:
        parts = [(split.subcategory, split.amount, split.memo) for split in tx.splits.all()] or [(tx.subcategory, tx.trnamt, '')]
        for subcategory, amount, memo in parts:
            found = _group(tx, subcategory, amount, memo)
            if found:
                groups[found[0]][found[1]] += amount

    inflows, total_in = _rows(groups, 1)
    outflows, total_out = _rows(groups, -1)
    net_change = ending - beginning
    return {
        'start': start,
        'end': end,
        'beginning_cash': beginning,
        'ending_cash': ending,
        'totals': {'inflows': total_in, 'outflows': total_out, 'net_change': net_change},
        'inflows': inflows,
        'outflows': outflows,
        # What the transactions don't explain: corrected bank balances, gaps in imports
        'unexplained': net_change - (total_in - total_out),
        'accounts': [
            {'id': account.pk, 'name': account.name,
             'beginning': opening.get(account.pk, ZERO), 'ending': closing.get(account.pk, ZERO)}
            for account in sorted(accounts, key=lambda account: account.name.lower())
        ],
    }
