// Pure scoring helpers for the Skills-tab Strokes card. Kept in a plain
// module (no "use server" / "use client" directive) so the component can
// import it and the unit tests can exercise it without React.
//
// Two scoring modes:
//   * Coach grades — average of the matching screen-group rollup. IM axis
//     reads from the `im-turns` screen group because that's the only
//     IM-specific rollup the server emits (SCREEN_SECTIONS: IM Turns owns
//     im-fly-to-back, im-back-to-breast-*, im-breast-to-free). The other
//     four strokes read from the per-stroke screen rollup.
//   * Meet times — cuts reached + fractional progress toward the next cut
//     in the primary "levels" set for this course, picking the event where
//     the swimmer has reached the highest level (tie-break: closer to next).

import type {
  ParentScoreHistoryResponse,
  SwimStroke,
  TimesViewCourseBlock,
  TimesViewEventCard,
  TimesViewEventSetChip,
} from "@swim-app/shared";

export const STROKE_ORDER: readonly SwimStroke[] = [
  "free",
  "back",
  "breast",
  "fly",
  "im",
];

export const STROKE_LABELS: Record<SwimStroke, string> = {
  free: "Freestyle",
  back: "Backstroke",
  breast: "Breaststroke",
  fly: "Butterfly",
  im: "IM",
};

// Screen-group slug that feeds each stroke axis in Coach grades mode.
// IM has no stroke-dedicated screen; `im-turns` is the one place IM shows
// up in the evaluate flow, so that's what rolls up here.
const COACH_SCREEN_BY_STROKE: Record<SwimStroke, string> = {
  free: "freestyle",
  back: "backstroke",
  breast: "breaststroke",
  fly: "butterfly",
  im: "im-turns",
};

export interface CoachGradeAxis {
  stroke: SwimStroke;
  // 1..5, null when the rollup is missing or every skill is unrated.
  average: number | null;
  assessedCount: number;
  totalCount: number;
}

type ScreenRollup =
  ParentScoreHistoryResponse["points"][number]["screenGroupRollups"][number];

export function strokeAxesFromCoachGrades(rollups: ScreenRollup[]): CoachGradeAxis[] {
  return STROKE_ORDER.map((stroke) => {
    const slug = COACH_SCREEN_BY_STROKE[stroke];
    const rollup = rollups.find((candidate) => candidate.screenSlug === slug);
    return {
      stroke,
      average: rollup?.average ?? null,
      assessedCount: rollup?.assessedCount ?? 0,
      totalCount: rollup?.totalCount ?? 0,
    };
  });
}

// Cut levels in motivational order. B through AA covers the default radar
// scale; AAA / AAAA only kick in when someone has passed AA.
export const CUT_LEVELS = ["B", "BB", "A", "AA", "AAA", "AAAA"] as const;
export type CutLevelName = (typeof CUT_LEVELS)[number];

// 0 = no cuts reached, 1 = reached B, 2 = reached BB, …, 6 = reached AAAA.
export function cutLevelIndex(name: string | null | undefined): number {
  if (!name) return 0;
  const index = CUT_LEVELS.indexOf(name as CutLevelName);
  return index === -1 ? 0 : index + 1;
}

export interface MeetTimeAxis {
  stroke: SwimStroke;
  // Integer part = cuts reached (0..6). Fraction = progress toward the next
  // cut (0..1). Null when the swimmer has no meet swims in this stroke.
  score: number | null;
  reachedLevelName: string | null;
  nextLevelName: string | null;
  secondsToNext: number | null;
  bestTimeString: string | null;
  bestEventLabel: string | null;
}

// Primary "levels" set for a course block. The chips embedded in each event
// carry a setId; we resolve the levels set once per course so the per-event
// chip lookup is cheap and consistent.
export function primaryLevelsSetId(course: TimesViewCourseBlock | null): string | null {
  if (!course) return null;
  const set = course.sets.find((candidate) => candidate.kind === "levels");
  return set?.id ?? null;
}

// Pick which course feeds the Meet-times view. Prefer the defaultCourse the
// server marked (course with the most swims); fall back to any course with
// events so a swimmer whose only meets are in SCM still sees a chart.
export function chooseMeetCourse(
  courses: TimesViewCourseBlock[],
  defaultCourse: string,
): TimesViewCourseBlock | null {
  const preferred = courses.find((block) => block.course === defaultCourse);
  if (preferred && preferred.events.length > 0) return preferred;
  return courses.find((block) => block.events.length > 0) ?? null;
}

function pickLevelsChip(
  perSet: TimesViewEventSetChip[],
  levelsSetId: string | null,
): TimesViewEventSetChip | undefined {
  if (levelsSetId) {
    const direct = perSet.find((chip) => chip.setId === levelsSetId);
    if (direct) return direct;
  }
  return perSet.find((chip) => chip.setKind === "levels");
}

function scoreEvent(event: TimesViewEventCard, levelsSetId: string | null) {
  const chip = pickLevelsChip(event.perSet, levelsSetId);
  if (!chip || !chip.hasCut) return null;
  const reached = cutLevelIndex(chip.reachedLevelName);
  // progressPercent = (prevCut − pb) / (prevCut − nextCut) * 100 — higher
  // means closer to the next cut. Null when the swimmer has either already
  // passed the top cut or hasn't reached any cut yet (no prev endpoint).
  const progress =
    chip.progressPercent === null ? 0 : Math.max(0, Math.min(1, chip.progressPercent / 100));
  return { score: reached + progress, chip };
}

function emptyMeetAxis(stroke: SwimStroke): MeetTimeAxis {
  return {
    stroke,
    score: null,
    reachedLevelName: null,
    nextLevelName: null,
    secondsToNext: null,
    bestTimeString: null,
    bestEventLabel: null,
  };
}

export function strokeAxesFromMeetTimes(
  course: TimesViewCourseBlock | null,
  levelsSetId: string | null,
): MeetTimeAxis[] {
  return STROKE_ORDER.map((stroke) => {
    if (!course) return emptyMeetAxis(stroke);
    const events = course.events.filter((event) => event.eventStroke === stroke);
    if (events.length === 0) return emptyMeetAxis(stroke);

    let best: { score: number; chip: TimesViewEventSetChip; event: TimesViewEventCard } | null =
      null;
    for (const event of events) {
      const scored = scoreEvent(event, levelsSetId);
      if (!scored) continue;
      if (!best || scored.score > best.score) {
        best = { score: scored.score, chip: scored.chip, event };
      }
    }
    if (!best) return emptyMeetAxis(stroke);

    const label = stroke === "im" ? "IM" : STROKE_LABELS[stroke];
    return {
      stroke,
      score: best.score,
      reachedLevelName: best.chip.reachedLevelName,
      nextLevelName: best.chip.nextLevelName,
      secondsToNext: best.chip.secondsAwayToNext,
      bestTimeString: best.event.bestTimeString,
      bestEventLabel: `${best.event.eventDistance} ${label}`,
    };
  });
}

// Max cut level any axis has reached (1..6). Used to decide whether the
// radar scale extends past AA. Returns 4 (AA) by default so the ring layout
// stays stable until someone actually passes AA.
export function meetTimesMaxLevel(axes: MeetTimeAxis[]): number {
  let max = 4;
  for (const axis of axes) {
    if (axis.score === null) continue;
    const reached = Math.floor(axis.score);
    if (reached > max) max = reached;
  }
  return Math.min(max, CUT_LEVELS.length);
}

// Strongest and most-room helpers so the "STRONGEST STROKE" / "MOST ROOM TO
// GROW" callouts never need to re-sort in the component.
export function pickStrongest<T extends { score?: number | null; average?: number | null }>(
  axes: T[],
): T | null {
  let best: { axis: T; value: number } | null = null;
  for (const axis of axes) {
    const value = "score" in axis ? axis.score : "average" in axis ? axis.average : null;
    if (value === null || value === undefined) continue;
    if (!best || value > best.value) best = { axis, value };
  }
  return best?.axis ?? null;
}

export function pickWeakest<T extends { score?: number | null; average?: number | null }>(
  axes: T[],
): T | null {
  let worst: { axis: T; value: number } | null = null;
  for (const axis of axes) {
    const value = "score" in axis ? axis.score : "average" in axis ? axis.average : null;
    if (value === null || value === undefined) continue;
    if (!worst || value < worst.value) worst = { axis, value };
  }
  return worst?.axis ?? null;
}
