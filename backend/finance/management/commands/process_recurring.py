# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import logging
import hashlib
from django.core.management.base import BaseCommand
from django.utils import timezone
from datetime import timedelta
from django.db import transaction as db_transaction
from finance.recurring import entered_amount, next_due, split_lines
from finance.models import RecurringTransaction, Transaction, TransactionSplit

logger = logging.getLogger(__name__)

class Command(BaseCommand):
    help = 'Processes active recurring transactions and creates entries in the register if due.'

    def handle(self, *args, **options):
        # Ensure we are strictly comparing Dates, not DateTimes
        today = timezone.now().date()
        rules = RecurringTransaction.objects.filter(is_active=True).select_related('subcategory__category').prefetch_related('splits')

        self.stdout.write(f"--- Starting Recurring Check for {today} ---")
        count = 0

        for rule in rules:
            # Protect against DateTime fields from the DB
            current_due_date = rule.start_date.date() if hasattr(rule.start_date, 'date') else rule.start_date
            
            # A while loop ensures that if a rule is 3 months behind, 
            # it will generate all missing transactions right now to catch up.
            while True:
                trigger_date = current_due_date - timedelta(days=rule.create_days_before)

                if today >= trigger_date:
                    self.stdout.write(f"⚙️ Triggering: {rule.name} (Due: {current_due_date}, Triggered on: {trigger_date})")

                    # --- A. Determine Amount (and split lines, which keep their signs) ---
                    lines = split_lines(rule)
                    final_amount = entered_amount(rule, lines)

                    # --- B. Generate a deterministic Synthetic FITID ---
                    hash_string = f"recurring_{rule.id}_{current_due_date}".encode('utf-8')
                    synthetic_fitid = hashlib.md5(hash_string).hexdigest()

                    # --- C. Create the Transaction ---
                    try:
                        with db_transaction.atomic():
                            entered = Transaction.objects.create(
                                account=rule.account,
                                subcategory=None if lines else rule.subcategory,
                                name=rule.name,
                                trnamt=final_amount,
                                dtposted=current_due_date,
                                status='P',
                                is_manual=False,
                                fitid=synthetic_fitid,  # <--- This is the magic key that was missing!
                            )
                            for line in lines:
                                TransactionSplit.objects.create(transaction=entered, subcategory_id=line.subcategory_id,
                                                                amount=line.amount, memo=line.memo)
                    except Exception as e:
                        self.stdout.write(self.style.ERROR(f"❌ CRASH saving transaction {rule.name}: {e}"))
                        break # Break the while loop so we don't infinitely crash

                    # --- D. Calculate the FUTURE Date ---
                    next_occurrence = self.calculate_next_date(current_due_date, rule.frequency)
                    
                    # Safety Check: Prevent infinite loops
                    if next_occurrence <= current_due_date:
                        self.stdout.write(self.style.ERROR(f"❌ ERROR: Next occurrence logic failed for {rule.name}. Aborting rule."))
                        break

                    # --- E. Update the Rule ---
                    rule.start_date = next_occurrence
                    rule.save()
                    
                    current_due_date = next_occurrence # Update for the next iteration of the while loop
                    count += 1
                    self.stdout.write(self.style.SUCCESS(f"  ✅ Created. Next due date pushed to: {next_occurrence}"))
                else:
                    # If today is NOT >= trigger_date, we are fully caught up. Break the loop.
                    self.stdout.write(f"⏭️ Skipping {rule.name}: Not due yet. (Triggers on {trigger_date})")
                    break

        self.stdout.write(self.style.SUCCESS(f'--- Finished. Successfully processed {count} recurring occurrences. ---'))

    def calculate_next_date(self, current_date, frequency):
        """Calculates the next due date based on frequency (finance/recurring.py)."""
        return next_due(current_date, frequency)
