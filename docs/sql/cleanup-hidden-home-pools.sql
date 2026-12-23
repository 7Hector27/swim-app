-- One-off cleanup for home pools that were soft-deleted via the old
-- "hide" path (is_active = false) before docs/plans/pool-delete.md
-- landed. Applies the same rules the new delete handlers use:
--   - Hard DELETE the lesson_locations row when no lessons reference
--     it. pool_drive_times rows cascade via their CASCADE FKs.
--   - Otherwise UPDATE to a scrubbed stub (address + city + state +
--     zip emptied, reason fields nulled, deleted_at set) and drop any
--     pool_drive_times rows that still reference it.
-- Idempotent on re-runs:
--   - Hard DELETE picks only rows that are hidden, not already stubs
--     (deleted_at IS NULL), and have no referencing lessons. A second
--     run finds no such rows.
--   - The stub UPDATE skips rows that already carry deleted_at.
-- Not a migration. Run manually when you're ready:
--   PGPASSWORD=postgres psql -h localhost -p 54322 -U postgres \
--     -d postgres -f docs/sql/cleanup-hidden-home-pools.sql
-- Run against the test stack by swapping the port to 54422 in the
-- command above.
--
-- Safety: deliberately leaves rows with upcoming lessons untouched by
-- requiring 'pending' / 'approved' AND starts_at >= now() to be
-- absent. That matches the 409 guard in the live handlers, so this
-- script never contradicts the live behavior.

BEGIN;

-- Rows safe to hard-delete: hidden home pools with zero referencing
-- lessons at all. pool_drive_times cascades.
DELETE FROM lesson_locations l
WHERE l.household_id IS NOT NULL
  AND l.is_active = false
  AND l.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM lessons les WHERE les.location_id = l.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM lessons les
    WHERE les.location_id = l.id
      AND les.status IN ('pending', 'approved')
      AND les.starts_at >= now()
  );

-- Rows that need the stub path: hidden home pools with past-only
-- lessons. Clear address block, null the reason fields, keep the
-- name, set deleted_at. pool_drive_times cleaned in the next
-- statement.
UPDATE lesson_locations
SET
  address = '',
  city = '',
  state = '',
  zip = '',
  approval_reason = NULL,
  drive_time_failed_at = NULL,
  drive_time_failed_reason = NULL,
  is_default_home_pool = false,
  deleted_at = now()
WHERE household_id IS NOT NULL
  AND is_active = false
  AND deleted_at IS NULL
  AND EXISTS (
    SELECT 1 FROM lessons les WHERE les.location_id = lesson_locations.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM lessons les
    WHERE les.location_id = lesson_locations.id
      AND les.status IN ('pending', 'approved')
      AND les.starts_at >= now()
  );

-- Drop any pool_drive_times rows referencing a stub (either just-set
-- deleted_at or pre-existing). Matches the explicit delete the stub
-- path runs in parentHomePools / coachHomePools.
DELETE FROM pool_drive_times
WHERE from_location_id IN (
  SELECT id FROM lesson_locations
  WHERE household_id IS NOT NULL AND deleted_at IS NOT NULL
)
OR to_location_id IN (
  SELECT id FROM lesson_locations
  WHERE household_id IS NOT NULL AND deleted_at IS NOT NULL
);

COMMIT;

-- Diagnostics: run these after COMMIT to confirm the result.
-- SELECT count(*) AS still_hidden_live_rows
-- FROM lesson_locations
-- WHERE household_id IS NOT NULL
--   AND is_active = false
--   AND deleted_at IS NULL;
--
-- SELECT count(*) AS stubs_with_drive_times
-- FROM pool_drive_times pdt
-- JOIN lesson_locations l
--   ON (l.id = pdt.from_location_id OR l.id = pdt.to_location_id)
-- WHERE l.deleted_at IS NOT NULL;
