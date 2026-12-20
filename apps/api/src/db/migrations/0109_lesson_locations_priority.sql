-- Migration 0109: priority order on lesson_locations
--
-- Replaces the boolean is_default flag with an integer priority column.
-- The shared resolveDefaultPool helper (packages/shared) picks the
-- lowest-priority shared pool that isn't hidden and isn't closed on the
-- date being booked, rather than keying off a single is_default row.
--
-- Data moves are in-place and idempotent:
--   1. Add priority with the home-pool fallback (999).
--   2. Backfill named pools from the existing sort_order so Jason's
--      order (Egret 1, Swallows 2, The Commons 3 per seed 0012) carries
--      over without a manual pass. Home pools stay at 999.
--   3. Drop the partial unique index that enforced "one is_default per
--      shared pool" (migration 0094). The resolver no longer needs it.
--   4. Drop is_default and sort_order.

ALTER TABLE "lesson_locations" ADD COLUMN "priority" integer NOT NULL DEFAULT 999;--> statement-breakpoint

UPDATE "lesson_locations"
  SET "priority" = "sort_order"
  WHERE "household_id" IS NULL;--> statement-breakpoint

DROP INDEX IF EXISTS "lesson_locations_one_default_named";--> statement-breakpoint

ALTER TABLE "lesson_locations" DROP COLUMN "is_default";--> statement-breakpoint

ALTER TABLE "lesson_locations" DROP COLUMN "sort_order";
