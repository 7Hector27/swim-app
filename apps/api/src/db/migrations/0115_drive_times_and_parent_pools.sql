-- ADR 044 — real drive times between pools + parent-added home pools.
-- Replaces travel_buffer_overrides with pool_drive_times (directional pairs
-- with source='google'|'manual'). Adds coach knobs max_family_pool_drive_minutes
-- and drive_time_buffer_minutes to availability_config. Adds approval_status
-- and drive-time-compute failure columns to lesson_locations. Adds the
-- 'parent_pool_added' category to coach_notifications.
--
-- Backfill ordering: create new enum + table first, copy manual rows over,
-- then drop the old table. The coach_notifications check constraints get
-- recreated (Postgres doesn't allow ALTER CHECK in-place).

--> statement-breakpoint
CREATE TYPE "public"."drive_time_source" AS ENUM('google', 'manual');
--> statement-breakpoint
CREATE TYPE "public"."pool_approval_status" AS ENUM('approved', 'pending', 'rejected');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pool_drive_times" (
  "from_location_id" uuid NOT NULL,
  "to_location_id" uuid NOT NULL,
  "minutes" integer NOT NULL,
  "source" "drive_time_source" NOT NULL,
  "computed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "pool_drive_times_from_location_id_to_location_id_pk" PRIMARY KEY("from_location_id","to_location_id"),
  CONSTRAINT "pool_drive_times_no_self_loop" CHECK ("pool_drive_times"."from_location_id" <> "pool_drive_times"."to_location_id"),
  CONSTRAINT "pool_drive_times_minutes_nonneg" CHECK ("pool_drive_times"."minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pool_drive_times" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pool_drive_times" ADD CONSTRAINT "pool_drive_times_from_location_id_lesson_locations_id_fk" FOREIGN KEY ("from_location_id") REFERENCES "public"."lesson_locations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pool_drive_times" ADD CONSTRAINT "pool_drive_times_to_location_id_lesson_locations_id_fk" FOREIGN KEY ("to_location_id") REFERENCES "public"."lesson_locations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Backfill: carry any existing manual travel-buffer overrides forward as
-- 'manual' drive-time rows. buffer_minutes maps directly to minutes.
INSERT INTO "pool_drive_times" ("from_location_id", "to_location_id", "minutes", "source", "computed_at")
SELECT "from_location_id", "to_location_id", "buffer_minutes", 'manual'::drive_time_source, "created_at"
FROM "travel_buffer_overrides";
--> statement-breakpoint
DROP TABLE "travel_buffer_overrides" CASCADE;
--> statement-breakpoint
ALTER TABLE "availability_config" ADD COLUMN "max_family_pool_drive_minutes" integer DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE "availability_config" ADD COLUMN "drive_time_buffer_minutes" integer DEFAULT 10 NOT NULL;
--> statement-breakpoint
ALTER TABLE "availability_config" ADD CONSTRAINT "availability_config_max_family_pool_drive_nonneg" CHECK ("availability_config"."max_family_pool_drive_minutes" >= 0);
--> statement-breakpoint
ALTER TABLE "availability_config" ADD CONSTRAINT "availability_config_drive_time_buffer_nonneg" CHECK ("availability_config"."drive_time_buffer_minutes" >= 0);
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD COLUMN "approval_status" "pool_approval_status" DEFAULT 'approved' NOT NULL;
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD COLUMN "approval_reason" text;
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD COLUMN "drive_time_failed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD COLUMN "drive_time_failed_reason" text;
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD CONSTRAINT "lesson_locations_approval_scope" CHECK ("lesson_locations"."approval_status" = 'approved' OR "lesson_locations"."household_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "lesson_locations" ADD CONSTRAINT "lesson_locations_reason_only_when_not_approved" CHECK ("lesson_locations"."approval_reason" IS NULL OR "lesson_locations"."approval_status" <> 'approved');
--> statement-breakpoint
-- coach_notifications: expand the category + scope check constraints to
-- include 'parent_pool_added'. Drop + recreate (no in-place ALTER CHECK).
ALTER TABLE "coach_notifications" DROP CONSTRAINT "coach_notifications_category_valid";
--> statement-breakpoint
ALTER TABLE "coach_notifications" ADD CONSTRAINT "coach_notifications_category_valid" CHECK ("coach_notifications"."category" IN ('booking_request', 'request_expiring_soon', 'parent_change', 'calendar_disconnected', 'auto_approved_summary', 'daily_summary', 'account_deleted', 'cash_refund_needs_manual_handling', 'parent_pool_added'));
--> statement-breakpoint
ALTER TABLE "coach_notifications" DROP CONSTRAINT "coach_notifications_scope_valid";
--> statement-breakpoint
ALTER TABLE "coach_notifications" ADD CONSTRAINT "coach_notifications_scope_valid" CHECK (
  ("coach_notifications"."category" IN ('booking_request', 'request_expiring_soon', 'parent_change', 'auto_approved_summary')
   AND ((CASE WHEN "coach_notifications"."lesson_id" IS NOT NULL THEN 1 ELSE 0 END)
      + (CASE WHEN "coach_notifications"."batch_id" IS NOT NULL THEN 1 ELSE 0 END) = 1))
  OR ("coach_notifications"."category" IN ('calendar_disconnected', 'daily_summary', 'account_deleted', 'cash_refund_needs_manual_handling', 'parent_pool_added')
      AND "coach_notifications"."lesson_id" IS NULL AND "coach_notifications"."batch_id" IS NULL)
);
