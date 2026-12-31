import { z } from "zod";
import { AgeGroupSchema } from "../lib/ageGroup";

import { CourseSchema, PersonalBestSchema, SwimStrokeSchema } from "./meets";
import { SexSchema } from "./swimmer";

export const StandardSetKindSchema = z.enum(["levels", "qualifying"]);
export type StandardSetKind = z.infer<typeof StandardSetKindSchema>;

// Age group inside a set, as returned by the standards-sets listing. The
// new-meet form uses `label` on the who's-swimming checklist chips and
// `minAge`/`maxAge` to place a swimmer in the right bracket on the meet's
// first day without a second roundtrip.
export const StandardSetAgeGroupSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  label: z.string().min(1),
  minAge: z.number().int().nullable(),
  maxAge: z.number().int().nullable(),
  displayOrder: z.number().int(),
});
export type StandardSetAgeGroupSummary = z.infer<typeof StandardSetAgeGroupSummarySchema>;

// Public-facing summary of a standard set for pickers and chip rendering.
// `validFrom` / `validTo` are ISO dates; the server filters the picker list
// to sets whose validity window contains the meet's first day.
export const StandardSetSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
});
export type StandardSetSummary = z.infer<typeof StandardSetSummarySchema>;

export const StandardSetListResponseSchema = z.object({
  sets: z.array(StandardSetSummarySchema),
});
export type StandardSetListResponse = z.infer<typeof StandardSetListResponseSchema>;

// ── Meet entries ──────────────────────────────────────────────────────────────

export const MeetEntryResponseSchema = z.object({
  id: z.string().uuid(),
  meetId: z.string().uuid(),
  swimmerId: z.string().uuid(),
  createdAt: z.string(),
});
export type MeetEntryResponse = z.infer<typeof MeetEntryResponseSchema>;

export const MeetEntriesResponseSchema = z.object({
  entries: z.array(MeetEntryResponseSchema),
  // Swimmers with a saved swim here. They can't be taken off the list.
  swimmerIdsWithTimes: z.array(z.string().uuid()),
});
export type MeetEntriesResponse = z.infer<typeof MeetEntriesResponseSchema>;

// Full replacement: the server deletes any current entries for the meet and
// inserts the given swimmerIds (deduped). Leaving out a swimmer who has a
// swim at the meet is refused.
export const ReplaceMeetEntriesBodySchema = z.object({
  swimmerIds: z.array(z.string().uuid()),
});
export type ReplaceMeetEntriesBody = z.infer<typeof ReplaceMeetEntriesBodySchema>;

// ── Standard set detail (levels + age groups + cuts) ─────────────────────────

export const StandardSetLevelDetailSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  displayOrder: z.number().int(),
});
export type StandardSetLevelDetail = z.infer<typeof StandardSetLevelDetailSchema>;

export const StandardCutRowSchema = z.object({
  id: z.string().uuid(),
  levelId: z.string().uuid(),
  ageGroupId: z.string().uuid(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  sex: SexSchema,
  cutTimeHundredths: z.number().int().positive(),
});
export type StandardCutRow = z.infer<typeof StandardCutRowSchema>;

// Full set with levels, age groups, and every cut row. Used by the
// enter-times screen to compute level + next-cut chips entirely on the
// client as the coach types.
export const StandardSetDetailSchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  levels: z.array(StandardSetLevelDetailSchema),
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
  cuts: z.array(StandardCutRowSchema),
});
export type StandardSetDetail = z.infer<typeof StandardSetDetailSchema>;

// ── Per-swimmer age group for a meet ─────────────────────────────────────────

// Server computes the age group each swimmer falls into for the meet's set,
// using the real birthDate against the meet's first day. `ageGroupKey` is
// null when the swimmer's age on that day is outside every bracket in the
// set (the client still shows the swimmer, just without a bracket label).
// This exists so the enter-times screen doesn't have to approximate a
// birthdate from birthMonthYear, which flips the wrong way during the
// birth month itself.
export const MeetSwimmerAgeGroupRowSchema = z.object({
  swimmerId: z.string().uuid(),
  ageGroupKey: z.string().min(1).nullable(),
});
export type MeetSwimmerAgeGroupRow = z.infer<typeof MeetSwimmerAgeGroupRowSchema>;

export const MeetSwimmerAgeGroupsResponseSchema = z.object({
  rows: z.array(MeetSwimmerAgeGroupRowSchema),
});
export type MeetSwimmerAgeGroupsResponse = z.infer<typeof MeetSwimmerAgeGroupsResponseSchema>;

// ── PBs before a meet ────────────────────────────────────────────────────────

// Per-swimmer PBs excluding swims at a given meet. Powers the "PB going in"
// label and the live level/gap chips on the enter-times screen.
export const PbsBeforeMeetRowSchema = z.object({
  swimmerId: z.string().uuid(),
  personalBests: z.array(PersonalBestSchema),
  // Events from the swimmer's previous meet, for the "Swam last time" buttons.
  lastMeetEvents: z.array(
    z.object({
      eventDistance: z.number().int().positive(),
      eventStroke: SwimStrokeSchema,
    }),
  ),
});
export type PbsBeforeMeetRow = z.infer<typeof PbsBeforeMeetRowSchema>;

export const PbsBeforeMeetResponseSchema = z.object({
  rows: z.array(PbsBeforeMeetRowSchema),
});
export type PbsBeforeMeetResponse = z.infer<typeof PbsBeforeMeetResponseSchema>;

// ── Per-swimmer meet save (atomic creates + patches + deletes) ───────────────

// A new row the coach is saving for the first time at this meet. Shape
// mirrors `CreateMeetSwimsBatchRowSchema` but omits swimmerId / swumOn —
// both are fixed by the endpoint's params and the meet's start date.
export const SaveSwimmerMeetCreateRowSchema = z
  .object({
    eventDistance: z.number().int().positive(),
    eventStroke: SwimStrokeSchema,
    course: CourseSchema,
    timeString: z.string().min(1).optional(),
    isDq: z.boolean().optional(),
  })
  .refine(
    (row) => row.isDq === true || (row.timeString !== undefined && row.timeString.length > 0),
    { message: "time_required_unless_dq", path: ["timeString"] },
  );
export type SaveSwimmerMeetCreateRow = z.infer<typeof SaveSwimmerMeetCreateRowSchema>;

// An already-saved swim being edited. `swimId` must point at a swim
// belonging to this (meet, swimmer). `eventDistance` + `eventStroke` let
// the coach fix a mistagged event (e.g. 50 Free → 50 Back) without
// deleting and re-adding.
export const SaveSwimmerMeetPatchRowSchema = z
  .object({
    swimId: z.string().uuid(),
    eventDistance: z.number().int().positive().optional(),
    eventStroke: z.enum(["free", "back", "breast", "fly", "im"]).optional(),
    timeString: z.string().min(1).optional(),
    isDq: z.boolean().optional(),
  })
  .refine(
    (row) =>
      row.timeString !== undefined ||
      row.isDq !== undefined ||
      row.eventDistance !== undefined ||
      row.eventStroke !== undefined,
    { message: "patch_requires_field" },
  );
export type SaveSwimmerMeetPatchRow = z.infer<typeof SaveSwimmerMeetPatchRowSchema>;

// Full-screen save body. Server applies deletes, then patches, then creates
// inside one DB transaction; any failure rolls back the whole request and
// returns the per-row error so the UI can flag it.
export const SaveSwimmerMeetBodySchema = z.object({
  deleteSwimIds: z.array(z.string().uuid()),
  patches: z.array(SaveSwimmerMeetPatchRowSchema),
  creates: z.array(SaveSwimmerMeetCreateRowSchema),
});
export type SaveSwimmerMeetBody = z.infer<typeof SaveSwimmerMeetBodySchema>;

export const SaveSwimmerMeetRowErrorSchema = z.object({
  phase: z.enum(["delete", "patch", "create"]),
  index: z.number().int().nonnegative(),
  error: z.string(),
});
export type SaveSwimmerMeetRowError = z.infer<typeof SaveSwimmerMeetRowErrorSchema>;

export const SaveSwimmerMeetResponseSchema = z.object({
  deleted: z.number().int().nonnegative(),
  patched: z.number().int().nonnegative(),
  created: z.number().int().nonnegative(),
});
export type SaveSwimmerMeetResponse = z.infer<typeof SaveSwimmerMeetResponseSchema>;

export const SaveSwimmerMeetErrorResponseSchema = z.object({
  error: z.literal("save_validation_failed"),
  rowErrors: z.array(SaveSwimmerMeetRowErrorSchema),
});
export type SaveSwimmerMeetErrorResponse = z.infer<typeof SaveSwimmerMeetErrorResponseSchema>;

// ── Meet results page (GET /coach/meets/:id/results) ─────────────────────────

// One event row on a swimmer's results card. Every "would the coach see
// this?" decision is pre-computed on the server: the UI just renders.
export const MeetResultEventRowSchema = z.object({
  swimId: z.string().uuid(),
  eventDistance: z.number().int().positive(),
  eventStroke: z.enum(["free", "back", "breast", "fly", "im"]),
  course: z.enum(["scy", "scm", "lcm"]),
  timeHundredths: z.number().int().nullable(),
  // "34.12", "1:02.34", "DQ", or "DQ · 34.12"
  timeString: z.string(),
  isDq: z.boolean(),
  // PB going in: the swimmer's best for this (event, stroke, course) across
  // meet swims BEFORE this meet, DQs excluded. Null = first time swum.
  pbBeforeTimeHundredths: z.number().int().nullable(),
  pbBeforeTimeString: z.string().nullable(),
  // Beat the PB going in. False for DQs, slower or equal swims, and first
  // swims, which have their own flag.
  isPb: z.boolean(),
  isFirstSwim: z.boolean(),
  // The best cut this swim reached, and whether the swimmer had it already.
  cutName: z.string().nullable(),
  isNewCut: z.boolean(),
  nextCutName: z.string().nullable(),
  nextCutSecondsAway: z.number().nullable(),
});
export type MeetResultEventRow = z.infer<typeof MeetResultEventRowSchema>;

// The same counts for one swimmer, the whole meet, and the meets list. First
// swims are counted apart from PBs.
const MeetOutcomeCountsSchema = z.object({
  pbCount: z.number().int().nonnegative(),
  newCutCount: z.number().int().nonnegative(),
  firstSwimCount: z.number().int().nonnegative(),
  dqCount: z.number().int().nonnegative(),
});

// Coach-only: the results endpoint is mounted under requireCoach, so the
// full last name is permitted per docs/accounts.md. Do not reuse this
// shape in a public-facing payload — strip lastName to a last initial
// first, the way the public leaderboard does it.
export const MeetResultSwimmerCardSchema = MeetOutcomeCountsSchema.extend({
  swimmerId: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  sex: SexSchema,
  // By age on the meet's first day; null for adults.
  ageGroup: AgeGroupSchema.nullable(),
  events: z.array(MeetResultEventRowSchema),
});
export type MeetResultSwimmerCard = z.infer<typeof MeetResultSwimmerCardSchema>;

// One "Closest to a cut" line. Coach-only, like MeetResultSwimmerCardSchema.
export const MeetResultClosestCutSchema = z.object({
  swimmerId: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  eventDistance: z.number().int().positive(),
  eventStroke: z.enum(["free", "back", "breast", "fly", "im"]),
  cutName: z.string(),
  secondsAway: z.number(),
});
export type MeetResultClosestCut = z.infer<typeof MeetResultClosestCutSchema>;

// `swimmerCount` is everyone on the meet's list plus anyone with a swim;
// `enteredCount` is how many of them have at least one swim.
export const MeetResultSummarySchema = MeetOutcomeCountsSchema.extend({
  swimCount: z.number().int().nonnegative(),
  swimmerCount: z.number().int().nonnegative(),
  enteredCount: z.number().int().nonnegative(),
});
export type MeetResultSummary = z.infer<typeof MeetResultSummarySchema>;

export const MeetResultsResponseSchema = z.object({
  meet: z.object({
    id: z.string().uuid(),
    name: z.string(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    course: z.enum(["scy", "scm", "lcm"]),
    standardSetId: z.string().uuid(),
    standardSetName: z.string(),
  }),
  summary: MeetResultSummarySchema,
  swimmers: z.array(MeetResultSwimmerCardSchema),
  closestToCut: z.array(MeetResultClosestCutSchema),
});
export type MeetResultsResponse = z.infer<typeof MeetResultsResponseSchema>;

// ── Swimmer times-view (GET /coach/swimmers/:id/times-view) ──────────────────
//
// Per-swimmer standards view: all courses they've swum in, with per-event
// best times and side-by-side chips for every standard set that's currently
// valid and whose age brackets contain the swimmer today. Age groups are
// resolved on the server using the swimmer's birthDate, which is NOT
// returned in the payload — `ageGroupLabel` / `ageTodayLabel` are the only
// derived strings that leave the server.

// One applicable set within a course block, per the swimmer's age today.
// `kind` + `ageGroupLabel` come up in the header strip; the per-event chips
// embed the set reference so we don't repeat the whole structure in each
// EventCard entry.
export const TimesViewSetSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ageGroupKey: z.string().min(1).nullable(),
  // Rendered label for the chip strip: "Girls 10 & under" or "Boys 11-12";
  // null when the swimmer's age today falls outside every bracket in the
  // set (the UI still lists the set, just without a bracket label).
  ageGroupLabel: z.string().nullable(),
  // When set, the swimmer moves into a new age bracket within the 60-day
  // window. The UI renders "Ages up to <nextAgeGroupLabel> on <birthdayFormatted>".
  // `birthday` is ISO yyyy-mm-dd so the client formats it in the LA zone,
  // same as the rest of the app.
  agingUp: z
    .object({
      nextAgeGroupLabel: z.string().min(1),
      birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .nullable(),
});
export type TimesViewSetSummary = z.infer<typeof TimesViewSetSummarySchema>;

// Per-set chip for an event card. Every "what does the coach see here?"
// branch is pre-decided on the server:
//   hasCut = false                → "No <set name> cut for <ageGroupLabel>"
//   kind === "levels"             → `reachedLevelName` (badge) + next-cut + bar
//   kind === "qualifying"         → `qualifiedLevelName` XOR `secondsAwayToQualify`
// `progressPercent` already clamps 0..100 so the client can style the bar
// without computing anything.
export const TimesViewCutLineSchema = z.object({
  levelName: z.string(),
  cutHundredths: z.number().int(),
  cutString: z.string(),
});
export type TimesViewCutLine = z.infer<typeof TimesViewCutLineSchema>;

export const TimesViewEventSetChipSchema = z.object({
  setId: z.string().uuid(),
  setKind: StandardSetKindSchema,
  // False when no cut row exists for (ageGroup, event, stroke, course, sex)
  // in this set. Distinct from "below B": the cut doesn't exist at all.
  hasCut: z.boolean(),

  // Levels sets only (null for qualifying or no-cut).
  reachedLevelName: z.string().nullable(),
  nextLevelName: z.string().nullable(),
  nextLevelCutHundredths: z.number().int().nullable(),
  nextLevelCutString: z.string().nullable(),
  // Previous cut (the one the swimmer already passed) for the progress bar's
  // lower bound. Null when the swimmer hasn't yet reached any cut — the bar
  // is then omitted and only the "X.XX s to <level>" chip renders.
  previousLevelCutHundredths: z.number().int().nullable(),
  previousLevelCutString: z.string().nullable(),
  secondsAwayToNext: z.number().nullable(),
  // 0..100 clamped. Null when either endpoint is missing (no reached, or
  // reached everything). Computed as (prevCut - pb) / (prevCut - nextCut).
  progressPercent: z.number().nullable(),

  // Qualifying sets only.
  qualifiedLevelName: z.string().nullable(),
  qualifiedCutHundredths: z.number().int().nullable(),
  qualifiedCutString: z.string().nullable(),
  secondsAwayToQualify: z.number().nullable(),

  // Every cut this set has for the event, slowest first. Feeds the time
  // standards drawer.
  ladder: z.array(TimesViewCutLineSchema),

  // Horizontal cut lines for the progress chart. Pre-computed on the
  // server so the client renders without re-running cut logic:
  //   levels set       → up to 3 lines (reached + next 1-2 above PB).
  //                      If the swimmer hasn't reached any cut, up to the
  //                      three slowest levels that exist for this event.
  //   qualifying set   → the single cut (one line), when present.
  // Empty array when hasCut === false. Ordered slowest-first so the
  // client can lay them out top-to-bottom with the fastest cut on top.
  chartCutLines: z.array(
    z.object({
      levelName: z.string().min(1),
      cutHundredths: z.number().int().positive(),
      cutString: z.string().min(1),
    }),
  ),
});
export type TimesViewEventSetChip = z.infer<typeof TimesViewEventSetChipSchema>;

// One row on a swimmer's meet history under an event card.
export const TimesViewHistoryRowSchema = z.object({
  swimId: z.string().uuid(),
  meetId: z.string().uuid().nullable(),
  meetName: z.string().nullable(),
  swumOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeHundredths: z.number().int().nullable(),
  timeString: z.string(),
  isDq: z.boolean(),
  // True when this swim beat every earlier one in this event and course. DQs
  // are left out, and a first swim is never a PB because it beat nothing.
  isPb: z.boolean(),
  // "BB", "A", etc. — a single new-cut label earned on this swim relative
  // to the swimmer's prior swims in the primary levels set. Null if none.
  newCutLabel: z.string().nullable(),
});
export type TimesViewHistoryRow = z.infer<typeof TimesViewHistoryRowSchema>;

export const TimesViewEventCardSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  // All four `best*` fields are null when the swimmer has only DQ swims in
  // this (event, course): there's no PB yet, but the card still renders
  // the event name and the DQ history so the coach sees the attempt.
  // `perSet` is empty in that case too — chip logic has no PB to match.
  bestTimeHundredths: z.number().int().nullable(),
  bestTimeString: z.string().nullable(),
  bestMeetId: z.string().uuid().nullable(),
  bestMeetName: z.string().nullable(),
  bestSwumOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  perSet: z.array(TimesViewEventSetChipSchema),
  history: z.array(TimesViewHistoryRowSchema),
});
export type TimesViewEventCard = z.infer<typeof TimesViewEventCardSchema>;

// Focus-cut line under the course block: "0.83 s to A" for 50 Free.
// `label` is pre-rendered by the shared helper so the UI can show it as-is.
export const TimesViewFocusEventSchema = z.object({
  setId: z.string().uuid(),
  setName: z.string(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  label: z.string(),
  secondsAway: z.number(),
  percentAway: z.number(),
});
export type TimesViewFocusEvent = z.infer<typeof TimesViewFocusEventSchema>;

export const TimesViewCourseBlockSchema = z.object({
  course: CourseSchema,
  swimCount: z.number().int().nonnegative(),
  sets: z.array(TimesViewSetSummarySchema),
  events: z.array(TimesViewEventCardSchema),
  focusEvents: z.array(TimesViewFocusEventSchema),
});
export type TimesViewCourseBlock = z.infer<typeof TimesViewCourseBlockSchema>;

export const TimesViewResponseSchema = z.object({
  swimmer: z.object({
    id: z.string().uuid(),
    firstName: z.string(),
    // Shared by the coach route (/coach/swimmers/:id/times-view) and the
    // parent mirror (/swimmers/:id/times-view). Full last name is OK on
    // both: the coach view is role-gated and the parent view is
    // household-gated, so a parent only ever sees their own swimmer's
    // name here. See docs/accounts.md.
    lastName: z.string(),
    sex: SexSchema,
    // "10 & under" / "11-12": labelled against the primary (USA Swimming)
    // set using the swimmer's age TODAY, not on any meet date. The UI's
    // header strip shows "Girls 10 & under" by combining with `sex`.
    ageTodayLabel: z.string().nullable(),
  }),
  // Default course the toggle lands on — the course with the most non-DQ
  // meet swims. Tie-break: SCY > SCM > LCM (US-biased; matches the roster).
  defaultCourse: CourseSchema,
  courses: z.array(TimesViewCourseBlockSchema),
});
export type TimesViewResponse = z.infer<typeof TimesViewResponseSchema>;

// ── Coach times board (GET /coach/times-board) ───────────────────────────────
//
// Everything on the Meets > Times tab for one cut set. Coach-only (mounted
// under requireCoach), so full last names are fine. Birth dates aren't
// sent as such, but an age plus an upcoming birthday gives one away: keep this
// response coach-only.

export const TimesBoardLeagueFilterSchema = z.enum(["all", "club", "summer_league"]);
export type TimesBoardLeagueFilter = z.infer<typeof TimesBoardLeagueFilterSchema>;

export const TimesBoardRangeSchema = z.enum(["30d", "3m", "12m", "all"]);
export type TimesBoardRange = z.infer<typeof TimesBoardRangeSchema>;

export const DEFAULT_TIMES_BOARD_RANGE: TimesBoardRange = "3m";

export const TimesBoardLeagueOptionSchema = z.object({
  key: TimesBoardLeagueFilterSchema,
  label: z.string().min(1),
  swimmerCount: z.number().int().nonnegative(),
});
export type TimesBoardLeagueOption = z.infer<typeof TimesBoardLeagueOptionSchema>;

// A cut set valid today.
export const TimesBoardSetOptionSchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
});
export type TimesBoardSetOption = z.infer<typeof TimesBoardSetOptionSchema>;

export const TimesBoardMostRecentMeetPbsTileSchema = z.object({
  meetId: z.string().uuid(),
  meetName: z.string().min(1),
  pbCount: z.number().int().nonnegative(),
});
export type TimesBoardMostRecentMeetPbsTile = z.infer<
  typeof TimesBoardMostRecentMeetPbsTileSchema
>;

export const TimesBoardAgeGroupSchema = z.object({
  key: z.string().min(1),
  // "Girls 9-10"
  label: z.string().min(1),
});
export type TimesBoardAgeGroup = z.infer<typeof TimesBoardAgeGroupSchema>;

// The next cut a best time is aiming for.
export const TimesBoardNextCutSchema = z.object({
  name: z.string().min(1),
  secondsAway: z.number().positive(),
  // 0 to 100. From the cut already reached, or from nothing when there is none.
  progressPercent: z.number().min(0).max(100),
});
export type TimesBoardNextCut = z.infer<typeof TimesBoardNextCutSchema>;

// One swimmer's fastest legal swim in one event and course.
export const TimesBoardBestSchema = z.object({
  swimmerId: z.string().uuid(),
  firstName: z.string().min(1),
  lastName: z.string(),
  age: z.number().int().nonnegative(),
  ageGroup: TimesBoardAgeGroupSchema,
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  timeHundredths: z.number().int().positive(),
  meetName: z.string().nullable(),
  swumOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Null when no cut is reached.
  cutName: z.string().nullable(),
  // Null at the top cut, and when the set has no cut for this event.
  nextCut: TimesBoardNextCutSchema.nullable(),
});
export type TimesBoardBest = z.infer<typeof TimesBoardBestSchema>;

export const TimesBoardNewCutSchema = z.object({
  swimId: z.string().uuid(),
  swimmerId: z.string().uuid(),
  firstName: z.string().min(1),
  lastName: z.string(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  swumOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cutName: z.string().min(1),
});
export type TimesBoardNewCut = z.infer<typeof TimesBoardNewCutSchema>;

export const TimesBoardAgingUpRowSchema = z.object({
  swimmerId: z.string().uuid(),
  firstName: z.string().min(1),
  lastName: z.string(),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // "Girls 11-12"
  nextAgeGroupLabel: z.string().min(1),
  // What the birthday changes, or null when there is nothing to say:
  //   "50 Free A cut moves from 33.29 to 32.19"
  //   "Get BB in 50 Back before then"
  note: z.string().nullable(),
});
export type TimesBoardAgingUpRow = z.infer<typeof TimesBoardAgingUpRowSchema>;

export const CoachTimesBoardResponseSchema = z.object({
  filters: z.object({
    standardSets: z.array(TimesBoardSetOptionSchema),
    leagues: z.array(TimesBoardLeagueOptionSchema),
    selectedLeague: TimesBoardLeagueFilterSchema,
    selectedRange: TimesBoardRangeSchema,
  }),
  // The set everything is measured against. An unknown or expired set falls
  // back to USA Swimming; null when no set is valid today.
  set: TimesBoardSetOptionSchema.extend({ kind: StandardSetKindSchema }).nullable(),
  summary: z.object({
    // Over the selected range.
    newCuts: z.object({
      cutCount: z.number().int().nonnegative(),
      swimmerCount: z.number().int().nonnegative(),
    }),
    withinOneSecondCount: z.number().int().nonnegative(),
    mostRecentMeetPbs: TimesBoardMostRecentMeetPbsTileSchema.nullable(),
  }),
  // The age groups that have a best time, youngest first, girls then boys.
  ageGroups: z.array(TimesBoardAgeGroupSchema),
  bests: z.array(TimesBoardBestSchema),
  // The newest in the selected range.
  recentNewCuts: z.array(TimesBoardNewCutSchema),
  agingUpSoon: z.array(TimesBoardAgingUpRowSchema),
});
export type CoachTimesBoardResponse = z.infer<typeof CoachTimesBoardResponseSchema>;

export const CoachTimesBoardQuerySchema = z.object({
  league: TimesBoardLeagueFilterSchema.optional(),
  // The set's key: `?set=usa-swimming` or `?set=isl`.
  set: z.string().min(1).optional(),
  range: TimesBoardRangeSchema.optional(),
});
export type CoachTimesBoardQuery = z.infer<typeof CoachTimesBoardQuerySchema>;

// ── /coach/standards ─────────────────────────────────────────────────────────
//
// Coach-only and read-only: pick a set, course, age group and sex, see the
// grid of cuts (rows = events, columns = levels, or a single column for a
// `qualifying` set).

// Available courses the set has any cut for. Paired with the set in the
// `/coach/standards/sets` list so the UI can lock out courses with zero
// cuts (e.g., ISL may only publish SCY cuts for now).
export const StandardsAdminSetSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  availableCourses: z.array(CourseSchema),
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
  levels: z.array(StandardSetLevelDetailSchema),
});
export type StandardsAdminSetSummary = z.infer<typeof StandardsAdminSetSummarySchema>;

export const StandardsAdminSetsResponseSchema = z.object({
  sets: z.array(StandardsAdminSetSummarySchema),
});
export type StandardsAdminSetsResponse = z.infer<typeof StandardsAdminSetsResponseSchema>;

// `cutTimeString` is rendered on the server with the shared formatter.
export const StandardsAdminCutCellSchema = z.object({
  id: z.string().uuid(),
  levelId: z.string().uuid(),
  levelName: z.string().min(1),
  cutTimeHundredths: z.number().int().positive(),
  cutTimeString: z.string().min(1),
});
export type StandardsAdminCutCell = z.infer<typeof StandardsAdminCutCellSchema>;

// One row of the grid: an event + its cells keyed by levelId. Only levels
// that have a cut row for this (event, course, age group, sex) appear — a
// missing cell is a hole in the published standards, not a blank to fill in.
export const StandardsAdminGridRowSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  eventLabel: z.string().min(1),
  cellsByLevelId: z.record(z.string().uuid(), StandardsAdminCutCellSchema),
});
export type StandardsAdminGridRow = z.infer<typeof StandardsAdminGridRowSchema>;

export const StandardsAdminGridResponseSchema = z.object({
  set: StandardsAdminSetSummarySchema,
  ageGroup: StandardSetAgeGroupSummarySchema,
  course: CourseSchema,
  sex: SexSchema,
  // Sorted slow→fast by `displayOrder` so the table header reads B/BB/A/AA/
  // AAA/AAAA left to right. For a `qualifying` set this is a one-element
  // array and the table collapses to a single column.
  levels: z.array(StandardSetLevelDetailSchema),
  rows: z.array(StandardsAdminGridRowSchema),
});
export type StandardsAdminGridResponse = z.infer<typeof StandardsAdminGridResponseSchema>;

export const StandardsAdminGridQuerySchema = z.object({
  setId: z.string().uuid(),
  course: CourseSchema,
  ageGroupId: z.string().uuid(),
  sex: SexSchema,
});
export type StandardsAdminGridQuery = z.infer<typeof StandardsAdminGridQuerySchema>;

// GET /coach/standards/by-age-group: a qualifying set has one time per event
// and age group, so every age group fits in one table for girls and one for
// boys. An age group that doesn't swim an event has no entry for it.
export const StandardsByAgeGroupQuerySchema = z.object({
  setId: z.string().uuid(),
  course: CourseSchema,
});
export type StandardsByAgeGroupQuery = z.infer<typeof StandardsByAgeGroupQuerySchema>;

export const StandardsByAgeGroupRowSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  eventLabel: z.string().min(1),
  cutTimeByAgeGroupId: z.record(z.string().uuid(), z.string().min(1)),
});
export type StandardsByAgeGroupRow = z.infer<typeof StandardsByAgeGroupRowSchema>;

export const StandardsByAgeGroupResponseSchema = z.object({
  course: CourseSchema,
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
  rows: z.object({
    female: z.array(StandardsByAgeGroupRowSchema),
    male: z.array(StandardsByAgeGroupRowSchema),
  }),
});
export type StandardsByAgeGroupResponse = z.infer<
  typeof StandardsByAgeGroupResponseSchema
>;
