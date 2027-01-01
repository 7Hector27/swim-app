-- Read-only audit: find lessons booked through Multiple or Recurring that were
-- charged at the group price although the family was on the 1-kid rate
-- (households.always_charge_one_kid_rate, ADR 043 section 3). Single lessons
-- always charged the right price, so only lessons with a batch_id are checked.
--
-- One row per lesson whose charge still stands. Lessons that were canceled and
-- refunded got the full amount back, so they are left out. Zero rows means
-- nobody was overcharged.
--
-- Whether the rate was on is read at the moment of the charge, from the audit
-- log. A family whose rate was never changed there uses its current setting.
--
-- Safe to run against prod (SELECT only, no writes). Paste into the
-- Supabase SQL editor for axiom-aquatics-dev / prod as-is.
--
-- To fix a row, credit overcharged_cents from the family's page with a coach
-- balance adjustment. This script changes nothing.
--
-- The result set contains household-level financial data (household_id,
-- lesson start times, charge amounts). Do not share the output outside the
-- SQL-editor session and do not paste it into Slack, tickets, emails, chat
-- transcripts, or screenshots. Close the editor tab when you are done.

WITH rate_changes AS (
  SELECT
    household_id,
    created_at,
    (payload ->> 'from')::boolean AS was_on,
    (payload ->> 'to')::boolean   AS is_on
  FROM household_audit_log
  WHERE action = 'household_billing_changed'
    AND payload ->> 'field' = 'alwaysChargeOneKidRate'
),
batch_charges AS (
  SELECT
    charge.household_id,
    lesson.id               AS lesson_id,
    lesson.starts_at,
    lesson.status,
    lesson.duration_minutes,
    charge.created_at       AS charged_at,
    -charge.amount_cents    AS charged_cents,
    -- The 1-kid rate is $120 an hour, which is 200 cents a minute.
    lesson.duration_minutes * 200 AS one_kid_cents,
    COALESCE(
      (
        SELECT is_on FROM rate_changes
        WHERE rate_changes.household_id = charge.household_id
          AND rate_changes.created_at <= charge.created_at
        ORDER BY rate_changes.created_at DESC
        LIMIT 1
      ),
      (
        SELECT was_on FROM rate_changes
        WHERE rate_changes.household_id = charge.household_id
          AND rate_changes.created_at > charge.created_at
        ORDER BY rate_changes.created_at
        LIMIT 1
      ),
      household.always_charge_one_kid_rate
    ) AS was_on_one_kid_rate
  FROM household_balance_ledger AS charge
  JOIN lessons AS lesson ON lesson.id = charge.lesson_id
  JOIN households AS household ON household.id = charge.household_id
  LEFT JOIN household_balance_ledger AS refund
    ON refund.refund_of_ledger_id = charge.id
   AND refund.entry_type = 'refund_to_balance'
  WHERE charge.entry_type = 'lesson_charge'
    AND lesson.batch_id IS NOT NULL
    AND refund.id IS NULL
)
SELECT
  household_id,
  lesson_id,
  starts_at,
  status,
  duration_minutes,
  charged_at,
  charged_cents,
  one_kid_cents,
  charged_cents - one_kid_cents AS overcharged_cents,
  SUM(charged_cents - one_kid_cents) OVER (PARTITION BY household_id)
    AS family_overcharged_cents
FROM batch_charges
WHERE was_on_one_kid_rate
  AND charged_cents > one_kid_cents
ORDER BY household_id, starts_at;
