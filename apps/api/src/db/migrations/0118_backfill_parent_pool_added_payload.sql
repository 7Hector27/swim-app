-- Backfill parent_pool_added coach_notifications rows that landed before
-- the writer started including `kind` and `listTitle` in the payload
-- (docs/plans/pool-requests.md follow-up 1). Without these fields the
-- bell list's renderPushBody switch falls through; the GET is defended
-- by a per-row try/catch so it no longer 500s, but the row renders as
-- the scrubbed "No longer available" fallback. This migration gives
-- those rows their real title + body back.
--
-- Idempotent. The WHERE clause filters out rows that already carry both
-- fields with the expected kind, so re-running is a no-op.

UPDATE coach_notifications
SET payload = payload
  || jsonb_build_object('kind', 'parent_pool_added')
  || jsonb_build_object(
    'listTitle',
    CASE
      WHEN payload ->> 'status' = 'auto_approved' THEN 'Home pool approved'
      ELSE 'Home pool needs approval'
    END
  )
WHERE category = 'parent_pool_added'
  AND (
    payload ->> 'kind' IS DISTINCT FROM 'parent_pool_added'
    OR NOT (payload ? 'listTitle')
  );
