-- Multi-set standards schema and meet_entries table
-- See docs/plans/time-standards.md "Schema changes §1" and §3.

-- ── 1. New enum for set kinds ─────────────────────────────────────────────────

CREATE TYPE "public"."standard_set_kind" AS ENUM ('levels', 'qualifying');

-- ── 2. standard_sets ──────────────────────────────────────────────────────────

CREATE TABLE "standard_sets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "key" text NOT NULL,
  "name" text NOT NULL,
  "kind" "standard_set_kind" NOT NULL,
  "valid_from" date NOT NULL,
  "valid_to" date NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "standard_sets_valid_range" CHECK ("valid_to" >= "valid_from")
);

ALTER TABLE "standard_sets" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "standard_sets"
  ADD CONSTRAINT "standard_sets_created_by_profiles_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;

CREATE UNIQUE INDEX "standard_sets_key_valid_from_uniq"
  ON "standard_sets" USING btree ("key", "valid_from");

-- ── 3. standard_set_levels ────────────────────────────────────────────────────

CREATE TABLE "standard_set_levels" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "standard_set_id" uuid NOT NULL,
  "name" text NOT NULL,
  "display_order" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "standard_set_levels" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "standard_set_levels"
  ADD CONSTRAINT "standard_set_levels_standard_set_id_standard_sets_id_fk"
  FOREIGN KEY ("standard_set_id") REFERENCES "public"."standard_sets"("id") ON DELETE cascade ON UPDATE no action;

CREATE UNIQUE INDEX "standard_set_levels_name_uniq"
  ON "standard_set_levels" USING btree ("standard_set_id", "name");

CREATE UNIQUE INDEX "standard_set_levels_order_uniq"
  ON "standard_set_levels" USING btree ("standard_set_id", "display_order");

-- ── 4. standard_set_age_groups ────────────────────────────────────────────────

CREATE TABLE "standard_set_age_groups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "standard_set_id" uuid NOT NULL,
  "key" text NOT NULL,
  "label" text NOT NULL,
  "min_age" integer,
  "max_age" integer,
  "display_order" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "standard_set_age_groups" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "standard_set_age_groups"
  ADD CONSTRAINT "standard_set_age_groups_standard_set_id_standard_sets_id_fk"
  FOREIGN KEY ("standard_set_id") REFERENCES "public"."standard_sets"("id") ON DELETE cascade ON UPDATE no action;

CREATE UNIQUE INDEX "standard_set_age_groups_key_uniq"
  ON "standard_set_age_groups" USING btree ("standard_set_id", "key");

-- ── 5. standard_cuts ──────────────────────────────────────────────────────────

CREATE TABLE "standard_cuts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "standard_set_id" uuid NOT NULL,
  "standard_level_id" uuid NOT NULL,
  "age_group_id" uuid NOT NULL,
  "event_distance" integer NOT NULL,
  "event_stroke" "swim_stroke" NOT NULL,
  "course" "course" NOT NULL,
  "sex" "sex" NOT NULL,
  "cut_time_hundredths" integer NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "standard_cuts_time_positive" CHECK ("cut_time_hundredths" > 0)
);

ALTER TABLE "standard_cuts" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "standard_cuts"
  ADD CONSTRAINT "standard_cuts_standard_set_id_standard_sets_id_fk"
  FOREIGN KEY ("standard_set_id") REFERENCES "public"."standard_sets"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "standard_cuts"
  ADD CONSTRAINT "standard_cuts_standard_level_id_standard_set_levels_id_fk"
  FOREIGN KEY ("standard_level_id") REFERENCES "public"."standard_set_levels"("id") ON DELETE restrict ON UPDATE no action;

ALTER TABLE "standard_cuts"
  ADD CONSTRAINT "standard_cuts_age_group_id_standard_set_age_groups_id_fk"
  FOREIGN KEY ("age_group_id") REFERENCES "public"."standard_set_age_groups"("id") ON DELETE restrict ON UPDATE no action;

ALTER TABLE "standard_cuts"
  ADD CONSTRAINT "standard_cuts_created_by_profiles_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;

CREATE UNIQUE INDEX "standard_cuts_uniq"
  ON "standard_cuts" USING btree (
    "standard_set_id", "standard_level_id", "age_group_id",
    "event_distance", "event_stroke", "course", "sex"
  );

-- ── 6. standard_cuts_audit ────────────────────────────────────────────────────

CREATE TABLE "standard_cuts_audit" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "standard_cut_id" uuid NOT NULL,
  "previous_cut_hundredths" integer NOT NULL,
  "new_cut_hundredths" integer NOT NULL,
  "changed_by" uuid,
  "changed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reason" text
);

ALTER TABLE "standard_cuts_audit" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "standard_cuts_audit"
  ADD CONSTRAINT "standard_cuts_audit_standard_cut_id_standard_cuts_id_fk"
  FOREIGN KEY ("standard_cut_id") REFERENCES "public"."standard_cuts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "standard_cuts_audit"
  ADD CONSTRAINT "standard_cuts_audit_changed_by_profiles_id_fk"
  FOREIGN KEY ("changed_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;

-- ── 7. meet_entries ───────────────────────────────────────────────────────────

CREATE TABLE "meet_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "meet_id" uuid NOT NULL,
  "swimmer_id" uuid NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "meet_entries" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "meet_entries"
  ADD CONSTRAINT "meet_entries_meet_id_meets_id_fk"
  FOREIGN KEY ("meet_id") REFERENCES "public"."meets"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "meet_entries"
  ADD CONSTRAINT "meet_entries_swimmer_id_swimmers_id_fk"
  FOREIGN KEY ("swimmer_id") REFERENCES "public"."swimmers"("id") ON DELETE restrict ON UPDATE no action;

ALTER TABLE "meet_entries"
  ADD CONSTRAINT "meet_entries_created_by_profiles_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;

CREATE UNIQUE INDEX "meet_entries_meet_swimmer_uniq"
  ON "meet_entries" USING btree ("meet_id", "swimmer_id");

CREATE INDEX "meet_entries_meet_idx" ON "meet_entries" USING btree ("meet_id");
