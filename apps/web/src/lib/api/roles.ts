// Role boundary registry.
//
// Each entry is the exported name of a `fetch*` helper in lib/api that
// targets an endpoint behind one of the API's role middlewares
// (`requireParent` or the coach session gate under `/coach/*`). Importing
// a coach-only fetcher from a parent page (or vice versa) crashes the
// page at render time with a user-visible "We couldn't load this page"
// — the coach reschedule bug Jason flagged was exactly this. The
// roleBoundary unit test fails CI any time a coach-side file imports a
// `PARENT_ONLY_FETCHERS` name or a parent-side file imports a
// `COACH_ONLY_FETCHERS` name.
//
// Adding a new fetcher: pick the role it targets and add its name here.
// Shared fetchers (e.g. `/me`) don't go in either list and aren't
// policed by the guard. Keep each list conservative — a wrong entry
// would flag legitimate code.

// Parent-only fetchers — their underlying endpoint is gated by
// requireParent on the API side.
export const PARENT_ONLY_FETCHERS: readonly string[] = [
  "fetchLocations",
  "fetchParentPoolClosures",
  "fetchParentPoolClosuresYearly",
];

// Coach-only fetchers — their underlying endpoint lives under `/coach/*`
// and requires a coach session.
export const COACH_ONLY_FETCHERS: readonly string[] = [
  "fetchCoachLocations",
  "fetchCoachLesson",
  "fetchCoachBatch",
  "fetchCoachFamilyHomePools",
  "fetchCoachHouseholds",
  "fetchCoachSchedule",
  "fetchCoachWeekSchedule",
  "fetchCoachStats",
  "fetchLessonNotes",
  "fetchPoolClosures",
  "fetchPoolClosuresYearly",
  "fetchCoachSwimmerDetail",
  "fetchSkillCategories",
  "fetchScreens",
  "fetchSwimmerSkills",
  "fetchCoachEvaluationsToFinish",
];
