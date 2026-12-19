CREATE TABLE "pool_closures_yearly" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"start_month" integer NOT NULL,
	"start_day" integer NOT NULL,
	"end_month" integer NOT NULL,
	"end_day" integer NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pool_closures_yearly_start_month_valid" CHECK ("pool_closures_yearly"."start_month" BETWEEN 1 AND 12),
	CONSTRAINT "pool_closures_yearly_start_day_valid" CHECK ("pool_closures_yearly"."start_day" BETWEEN 1 AND 31),
	CONSTRAINT "pool_closures_yearly_end_month_valid" CHECK ("pool_closures_yearly"."end_month" BETWEEN 1 AND 12),
	CONSTRAINT "pool_closures_yearly_end_day_valid" CHECK ("pool_closures_yearly"."end_day" BETWEEN 1 AND 31),
	CONSTRAINT "pool_closures_yearly_note_length" CHECK ("pool_closures_yearly"."note" IS NULL OR char_length("pool_closures_yearly"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "pool_closures_yearly" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "household_balance_ledger" DROP CONSTRAINT "balance_ledger_card_last4_scope_valid";--> statement-breakpoint
ALTER TABLE "pool_closures_yearly" ADD CONSTRAINT "pool_closures_yearly_location_id_lesson_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."lesson_locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pool_closures_yearly_location_idx" ON "pool_closures_yearly" USING btree ("location_id");--> statement-breakpoint
ALTER TABLE "household_balance_ledger" ADD CONSTRAINT "balance_ledger_card_last4_scope_valid" CHECK ((
        "household_balance_ledger"."card_last4" IS NULL
        OR ("household_balance_ledger"."entry_type" IN ('card_topup', 'package_purchase', 'package_bonus') AND "household_balance_ledger"."card_last4" ~ '^[0-9]{4}$')
      ));--> statement-breakpoint

-- Seed Egret's yearly closure: closed Nov 1 through Feb 28 (29 in leap
-- years, handled by yearlyClosureCoversDate). Scoped to the shared pool
-- named "Egret Park" to match migration 0012's seed; idempotent on
-- re-apply because of the NOT EXISTS guard.
INSERT INTO "pool_closures_yearly"
  ("location_id", "start_month", "start_day", "end_month", "end_day", "note")
SELECT id, 11, 1, 2, 28, 'Winter closure'
  FROM "lesson_locations"
 WHERE name = 'Egret Park' AND household_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM "pool_closures_yearly" pcy
      WHERE pcy.location_id = "lesson_locations"."id"
        AND pcy.start_month = 11 AND pcy.start_day = 1
        AND pcy.end_month = 2 AND pcy.end_day = 28
   );
