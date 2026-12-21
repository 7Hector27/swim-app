-- ADR 045: 'legacy_hours_import' is referenced here via entry_type::text
-- (not as an enum literal) because migration 0113 adds it to the
-- balance_entry_type enum in the same drizzle migrator transaction as
-- this file. Postgres rejects using an enum value added in the current
-- tx unless the type was CREATEd in that tx too. Casting to text keeps
-- the CHECK comparing string literals; the enum label is never
-- dereferenced during migration, so 0113 + 0114 run together on any DB
-- whose balance_entry_type already existed (dev, prod, long-lived
-- local DBs).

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
        -- Positive amount (hours × 1-kid rate). See ADR 045 for the
        -- ::text cast reason.
        OR ("household_balance_ledger"."entry_type"::text = 'legacy_hours_import' AND "household_balance_ledger"."amount_cents" > 0)
      ));--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_adjustment_reason_valid" CHECK ((
        ("household_balance_ledger"."entry_type" = 'coach_adjustment' AND "household_balance_ledger"."reason" IS NOT NULL AND length(trim("household_balance_ledger"."reason")) > 0)
        OR ("household_balance_ledger"."entry_type"::text = 'legacy_hours_import')
        OR ("household_balance_ledger"."entry_type"::text NOT IN ('coach_adjustment', 'legacy_hours_import') AND "household_balance_ledger"."reason" IS NULL)
      ));