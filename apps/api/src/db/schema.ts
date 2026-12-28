import { sql } from "drizzle-orm";
import {
  AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Raw bytes for encrypted token material. Drizzle has no first-class bytea
// column, so we define it once here and reuse it. Column-level `.notNull()`
// / nullability controls the inferred type — don't pin `notNull: true` here
// or every bytea column is forced non-null regardless of its definition.
const bytea = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

// ── Skills catalog ────────────────────────────────────────────────────────────

export const skillTypeEnum = pgEnum("skill_type", [
  "rubric",
  "measured",
  "score",
  "composite",
  "rollup",
]);

export const strokeEnum = pgEnum("stroke", ["free", "back", "breast", "fly"]);

// Separate enum for swim event strokes — includes IM which is not a catalog skill stroke.
export const swimStrokeEnum = pgEnum("swim_stroke", ["free", "back", "breast", "fly", "im"]);

export const skillCategories = pgTable("skill_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
}).enableRLS();

export const skills = pgTable("skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  categoryId: uuid("category_id").notNull().references(() => skillCategories.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  type: skillTypeEnum("type").notNull(),
  unit: text("unit"),
  stroke: strokeEnum("stroke"),
  appliesTo: text("applies_to").array(),
  parentSkillId: uuid("parent_skill_id").references((): AnyPgColumn => skills.id, { onDelete: "restrict" }),
  sortOrder: integer("sort_order").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  faultTags: text("fault_tags").array(),
  ratedPerSide: boolean("rated_per_side").notNull().default(false),
  notLegalAllowed: boolean("not_legal_allowed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
}).enableRLS();

export const skillLevelDescriptors = pgTable(
  "skill_level_descriptors",
  {
    skillId: uuid("skill_id").notNull().references(() => skills.id, { onDelete: "cascade" }),
    level: integer("level").notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.skillId, table.level] }),
    check("skill_level_1_to_5", sql`${table.level} >= 1 AND ${table.level} <= 5`),
  ],
).enableRLS();

export const skillDependencies = pgTable(
  "skill_dependencies",
  {
    skillId: uuid("skill_id").notNull().references(() => skills.id, { onDelete: "cascade" }),
    dependsOnSkillId: uuid("depends_on_skill_id").notNull().references(() => skills.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.skillId, table.dependsOnSkillId] }),
    check("no_self_reference", sql`${table.skillId} <> ${table.dependsOnSkillId}`),
  ],
).enableRLS();

export const ratingScaleLevels = pgTable(
  "rating_scale_levels",
  {
    level: integer("level").primaryKey(),
    label: text("label").notNull(),
    meaning: text("meaning").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("rating_level_1_to_5", sql`${table.level} >= 1 AND ${table.level} <= 5`),
  ],
).enableRLS();

export const userRoleEnum = pgEnum("user_role", ["coach", "parent"]);
export const leagueEnum = pgEnum("league", ["club", "summer_league"]);
export const householdRoleEnum = pgEnum("household_role", ["owner", "manager", "viewer"]);

export const profiles = pgTable(
  "profiles",
  {
    // No default — this id mirrors auth.users.id and is set by the
    // on_auth_user_created trigger. The FK to auth.users was intentionally
    // dropped per ADR 034: account deletion hard-deletes the auth user via
    // the Admin API but keeps the scrubbed profile row for FK integrity
    // across household_audit_log, swimmers.public_consent_by, etc.
    id: uuid("id").primaryKey(),
    role: userRoleEnum("role").notNull().default("parent"),
    fullName: text("full_name"),
    phone: text("phone"),
    ageAttestedAt: timestamp("age_attested_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    // Mirrors of auth.users.email and auth.users.email_confirmed_at kept in
    // sync by the on_auth_user_created and on_auth_user_updated triggers so
    // the API runtime can resolve recipients without the service-role key.
    // See ADR 028. Treat as derived state — don't write from app code.
    email: text("email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
).enableRLS();

// ── Account security events ─────────────────────────────────────────────────
//
// One row per password-change event — "reset" for the recovery-link flow
// on /auth/reset-password, "change" for the authed /account form.
// Written inside the same transaction as the lesson_email_outbox enqueue
// for the corresponding `password_changed` email so the audit record and
// the confirmation email either both commit or both roll back.
//
// Intentionally not reusing household_audit_log: that table requires a
// household_id, and a coach profile may have no household membership at
// all. This table is strictly user-scoped — only ids, method, timestamp.

export const passwordChangeMethodEnum = pgEnum("password_change_method", [
  "reset",
  "change",
]);

export const passwordChangeEvents = pgTable(
  "password_change_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Mirrors auth.users.id via the profile row. Cascade on delete so an
    // account-deletion scrub takes this row with it.
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    method: passwordChangeMethodEnum("method").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("password_change_events_profile_created_idx").on(
      table.profileId,
      table.createdAt.desc(),
    ),
  ],
).enableRLS();

// ── Households ────────────────────────────────────────────────────────────────

export const households = pgTable(
  "households",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    // Coach override for the household's normal lesson size. When null the
    // app derives it from the active swimmer count (capped at 3, or 4 when
    // allow_four_kid_lessons is true). Pricing and package validation use
    // the effective value, not the raw column. See packages/shared pricing.
    usualGroupSize: integer("usual_group_size"),
    // Charge every lesson at the 1-swimmer private rate regardless of how
    // many kids are in the slot. Collapses the effective group size to 1
    // for package rows shown, package checkout validation, and the balance
    // card hours grid.
    alwaysChargeOneKidRate: boolean("always_charge_one_kid_rate")
      .notNull()
      .default(false),
    // Opt-in to 4-kid lessons for this household. Without it, the default
    // usual group tops out at 3 even when the family has 4 active swimmers.
    allowFourKidLessons: boolean("allow_four_kid_lessons")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "usual_group_size_valid",
      sql`${table.usualGroupSize} IS NULL OR (${table.usualGroupSize} BETWEEN 1 AND 4)`,
    ),
  ],
).enableRLS();

// ── Swimmers ──────────────────────────────────────────────────────────────────

export const sexEnum = pgEnum("sex", ["female", "male"]);

export const swimmers = pgTable(
  "swimmers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    birthDate: date("birth_date").notNull(),
    sex: sexEnum("sex").notNull(),
    // No server default — the UI must collect an explicit answer from the parent.
    isPublic: boolean("is_public").notNull(),
    publicConsentAt: timestamp("public_consent_at", { withTimezone: true }),
    publicConsentBy: uuid("public_consent_by").references(() => profiles.id, {
      onDelete: "restrict",
    }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    recommendedBreathingPattern: text("recommended_breathing_pattern"),
    // Nullable so coach-created (unlinked) swimmers can exist before a parent
    // household does (ADR 038). A row must still have either a household or a
    // coach_created_by — see the household_or_creator_required check below.
    householdId: uuid("household_id").references(() => households.id, { onDelete: "restrict" }),
    // Populated when this swimmer was created by a coach without a household
    // (ADR 038). Stays set until / unless the swimmer is claimed into a
    // household, at which point the claim/link path nulls this out and sets
    // household_id. Kept as a FK (not a snapshot) so ON DELETE RESTRICT is
    // the gate for future coach account deletion (ADR 038 §5.1).
    coachCreatedBy: uuid("coach_created_by").references(() => profiles.id, {
      onDelete: "restrict",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    // When is_public is true, consent fields must be present AND the swimmer
    // must belong to a household. Coach-created (unlinked) swimmers can never
    // be public because consent lives on the household owner (ADR 038 §1.1).
    check(
      "public_consent_required",
      sql`NOT ${table.isPublic} OR (${table.publicConsentAt} IS NOT NULL AND ${table.publicConsentBy} IS NOT NULL AND ${table.householdId} IS NOT NULL)`,
    ),
    // Every swimmer must be either a household member or a coach-created
    // (unlinked) swimmer waiting to be claimed. Rejects a swimmer with no
    // owning context (ADR 038 §1.1).
    check(
      "household_or_creator_required",
      sql`${table.householdId} IS NOT NULL OR ${table.coachCreatedBy} IS NOT NULL`,
    ),
    check("recommended_breathing_pattern_valid", sql`${table.recommendedBreathingPattern} IS NULL OR ${table.recommendedBreathingPattern} IN ('every_1','every_2','every_3','every_4','every_5','other')`),
    // Cheap list for the "Unlinked" roster filter; small by construction so
    // we only index the live unlinked rows (excludes archived).
    index("swimmers_unlinked_idx")
      .on(table.coachCreatedBy)
      .where(sql`${table.householdId} IS NULL AND ${table.archivedAt} IS NULL`),
  ],
).enableRLS();


// ── Clubs ─────────────────────────────────────────────────────────────────────

export const clubs = pgTable("clubs", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdateFn(() => new Date()),
}).enableRLS();

// ── Swimmer clubs ─────────────────────────────────────────────────────────────

export const swimmerClubs = pgTable(
  "swimmer_clubs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id")
      .notNull()
      .references(() => swimmers.id, { onDelete: "cascade" }),
    clubId: uuid("club_id").references(() => clubs.id, {
      onDelete: "restrict",
    }),
    otherClubName: text("other_club_name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    // Exactly one of club_id or other_club_name must be set.
    check(
      "exactly_one_club",
      sql`(${table.clubId} IS NOT NULL AND ${table.otherClubName} IS NULL) OR (${table.clubId} IS NULL AND ${table.otherClubName} IS NOT NULL)`,
    ),
    // Prevent the same swimmer from being linked to the same known club twice.
    uniqueIndex("swimmer_clubs_swimmer_club_uniq")
      .on(table.swimmerId, table.clubId)
      .where(sql`${table.clubId} IS NOT NULL`),
  ],
).enableRLS();

// ── Household members and audit log ──────────────────────────────────────────

export const householdMembers = pgTable(
  "household_members",
  {
    householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    role: householdRoleEnum("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.householdId, table.profileId] }),
    uniqueIndex("household_members_profile_uniq").on(table.profileId),
    uniqueIndex("household_members_one_owner_uniq").on(table.householdId).where(sql`${table.role} = 'owner'`),
  ],
).enableRLS();

export const householdAuditLog = pgTable("household_audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
  action: text("action").notNull(),
  targetProfileId: uuid("target_profile_id").references(() => profiles.id, { onDelete: "restrict" }),
  targetSwimmerId: uuid("target_swimmer_id").references(() => swimmers.id, { onDelete: "restrict" }),
  newRole: householdRoleEnum("new_role"),
  // Opaque JSON payload for events whose detail doesn't fit the shared
  // target_*/new_role columns. Added for ADR 029 (lesson_booked_by_coach
  // records the server-computed override warnings alongside the lesson id).
  // Mirrors coach_audit_log.payload from migration 0048 — keep usage sparse.
  payload: jsonb("payload"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

// ── Household invites ─────────────────────────────────────────────────────────

export const householdInvites = pgTable(
  "household_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    // Default is set by the DB: now() + interval '72 hours'. Cannot reference
    // created_at here because column defaults cannot reference sibling columns.
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().default(sql`now() + interval '72 hours'`),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "invites_not_both_revoked_and_accepted",
      sql`NOT (${table.revokedAt} IS NOT NULL AND ${table.acceptedAt} IS NOT NULL)`,
    ),
  ],
).enableRLS();

// ── Swimmer claim links (ADR 038) ─────────────────────────────────────────────
// Single-use coach-generated tokens a parent opens to claim an unlinked
// swimmer into their household. Mirrors household_invites in semantics:
// 72-hour TTL, revocable, one-shot CAS accept. One live link per swimmer
// at a time (enforced by the partial unique index below).

export const swimmerClaimLinks = pgTable(
  "swimmer_claim_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    // Default set by the DB: now() + interval '72 hours'. Cannot reference
    // created_at from a column default.
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().default(sql`now() + interval '72 hours'`),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => profiles.id, { onDelete: "restrict" }),
    // Household the swimmer landed in on accept. Convenient for audit
    // queries without re-joining household_members.
    acceptedInto: uuid("accepted_into").references(() => households.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "swimmer_claim_links_not_both_revoked_and_accepted",
      sql`NOT (${table.revokedAt} IS NOT NULL AND ${table.acceptedAt} IS NOT NULL)`,
    ),
    // accepted_into is set iff accepted_at is set — keeps the audit view honest.
    check(
      "swimmer_claim_links_accepted_into_consistent",
      sql`(${table.acceptedAt} IS NULL) = (${table.acceptedInto} IS NULL)`,
    ),
    // accepted_by matches the same lifecycle — set together with
    // accepted_at or both null. Belt and braces: the handler always
    // writes them as a triple, but no code path is allowed to drift.
    check(
      "swimmer_claim_links_accepted_by_consistent",
      sql`(${table.acceptedAt} IS NULL) = (${table.acceptedBy} IS NULL)`,
    ),
    // One live (not revoked, not accepted) link per swimmer — generating a
    // new one must first revoke the old one in the same transaction.
    uniqueIndex("swimmer_claim_links_one_live_per_swimmer")
      .on(table.swimmerId)
      .where(sql`${table.revokedAt} IS NULL AND ${table.acceptedAt} IS NULL`),
  ],
).enableRLS();

// ── League registrations ───────────────────────────────────────────────────────

export const leagueRegistrations = pgTable(
  "league_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id")
      .notNull()
      .references(() => swimmers.id, { onDelete: "cascade" }),
    league: leagueEnum("league").notNull(),
    seasonStartYear: integer("season_start_year").notNull(),
    registeredOn: date("registered_on").notNull(),
    // Null means active. Set to soft-delete (withdraw) a registration while
    // preserving the original registered_on date.
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("league_registrations_swimmer_league_season_uniq").on(
      table.swimmerId,
      table.league,
      table.seasonStartYear,
    ),
  ],
).enableRLS();

// ── Lesson locations ──────────────────────────────────────────────────────────

// ADR 044 — parent-added home pools can be auto-approved (within the coach's
// max drive-time setting) or sit pending until Jason approves them on the
// family page. Coach-created rows are always 'approved' from the start.
export const poolApprovalStatusEnum = pgEnum("pool_approval_status", [
  "approved",
  "pending",
  "rejected",
]);

export const lessonLocations = pgTable(
  "lesson_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    address: text("address").notNull(),
    city: text("city").notNull(),
    state: text("state").notNull().default("CA"),
    zip: text("zip").notNull(),
    // null = named pool / shared across the roster
    // non-null = family's home pool (visible only to coach and that household)
    // The default-pool resolver only ever considers household_id IS NULL rows
    // for the shared fallback; a family's own default home pool (flag below)
    // is picked on its own household's booking flows (ADR 040). Home pools
    // are never an auto-move target.
    householdId: uuid("household_id").references(() => households.id, { onDelete: "cascade" }),
    isActive: boolean("is_active").notNull().default(true),
    // Named-pool priority order — the lower the number the higher the pool
    // sits in the booking picker and the resolver's "first open pool"
    // search. Replaces the old is_default flag (migration 0109). Home-pool
    // rows carry priority but it's unused because the resolver filters them
    // out. Ties resolve by created_at ascending.
    priority: integer("priority").notNull().default(999),
    // ADR 040: a family can mark one of its home pools as the default;
    // when set, the resolver picks it over the shared top-priority pool
    // on that family's booking flows. Only home pools may carry the flag
    // (CHECK below); at most one default active home pool per household
    // (partial unique index below).
    isDefaultHomePool: boolean("is_default_home_pool").notNull().default(false),
    // ADR 044. 'approved' for coach-created rows and parent-added rows whose
    // minimum drive time to any active shared pool is within the coach's
    // max_family_pool_drive_minutes setting. 'pending' for parent-added
    // rows beyond that limit (invisible to the booking resolver until the
    // coach approves them on the family page). 'rejected' rows stay visible
    // to the family (with approval_reason) so they understand what
    // happened; the booking resolver filters them out.
    approvalStatus: poolApprovalStatusEnum("approval_status").notNull().default("approved"),
    approvalReason: text("approval_reason"),
    // Set when the last Google Routes compute for this pool failed (no key,
    // non-2xx, timeout, no route). UI surfaces a retry chip. Reset when a
    // successful recompute lands.
    driveTimeFailedAt: timestamp("drive_time_failed_at", { withTimezone: true }),
    driveTimeFailedReason: text("drive_time_failed_reason"),
    // docs/plans/pool-delete.md: non-null when a home pool was deleted
    // (parent or coach-initiated) but retained as a scrubbed stub so
    // lessons.location_id joins still render the pool name. Address +
    // city + state + zip are cleared on stub rows. Live and coach-
    // hidden rows carry deleted_at IS NULL — a hidden-but-recoverable
    // row (is_active = false, deleted_at IS NULL) keeps its address
    // and can be unhidden; a stub cannot.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "lesson_locations_default_home_pool_requires_household",
      sql`NOT ${table.isDefaultHomePool} OR ${table.householdId} IS NOT NULL`,
    ),
    // Shared pools (household_id IS NULL) can never be pending or rejected —
    // only family-scoped home pools carry those states.
    check(
      "lesson_locations_approval_scope",
      sql`${table.approvalStatus} = 'approved' OR ${table.householdId} IS NOT NULL`,
    ),
    // approval_reason is only meaningful for non-approved rows.
    check(
      "lesson_locations_reason_only_when_not_approved",
      sql`${table.approvalReason} IS NULL OR ${table.approvalStatus} <> 'approved'`,
    ),
    uniqueIndex("lesson_locations_one_default_home_pool_per_household")
      .on(table.householdId)
      .where(sql`${table.isDefaultHomePool} AND ${table.isActive}`),
  ],
).enableRLS();

// ── Availability config (single row) ─────────────────────────────────────────

export const availabilityConfig = pgTable(
  "availability_config",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    maxDailyLessonMinutes: integer("max_daily_lesson_minutes").notNull().default(240),
    bookingMinAdvanceHours: integer("booking_min_advance_hours").notNull().default(16),
    bookingMaxAdvanceWeeks: integer("booking_max_advance_weeks").notNull().default(10),
    // Default teaching hours used for dates with no active season and no override.
    // ISO day numbers: 1=Mon … 7=Sun. Non-empty subset of {1..7} — validated at the API layer.
    defaultTeachesDays: integer("default_teaches_days").array().notNull().default([2, 3, 4, 5]),
    defaultStartTime: time("default_start_time").notNull().default("16:00"),
    defaultEndTime: time("default_end_time").notNull().default("20:00"),
    // ADR 044. Max drive time from a parent-added home pool to the nearest
    // active shared pool for the pool to auto-approve. Beyond this, the
    // parent's pool sits in 'pending' until the coach approves it on the
    // family page.
    maxFamilyPoolDriveMinutes: integer("max_family_pool_drive_minutes").notNull().default(30),
    // Added to google-sourced pool_drive_times rows at slot-engine read time.
    // Manual rows are used as entered. Changing this is immediate; no
    // recompute needed.
    driveTimeBufferMinutes: integer("drive_time_buffer_minutes").notNull().default(10),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "availability_config_default_start_before_end",
      sql`${table.defaultStartTime} < ${table.defaultEndTime}`,
    ),
    check(
      "availability_config_max_family_pool_drive_nonneg",
      sql`${table.maxFamilyPoolDriveMinutes} >= 0`,
    ),
    check(
      "availability_config_drive_time_buffer_nonneg",
      sql`${table.driveTimeBufferMinutes} >= 0`,
    ),
  ],
).enableRLS();

// ── Availability seasons ──────────────────────────────────────────────────────

export const availabilitySeasons = pgTable(
  "availability_seasons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    startDate: date("start_date").notNull().unique(),
    endDate: date("end_date").notNull(),
    // ISO day numbers: 1=Mon … 7=Sun. Non-empty subset of {1..7} — validated at the API layer.
    teachesDays: integer("teaches_days").array().notNull(),
    weekdayStartTime: time("weekday_start_time"),
    weekdayEndTime: time("weekday_end_time"),
    weekendStartTime: time("weekend_start_time"),
    weekendEndTime: time("weekend_end_time"),
    // When true, this season starts on that year's daylight saving start date.
    // "Copy to next year" uses the next year's DST date for it instead of a naive +1 year.
    startsAtDst: boolean("starts_at_dst").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "availability_seasons_end_after_start",
      sql`${table.endDate} >= ${table.startDate}`,
    ),
    check(
      "availability_seasons_weekday_before_end",
      sql`${table.weekdayStartTime} IS NULL OR ${table.weekdayEndTime} IS NULL OR ${table.weekdayStartTime} < ${table.weekdayEndTime}`,
    ),
    check(
      "availability_seasons_weekend_before_end",
      sql`${table.weekendStartTime} IS NULL OR ${table.weekendEndTime} IS NULL OR ${table.weekendStartTime} < ${table.weekendEndTime}`,
    ),
  ],
).enableRLS();

// ── Availability overrides ────────────────────────────────────────────────────

export const availabilityOverrideKindEnum = pgEnum("availability_override_kind", [
  "day_off",
  "custom_hours",
]);

export const availabilityOverrides = pgTable(
  "availability_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: availabilityOverrideKindEnum("kind").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    startTime: time("start_time"),
    endTime: time("end_time"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "availability_overrides_end_on_or_after_start",
      sql`${table.endDate} >= ${table.startDate}`,
    ),
    // day_off: both times must be null. custom_hours: both times must be set, same day, start < end.
    check(
      "availability_overrides_kind_shape",
      sql`(${table.kind} = 'day_off'
            AND ${table.startTime} IS NULL
            AND ${table.endTime} IS NULL)
          OR (${table.kind} = 'custom_hours'
            AND ${table.startTime} IS NOT NULL
            AND ${table.endTime} IS NOT NULL
            AND ${table.startDate} = ${table.endDate}
            AND ${table.startTime} < ${table.endTime})`,
    ),
    check(
      "availability_overrides_note_length",
      sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`,
    ),
  ],
).enableRLS();

// ── Blocked times ─────────────────────────────────────────────────────────────

export const blockedTimes = pgTable(
  "blocked_times",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    // Null means the block covers every pool (Jason is unavailable, period).
    // Non-null scopes the block to a single pool so other pools stay bookable
    // in the same time range. Added in ADR 033 for the pool-scoped bulk cancel
    // flow; existing rows default to NULL which preserves the pre-033 behavior.
    locationId: uuid("location_id").references(() => lessonLocations.id, { onDelete: "cascade" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("blocked_times_ends_after_starts", sql`${table.endsAt} > ${table.startsAt}`),
  ],
).enableRLS();

// ── Pool closures ─────────────────────────────────────────────────────────────

// Day-level closure of a named pool across a date range (e.g. "Egret Park
// closed Dec 21 to Dec 28 for maintenance"). Home pools are out of scope —
// the API layer rejects any insert that points at a household-scoped location.
// Existing lessons inside a closure stay booked; the coach reschedules them
// himself. See the closure-impact modal in the coach availability UI.
export const poolClosures = pgTable(
  "pool_closures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => lessonLocations.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("pool_closures_end_on_or_after_start", sql`${table.endDate} >= ${table.startDate}`),
    check("pool_closures_note_length", sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
    index("pool_closures_location_dates_idx").on(table.locationId, table.startDate, table.endDate),
  ],
).enableRLS();

// Recurring closure of a named pool keyed on month+day pairs so the rule
// survives year boundaries without the coach re-entering it. A row where
// (start_month, start_day) <= (end_month, end_day) covers a single-year
// window (e.g. Jun 1 to Sep 30). A row where the pair wraps (e.g.
// Nov 1 to Feb 28) covers Nov 1 through Dec 31 of one year AND Jan 1
// through Feb 28 of the next; the shared `yearlyClosureCoversDate`
// helper owns that semantic + the leap-year clamp. Same home-pool rule
// as one-off closures: the API rejects inserts that point at a
// household-scoped location.
export const poolClosuresYearly = pgTable(
  "pool_closures_yearly",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    locationId: uuid("location_id").notNull().references(() => lessonLocations.id, { onDelete: "cascade" }),
    startMonth: integer("start_month").notNull(),
    startDay: integer("start_day").notNull(),
    endMonth: integer("end_month").notNull(),
    endDay: integer("end_day").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("pool_closures_yearly_start_month_valid", sql`${table.startMonth} BETWEEN 1 AND 12`),
    check("pool_closures_yearly_start_day_valid", sql`${table.startDay} BETWEEN 1 AND 31`),
    check("pool_closures_yearly_end_month_valid", sql`${table.endMonth} BETWEEN 1 AND 12`),
    check("pool_closures_yearly_end_day_valid", sql`${table.endDay} BETWEEN 1 AND 31`),
    check("pool_closures_yearly_note_length", sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
    index("pool_closures_yearly_location_idx").on(table.locationId),
  ],
).enableRLS();

// ── Coach bulk cancellations (ADR 033) ────────────────────────────────────────

// One row per coach invocation of the bulk-cancel flow. Owns the per-household
// outbox rows and per-household audit rows written by the same transaction;
// nothing on `lessons` references this row because a cancelled lesson's end
// state already lives in its own columns. The row answers "why this cluster
// of cancellations" without borrowing a lesson id or a booking batch id.
export const bulkCancellations = pgTable(
  "bulk_cancellations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    coachProfileId: uuid("coach_profile_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    // LA calendar dates. end_date >= start_date (checked below).
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    // Null means the operation targeted every pool.
    locationId: uuid("location_id").references(() => lessonLocations.id, { onDelete: "set null" }),
    // Optional LA wall-clock time window applied to each LA calendar date in
    // the range. Both set together or both null (CHECK below). Null means the
    // operation covered the whole day. Added for the ADR 033 time-window
    // extension; pre-extension rows carry NULL.
    startTime: time("start_time"),
    endTime: time("end_time"),
    // Optional coach message included in each family's email and used as the
    // decline_reason for pending lessons declined by the operation. Capped at
    // 500 chars to match DECLINE_REASON_MAX_LENGTH; the API also validates.
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("bulk_cancellations_end_on_or_after_start", sql`${table.endDate} >= ${table.startDate}`),
    check("bulk_cancellations_message_length", sql`${table.message} IS NULL OR char_length(${table.message}) <= 500`),
    check(
      "bulk_cancellations_time_window_pair",
      sql`(${table.startTime} IS NULL) = (${table.endTime} IS NULL)`,
    ),
    check(
      "bulk_cancellations_end_after_start_time",
      sql`${table.startTime} IS NULL OR ${table.endTime} > ${table.startTime}`,
    ),
    index("bulk_cancellations_coach_created_idx").on(table.coachProfileId, table.createdAt.desc()),
  ],
).enableRLS();

// ── Lessons ───────────────────────────────────────────────────────────────────

export const lessonStatusEnum = pgEnum("lesson_status", [
  "pending",
  "approved",
  "declined",
  "expired",
  "canceled",
  "no_show",
  "completed",
]);

export const lessonTypeEnum = pgEnum("lesson_type", ["private", "family"]);

export const lessons = pgTable("lessons", {
  id: uuid("id").primaryKey().defaultRandom(),
  // ADR 034: household_id, location_id, and the actor columns are nullable
  // for anonymized past-lesson rows that survive their household's deletion.
  // Every live-lesson code path filters `anonymized_at IS NULL` (or the FK
  // is populated because the row was loaded before any anonymization ran),
  // so for those paths the nulls can never appear at runtime — enforce that
  // invariant at query boundaries with `requireLiveLessonFields`.
  householdId: uuid("household_id").references(() => households.id, { onDelete: "set null" }),
  locationId: uuid("location_id").references(() => lessonLocations.id, { onDelete: "set null" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  type: lessonTypeEnum("type").notNull(),
  status: lessonStatusEnum("status").notNull().default("pending"),
  requestedBy: uuid("requested_by").references(() => profiles.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: uuid("approved_by").references(() => profiles.id),
  declinedAt: timestamp("declined_at", { withTimezone: true }),
  declinedBy: uuid("declined_by").references(() => profiles.id),
  declineReason: text("decline_reason"),
  canceledAt: timestamp("canceled_at", { withTimezone: true }),
  canceledBy: uuid("canceled_by").references(() => profiles.id),
  noShowAt: timestamp("no_show_at", { withTimezone: true }),
  noShowBy: uuid("no_show_by").references(() => profiles.id),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  googleCalendarEventId: text("google_calendar_event_id"),
  calendarSyncStatus: text("calendar_sync_status").notNull().default("not_synced"),
  calendarSyncError: text("calendar_sync_error"),
  calendarSyncAttempts: integer("calendar_sync_attempts").notNull().default(0),
  // The next .ics SEQUENCE value to issue for this lesson, per RFC 5545.
  // Outbox writes snapshot the current value into lesson_email_outbox.ics_sequence
  // and then increment this counter by 1 in the same transaction. First
  // REQUEST ships SEQUENCE:0. See ADR 028.
  calendarSequence: integer("calendar_sequence").notNull().default(0),
  // Set to now() the first time an outbox row with ics_method='REQUEST' is
  // written. Lets the cancel/decline/expire paths decide whether to emit a
  // METHOD:CANCEL (prior invite went out) or no .ics (never confirmed).
  calendarInviteSentAt: timestamp("calendar_invite_sent_at", { withTimezone: true }),
  movedAt: timestamp("moved_at", { withTimezone: true }),
  previousStartsAt: timestamp("previous_starts_at", { withTimezone: true }),
  // When this lesson is one of several submitted together through
  // POST /lessons/batch, this points to the batch row. Null for every
  // other lesson (single-lesson parent bookings, coach bookings).
  // Immutable after insert in v1. See ADR 030.
  batchId: uuid("batch_id").references((): AnyPgColumn => bookingBatches.id, { onDelete: "restrict" }),
  // ADR 034 reserves these three columns for anonymized past-lesson rows
  // that survive their household's deletion. Phase 1 adds the columns only;
  // the migration that drops NOT NULL on household_id / location_id / the
  // actor columns and starts writing anonymized rows lands in Phase 2
  // alongside the deletion engine, so the ~30 call sites that currently
  // treat the identity columns as non-null are audited in the same PR
  // that needs the capability.
  anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
  locationSnapshot: text("location_snapshot"),
  swimmerCount: integer("swimmer_count"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
}, (table) => [
  check(
    "lessons_duration_valid",
    sql`${table.durationMinutes} IN (30, 45, 60)`,
  ),
  check(
    "lessons_calendar_sync_status_valid",
    sql`${table.calendarSyncStatus} IN ('not_synced', 'synced', 'sync_failed')`,
  ),
]).enableRLS();

export const lessonSwimmers = pgTable(
  "lesson_swimmers",
  {
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    // Set when the coach has explicitly chosen not to evaluate this
    // swimmer for this lesson (dashboard "Skip" action). Nullable,
    // undo clears it. Independent of the lesson's own status — a lesson
    // can be completed with one swimmer evaluated and the other
    // skipped. See ADR 022's lesson-link note.
    evalSkippedAt: timestamp("eval_skipped_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.lessonId, table.swimmerId] }),
  ],
).enableRLS();

// ── Pool drive times (ADR 044) ────────────────────────────────────────────────

// One row per directional pool pair. 'google' rows store the Compute Route
// Matrix duration in minutes verbatim — the slot engine adds the coach's
// drive_time_buffer_minutes at read time. 'manual' rows are coach-set values
// used exactly as entered (no buffer added). Missing pair → the slot engine
// falls back to DEFAULT_TRAVEL_BUFFER_MINUTES (30) and the API reports source
// as 'default' at read time. Replaces travel_buffer_overrides.
export const driveTimeSourceEnum = pgEnum("drive_time_source", [
  "google",
  "manual",
]);

export const poolDriveTimes = pgTable(
  "pool_drive_times",
  {
    fromLocationId: uuid("from_location_id").notNull().references(() => lessonLocations.id, { onDelete: "cascade" }),
    toLocationId: uuid("to_location_id").notNull().references(() => lessonLocations.id, { onDelete: "cascade" }),
    minutes: integer("minutes").notNull(),
    source: driveTimeSourceEnum("source").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.fromLocationId, table.toLocationId] }),
    check("pool_drive_times_no_self_loop", sql`${table.fromLocationId} <> ${table.toLocationId}`),
    check("pool_drive_times_minutes_nonneg", sql`${table.minutes} >= 0`),
  ],
).enableRLS();

// ── Evaluations ───────────────────────────────────────────────────────────────

export const evaluationContextEnum = pgEnum("evaluation_context", [
  "drill",
  "practice",
  "race",
]);

export const ratingSideEnum = pgEnum("rating_side", ["left", "right"]);

export const capacityUnitEnum = pgEnum("capacity_unit", ["yards", "reps"]);

export const measurementUnitEnum = pgEnum("measurement_unit", [
  "stroke_cycles_per_minute",
  "stroke_count",
  "seconds",
  "feet",
  "kicks_per_minute",
]);

// One session = one coach observing one swimmer in one sitting.
// coaching_priority is what Jason typed — the dependency-map suggestion
// is shown as a hint in the UI but the stored value is always freeform text.
export const evaluationSessions = pgTable(
  "evaluation_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    coachId: uuid("coach_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id").references(() => skillCategories.id, { onDelete: "restrict" }),
    screenSlug: text("screen_slug").notNull(),
    breathingPattern: text("breathing_pattern"),
    sessionDate: date("session_date").notNull(),
    context: evaluationContextEnum("context").notNull(),
    // Optional link to the lesson this evaluation was captured during.
    // Null for evaluations done at practice or a meet. ADR 022 note:
    // the link is nullable (an eval never requires a lesson) and, like
    // every other identity column on this table, immutable once set —
    // the API never rewrites it. ON DELETE SET NULL so a hard-deleted
    // lesson (coach-created swimmer merge path, ADR 038) leaves the
    // evaluation history intact.
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    // Nullable: a coach can skip the priority when there is nothing new to say.
    // The parent UI falls back to the most recent non-null priority from any
    // session with at least one non-voided rating.
    coachingPriority: text("coaching_priority"),
    // Set to now() by the PATCH endpoint whenever any editable session field
    // actually changes, OR whenever a rating correction is written against
    // this session. Drives the "Edited" badge in the coach UI. ADR 032.
    editedAt: timestamp("edited_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    // When set, the priority can't be an empty string. Null is the "no priority"
    // state; empty string was never meant to be meaningful.
    check("coaching_priority_not_blank", sql`${table.coachingPriority} IS NULL OR ${table.coachingPriority} <> ''`),
    check("screen_slug_valid", sql`${table.screenSlug} IN ('fundamentals','water-confidence','freestyle','backstroke','breaststroke','butterfly','starts','im-turns','racing')`),
    check("breathing_pattern_valid", sql`${table.breathingPattern} IS NULL OR ${table.breathingPattern} IN ('every_1','every_2','every_3','every_4','every_5','other')`),
    // Supports the GET /coach/evaluations-to-finish "NOT EXISTS" lookup
    // and the lesson-level "has this lesson been evaluated" query. Partial
    // index on non-null rows keeps it small.
    index("evaluation_sessions_lesson_id_idx").on(table.lessonId).where(sql`${table.lessonId} IS NOT NULL`),
  ],
).enableRLS();

// Ratings are append-only: after insert the only columns that change are the
// three void fields (voided_at, void_reason, void_by) OR the three supersede
// fields (superseded_at, superseded_by, superseded_by_rating_id). All other
// mutations are forbidden by the skill_ratings_append_only trigger
// (migration 0020, relaxed in 0062). Corrections live as new rows that point
// back to the predecessor via supersedes_rating_id; see ADR 032.
export const skillRatings = pgTable(
  "skill_ratings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull().references(() => evaluationSessions.id, { onDelete: "restrict" }),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    skillId: uuid("skill_id").notNull().references(() => skills.id, { onDelete: "restrict" }),
    coachId: uuid("coach_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    // Nullable because no_concept ratings have no grade. Not legal ratings keep
    // a phantom 1-5 grade alongside not_legal=true (see grade_xor_no_concept).
    grade: integer("grade"),
    notLegal: boolean("not_legal").notNull().default(false),
    noConcept: boolean("no_concept").notNull().default(false),
    // Set only when the skill is rated_per_side (enforced in E-3).
    side: ratingSideEnum("side"),
    capacityValue: numeric("capacity_value"),
    capacityUnit: capacityUnitEnum("capacity_unit"),
    measurementValue: numeric("measurement_value"),
    measurementUnit: measurementUnitEnum("measurement_unit"),
    golfScoreCategory: text("golf_score_category"),
    // Golf-score inputs: numeric time across 25 (hundredths of a second)
    // and the paired stroke count. Both must be set together, must appear
    // only with a golfScoreCategory, and apply only to score skills (API
    // enforces the last one — see ratingValidation.ts). The derived golf
    // score is time_seconds + stroke_count_value, lower is better.
    timeSeconds: numeric("time_seconds", { precision: 6, scale: 2 }),
    strokeCountValue: integer("stroke_count_value"),
    note: text("note"),
    // Void fields: all three are set atomically or all are null.
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    voidBy: uuid("void_by").references(() => profiles.id, { onDelete: "restrict" }),
    // Supersede fields: set together on the predecessor when a correction row
    // is written. Mirror of the void triplet.
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by").references(() => profiles.id, { onDelete: "restrict" }),
    supersededByRatingId: uuid("superseded_by_rating_id").references((): AnyPgColumn => skillRatings.id, { onDelete: "restrict" }),
    // Backward link on the correction row only. Null on the original.
    supersedesRatingId: uuid("supersedes_rating_id").references((): AnyPgColumn => skillRatings.id, { onDelete: "restrict" }),
    // When the coach observed the skill (may differ from row insert time).
    // A correction row inherits its predecessor's rated_at — observation time
    // is preserved, correction time lives on created_at and in the audit log.
    ratedAt: timestamp("rated_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    // A rating has a 1-5 grade (no_concept=false) OR no_concept=true with no grade.
    // not_legal is orthogonal: it accompanies a 1-5 phantom grade.
    check(
      "grade_xor_no_concept",
      sql`(${table.noConcept} = false AND ${table.grade} IS NOT NULL AND ${table.grade} >= 1 AND ${table.grade} <= 5)
          OR (${table.noConcept} = true AND ${table.grade} IS NULL)`,
    ),
    // not_legal requires a phantom grade: not_legal=true and no_concept=true can't coexist.
    check(
      "not_legal_requires_grade",
      sql`${table.notLegal} = false OR ${table.grade} IS NOT NULL`,
    ),
    // Capacity value and unit are both present or both absent.
    check(
      "capacity_value_and_unit_consistent",
      sql`(${table.capacityValue} IS NULL) = (${table.capacityUnit} IS NULL)`,
    ),
    // Measurement value and unit are both present or both absent.
    check(
      "measurement_value_and_unit_consistent",
      sql`(${table.measurementValue} IS NULL) = (${table.measurementUnit} IS NULL)`,
    ),
    // All three void fields are set together or all are null.
    check(
      "void_fields_consistent",
      sql`(${table.voidedAt} IS NULL AND ${table.voidReason} IS NULL AND ${table.voidBy} IS NULL)
          OR (${table.voidedAt} IS NOT NULL AND ${table.voidReason} IS NOT NULL AND ${table.voidBy} IS NOT NULL)`,
    ),
    // All three supersede fields are set together or all are null.
    check(
      "supersede_fields_consistent",
      sql`(${table.supersededAt} IS NULL AND ${table.supersededBy} IS NULL AND ${table.supersededByRatingId} IS NULL)
          OR (${table.supersededAt} IS NOT NULL AND ${table.supersededBy} IS NOT NULL AND ${table.supersededByRatingId} IS NOT NULL)`,
    ),
    // Golf-score fields (time_seconds + stroke_count_value) are both set
    // or both null. API validation adds the "only on score skills" rule.
    check(
      "golf_fields_together",
      sql`(${table.timeSeconds} IS NULL) = (${table.strokeCountValue} IS NULL)`,
    ),
    // A golf-score reading needs a category so trends can compare within
    // push-off / deck dive / block dive without mixing modalities.
    check(
      "golf_fields_require_category",
      sql`${table.timeSeconds} IS NULL OR ${table.golfScoreCategory} IS NOT NULL`,
    ),
    // Time across 25 and stroke counts are never negative.
    check(
      "golf_fields_non_negative",
      sql`(${table.timeSeconds} IS NULL OR ${table.timeSeconds} >= 0)
          AND (${table.strokeCountValue} IS NULL OR ${table.strokeCountValue} >= 0)`,
    ),
  ],
).enableRLS();

// Server-side draft for an in-progress evaluation. One draft per
// (coachId, swimmerId, screenSlug) — upserted on save, deleted on finalize.
export const evaluationDrafts = pgTable(
  "evaluation_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    coachId: uuid("coach_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    screenSlug: text("screen_slug").notNull(),
    sessionDate: date("session_date"),
    context: evaluationContextEnum("context"),
    coachingPriority: text("coaching_priority"),
    breathingPattern: text("breathing_pattern"),
    // In-progress link to the lesson this draft was started from.
    // Survives save/reload so the coach can pause mid-eval and come
    // back to it without losing the lesson link. ON DELETE SET NULL
    // mirrors evaluation_sessions.
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    unique("drafts_coach_swimmer_screen_unique").on(table.coachId, table.swimmerId, table.screenSlug),
    check("draft_screen_slug_valid", sql`${table.screenSlug} IN ('fundamentals','water-confidence','freestyle','backstroke','breaststroke','butterfly','starts','im-turns','racing')`),
    check("draft_breathing_pattern_valid", sql`${table.breathingPattern} IS NULL OR ${table.breathingPattern} IN ('every_1','every_2','every_3','every_4','every_5','other')`),
  ],
).enableRLS();

// Fault tags observed during a rating. Each tag must be in the skill's
// fault_tags list — validated at the API layer in E-3.
export const ratingFaultTags = pgTable(
  "rating_fault_tags",
  {
    ratingId: uuid("rating_id").notNull().references(() => skillRatings.id, { onDelete: "cascade" }),
    faultTag: text("fault_tag").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.ratingId, table.faultTag] }),
    check("fault_tag_not_blank", sql`${table.faultTag} <> ''`),
  ],
).enableRLS();

// ── Meets and meet swims ──────────────────────────────────────────────────────

export const courseEnum = pgEnum("course", ["scy", "scm", "lcm"]);

export const swimTypeEnum = pgEnum("swim_type", ["meet", "practice"]);

export const meets = pgTable(
  "meets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    course: courseEnum("course").notNull(),
    standardSetId: uuid("standard_set_id")
      .notNull()
      .references(() => standardSets.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("meets_end_date_after_start", sql`${table.endDate} >= ${table.startDate}`),
    index("meets_standard_set_idx").on(table.standardSetId),
  ],
).enableRLS();

export const meetSwims = pgTable(
  "meet_swims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    // meetId is null for practice swims (legacy pre-ADR 0045 rows).
    meetId: uuid("meet_id").references(() => meets.id, { onDelete: "restrict" }),
    swimType: swimTypeEnum("swim_type").notNull().default("meet"),
    eventDistance: integer("event_distance").notNull(),
    eventStroke: swimStrokeEnum("event_stroke").notNull(),
    course: courseEnum("course").notNull(),
    swumOn: date("swum_on").notNull(),
    // Nullable when the swim is a DQ (coach may record no measured time).
    timeHundredths: integer("time_hundredths"),
    isDq: boolean("is_dq").notNull().default(false),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "meet_swims_dq_or_time_required",
      sql`${table.isDq} = true OR ${table.timeHundredths} IS NOT NULL`,
    ),
  ],
).enableRLS();

// ── Motivational standards ────────────────────────────────────────────────────

export const standardNameEnum = pgEnum("standard_name", ["B", "BB", "A", "AA", "AAA", "AAAA"]);

export const motivationalStandards = pgTable(
  "motivational_standards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    standardName: standardNameEnum("standard_name").notNull(),
    eventDistance: integer("event_distance").notNull(),
    eventStroke: swimStrokeEnum("event_stroke").notNull(),
    course: courseEnum("course").notNull(),
    sex: sexEnum("sex").notNull(),
    // One of: "6-under", "7-8", "9-10", "11-12", "13-14", "15-18"
    ageGroup: text("age_group").notNull(),
    cutTimeHundredths: integer("cut_time_hundredths").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("motivational_standards_uniq").on(
      table.standardName,
      table.eventDistance,
      table.eventStroke,
      table.course,
      table.sex,
      table.ageGroup,
    ),
    check("cut_time_positive", sql`${table.cutTimeHundredths} > 0`),
    check(
      "age_group_valid",
      sql`${table.ageGroup} IN ('6-under', '7-8', '9-10', '11-12', '13-14', '15-18')`,
    ),
  ],
).enableRLS();

// ── Standard sets (multi-set standards, see docs/plans/time-standards.md) ─────

// A standard set groups together a collection of cuts (USA Swimming
// motivational, SCS 8&U, SCS championship, ISL, etc). Each set has a `kind`
// that determines UI behavior: `levels` sets have multiple ordered levels per
// event (level reached + next cut + gap); `qualifying` sets have a single
// level per event (qualified yes/no + gap to qualify). Validity is stored as
// dates on the set — sets like SCS run Sep to Aug so integer years aren't
// enough. Multiple rows with the same `key` and different `valid_from` are
// allowed so mid-period amendments can supersede.
export const standardSetKindEnum = pgEnum("standard_set_kind", ["levels", "qualifying"]);

export const standardSets = pgTable(
  "standard_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    kind: standardSetKindEnum("kind").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("standard_sets_key_valid_from_uniq").on(table.key, table.validFrom),
    check("standard_sets_valid_range", sql`${table.validTo} >= ${table.validFrom}`),
  ],
).enableRLS();

// Levels within a set: B/BB/A/AA/AAA/AAAA for USA Swimming (display_order
// 1..6, slow→fast); JAG/WAG/SumAG for SCS championship; a single "Qualified"
// for SCS 8&U. The display_order defines "faster" so cut logic can sort
// without hard-coding tier names.
export const standardSetLevels = pgTable(
  "standard_set_levels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    standardSetId: uuid("standard_set_id")
      .notNull()
      .references(() => standardSets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    displayOrder: integer("display_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("standard_set_levels_name_uniq").on(table.standardSetId, table.name),
    uniqueIndex("standard_set_levels_order_uniq").on(table.standardSetId, table.displayOrder),
  ],
).enableRLS();

// Age brackets within a set. Matching: compute swimmer age on meet start date,
// compare against (min_age, max_age). null bounds mean "no limit on that
// side". Keys and labels are set-specific ("10-under" / "10 & under" for USA
// Swimming; "8-under" / "8 & under" for SCS 8&U).
export const standardSetAgeGroups = pgTable(
  "standard_set_age_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    standardSetId: uuid("standard_set_id")
      .notNull()
      .references(() => standardSets.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    minAge: integer("min_age"),
    maxAge: integer("max_age"),
    displayOrder: integer("display_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [uniqueIndex("standard_set_age_groups_key_uniq").on(table.standardSetId, table.key)],
).enableRLS();

// A single cut time for (set, level, age_group, event, course, sex).
// Keeps the three enums the rest of the schema already uses (swim_stroke,
// course, sex). cut_time_hundredths is strictly positive.
export const standardCuts = pgTable(
  "standard_cuts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    standardSetId: uuid("standard_set_id")
      .notNull()
      .references(() => standardSets.id, { onDelete: "cascade" }),
    standardLevelId: uuid("standard_level_id")
      .notNull()
      .references(() => standardSetLevels.id, { onDelete: "restrict" }),
    ageGroupId: uuid("age_group_id")
      .notNull()
      .references(() => standardSetAgeGroups.id, { onDelete: "restrict" }),
    eventDistance: integer("event_distance").notNull(),
    eventStroke: swimStrokeEnum("event_stroke").notNull(),
    course: courseEnum("course").notNull(),
    sex: sexEnum("sex").notNull(),
    cutTimeHundredths: integer("cut_time_hundredths").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("standard_cuts_uniq").on(
      table.standardSetId,
      table.standardLevelId,
      table.ageGroupId,
      table.eventDistance,
      table.eventStroke,
      table.course,
      table.sex,
    ),
    check("standard_cuts_time_positive", sql`${table.cutTimeHundredths} > 0`),
  ],
).enableRLS();

// Audit trail for standards edits. One row per edit on a standard_cuts row.
// The Phase 6 edit endpoint writes this inside the same transaction as the
// cut update (per CLAUDE.md audit-log rule).
export const standardCutsAudit = pgTable("standard_cuts_audit", {
  id: uuid("id").primaryKey().defaultRandom(),
  standardCutId: uuid("standard_cut_id")
    .notNull()
    .references(() => standardCuts.id, { onDelete: "cascade" }),
  previousCutHundredths: integer("previous_cut_hundredths").notNull(),
  newCutHundredths: integer("new_cut_hundredths").notNull(),
  // ON DELETE SET NULL (not RESTRICT): a coach account deletion must not
  // be blocked by audit rows they authored. Nulling `changed_by` keeps the
  // historical edit visible with an "Unknown coach" label; the before/
  // after values are the audit's reason for existing.
  changedBy: uuid("changed_by").references(() => profiles.id, { onDelete: "set null" }),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  reason: text("reason"),
}).enableRLS();

// ── Meet entries ──────────────────────────────────────────────────────────────

// Who's swimming at a meet. Powers the "X of Y entered" progress on the meet
// detail page and the swimmer order on the entry screen. Optional per README;
// if the list is empty for a meet, the UI treats every active swimmer as
// potentially entered.
export const meetEntries = pgTable(
  "meet_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    meetId: uuid("meet_id").notNull().references(() => meets.id, { onDelete: "cascade" }),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("meet_entries_meet_swimmer_uniq").on(table.meetId, table.swimmerId),
    index("meet_entries_meet_idx").on(table.meetId),
  ],
).enableRLS();

// ── Coach notes ───────────────────────────────────────────────────────────────

export const coachNoteTypeEnum = pgEnum("coach_note_type", [
  "observation",
  "correction",
  "drill",
  "recommendation",
]);

export const coachNotes = pgTable(
  "coach_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    swimmerId: uuid("swimmer_id").notNull().references(() => swimmers.id, { onDelete: "restrict" }),
    sessionId: uuid("session_id").references(() => evaluationSessions.id, { onDelete: "restrict" }),
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "restrict" }),
    skillId: uuid("skill_id").references(() => skills.id, { onDelete: "restrict" }),
    noteType: coachNoteTypeEnum("note_type").notNull().default("observation"),
    body: text("body").notNull(),
    createdBy: uuid("created_by").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("coach_notes_body_not_blank", sql`${table.body} <> ''`),
  ],
).enableRLS();

// ── Coach Google Calendar integration + coach audit log ───────────────────────

export const coachCalendarIntegrations = pgTable(
  "coach_calendar_integrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    coachProfileId: uuid("coach_profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("google"),
    status: text("status").notNull().default("active"),
    googleCalendarId: text("google_calendar_id").notNull(),
    googleAccountEmail: text("google_account_email"),
    // Nullable when status='disconnected': disconnect revokes the token at
    // Google and clears these fields so no stale ciphertext sits around.
    // The calendar id and status row persist so reconnect can reuse the id
    // (see ADR 027). On status='active' or 'needs_reconnect' they are set.
    scope: text("scope"),
    refreshTokenCiphertext: bytea("refresh_token_ciphertext"),
    refreshTokenIv: bytea("refresh_token_iv"),
    refreshTokenTag: bytea("refresh_token_tag"),
    refreshTokenKeyVersion: integer("refresh_token_key_version"),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSyncAttemptedAt: timestamp("last_sync_attempted_at", { withTimezone: true }),
    lastSyncSucceededAt: timestamp("last_sync_succeeded_at", { withTimezone: true }),
    // Set when a full sync pass finishes successfully. The cron tick reads
    // this to decide whether to promote its light pass to a full pass
    // (when > 24 hours old). See ADR 027.
    lastFullReconcileAt: timestamp("last_full_reconcile_at", { withTimezone: true }),
    needsReconnectSince: timestamp("needs_reconnect_since", { withTimezone: true }),
    // Set when a backfill or retry run starts, cleared in a finally block
    // when it ends (crash or normal). The status endpoint treats a value
    // older than 2 minutes with no fresh last_sync_attempted_at progress
    // as a crashed run and reports the run as not in progress so the UI
    // stops polling and shows the Retry button again. See ADR 027.
    syncRunStartedAt: timestamp("sync_run_started_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("coach_calendar_integrations_coach_profile_uniq").on(table.coachProfileId),
    check(
      "coach_calendar_integrations_status_valid",
      sql`${table.status} IN ('active', 'needs_reconnect', 'disconnected')`,
    ),
  ],
).enableRLS();

export const coachAuditLog = pgTable(
  "coach_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    coachId: uuid("coach_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    actorId: uuid("actor_id").notNull().references(() => profiles.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    targetProfileId: uuid("target_profile_id").references(() => profiles.id, { onDelete: "restrict" }),
    targetSwimmerId: uuid("target_swimmer_id").references(() => swimmers.id, { onDelete: "restrict" }),
    newRole: householdRoleEnum("new_role"),
    // Opaque JSON payload for events whose shape doesn't fit the shared
    // target_*/new_role columns. Added in migration 0048 for the bulk-retry
    // audit row's attempted/succeeded/failed counts. Keep usage sparse —
    // this column is a convenience, not a durable schema contract.
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("coach_audit_log_coach_created_idx").on(table.coachId, table.createdAt.desc()),
  ],
).enableRLS();

// ── Batch booking (ADR 030) ─────────────────────────────────────────────────

// One row per batch submission. Immutable after insert; the member
// lessons' lifecycle (reschedule, cancel, approval) is independent of
// this row. For weekly mode the three weekly_* columns record the
// parent's original request: a jsonb array of
// `{ weekday, time, durationMinutes }` entries, a start date, and a week
// count. Manual mode leaves all three NULL; the picks live only on the
// generated `lessons` rows. See docs/plans/batch-booking.md.
export const bookingBatches = pgTable(
  "booking_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").notNull().references(() => profiles.id),
    // 'manual' | 'weekly'. The CHECK below pairs it with the weekly_* fields.
    mode: text("mode").notNull(),
    // JSONB array of `{ weekday: 1..7, timeOfDay: "HH:MM",
    // durationMinutes: 30 | 45 | 60, swimmerIds?: string[] }`. Non-null only
    // when mode='weekly'. The CHECK below asserts the shape at the column
    // level; the API validates it against the shared BatchPatternPairSchema
    // on write.
    //
    // History only — nothing re-expands this column. Concrete lessons
    // (including per-lesson swimmer sets) are materialized in `lessons`
    // and `lesson_swimmers` at submit time. Cancel-remaining reads from
    // `lessons`, not from the pattern. The email outbox payload embeds the
    // pattern as an archival snapshot but no renderer currently reads it.
    //
    // swimmerIds was added in ADR 030 phase 2 and is optional on the type
    // because rows written before that upgrade don't carry it. Readers that
    // actually consume the pattern (none today) should use
    // StoredWeeklyPatternReadSchema and treat `swimmerIds` as unknown.
    weeklyPattern: jsonb("weekly_pattern").$type<
      {
        weekday: number;
        timeOfDay: string;
        durationMinutes: 30 | 45 | 60;
        swimmerIds?: string[];
      }[]
    >(),
    // LA calendar date of the first candidate week. Non-null only when mode='weekly'.
    weeklyStartDate: date("weekly_start_date"),
    // Number of weeks the parent requested. Non-null only when mode='weekly'.
    weeklyWeeks: integer("weekly_weeks"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "booking_batches_mode_valid",
      sql`${table.mode} IN ('manual', 'weekly')`,
    ),
    // All weekly_* columns are set together or none of them. mode='weekly'
    // requires all three set and the pattern to be a non-empty jsonb array;
    // mode='manual' forbids all three. Keeps the batch row self-consistent
    // so later readers can trust the mode flag.
    check(
      "booking_batches_weekly_fields_pair",
      sql`(
        (${table.mode} = 'weekly'
         AND ${table.weeklyPattern} IS NOT NULL
         AND jsonb_typeof(${table.weeklyPattern}) = 'array'
         AND jsonb_array_length(${table.weeklyPattern}) >= 1
         AND ${table.weeklyStartDate} IS NOT NULL
         AND ${table.weeklyWeeks} IS NOT NULL)
        OR
        (${table.mode} = 'manual'
         AND ${table.weeklyPattern} IS NULL
         AND ${table.weeklyStartDate} IS NULL
         AND ${table.weeklyWeeks} IS NULL)
      )`,
    ),
    index("booking_batches_household_created_idx").on(table.householdId, table.createdAt.desc()),
  ],
).enableRLS();

// ── Parent booking emails outbox (ADR 028) ──────────────────────────────────

// Transactional outbox for parent-facing booking emails. One row per state
// transition per lesson. Written inside the same db.transaction() as the
// lesson change it records (CLAUDE.md's audit-log rule), drained by the
// post-commit microtask sender and the POST /internal/cron/tick drain. The
// (lesson_id, event, sequence) unique key prevents duplicate rows; the
// claim-before-send protocol (claimed_until + status='sending') prevents
// duplicate sends. See docs/plans/parent-booking-emails.md.

// Single source of truth for lesson_email_outbox.status values. The CHECK
// constraint below references these literally — any status added here
// MUST be reflected there and vice versa. Downstream code (e.g. the
// account-deletion engine's outbox scrub) derives its filter lists from
// these constants so a new status can't be silently missed.
export const LESSON_EMAIL_OUTBOX_TERMINAL_STATUSES = [
  "sent",
  "skipped",
  "superseded",
  "abandoned",
] as const;
export type LessonEmailOutboxTerminalStatus =
  (typeof LESSON_EMAIL_OUTBOX_TERMINAL_STATUSES)[number];

export const LESSON_EMAIL_OUTBOX_NON_TERMINAL_STATUSES = [
  "pending",
  "sending",
  "failed",
] as const;
export type LessonEmailOutboxNonTerminalStatus =
  (typeof LESSON_EMAIL_OUTBOX_NON_TERMINAL_STATUSES)[number];

export const LESSON_EMAIL_OUTBOX_STATUSES = [
  ...LESSON_EMAIL_OUTBOX_NON_TERMINAL_STATUSES,
  ...LESSON_EMAIL_OUTBOX_TERMINAL_STATUSES,
] as const;
export type LessonEmailOutboxStatus = (typeof LESSON_EMAIL_OUTBOX_STATUSES)[number];

export const lessonEmailOutbox = pgTable(
  "lesson_email_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Nullable because batch-scoped rows reference booking_batches via
    // batch_id instead. The exactly-one CHECK below enforces that each row
    // populates exactly one of lesson_id / batch_id / bulk_cancellation_id.
    // See ADR 030 and ADR 033.
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "restrict" }),
    // Non-null for batch-scoped rows (events: batch_booked, batch_approved,
    // batch_canceled). NULL for per-lesson rows. See ADR 030.
    batchId: uuid("batch_id").references(() => bookingBatches.id, { onDelete: "restrict" }),
    // Non-null for coach-bulk-cancel rows (event: coach_bulk_cancel). One row
    // per family per bulk cancellation; see ADR 033.
    bulkCancellationId: uuid("bulk_cancellation_id").references(() => bulkCancellations.id, { onDelete: "restrict" }),
    // Non-null only for coach-bulk-cancel rows, which key by (bulk_cancellation_id,
    // household_id). Lesson- and batch-scoped rows derive their household
    // from the parent row and leave this null. See ADR 033.
    householdId: uuid("household_id").references(() => households.id, { onDelete: "restrict" }),
    // One of: 'booking_requested', 'lesson_confirmed', 'request_declined',
    // 'request_expired', 'lesson_canceled', 'lesson_rescheduled', or (for
    // batch rows) 'batch_booked', 'batch_approved', 'batch_canceled', or (for
    // bulk-cancel rows) 'coach_bulk_cancel'.
    event: text("event").notNull(),
    // Per-(lesson_id, event) occurrence counter. First lesson_rescheduled
    // for a given lesson is 1, next is 2, etc. The (lesson_id, event,
    // sequence) triple is the row's natural dedup key.
    sequence: integer("sequence").notNull(),
    // Snapshot of the household's owner + manager profile ids at write
    // time. Email verification is re-checked at send time via the join on
    // profiles.email + profiles.email_verified_at.
    recipientProfileIds: uuid("recipient_profile_ids").array().notNull(),
    // 'REQUEST' | 'CANCEL' | NULL. NULL means "no .ics attached" (used for
    // booking_requested, decline-from-pending, expire-from-pending). Set
    // at write time; frozen alongside the payload.
    icsMethod: text("ics_method"),
    // Snapshot of lessons.calendar_sequence at write time. Null iff
    // ics_method is null.
    icsSequence: integer("ics_sequence"),
    // Frozen render inputs: swimmer first names, LA-formatted date+time,
    // location, deep link, previous starts_at for reschedule, decline
    // reason, actor type ('coach'|'parent'). Freezing means a later edit
    // on the lesson row never retroactively repaints a scheduled email.
    payload: jsonb("payload").notNull(),
    // 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'superseded' |
    // 'abandoned'. 'sent'/'skipped'/'superseded'/'abandoned' are terminal.
    // 'abandoned' is the terminal state the drain assigns to a 'failed' row
    // that has aged out (7 days since created_at) — the drain stops retrying
    // and the payload becomes a scrub candidate alongside sent/skipped/
    // superseded. See docs/plans/parent-booking-emails.md.
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    // Non-null only while status='sending'. Set to now() + 2 minutes by the
    // sender's claim transaction; expired claims are recoverable by the
    // drain on the next cron tick.
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    // Short error summary (transport status + reason). Never includes names,
    // addresses, or email bodies — see docs/accounts.md logging rules.
    lastError: text("last_error"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    // Backoff schedule for retries. On failure the sender sets this to
    // now() + min(2^attempts, 30) minutes. The drain picks rows where
    // next_attempt_at < now().
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    // Resend's returned id. Null when SMTP (Mailpit) is in use. For audit
    // only; no webhook ingestion in v1.
    providerMessageId: text("provider_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    // Three partial unique indexes, one per scope. Per-lesson, per-batch, and
    // per-(bulk-cancellation, household) dedup are independent namespaces —
    // a bulk_cancellation's coach_bulk_cancel row with sequence=0 does not
    // collide with any per-lesson lesson_confirmed row with sequence=0.
    uniqueIndex("lesson_email_outbox_lesson_event_seq_uq")
      .on(table.lessonId, table.event, table.sequence)
      .where(sql`lesson_id IS NOT NULL`),
    uniqueIndex("lesson_email_outbox_batch_event_seq_uq")
      .on(table.batchId, table.event, table.sequence)
      .where(sql`batch_id IS NOT NULL`),
    uniqueIndex("lesson_email_outbox_bulk_household_event_seq_uq")
      .on(table.bulkCancellationId, table.householdId, table.event, table.sequence)
      .where(sql`bulk_cancellation_id IS NOT NULL`),
    check(
      "lesson_email_outbox_event_valid",
      // ADR 036 Phase 8 Part B: `balance_cashed_out` rides the same
      // household-scoped path as `balance_funded` and `balance_adjusted`.
      // ADR 044: `parent_home_pool_decided` is the family-facing email
      // Jason's approve/reject on a parent-added home pool triggers.
      // Same household-scoped shape as the balance events.
      sql`${table.event} IN ('booking_requested', 'lesson_confirmed', 'request_declined', 'request_expired', 'lesson_canceled', 'lesson_rescheduled', 'batch_booked', 'batch_approved', 'batch_canceled', 'coach_booking_request', 'coach_bulk_cancel', 'coach_account_deleted', 'balance_funded', 'balance_adjusted', 'balance_cashed_out', 'password_changed', 'coach_linked_swimmer', 'parent_home_pool_decided')`,
    ),
    check(
      "lesson_email_outbox_status_valid",
      sql`${table.status} IN ('pending', 'sending', 'sent', 'failed', 'skipped', 'superseded', 'abandoned')`,
    ),
    check(
      "lesson_email_outbox_ics_pair",
      sql`(${table.icsMethod} IS NULL) = (${table.icsSequence} IS NULL)`,
    ),
    check(
      "lesson_email_outbox_claim_pair",
      sql`(${table.status} = 'sending') = (${table.claimedUntil} IS NOT NULL)`,
    ),
    // Every live row is scoped to exactly one of a lesson, a batch, or a
    // bulk cancellation — never two, never none. See ADR 030 and ADR 033.
    // The `payload ? '_scrubbed_at'` escape clause is the ADR 034 account-
    // deletion revision: a scrubbed-terminal row whose parent batch or
    // household has been hard-deleted holds null batch_id / household_id
    // (scrubEmailOutboxForHousehold nulls them so the parent DELETE's
    // RESTRICT doesn't fire). lesson_id survives because lessons are
    // anonymized, not deleted, so lesson-scoped scrubbed rows still have
    // exactly-one and don't need the escape — but the clause covers them
    // uniformly to keep the shape simple.
    // coach_account_deleted rows (ADR 034) have no lesson/batch/bulk_
    // cancellation scope — the family is gone, there's nothing to tie
    // them to. The row is a coach-only email that carries freed-slot
    // info in its payload, and it's enqueued inside the deletion
    // transaction. Exempt that event from the "exactly one scope"
    // rule alongside the already-existing scrubbed-row escape.
    check(
      "lesson_email_outbox_scope_exactly_one",
      // ADR 036 Phase 7: balance_funded + balance_adjusted rows are
      // household-scoped (no lesson/batch/bulk tie). They ride the same
      // escape coach_account_deleted does — scope columns all null,
      // household_id carries the identity.
      // ADR 036 Phase 8 Part B: balance_cashed_out joins the same
      // household-scoped carve-out.
      sql`(${table.payload} ? '_scrubbed_at')
        OR (${table.event} IN ('coach_account_deleted', 'balance_funded', 'balance_adjusted', 'balance_cashed_out', 'password_changed', 'coach_linked_swimmer', 'parent_home_pool_decided'))
        OR ((CASE WHEN ${table.lessonId} IS NOT NULL THEN 1 ELSE 0 END)
          + (CASE WHEN ${table.batchId} IS NOT NULL THEN 1 ELSE 0 END)
          + (CASE WHEN ${table.bulkCancellationId} IS NOT NULL THEN 1 ELSE 0 END) = 1)`,
    ),
    // household_id is set iff the row is bulk-cancel-scoped. For lesson- and
    // batch-scoped rows the household is derived from the parent row. Same
    // `payload ? '_scrubbed_at'` escape as the scope CHECK above: ADR 034
    // nulls household_id on bulk-cancel-scoped scrubbed rows after the
    // household is hard-deleted, decoupling it from bulk_cancellation_id
    // (which survives because bulk_cancellations is coach-side and kept).
    check(
      "lesson_email_outbox_bulk_household_pair",
      // balance_funded + balance_adjusted set household_id on their own
      // (not paired with bulk_cancellation_id), so they also carve out of
      // the "bulk_cancellation_id IS NULL iff household_id IS NULL" rule.
      // ADR 036 Phase 8 Part B: balance_cashed_out is the same shape
      // (household_id set, bulk_cancellation_id null).
      sql`(${table.payload} ? '_scrubbed_at')
        OR (${table.event} IN ('coach_account_deleted', 'balance_funded', 'balance_adjusted', 'balance_cashed_out', 'password_changed', 'coach_linked_swimmer', 'parent_home_pool_decided'))
        OR ((${table.bulkCancellationId} IS NULL) = (${table.householdId} IS NULL))`,
    ),
    // Partial index on (next_attempt_at) for the drain's hot path. Includes
    // 'sending' because an expired-claim row is a drain candidate.
    index("lesson_email_outbox_drain_idx")
      .on(table.nextAttemptAt)
      .where(sql`status IN ('pending', 'failed', 'sending')`),
    // Debugging: the full timeline of emails for one lesson.
    index("lesson_email_outbox_lesson_created_idx").on(table.lessonId, table.createdAt.desc()),
    // Same debug use for batch rows.
    index("lesson_email_outbox_batch_created_idx").on(table.batchId, table.createdAt.desc()),
    // Same debug use for bulk-cancel rows.
    index("lesson_email_outbox_bulk_created_idx").on(table.bulkCancellationId, table.createdAt.desc()),
  ],
).enableRLS();

// ── Cron leases ─────────────────────────────────────────────────────────────

// Advisory-style single-writer gate for cron passes. One row per lease
// name (e.g. "cron/tick") carrying the expiry of the current holder.
//
// We deliberately do NOT use pg_advisory_lock. postgres-js reuses
// connections from a pool: the session that acquires a session-scoped
// advisory lock is not guaranteed to be the one that releases it, so a
// held lock can leak forever. A lease row with an expiry is self-healing
// (next tick after the expiry takes over) and is the same pattern the
// outbox uses for sender claims (`claimed_until`). See ADR 028.
export const cronLeases = pgTable(
  "cron_leases",
  {
    // Lease name — one row per pass name (e.g. "cron/tick").
    name: text("name").primaryKey(),
    // Non-null only while the lease is held. The row stays after the lease
    // releases so the next hold is an UPDATE, not an INSERT, which keeps
    // the "only one row per name" invariant trivially.
    heldUntil: timestamp("held_until", { withTimezone: true }),
    // Short identifier of the current/last holder (e.g. a request id) —
    // useful for log-side correlation. No PII.
    heldBy: text("held_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
).enableRLS();

// ── Coach alerts (ADR 031) ──────────────────────────────────────────────────

// Transactional outbox for coach push notifications. One row per state change
// event. Written inside the same db.transaction() as the state change it
// records (CLAUDE.md's audit-log rule), drained by the post-commit microtask
// sender and the POST /internal/cron/tick drain. The row powers both push
// delivery and the coach's in-app notification list. See ADR 031.
export const coachNotifications = pgTable(
  "coach_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Keyed by profile, not coach, so a future parent-facing push feature
    // fits the same table without a migration. The sender filters by
    // profile.role='coach' when the current scope is coach-only. CASCADE
    // is the product-correct choice for the (future) account deletion
    // flow in docs/accounts.md: when a profile is hard-deleted, their
    // notifications go with them (payload scrubs after 30 days anyway, so
    // there is no audit value in dangling notifications). Matches
    // coach_push_subscriptions.profile_id and
    // coach_notification_preferences.profile_id which are both CASCADE.
    profileId: uuid("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    // One of: 'booking_request', 'request_expiring_soon', 'parent_change',
    // 'calendar_disconnected', 'auto_approved_summary', 'daily_summary'.
    category: text("category").notNull(),
    // 'standard' | 'urgent'. Server-computed: urgent when the affected
    // lesson's starts_at is before midnight tomorrow in LA (today or
    // tomorrow). Drives the UI accent and the Web Push urgency header.
    // Quiet-hours bypass is a SEPARATE gate (starts_at < now()+12h) that
    // the sender computes at send time.
    urgency: text("urgency").notNull(),
    // Set for per-lesson categories. RESTRICT because lessons are never
    // hard-deleted in production — they soft-delete via status='canceled'.
    // A dangling notification can't occur in the live app. Tests delete
    // coach_notifications before deleting lessons (see parentBatchBooking's
    // cleanup helper and coachAlerts.integration.test.ts).
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "restrict" }),
    // Set when the alert describes a batch. RESTRICT for the same reason:
    // booking_batches rows are immutable after insert (ADR 030) and never
    // hard-deleted in production.
    batchId: uuid("batch_id").references(() => bookingBatches.id, { onDelete: "restrict" }),
    // Frozen render inputs — the push body is composed at send time from
    // this payload plus the coach's lock_screen_detail setting so a later
    // preference change does not retroactively repaint a scheduled push.
    payload: jsonb("payload").notNull(),
    // Deep link the service worker opens on tap. Per-category routing is
    // documented in ADR 031.
    clickUrl: text("click_url").notNull(),
    // Notification tag — the browser surface collapses successive pushes
    // sharing a tag. 'lesson:<id>', 'batch:<id>',
    // 'calendar-disconnected:<coachId>', 'daily-summary:<dateLocal>'.
    tag: text("tag").notNull(),
    // Set by POST /coach/notifications/:id/read.
    readAt: timestamp("read_at", { withTimezone: true }),
    // 'pending' | 'held' | 'summarized' | 'sending' | 'sent' | 'failed' |
    // 'skipped' | 'superseded' | 'abandoned'. 'held' is the quiet-hours
    // terminal-until-release state. When release_at passes AND the coach's
    // daily summary is ON, the row flips to 'summarized' (lock-screen push
    // stays silent, in-app list keeps the row, daily summary counts it).
    // When daily summary is OFF, the row flips back to 'pending'.
    pushStatus: text("push_status").notNull().default("pending"),
    // Non-null only when push_status='held'. Set to the end of the coach's
    // quiet-hours window in LA, resolved to UTC at write/hold time.
    releaseAt: timestamp("release_at", { withTimezone: true }),
    pushAttempts: integer("push_attempts").notNull().default(0),
    // Non-null only while push_status='sending'. Set to now() + 2 minutes.
    pushClaimedUntil: timestamp("push_claimed_until", { withTimezone: true }),
    // Short error summary. Never contains names, addresses, or endpoint URLs
    // — see docs/accounts.md logging rules.
    pushLastError: text("push_last_error"),
    pushLastAttemptAt: timestamp("push_last_attempt_at", { withTimezone: true }),
    // Backoff schedule. On failure the sender sets this to now() + min(2^
    // attempts, 30) minutes.
    pushNextAttemptAt: timestamp("push_next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    // Set once when at least one subscription accepted the push with 2xx.
    pushSentAt: timestamp("push_sent_at", { withTimezone: true }),
    // Per-row counter of subscriptions that accepted this push.
    deliveredSubscriptionCount: integer("delivered_subscription_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "coach_notifications_category_valid",
      // 'account_deleted' added for ADR 034 — the summary row Jason sees
      // when a family deletes their account, listing the freed-up lesson
      // times with no family or swimmer identity.
      // 'cash_refund_needs_manual_handling' added for ADR 036 Phase 8
      // Part B Stop 2 — the bell row Jason sees when a cash-refund drain
      // can't complete the refund and he needs to settle it off platform.
      // 'parent_pool_added' added for ADR 044 — the bell row Jason sees
      // when a parent adds a home pool. Auto-approved within the family-
      // pool drive limit; pending beyond it (payload carries the status).
      sql`${table.category} IN ('booking_request', 'request_expiring_soon', 'parent_change', 'calendar_disconnected', 'auto_approved_summary', 'daily_summary', 'account_deleted', 'cash_refund_needs_manual_handling', 'parent_pool_added')`,
    ),
    check(
      "coach_notifications_urgency_valid",
      sql`${table.urgency} IN ('standard', 'urgent')`,
    ),
    check(
      "coach_notifications_push_status_valid",
      sql`${table.pushStatus} IN ('pending', 'held', 'summarized', 'sending', 'sent', 'failed', 'skipped', 'superseded', 'abandoned')`,
    ),
    // Claim pair invariant: sending iff claimed_until is set.
    check(
      "coach_notifications_claim_pair",
      sql`(${table.pushStatus} = 'sending') = (${table.pushClaimedUntil} IS NOT NULL)`,
    ),
    // Held pair invariant: held iff release_at is set.
    check(
      "coach_notifications_held_pair",
      sql`(${table.pushStatus} = 'held') = (${table.releaseAt} IS NOT NULL)`,
    ),
    // Scope rules: per-lesson categories carry lesson_id xor batch_id;
    // calendar_disconnected, daily_summary, account_deleted,
    // cash_refund_needs_manual_handling, and parent_pool_added carry
    // neither.
    check(
      "coach_notifications_scope_valid",
      sql`(
        (${table.category} IN ('booking_request', 'request_expiring_soon', 'parent_change', 'auto_approved_summary')
         AND ((CASE WHEN ${table.lessonId} IS NOT NULL THEN 1 ELSE 0 END)
            + (CASE WHEN ${table.batchId} IS NOT NULL THEN 1 ELSE 0 END) = 1))
        OR (${table.category} IN ('calendar_disconnected', 'daily_summary', 'account_deleted', 'cash_refund_needs_manual_handling', 'parent_pool_added')
            AND ${table.lessonId} IS NULL AND ${table.batchId} IS NULL)
      )`,
    ),
    // At most one request_expiring_soon reminder per lesson, across
    // repeated cron ticks. Also covers the (future) auto_approved_summary
    // 'immediate' mode so a lesson can't double-up.
    uniqueIndex("coach_notifications_lesson_category_uq")
      .on(table.profileId, table.lessonId, table.category)
      .where(sql`lesson_id IS NOT NULL`),
    // Same rule for batch-scoped alerts.
    uniqueIndex("coach_notifications_batch_category_uq")
      .on(table.profileId, table.batchId, table.category)
      .where(sql`batch_id IS NOT NULL`),
    // Durable idempotency for the daily summary: one row per coach per LA
    // date. The compose pass inserts speculatively on every tick after the
    // threshold; this index drops every attempt after the first.
    uniqueIndex("coach_notifications_daily_summary_uq")
      .on(table.profileId, sql`(payload->>'dateLocal')`)
      .where(sql`category = 'daily_summary'`),
    // Drain hot path — matches lesson_email_outbox's drain index.
    index("coach_notifications_drain_idx")
      .on(table.pushNextAttemptAt)
      .where(sql`push_status IN ('pending', 'failed', 'sending')`),
    // releaseHeldCoachNotifications lookup.
    index("coach_notifications_release_idx")
      .on(table.releaseAt)
      .where(sql`push_status = 'held'`),
    // In-app list primary read: unread first, newest first.
    index("coach_notifications_list_idx").on(
      table.profileId,
      sql`read_at NULLS FIRST`,
      table.createdAt.desc(),
    ),
    // Timeline debug.
    index("coach_notifications_profile_created_idx").on(table.profileId, table.createdAt.desc()),
  ],
).enableRLS();

// One row per browser push subscription per device. Rows are per profile, not
// coach-only, so a future parent-facing push feature uses the same table.
// Only 404 Gone / 410 Not Found from the push service deactivate a row —
// VAPID or other signature errors leave every row intact and fail the send
// with backoff (see ADR 031).
export const coachPushSubscriptions = pgTable(
  "coach_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    // Push service endpoint URL — unique per profile. If the same browser
    // re-subscribes to the same endpoint, the register upsert is a no-op;
    // a new endpoint creates a new row.
    endpoint: text("endpoint").notNull(),
    // Base64url public key from PushSubscription.getKey('p256dh').
    p256dh: text("p256dh").notNull(),
    // Base64url auth secret from PushSubscription.getKey('auth').
    auth: text("auth").notNull(),
    // Captured from the request's user-agent header at register time.
    // Trimmed to 200 chars. Rendered on /account as a short label derived
    // at display time ("Chrome on macOS", "Safari on iOS PWA", etc.) — the
    // raw UA is retained for debugging but never logged.
    userAgent: text("user_agent"),
    // Flipped to false only on 404/410 from the push service. VAPID /
    // signature errors do NOT deactivate (would mass-wipe every device on
    // a misconfiguration); they fail the send with backoff instead.
    isActive: boolean("is_active").notNull().default(true),
    // 'gone' (push service returned 404/410) or 'coach_disabled' (coach
    // removed from /account). Non-null only when is_active=false.
    removedReason: text("removed_reason"),
    lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    unique("coach_push_subscriptions_profile_endpoint_uq").on(table.profileId, table.endpoint),
    check(
      "coach_push_subscriptions_removed_reason_valid",
      sql`${table.removedReason} IS NULL OR ${table.removedReason} IN ('gone', 'coach_disabled')`,
    ),
    check(
      "coach_push_subscriptions_removed_reason_pair",
      sql`(${table.isActive} = true AND ${table.removedReason} IS NULL)
        OR (${table.isActive} = false)`,
    ),
    index("coach_push_subscriptions_profile_active_idx").on(table.profileId, table.isActive),
  ],
).enableRLS();

// One row per profile. Rows are created lazily on first read via
// `getOrCreateCoachNotificationPreferences(profileId)` — INSERT ... ON
// CONFLICT DO NOTHING — not by the signup trigger. See ADR 031.
export const coachNotificationPreferences = pgTable(
  "coach_notification_preferences",
  {
    profileId: uuid("profile_id").primaryKey().references(() => profiles.id, { onDelete: "cascade" }),
    bookingRequestEnabled: boolean("booking_request_enabled").notNull().default(true),
    // When true AND the coach has zero active push subscriptions, the
    // sender writes a lesson_email_outbox row with event='coach_booking_
    // request' instead of a push.
    bookingRequestEmailBackupEnabled: boolean("booking_request_email_backup_enabled").notNull().default(true),
    requestExpiringSoonEnabled: boolean("request_expiring_soon_enabled").notNull().default(true),
    parentChangeEnabled: boolean("parent_change_enabled").notNull().default(true),
    // ADR 044 / docs/plans/pool-requests.md. Controls both the push
    // dispatch for parent_pool_added notifications and the bell row's
    // "is quiet"able state. Defaults true so coaches start opted in.
    poolApprovalEnabled: boolean("pool_approval_enabled").notNull().default(true),
    // 'off' | 'summary' | 'immediate'. 'summary' is the default — auto-
    // approved rows roll into the daily summary count rather than firing
    // immediately. calendar_disconnected has no toggle; it is always on.
    autoApprovedMode: text("auto_approved_mode").notNull().default("summary"),
    dailySummaryEnabled: boolean("daily_summary_enabled").notNull().default(true),
    // LA-local time; the compose pass fires when now()@LA >= this value
    // AND no row for the coach + today's LA date exists.
    dailySummaryTimeLocal: time("daily_summary_time_local").notNull().default("08:00"),
    quietHoursEnabled: boolean("quiet_hours_enabled").notNull().default(true),
    quietHoursStartLocal: time("quiet_hours_start_local").notNull().default("21:00"),
    // When end < start, the window crosses midnight — the sender's time
    // check handles both forms.
    quietHoursEndLocal: time("quiet_hours_end_local").notNull().default("07:00"),
    // 'first_initial' | 'full_name'. Default follows the "minimum useful
    // signal on the lock screen" rule from docs/accounts.md.
    lockScreenDetail: text("lock_screen_detail").notNull().default("first_initial"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "coach_notification_preferences_auto_approved_mode_valid",
      sql`${table.autoApprovedMode} IN ('off', 'summary', 'immediate')`,
    ),
    check(
      "coach_notification_preferences_lock_screen_detail_valid",
      sql`${table.lockScreenDetail} IN ('first_initial', 'full_name')`,
    ),
  ],
).enableRLS();

// ── Account deletion jobs (ADR 034) ───────────────────────────────────────────
// Retry state for post-commit external cleanup after a parent account is
// deleted. The DB-side deletion runs inside the request transaction; this
// table only tracks the Supabase Auth hard-delete and the per-lesson Google
// Calendar sync, which run as post-commit tasks and may fail transiently.
//
// profile_id is nullable with no FK — the scrubbed profile row survives, but
// the id is kept here purely for log correlation and may be cleared by a
// future retention policy. auth_user_id names the Supabase auth user to
// delete and does not reference auth.users (that row goes away on success).

// ── Payments: balance ledger + Stripe idempotency ─────────────────────────────

// Enum matches packages/shared/src/schemas/payments.ts BalanceEntryTypeSchema.
// See ADR 036 for the semantics of each value.
export const balanceEntryTypeEnum = pgEnum("balance_entry_type", [
  "card_topup",
  "package_purchase",
  "package_bonus",
  "lesson_charge",
  "refund_to_balance",
  "coach_adjustment",
  "free_lesson",
  // ADR 036 Phase 8 Part B: cash-out refund engine. A `cash_refund` row
  // records a Stripe refund issued back to the original card payment
  // (negative amount). It carries the original payment's checkout
  // session + payment-intent ids so the drain can call
  // `stripe.refunds.create` idempotently, and `refund_of_ledger_id`
  // points at the original `card_topup`/`package_purchase` row so the
  // "how much have we already refunded off this payment?" math is a
  // simple GROUP BY.
  "cash_refund",
  // ADR 036 Phase 8 Part B: cash-out refund engine. A `balance_writeoff`
  // row zeroes the residual that isn't refundable to card — coach gifts,
  // unused package bonuses, and any cents that couldn't be allocated to
  // a live Stripe payment. Negative amount; carries nothing else (no
  // Stripe ids, no refund target, no lesson, no reason).
  "balance_writeoff",
  // ADR 043: coach-initiated credit for a legacy out-of-band package.
  // Positive amount = hours × 12000 cents (1-kid rate per directive).
  // Written together with an householdAuditLog row in the same tx.
  "legacy_hours_import",
]);

// Append-only per ADR 036: a BEFORE UPDATE OR DELETE trigger (installed by a
// custom migration — drizzle-kit can't express it) rejects any mutation. The
// account-deletion anonymization path (ADR 036 §7, Phase 8) will later relax
// the trigger to permit an UPDATE that nulls household_id + actor_id only.
// Until then, rows are strictly append-only.
//
// household_id is nullable from day one solely to carry anonymized rows after
// that Phase 8 lands — live code paths always insert with a non-null value.
// amount_cents is signed: positive for credits (top-ups, refunds, bonuses),
// negative for lesson charges, zero for free-lesson markers.
export const householdBalanceLedger = pgTable(
  "household_balance_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").references(() => households.id, { onDelete: "set null" }),
    entryType: balanceEntryTypeEnum("entry_type").notNull(),
    amountCents: integer("amount_cents").notNull(),
    // Set for lesson_charge / refund_to_balance / free_lesson. Refunds read
    // the matching lesson_charge row by lesson_id and write the inverse.
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    // Set for card_topup / package_purchase / package_bonus. The partial
    // UNIQUE index below anchors webhook idempotency on card_topup and
    // package_purchase; package_bonus can repeat the id for diagnostics.
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    // Null for cron-driven refunds and for rows written after the acting
    // profile was scrubbed by account deletion.
    actorId: uuid("actor_id").references(() => profiles.id, { onDelete: "set null" }),
    // Required on coach_adjustment rows (enforced by the check below).
    reason: text("reason"),
    // Refund idempotency anchor (ADR 036 Phase 4, migration 0080).
    // Required on refund_to_balance rows; points at the lesson_charge row
    // this refund offsets. NULL for every other entry type. The partial
    // UNIQUE below enforces "one refund per charge".
    refundOfLedgerId: uuid("refund_of_ledger_id").references((): AnyPgColumn => householdBalanceLedger.id),
    // Human-readable package name on package_purchase / package_bonus
    // rows ("cannonball" or "deep_end"). NULL on every other entry type,
    // and NULL on package rows written before this column existed. The
    // check below enforces the scope.
    packageTier: text("package_tier"),
    // Last four digits of the card that funded a card_topup /
    // package_purchase / package_bonus row, read from the expanded
    // payment method on the webhook's session retrieve. NULL when the
    // card wasn't resolvable (non-card payment method, retrieve did not
    // expand it, or the row pre-dates this column). Non-Stripe entry
    // types must be NULL.
    cardLast4: text("card_last4"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Amount sign and zero rules per entry type. Keeps the ledger honest
    // without relying on service-layer discipline.
    // ADR 045: migration 0114 casts entry_type to text for the
    // 'legacy_hours_import' branches so Postgres doesn't have to
    // resolve the uncommitted enum label during migrate. We DO NOT
    // mirror the ::text cast here — drizzle-kit interprets the cast
    // as drift and emits a spurious no-op migration on `db:generate`.
    // The runtime CHECK body in the DB is what the migration produced
    // (with ::text). This literal in schema.ts is the source of truth
    // for drizzle-kit's diff only; it never executes against the live
    // table.
    check(
      "balance_ledger_amount_sign_valid",
      sql`(
        (${table.entryType} IN ('card_topup', 'package_purchase', 'package_bonus', 'refund_to_balance') AND ${table.amountCents} > 0)
        OR (${table.entryType} = 'lesson_charge' AND ${table.amountCents} < 0)
        OR (${table.entryType} = 'free_lesson' AND ${table.amountCents} = 0)
        OR (${table.entryType} = 'coach_adjustment' AND ${table.amountCents} <> 0)
        -- ADR 036 Phase 8 Part B: cash-outs decrement the balance back to
        -- Stripe (cash_refund) or zero out unrefundable residual
        -- (balance_writeoff). Both land as negative amounts.
        OR (${table.entryType} IN ('cash_refund', 'balance_writeoff') AND ${table.amountCents} < 0)
        -- ADR 043: coach-written credit for a legacy out-of-band package.
        -- Positive amount (hours × 1-kid rate).
        OR (${table.entryType} = 'legacy_hours_import' AND ${table.amountCents} > 0)
      )`,
    ),
    // lesson_id must be NULL for non-lesson-scoped entry types; the
    // inverse direction (lesson-scoped entry types normally have a
    // non-null lesson_id) is enforced in the service layer via the
    // LedgerEntryInput discriminated union, so the DB check can accept
    // NULL on a lesson-scoped row too — the Phase 8 anonymization step
    // sets `lesson_id` to NULL when a lesson is torn down during account
    // deletion (ADR 036 §7, migration 0079).
    check(
      "balance_ledger_lesson_id_scope_valid",
      sql`(
        ${table.lessonId} IS NULL
        OR ${table.entryType} IN ('lesson_charge', 'refund_to_balance', 'free_lesson')
      )`,
    ),
    // stripe_checkout_session_id is present exactly for the three Stripe-paid
    // entry types (card_topup, package_purchase, package_bonus). The partial
    // UNIQUE below enforces idempotency on card_topup and package_purchase.
    check(
      "balance_ledger_stripe_session_scope_valid",
      sql`(
        -- ADR 036 Phase 8 Part B: cash_refund rows normally carry the
        -- original payment's checkout session id so the drain can
        -- reconcile a refund back to what it reverses, same as
        -- card_topup / package_purchase / package_bonus on the way in.
        -- Stop 2 relaxes this so a cash_refund MAY have a null session
        -- id when the refundable residual couldn't be matched to a live
        -- card payment (pre-ADR-036 rows, test fixtures, or cards that
        -- no longer exist) — the amount still lands as money we owe the
        -- family, resolved off platform by Jason.
        (${table.entryType} IN ('card_topup', 'package_purchase', 'package_bonus') AND ${table.stripeCheckoutSessionId} IS NOT NULL)
        OR (${table.entryType} = 'cash_refund')
        OR (${table.entryType} NOT IN ('card_topup', 'package_purchase', 'package_bonus', 'cash_refund') AND ${table.stripeCheckoutSessionId} IS NULL)
      )`,
    ),
    // Coach adjustments carry a required non-empty reason; legacy_hours_import
    // rows may carry an optional coach note; other entry types leave reason
    // null (keeps the audit story crisp — no stray notes on automated rows).
    // ADR 045: the live CHECK in the DB uses entry_type::text for the
    // legacy_hours_import branches (see migration 0114). We don't mirror
    // the cast here because drizzle-kit sees it as drift and generates a
    // spurious migration. This literal is the drizzle-kit diff input only.
    check(
      "balance_ledger_adjustment_reason_valid",
      sql`(
        (${table.entryType} = 'coach_adjustment' AND ${table.reason} IS NOT NULL AND length(trim(${table.reason})) > 0)
        OR (${table.entryType} = 'legacy_hours_import')
        OR (${table.entryType} NOT IN ('coach_adjustment', 'legacy_hours_import') AND ${table.reason} IS NULL)
      )`,
    ),
    // Refund rows must name the charge they offset; non-refund rows must
    // not (ADR 036 Phase 4). The partial UNIQUE below then guarantees
    // one refund per charge.
    check(
      "balance_ledger_refund_of_scope_valid",
      sql`(
        -- ADR 036 Phase 8 Part B: cash_refund rows normally point at the
        -- original payment via refund_of_ledger_id so the "already
        -- refunded off this payment" roll-up is a single GROUP BY. The
        -- partial UNIQUE on refund_of_ledger_id is predicated on
        -- entry_type='refund_to_balance', so cash_refund rows are
        -- outside that index and may share a target payment (one card
        -- top-up can be partially refunded across several cash-outs).
        -- Stop 2 relaxes this: a cash_refund MAY have a null refund_of
        -- link when the refundable residual could not be matched to any
        -- live payment (same shape as the stripe-session relaxation).
        (${table.entryType} = 'refund_to_balance' AND ${table.refundOfLedgerId} IS NOT NULL)
        OR (${table.entryType} = 'cash_refund')
        OR (${table.entryType} NOT IN ('refund_to_balance', 'cash_refund') AND ${table.refundOfLedgerId} IS NULL)
      )`,
    ),
    // Balance sum and per-household history view both key on household_id.
    // Compound with created_at so the history pagination sort is covered.
    index("balance_ledger_household_created_idx").on(table.householdId, table.createdAt.desc()),
    // Refund lookup reads by lesson_id; partial because live rows are only
    // the three lesson-scoped entry types.
    index("balance_ledger_lesson_idx").on(table.lessonId).where(sql`lesson_id IS NOT NULL`),
    // Webhook idempotency anchor — a second card_topup or package_purchase
    // for the same Stripe session is rejected by this unique index, even if
    // the stripe_events table's own idempotency somehow misses. package_bonus
    // is excluded from the uniqueness scope because it legitimately repeats
    // its sibling package_purchase's session id.
    uniqueIndex("balance_ledger_stripe_session_uq")
      .on(table.stripeCheckoutSessionId)
      .where(sql`entry_type IN ('card_topup', 'package_purchase')`),
    // Refund idempotency anchor — each lesson_charge row has at most one
    // refund_to_balance row offsetting it (ADR 036 Phase 4, migration
    // 0080). Enforced by the DB rather than service-layer discipline
    // alone: two concurrent refund paths pointing at the same charge
    // lose at the unique constraint and `refundLessonCharge`'s
    // ON CONFLICT DO NOTHING collapses the loser to a no-op. Scoping
    // by charge row (not by lesson) means a lesson that's been
    // charged → refunded → re-charged (duration-change reschedule) can
    // be refunded again when it's cancelled, since the second refund
    // offsets a different charge row.
    uniqueIndex("balance_ledger_refund_of_uq")
      .on(table.refundOfLedgerId)
      .where(sql`entry_type = 'refund_to_balance'`),
    // package_tier is set only on package rows. NULL is always allowed
    // because historical rows pre-date the column.
    check(
      "balance_ledger_package_tier_scope_valid",
      sql`(
        ${table.packageTier} IS NULL
        OR ${table.entryType} IN ('package_purchase', 'package_bonus')
      )`,
    ),
    // card_last4 is set only on Stripe-paid rows; must be four digits
    // when present. NULL is always allowed (historical rows and non-
    // card payment methods).
    check(
      "balance_ledger_card_last4_scope_valid",
      sql`(
        ${table.cardLast4} IS NULL
        OR (${table.entryType} IN ('card_topup', 'package_purchase', 'package_bonus') AND ${table.cardLast4} ~ '^[0-9]{4}$')
      )`,
    ),
  ],
).enableRLS();

// Primary webhook-idempotency table (ADR 036 §3). Carries only what dedup and
// debugging need; the full event payload stays on Stripe's side and is
// re-fetchable via the event id if debugging ever requires it. No card data
// of any kind.
export const stripeEvents = pgTable("stripe_events", {
  stripeEventId: text("stripe_event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  stripeCheckoutSessionId: text("stripe_checkout_session_id"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
}).enableRLS();

// Cash-out refund drain (ADR 036 Phase 8 Part B).
//
// One row per `cash_refund` ledger row. The cash-out service writes the
// ledger row + this job inside one transaction; a post-commit microtask
// kicks the drain, which claims pending rows, calls Stripe's refund API
// with `idempotency_key` set to the job's `idempotency_key`, and marks
// the row succeeded / needs_manual_handling / leaves pending on
// retryable errors. Shape mirrors `accountDeletionJobs`: atomic claim
// via `UPDATE ... RETURNING`, bounded attempts budget, exponential
// backoff on retryable failures.
export const cashRefundJobStatusEnum = pgEnum("cash_refund_job_status", [
  "pending",
  "succeeded",
  "needs_manual_handling",
]);

export const cashRefundJobs = pgTable(
  "cash_refund_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // FK to the `cash_refund` ledger row this job executes. One job per
    // ledger row; UNIQUE enforces that.
    ledgerId: uuid("ledger_id").notNull().unique().references(() => householdBalanceLedger.id),
    // Kept null-able so a later account-deletion anonymization pass can
    // null it without dropping the job row (same posture as ledger).
    householdId: uuid("household_id").references(() => households.id, { onDelete: "set null" }),
    // Nullable as of Stop 2 — when the refundable residual couldn't be
    // matched to a live card payment (pre-ADR-036 rows, test fixtures,
    // a card that no longer exists) the job lands directly at
    // status='needs_manual_handling' with no Stripe target to refund.
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    // Stripe idempotency key — UUID, used verbatim as the Stripe
    // `idempotency_key` header so a retry never double-charges.
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    // Positive cents — the refund amount sent to Stripe. The matching
    // ledger row stores the negative of this.
    amountCents: integer("amount_cents").notNull(),
    status: cashRefundJobStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    stripeRefundId: text("stripe_refund_id"),
    succeededAt: timestamp("succeeded_at", { withTimezone: true }),
    // Stop 2: coach note typed into the "Mark as refunded" modal when
    // Jason settles a needs_manual_handling job off platform. Null on
    // every drain-resolved job.
    resolutionNote: text("resolution_note"),
    // Stop 2: machine-readable short reason set when a job lands in
    // needs_manual_handling. The coach-facing banner maps this to a
    // human-safe string via `reasonForBanner`. Null while status is
    // 'pending' or on drain-succeeded rows.
    needsManualReason: text("needs_manual_reason"),
    // Stop 2: coach profile that ran POST /mark-refunded. Null on
    // every drain-resolved job. ON DELETE SET NULL so a profile scrub
    // (account deletion) doesn't cascade-delete the audit trail.
    resolvedBy: uuid("resolved_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("cash_refund_jobs_amount_positive", sql`${table.amountCents} > 0`),
    // Stop 2: once status='succeeded', succeeded_at must be populated.
    // Mirrored by the service writes on both paths (drain + mark-
    // refunded); the CHECK stops a future refactor from forgetting.
    check(
      "succeeded_requires_timestamp",
      sql`${table.status} <> 'succeeded' OR ${table.succeededAt} IS NOT NULL`,
    ),
    // Partial index on next_attempt_at — the drain filter is
    // `status='pending' AND next_attempt_at <= now()` and we want it
    // index-only on the hot path.
    index("cash_refund_jobs_drain_idx")
      .on(table.nextAttemptAt)
      .where(sql`status = 'pending'`),
  ],
).enableRLS();

export const accountDeletionJobs = pgTable(
  "account_deletion_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // No FK to profiles.id, by design. The deletion transaction
    // scrubs the profile row (null-ing identity fields, setting
    // disabledAt) and inserts this job row in the same tx; post-commit
    // microtasks then hard-delete the Supabase auth user. A FK would
    // force a choice between deleting the profile row (breaking the
    // scrub-and-retain audit model) or keeping it alive long enough
    // to satisfy the constraint. Instead, profile_id is a stand-alone
    // UUID the drain uses for logging only. Diagnostic joins back to
    // profiles will silently return nulls once the profile row is
    // eventually removed — expected and not a bug.
    profileId: uuid("profile_id"),
    authUserId: uuid("auth_user_id").notNull(),
    scope: text("scope").notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    // Lesson ids this deletion anonymized (past lessons still in Google
    // Calendar need patching, future ones need deleting). Captured at
    // deletion time because the anonymization itself nulled the ties
    // back to the household — the retry drain needs an authoritative
    // list to walk. Empty for 'leave' scope and for solo deletions
    // whose household owned no lessons.
    anonymizedLessonIds: uuid("anonymized_lesson_ids").array().notNull().default(sql`'{}'::uuid[]`),
    // Earliest time this row is eligible for the retry drain. Null
    // means immediately eligible (fresh insert, pre-0071 rows). The
    // drain sets this to now() + exponential backoff on real errors,
    // or now() + a short pause when the calendar step is blocked on
    // a disconnected Google integration. See the backoff constants
    // in services/accountDeletion/retry.ts.
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdateFn(() => new Date()),
  },
  (table) => [
    check(
      "account_deletion_jobs_scope_valid",
      sql`${table.scope} IN ('solo', 'leave')`,
    ),
    check(
      "account_deletion_jobs_status_valid",
      sql`${table.status} IN ('pending', 'completed', 'failed')`,
    ),
    // Partial index on next_attempt_at, which is what the retry drain's
    // WHERE/ORDER BY hits (services/accountDeletion/retry.ts). Rows at
    // status='pending' are only candidate when next_attempt_at <= now,
    // and the drain picks the earliest-eligible row first.
    index("account_deletion_jobs_pending_idx")
      .on(table.nextAttemptAt.asc())
      .where(sql`status = 'pending'`),
  ],
).enableRLS();

// ── User policy acceptances (ADR 036 Phase 8 Part B Stop 3) ─────────────────
//
// Append-only record of every (user, policy, version) acceptance. The custom
// trigger from migration 0084 rejects every UPDATE and DELETE except the
// non-null → NULL transition on user_id used by the account-deletion
// anonymization step (same posture as household_balance_ledger per
// migration 0079). user_id is nullable solely to carry anonymized rows.
//
// NOTE: intentionally no `updated_at`, even though the add-db-table skill
// recommends one on every new table. The trigger blocks every `UPDATE`
// outside the one-shot anonymization carve-out, so there is no second
// write to timestamp. Adding the column would be dead state at best and
// misleading at worst (readers would assume rows can change).
export const userPolicyAcceptances = pgTable(
  "user_policy_acceptances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Nullable only to carry rows after account deletion — the row
    // survives for audit; identity nulled by the anonymization step.
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    policySlug: text("policy_slug").notNull(),
    version: text("version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "user_policy_acceptances_slug_valid",
      sql`${table.policySlug} IN ('terms', 'privacy', 'payments_refund')`,
    ),
    check(
      "user_policy_acceptances_source_valid",
      sql`${table.source} IN ('signup', 'reaccept_prompt')`,
    ),
    index("user_policy_acceptances_user_policy_accepted_at_idx")
      .on(table.userId, table.policySlug, table.acceptedAt.desc()),
    // A given user accepts a given policy version at most once. A rapid
    // double-submit on the /policy-updated interstitial is a no-op via
    // the application-level onConflictDoNothing against this index.
    // Anonymized rows carry user_id=NULL and Postgres treats NULLs as
    // distinct in a UNIQUE, so the account-deletion anonymization path
    // isn't affected.
    uniqueIndex("user_policy_acceptances_user_slug_version_uniq")
      .on(table.userId, table.policySlug, table.version),
  ],
).enableRLS();

