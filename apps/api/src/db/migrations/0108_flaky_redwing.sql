ALTER TABLE "household_balance_ledger" ADD COLUMN "package_tier" text;--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD COLUMN "card_last4" text;--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_package_tier_scope_valid" CHECK ((
        "household_balance_ledger"."package_tier" IS NULL
        OR "household_balance_ledger"."entry_type" IN ('package_purchase', 'package_bonus')
      ));--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_card_last4_scope_valid" CHECK ((
        "household_balance_ledger"."card_last4" IS NULL
        OR ("household_balance_ledger"."entry_type" IN ('card_topup', 'package_purchase', 'package_bonus') AND "household_balance_ledger"."card_last4" ~ '^[0-9]{4}$')
      ));