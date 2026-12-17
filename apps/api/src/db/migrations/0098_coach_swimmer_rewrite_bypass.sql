-- Custom migration: ADR 038 Phase 1.
--
-- Relaxes the skill_ratings and evaluation_sessions append-only triggers so
-- the coach-created-swimmer merge and hard-delete paths can rewrite
-- swimmer_id. The relaxation is double-gated:
--
--   1. Session variable gate. current_setting('swim_app.allow_coach_swimmer_rewrite', true)
--      must equal 'on'. The merge and hard-delete handlers run
--      SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on' as the first
--      statement in their transaction, so the bypass is scoped to that
--      transaction and resets at commit/rollback.
--
--   2. Database-level rule. Even with the setting on, the trigger only
--      permits a swimmer_id transition when OLD.swimmer_id references a
--      coach-created (unlinked) swimmer (swimmers.household_id IS NULL).
--      This matches the design decision that the DB enforces the
--      "only unlinked" rule rather than trusting the route handler.
--
-- Every other locked column stays locked. No other trigger behavior changes.

CREATE OR REPLACE FUNCTION skill_ratings_enforce_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  bypass_setting text := current_setting('swim_app.allow_coach_swimmer_rewrite', true);
  bypass_enabled boolean := bypass_setting IS NOT NULL AND bypass_setting = 'on';
  swimmer_id_changed boolean := NEW.swimmer_id IS DISTINCT FROM OLD.swimmer_id;
  source_household_id uuid;
BEGIN
  -- Fast-path: if swimmer_id isn't being touched, fall through to the
  -- original append-only check.
  IF swimmer_id_changed THEN
    IF NOT bypass_enabled THEN
      RAISE EXCEPTION 'skill_ratings.swimmer_id is append-only; only void fields, supersede fields, and updated_at may change';
    END IF;

    -- Bypass enabled. Look up the source swimmer. The OLD row must
    -- reference a coach-created (unlinked) swimmer or the rewrite is
    -- rejected regardless of the session variable.
    SELECT household_id INTO source_household_id
    FROM swimmers WHERE id = OLD.swimmer_id;

    IF source_household_id IS NOT NULL THEN
      RAISE EXCEPTION 'skill_ratings.swimmer_id rewrite is only permitted when the source swimmer is unlinked (household_id IS NULL)';
    END IF;
  END IF;

  IF
    NEW.session_id          IS DISTINCT FROM OLD.session_id          OR
    NEW.skill_id            IS DISTINCT FROM OLD.skill_id            OR
    NEW.coach_id            IS DISTINCT FROM OLD.coach_id            OR
    NEW.grade               IS DISTINCT FROM OLD.grade               OR
    NEW.not_legal           IS DISTINCT FROM OLD.not_legal           OR
    NEW.no_concept          IS DISTINCT FROM OLD.no_concept          OR
    NEW.side                IS DISTINCT FROM OLD.side                OR
    NEW.capacity_value      IS DISTINCT FROM OLD.capacity_value      OR
    NEW.capacity_unit       IS DISTINCT FROM OLD.capacity_unit       OR
    NEW.measurement_value   IS DISTINCT FROM OLD.measurement_value   OR
    NEW.measurement_unit    IS DISTINCT FROM OLD.measurement_unit    OR
    NEW.golf_score_category IS DISTINCT FROM OLD.golf_score_category OR
    NEW.time_seconds        IS DISTINCT FROM OLD.time_seconds        OR
    NEW.stroke_count_value  IS DISTINCT FROM OLD.stroke_count_value  OR
    NEW.note                IS DISTINCT FROM OLD.note                OR
    NEW.rated_at            IS DISTINCT FROM OLD.rated_at            OR
    NEW.created_at          IS DISTINCT FROM OLD.created_at          OR
    NEW.supersedes_rating_id IS DISTINCT FROM OLD.supersedes_rating_id
  THEN
    RAISE EXCEPTION 'skill_ratings rows are append-only; only void fields, supersede fields, and updated_at may change';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION evaluation_sessions_enforce_immutable_columns()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  bypass_setting text := current_setting('swim_app.allow_coach_swimmer_rewrite', true);
  bypass_enabled boolean := bypass_setting IS NOT NULL AND bypass_setting = 'on';
  swimmer_id_changed boolean := NEW.swimmer_id IS DISTINCT FROM OLD.swimmer_id;
  source_household_id uuid;
BEGIN
  IF swimmer_id_changed THEN
    IF NOT bypass_enabled THEN
      RAISE EXCEPTION 'evaluation_sessions identity columns (id, swimmer_id, coach_id, category_id, screen_slug, created_at) are immutable';
    END IF;

    SELECT household_id INTO source_household_id
    FROM swimmers WHERE id = OLD.swimmer_id;

    IF source_household_id IS NOT NULL THEN
      RAISE EXCEPTION 'evaluation_sessions.swimmer_id rewrite is only permitted when the source swimmer is unlinked (household_id IS NULL)';
    END IF;
  END IF;

  IF
    NEW.id            IS DISTINCT FROM OLD.id            OR
    NEW.coach_id      IS DISTINCT FROM OLD.coach_id      OR
    NEW.category_id   IS DISTINCT FROM OLD.category_id   OR
    NEW.screen_slug   IS DISTINCT FROM OLD.screen_slug   OR
    NEW.created_at    IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'evaluation_sessions identity columns (id, swimmer_id, coach_id, category_id, screen_slug, created_at) are immutable';
  END IF;
  RETURN NEW;
END;
$$;
