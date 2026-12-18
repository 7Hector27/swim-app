-- Seed the USA Swimming motivational standards set (2024-28 quad), its 6
-- levels (B..AAAA, slowest→fastest display_order 1..6), and its 5 age groups
-- (10-under, 11-12, 13-14, 15-16, 17-18).
--
-- The validity window matches the quad: Sep 1 2024 (start of the 2024-25
-- season under USA Swimming's convention) through Aug 31 2028 (end of the
-- 2027-28 season). The next publication is expected around Sep 2028.

-- Idempotent: every insert here is guarded by ON CONFLICT DO NOTHING so the
-- migration can be re-run against a DB that already has the set without
-- failing (Drizzle's migration tracker normally runs each file once, but
-- some test flows re-apply migrations onto an existing database).

DO $$
DECLARE
  usa_set_id uuid;
BEGIN
  INSERT INTO "standard_sets" ("key", "name", "kind", "valid_from", "valid_to")
  VALUES ('usa-swimming', 'USA Swimming Motivational', 'levels', '2024-09-01', '2028-08-31')
  ON CONFLICT ("key", "valid_from") DO NOTHING
  RETURNING "id" INTO usa_set_id;

  IF usa_set_id IS NULL THEN
    SELECT "id" INTO usa_set_id
      FROM "standard_sets"
      WHERE "key" = 'usa-swimming' AND "valid_from" = '2024-09-01';
  END IF;

  INSERT INTO "standard_set_levels" ("standard_set_id", "name", "display_order") VALUES
    (usa_set_id, 'B',    1),
    (usa_set_id, 'BB',   2),
    (usa_set_id, 'A',    3),
    (usa_set_id, 'AA',   4),
    (usa_set_id, 'AAA',  5),
    (usa_set_id, 'AAAA', 6)
  ON CONFLICT ("standard_set_id", "name") DO NOTHING;

  INSERT INTO "standard_set_age_groups"
    ("standard_set_id", "key", "label", "min_age", "max_age", "display_order")
  VALUES
    (usa_set_id, '10-under', '10 & under', NULL, 10, 1),
    (usa_set_id, '11-12',    '11-12',      11,   12, 2),
    (usa_set_id, '13-14',    '13-14',      13,   14, 3),
    (usa_set_id, '15-16',    '15-16',      15,   16, 4),
    (usa_set_id, '17-18',    '17-18',      17,   18, 5)
  ON CONFLICT ("standard_set_id", "key") DO NOTHING;
END $$;
