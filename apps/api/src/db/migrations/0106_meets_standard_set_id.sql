-- Point every meet at a standard set so chip rendering has something to key
-- off. Added nullable during the backfill, then set NOT NULL once every
-- existing row is filled. Default target is the current USA Swimming set —
-- the one whose validity window contains today — matching the plan's
-- backfill rule (every pre-Phase-3 meet is treated as a USA meet).

ALTER TABLE "meets" ADD COLUMN "standard_set_id" uuid;

UPDATE "meets"
SET "standard_set_id" = (
  SELECT "id"
  FROM "standard_sets"
  WHERE "key" = 'usa-swimming'
    AND CURRENT_DATE BETWEEN "valid_from" AND "valid_to"
  ORDER BY "valid_from" DESC
  LIMIT 1
)
WHERE "standard_set_id" IS NULL;

ALTER TABLE "meets" ALTER COLUMN "standard_set_id" SET NOT NULL;

ALTER TABLE "meets"
  ADD CONSTRAINT "meets_standard_set_id_standard_sets_id_fk"
  FOREIGN KEY ("standard_set_id") REFERENCES "public"."standard_sets"("id")
  ON DELETE restrict ON UPDATE no action;

CREATE INDEX "meets_standard_set_idx" ON "meets" USING btree ("standard_set_id");
