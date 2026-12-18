-- Seed the Irvine Swim League (ISL) Champs qualifying standards set, its
-- single level ("ISL Champs"), and its 6 age groups (5-6, 7-8, 9-10, 11-12,
-- 13-14, 15-18).
--
-- Kind is 'qualifying': one level per (age_group, event, course, sex); the
-- cut logic returns qualified yes/no + gap. Age is on the meet's first day,
-- same as USA Swimming. Validity 2026-01-01 to 2027-08-31 covers the current
-- publication; a replacement row lands via a new migration when ISL
-- publishes the next set of standards.

DO $$
DECLARE
  isl_set_id uuid;
BEGIN
  INSERT INTO "standard_sets" ("key", "name", "kind", "valid_from", "valid_to")
  VALUES ('isl', 'Irvine Swim League Champs', 'qualifying', '2026-01-01', '2027-08-31')
  RETURNING "id" INTO isl_set_id;

  INSERT INTO "standard_set_levels" ("standard_set_id", "name", "display_order") VALUES
    (isl_set_id, 'ISL Champs', 1);

  INSERT INTO "standard_set_age_groups"
    ("standard_set_id", "key", "label", "min_age", "max_age", "display_order")
  VALUES
    (isl_set_id, '5-6',   '5-6',    NULL, 6,    1),
    (isl_set_id, '7-8',   '7-8',    7,    8,    2),
    (isl_set_id, '9-10',  '9-10',   9,    10,   3),
    (isl_set_id, '11-12', '11-12',  11,   12,   4),
    (isl_set_id, '13-14', '13-14',  13,   14,   5),
    (isl_set_id, '15-18', '15-18',  15,   18,   6);
END $$;
