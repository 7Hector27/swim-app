-- meets: rename meet_date → start_date, add end_date, add CHECK end_date >= start_date.
-- Backfills end_date = start_date so every existing meet becomes a 1-day meet.

ALTER TABLE "meets" RENAME COLUMN "meet_date" TO "start_date";

ALTER TABLE "meets" ADD COLUMN "end_date" date;

UPDATE "meets" SET "end_date" = "start_date";

ALTER TABLE "meets" ALTER COLUMN "end_date" SET NOT NULL;

ALTER TABLE "meets"
  ADD CONSTRAINT "meets_end_date_after_start" CHECK ("end_date" >= "start_date");
