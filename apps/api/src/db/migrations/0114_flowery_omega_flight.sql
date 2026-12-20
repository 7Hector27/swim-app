ALTER TABLE "household_balance_ledger" DROP CONSTRAINT "balance_ledger_amount_sign_valid";--> statement-breakpoint
ALTER TABLE "household_balance_ledger" DROP CONSTRAINT "balance_ledger_adjustment_reason_valid";--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_amount_sign_valid" CHECK ((
        ("household_balance_ledger"."entry_type" IN ('card_topup', 'package_purchase', 'package_bonus', 'refund_to_balance') AND "household_balance_ledger"."amount_cents" > 0)
        OR ("household_balance_ledger"."entry_type" = 'lesson_charge' AND "household_balance_ledger"."amount_cents" < 0)
        OR ("household_balance_ledger"."entry_type" = 'free_lesson' AND "household_balance_ledger"."amount_cents" = 0)
        OR ("household_balance_ledger"."entry_type" = 'coach_adjustment' AND "household_balance_ledger"."amount_cents" <> 0)
        -- ADR 036 Phase 8 Part B: cash-outs decrement the balance back to
        -- Stripe (cash_refund) or zero out unrefundable residual
        -- (balance_writeoff). Both land as negative amounts.
        OR ("household_balance_ledger"."entry_type" IN ('cash_refund', 'balance_writeoff') AND "household_balance_ledger"."amount_cents" < 0)
        -- ADR 043: coach-written credit for a legacy out-of-band package.
        -- Positive amount (hours × 1-kid rate).
        OR ("household_balance_ledger"."entry_type" = 'legacy_hours_import' AND "household_balance_ledger"."amount_cents" > 0)
      ));--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_adjustment_reason_valid" CHECK ((
        ("household_balance_ledger"."entry_type" = 'coach_adjustment' AND "household_balance_ledger"."reason" IS NOT NULL AND length(trim("household_balance_ledger"."reason")) > 0)
        OR ("household_balance_ledger"."entry_type" = 'legacy_hours_import')
        OR ("household_balance_ledger"."entry_type" NOT IN ('coach_adjustment', 'legacy_hours_import') AND "household_balance_ledger"."reason" IS NULL)
      ));