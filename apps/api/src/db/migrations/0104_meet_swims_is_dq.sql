-- meet_swims: add is_dq flag + allow nullable time_hundredths for DQ swims.
-- Guarded by a CHECK so a non-DQ swim must still carry a time.

ALTER TABLE "meet_swims" ADD COLUMN "is_dq" boolean DEFAULT false NOT NULL;

ALTER TABLE "meet_swims" ALTER COLUMN "time_hundredths" DROP NOT NULL;

ALTER TABLE "meet_swims"
  ADD CONSTRAINT "meet_swims_dq_or_time_required"
  CHECK ("is_dq" = true OR "time_hundredths" IS NOT NULL);
