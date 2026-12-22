# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""When a recurring transaction is next due: used by the nightly job that
enters them (process_recurring) and by the Dashboard's upcoming list."""
from datetime import timedelta

from dateutil.relativedelta import relativedelta


def next_due(current_date, frequency):
    """The due date after current_date, for the given frequency."""
    if frequency == 'WEEKLY':
        return current_date + timedelta(weeks=1)
    if frequency == 'BIWEEKLY':
        return current_date + timedelta(weeks=2)
    if frequency == 'SEMI_MONTHLY':
        # Standardizes on the 1st and 15th of the month to prevent length-of-month drift
        if current_date.day < 15:
            return current_date.replace(day=15)
        return (current_date + relativedelta(months=1)).replace(day=1)
    if frequency == 'MONTHLY':
        return current_date + relativedelta(months=1)
    if frequency == 'SEMI_ANNUALLY':
        return current_date + relativedelta(months=6)
    if frequency == 'ANNUALLY':
        return current_date + relativedelta(years=1)
    return current_date
