-- Enforce at most one default across named pools (household_id IS NULL).
-- Household home pools are not part of this constraint — they're never
-- the coach's default, so they can freely have is_default = false.
CREATE UNIQUE INDEX "lesson_locations_one_default_named" ON "lesson_locations" ("is_default")
  WHERE "is_default" = true AND "household_id" IS NULL;

-- Seed: Swallows Park is the coach's starting default pool.
UPDATE "lesson_locations"
  SET "is_default" = true
  WHERE "name" = 'Swallows Park' AND "household_id" IS NULL;
