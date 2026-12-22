# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""
Reports: income and spending over any range of dates, by category and
sub-category and by month. Counted as Budget to Actual counts them
(views.budget_summary): a transaction counts in its sub-category's kind,
income (INC) or expense (EXP); a split one through its split lines; and
transfers between your own accounts, having neither, never count. Spending
is shown positive, and a refund in an expense category lowers it.
"""
from collections import defaultdict
from datetime import date
from decimal import Decimal

from django.db.models import Sum
from django.db.models.functions import TruncMonth

from .models import SubCategory, Transaction, TransactionSplit

ZERO = Decimal('0.00')


def _actuals(start, end):
    """{(subcategory id, first of month): signed total} for start..end inclusive."""
    totals = defaultdict(Decimal)
    whole = Transaction.objects.filter(
        dtposted__gte=start, dtposted__lte=end, subcategory__isnull=False, splits__isnull=True,
    ).annotate(month=TruncMonth('dtposted')).values('subcategory_id', 'month').annotate(total=Sum('trnamt'))
    for row in whole:
        totals[(row['subcategory_id'], row['month'])] += row['total']
    split = TransactionSplit.objects.filter(
        transaction__dtposted__gte=start, transaction__dtposted__lte=end,
    ).annotate(month=TruncMonth('transaction__dtposted')).values('subcategory_id', 'month').annotate(total=Sum('amount'))
    for row in split:
        totals[(row['subcategory_id'], row['month'])] += row['total']
    return totals


def _months(start, end):
    """The first of each month from start's to end's."""
    months, day = [], start.replace(day=1)
    while day <= end:
        months.append(day)
        day = date(day.year + (day.month == 12), day.month % 12 + 1, 1)
    return months


def report(start, end):
    """
    Returns {'start', 'end', 'totals': {income, expenses, net, savings_rate},
    'income': [...], 'expenses': [...], 'months': [{month, income, expenses}]}.
    income and expenses list categories, largest first, each with
    {'category', 'amount', 'share' (% of the kind's total), 'subcategories':
    [{'name', 'amount'}]}; amounts positive. A category whose refunds
    outweigh its spending comes out negative and is left at the end.
    """
    totals = _actuals(start, end)
    subs = {sub.id: sub for sub in SubCategory.objects.select_related('category')}
    kinds = {'INC': {}, 'EXP': {}}
    by_month = {month: {'INC': ZERO, 'EXP': ZERO} for month in _months(start, end)}
    for (sub_id, month), total in totals.items():
        sub = subs.get(sub_id)
        if sub is None or sub.category.type not in kinds:
            continue
        kind = sub.category.type
        amount = total if kind == 'INC' else -total
        group = kinds[kind].setdefault(sub.category_id, {
            'category': sub.category.name, 'sort_order': sub.category.sort_order, 'amount': ZERO, 'subs': defaultdict(Decimal),
        })
        group['amount'] += amount
        group['subs'][sub.name] += amount
        # A date, though some databases give the start of the month as a datetime
        month_key = month.date() if hasattr(month, 'hour') else month
        if month_key in by_month:
            by_month[month_key][kind] += amount

    def listed(groups):
        total = sum((group['amount'] for group in groups.values()), ZERO)
        rows = []
        for group in groups.values():
            if not group['amount'] and not any(group['subs'].values()):
                continue
            rows.append({
                'category': group['category'],
                'amount': group['amount'],
                'share': round(group['amount'] / total * 100, 1) if total > 0 else None,
                'subcategories': sorted(
                    ({'name': name, 'amount': amount} for name, amount in group['subs'].items() if amount),
                    key=lambda item: (-item['amount'], item['name'])),
            })
        rows.sort(key=lambda row: (-row['amount'], row['category']))
        return rows, total

    income, income_total = listed(kinds['INC'])
    expenses, expense_total = listed(kinds['EXP'])
    net = income_total - expense_total
    return {
        'start': start,
        'end': end,
        'totals': {
            'income': income_total, 'expenses': expense_total, 'net': net,
            'savings_rate': round(net / income_total * 100, 1) if income_total > 0 else None,
        },
        'income': income,
        'expenses': expenses,
        'months': [{'month': month, 'income': values['INC'], 'expenses': values['EXP']} for month, values in by_month.items()],
    }
