# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""
The Dashboard's figures, worked out the same way as Budget to Actual
(views.budget_summary): spending is what's in expense categories (split
transactions through their split lines), so transfers between your own
accounts never count, and a refund in an expense category lowers it.
"""
from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Sum

from .models import RecurringTransaction, Transaction, TransactionSplit
from .recurring import next_due

ZERO = Decimal('0.00')


def _month_start(day):
    return day.replace(day=1)


def spending_by_day(start, end):
    """{date: spent} for start..end inclusive; spending is positive."""
    days = defaultdict(Decimal)
    whole = Transaction.objects.filter(
        dtposted__gte=start, dtposted__lte=end, subcategory__category__type='EXP', splits__isnull=True,
    ).values('dtposted').annotate(total=Sum('trnamt'))
    for row in whole:
        days[row['dtposted']] -= row['total']
    split = TransactionSplit.objects.filter(
        transaction__dtposted__gte=start, transaction__dtposted__lte=end, subcategory__category__type='EXP',
    ).values('transaction__dtposted').annotate(total=Sum('amount'))
    for row in split:
        days[row['transaction__dtposted']] -= row['total']
    return days


def _running(days, start, count):
    """The running total for each of `count` days from start."""
    total, out = ZERO, []
    for offset in range(count):
        total += days.get(start + timedelta(days=offset), ZERO)
        out.append(total)
    return out


def spending_pace(today):
    """
    Spending so far this month, day by day, beside last month's: two running
    totals, this month's up to today and last month's for its whole length.
    """
    this_start = _month_start(today)
    last_start = _month_start(this_start - timedelta(days=1))
    last_length = monthrange(last_start.year, last_start.month)[1]
    days = spending_by_day(last_start, today)
    this_month = _running(days, this_start, today.day)
    last_month = _running(days, last_start, last_length)
    return {
        'this_month': this_month,
        'last_month': last_month,
        'days_in_month': monthrange(today.year, today.month)[1],
        'spent': this_month[-1] if this_month else ZERO,
        # Last month by the same day, for a fair comparison
        'last_month_by_today': last_month[min(today.day, last_length) - 1] if last_month else ZERO,
        'last_month_total': last_month[-1] if last_month else ZERO,
    }


def actual_by_subcategory(start, end):
    """{subcategory id: signed total} for start..end inclusive, as Budget to Actual adds it up."""
    totals = defaultdict(Decimal)
    whole = Transaction.objects.filter(
        dtposted__gte=start, dtposted__lte=end, subcategory__isnull=False, splits__isnull=True,
    ).values('subcategory_id').annotate(total=Sum('trnamt'))
    for row in whole:
        totals[row['subcategory_id']] += row['total']
    split = TransactionSplit.objects.filter(
        transaction__dtposted__gte=start, transaction__dtposted__lte=end,
    ).values('subcategory_id').annotate(total=Sum('amount'))
    for row in split:
        totals[row['subcategory_id']] += row['total']
    return totals


def last_month_by_subcategory(today):
    """
    Last month's actuals by subcategory: up to the same day of the month
    (`by_today`, the fair comparison) and for the whole month (`total`).
    """
    last_end = _month_start(today) - timedelta(days=1)
    last_start = _month_start(last_end)
    same_day = last_start.replace(day=min(today.day, last_end.day))
    return {'by_today': actual_by_subcategory(last_start, same_day), 'total': actual_by_subcategory(last_start, last_end)}


def budget_by_category(rows, kind='EXP', last=None):
    """
    Expense (EXP) or income (INC) categories this month: budget, and what
    was spent or received (`spent`, positive either way), biggest first,
    with the subcategories behind each (`subcategory_ids`). Given `last`
    (last_month_by_subcategory), also last month's by the same day and in
    all (`last_month_by_today`, `last_month_total`).
    """
    sign = -1 if kind == 'EXP' else 1
    groups = {}
    for row in rows:
        if row['type'] != kind:
            continue
        group = groups.setdefault(row['category_name'], {
            'category': row['category_name'], 'budget': ZERO, 'spent': ZERO, 'subcategory_ids': []})
        # Which subcategories make up the total, to list its transactions
        group['subcategory_ids'].append(row['id'])
        group['budget'] += row['budget']
        group['spent'] += sign * row['actual']
    found = [group for group in groups.values() if group['budget'] or group['spent']]
    if last is not None:
        for group in found:
            ids = group['subcategory_ids']
            group['last_month_by_today'] = sign * sum((last['by_today'].get(i, ZERO) for i in ids), ZERO)
            group['last_month_total'] = sign * sum((last['total'].get(i, ZERO) for i in ids), ZERO)
    return sorted(found, key=lambda group: (-max(group['budget'], group['spent']), group['category']))


def upcoming_recurring(today, days=30, limit=8):
    """Active recurring transactions due in the next `days` days, soonest first."""
    until = today + timedelta(days=days)
    found = []
    for rule in RecurringTransaction.objects.filter(is_active=True).select_related('account', 'subcategory__category'):
        due = rule.start_date
        # Its next due date is kept as start_date; skip any already passed
        guard = 0
        while due < today and guard < 400:
            following = next_due(due, rule.frequency)
            if following <= due:
                break
            due, guard = following, guard + 1
        while due <= until and guard < 400:
            if rule.end_date and due > rule.end_date:
                break
            if due >= today:
                found.append({
                    # Signed as the nightly job enters it: income in, everything else out
                    'id': rule.id, 'name': rule.name, 'date': due,
                    'amount': abs(rule.amount) if rule.subcategory_id and rule.subcategory.category.type == 'INC' else -abs(rule.amount),
                    'account_name': rule.account.name if rule.account_id else '',
                    'subcategory_name': rule.subcategory.name if rule.subcategory_id else None,
                })
            following = next_due(due, rule.frequency)
            if following <= due:
                break
            due, guard = following, guard + 1
    found.sort(key=lambda item: (item['date'], item['name']))
    return found[:limit]
