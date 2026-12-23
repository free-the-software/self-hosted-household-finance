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


def _same_day_last_year(day):
    return date(day.year - 1, day.month, min(day.day, monthrange(day.year - 1, day.month)[1]))


def period_end(year, month, today):
    """
    The day a Dashboard period runs to: today in the current month (or, for
    the year to date, the current year), else the period's last day. month
    is a number, or None for the year to date.
    """
    if month is None:
        return today if year == today.year else date(year, 12, 31)
    if (year, month) == (today.year, today.month):
        return today
    return date(year, month, monthrange(year, month)[1])


def previous_by_subcategory(day, year_to_date=False):
    """
    What the period before brought in, by subcategory, to compare with: for
    a month, last month (last_month_by_subcategory); for the year to date,
    last year up to the same day (`by_today`) and all of it (`total`).
    """
    if not year_to_date:
        return last_month_by_subcategory(day)
    start = date(day.year - 1, 1, 1)
    return {'by_today': actual_by_subcategory(start, _same_day_last_year(day)),
            'total': actual_by_subcategory(start, date(day.year - 1, 12, 31))}


def spending_trend(day, year_to_date=False):
    """
    The Spending card: running totals of spending, this period beside the
    one before. A month runs day by day beside last month (spending_pace);
    the year to date runs month by month beside last year. Returns
    {'unit': 'day' or 'month', 'current', 'previous', 'length', 'spent',
    'previous_by_now' (by the same day), 'previous_total'}.
    """
    if not year_to_date:
        pace = spending_pace(day)
        return {'unit': 'day', 'current': pace['this_month'], 'previous': pace['last_month'],
                'length': pace['days_in_month'], 'spent': pace['spent'],
                'previous_by_now': pace['last_month_by_today'], 'previous_total': pace['last_month_total']}
    days = spending_by_day(date(day.year - 1, 1, 1), day)

    def running_by_month(year, last_month, last_day):
        total, out = ZERO, []
        for month in range(1, last_month + 1):
            end = last_day if month == last_month else date(year, month, monthrange(year, month)[1])
            start = date(year, month, 1)
            total += sum((amount for when, amount in days.items() if start <= when <= end), ZERO)
            out.append(total)
        return out

    current = running_by_month(day.year, day.month, day)
    previous = running_by_month(day.year - 1, 12, date(day.year - 1, 12, 31))
    same_day = _same_day_last_year(day)
    by_now = sum((amount for when, amount in days.items() if date(day.year - 1, 1, 1) <= when <= same_day), ZERO)
    return {'unit': 'month', 'current': current, 'previous': previous, 'length': 12,
            'spent': current[-1] if current else ZERO, 'previous_by_now': by_now,
            'previous_total': previous[-1] if previous else ZERO}


def budget_by_category(rows, kind='EXP', last=None):
    """
    Expense (EXP) or income (INC) categories this month: budget, and what
    was spent or received (`spent`, positive either way), biggest first,
    with the subcategories behind each (`subcategory_ids`), and those with
    a budget or spending, each with its own (`subcategories`). Given `last`
    (last_month_by_subcategory), also last month's by the same day and in
    all (`last_month_by_today`, `last_month_total`).
    """
    sign = -1 if kind == 'EXP' else 1
    groups = {}
    for row in rows:
        if row['type'] != kind:
            continue
        group = groups.setdefault(row['category_name'], {
            'category': row['category_name'], 'budget': ZERO, 'spent': ZERO, 'subcategory_ids': [], 'subcategories': []})
        # Which subcategories make up the total, to list its transactions
        group['subcategory_ids'].append(row['id'])
        group['budget'] += row['budget']
        group['spent'] += sign * row['actual']
        # Each one's own budget and spending, for the category's window
        if row['budget'] or row['actual']:
            group['subcategories'].append({'id': row['id'], 'name': row['name'], 'budget': row['budget'], 'spent': sign * row['actual']})
    found = [group for group in groups.values() if group['budget'] or group['spent']]
    for group in found:
        group['subcategories'].sort(key=lambda sub: (-max(sub['budget'], sub['spent']), sub['name']))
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
