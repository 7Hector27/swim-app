// The coach's Achievements tab. Everything is worked out from swims,
// evaluations and lessons, so there is nothing to enter or store. Only
// routes/coachAchievements.ts uses this file, so the tab can be removed whole.

import {
  gradeRank,
  reachedCutIndex,
  type AchievementEvent,
  type AchievementGoal,
  type AchievementsResponse,
  type CutGoal,
  type EarnedAchievement,
  type ResolvedSet,
  type SkillGrade,
  type SkillInsightLevel,
  type SkillInsightSkill,
  type SkillInsightsResponse,
  type TimesViewResponse,
} from "@swim-app/shared";

import { nowUtc } from "./clock";
import { fetchLessonStarts } from "./coachSwimmerProfile";
import { computeSkillInsights } from "./skillInsights";
import { loadStandards } from "./standards";
import { computeTimesView, type TimesViewSwimmer } from "./timesView";

const LESSON_MILESTONES = [1, 10, 25, 50, 100];
// Reaching one of these for the first time counts for a single skill.
const SKILL_ACHIEVEMENT_MIN_LEVEL = 4;
// Goals for a whole skill group start at "Competent".
const GROUP_GOAL_MIN_LEVEL = 3;
// With no slower cut to measure from, a cut's bar starts at 10% off the time.
const CUT_RANGE_PERCENT = 10;
const MAX_UP_NEXT = 5;
const MAX_CUT_GOALS = 3;

export interface AchievementStandardSet {
  set: ResolvedSet;
  name: string;
}

export interface AchievementsInput {
  standards: AchievementStandardSet[];
  timesView: TimesViewResponse;
  insights: SkillInsightsResponse;
  // Los Angeles dates, oldest first.
  lessonDates: string[];
}

function pickEvent({ eventDistance, eventStroke, course }: AchievementEvent): AchievementEvent {
  return { eventDistance, eventStroke, course };
}

// ── Meets ────────────────────────────────────────────────────────────────────

// Meets with two or more personal bests, by the same rule as the PB tags on
// the Times tab.
function personalBestMeets(timesView: TimesViewResponse): EarnedAchievement[] {
  const byMeet = new Map<
    string,
    { meetName: string; earnedOn: string; events: Map<string, AchievementEvent> }
  >();
  for (const { events } of timesView.courses) {
    for (const event of events) {
      for (const swim of event.history) {
        if (!swim.isPb || swim.meetId === null) continue;
        const meet = byMeet.get(swim.meetId) ?? {
          meetName: swim.meetName ?? "",
          earnedOn: swim.swumOn,
          events: new Map<string, AchievementEvent>(),
        };
        if (swim.swumOn > meet.earnedOn) meet.earnedOn = swim.swumOn;
        meet.events.set(`${event.eventDistance}|${event.eventStroke}|${event.course}`, pickEvent(event));
        byMeet.set(swim.meetId, meet);
      }
    }
  }
  return [...byMeet.values()]
    .filter((meet) => meet.events.size >= 2)
    .map((meet) => ({
      type: "personal_bests",
      earnedOn: meet.earnedOn,
      meetName: meet.meetName,
      events: [...meet.events.values()],
    }));
}

// ── Cuts ─────────────────────────────────────────────────────────────────────

interface CutHistory {
  earned: EarnedAchievement[];
  // Highest level reached in any event, as a displayOrder, per set.
  bestLevelOrder: ReadonlyMap<string, number>;
}

function levelOrder(set: ResolvedSet, levelName: string): number {
  return set.levels.find((level) => level.name === levelName)?.displayOrder ?? 0;
}

// Every swim that counts, oldest first, with its event.
function countedSwims(timesView: TimesViewResponse) {
  return timesView.courses
    .flatMap(({ events }) => events)
    .flatMap((event) =>
      [...event.history].reverse().flatMap(({ isDq, timeHundredths, swumOn, meetName }) =>
        isDq || timeHundredths === null ? [] : [{ event, timeHundredths, swumOn, meetName }],
      ),
    )
    .sort((swimA, swimB) => swimA.swumOn.localeCompare(swimB.swumOn));
}

// The same rule as the Times tab: every swim is checked against the cuts that
// apply to the swimmer today, whenever it was swum.
function cutHistory({ timesView, standards }: AchievementsInput): CutHistory {
  const setById = new Map(standards.map(({ set }) => [set.id, set]));
  const earned: EarnedAchievement[] = [];
  const bestLevelOrder = new Map<string, number>();
  const qualifiedEvents = new Set<string>();
  const qualifyingByMeet = new Map<
    string,
    Extract<EarnedAchievement, { type: "qualifying_time" }>
  >();

  for (const { event: card, timeHundredths, swumOn, meetName } of countedSwims(timesView)) {
    const event = pickEvent(card);
    for (const { setId, setKind, ladder } of card.perSet) {
      const set = setById.get(setId);
      const cut = ladder[reachedCutIndex(ladder, timeHundredths)];
      if (set === undefined || cut === undefined) continue;
      const order = levelOrder(set, cut.levelName);
      const isNewLevel = order > (bestLevelOrder.get(setId) ?? -Infinity);
      if (isNewLevel) bestLevelOrder.set(setId, order);

      if (setKind === "levels") {
        if (!isNewLevel) continue;
        earned.push({
          type: "first_cut",
          earnedOn: swumOn,
          levelName: cut.levelName,
          event,
          timeHundredths,
          meetName,
        });
        continue;
      }

      const eventKey = `${setId}|${event.eventDistance}|${event.eventStroke}|${event.course}`;
      if (qualifiedEvents.has(eventKey)) continue;
      qualifiedEvents.add(eventKey);
      const meetKey = `${setId}|${swumOn}|${meetName}`;
      const existing = qualifyingByMeet.get(meetKey);
      if (existing) {
        existing.events.push(event);
        continue;
      }
      const achievement = {
        type: "qualifying_time" as const,
        earnedOn: swumOn,
        levelName: cut.levelName,
        events: [event],
        meetName,
      };
      qualifyingByMeet.set(meetKey, achievement);
      earned.push(achievement);
    }
  }
  return { earned, bestLevelOrder };
}

// The next cut in every event, nearest first.
function cutGoals(input: AchievementsInput, history: CutHistory): CutGoal[] {
  const standardById = new Map(input.standards.map((standard) => [standard.set.id, standard]));
  const goals: { goal: CutGoal; percentAway: number }[] = [];
  for (const { events } of input.timesView.courses) {
    for (const event of events) {
      const bestHundredths = event.bestTimeHundredths;
      if (bestHundredths === null) continue;
      for (const chip of event.perSet) {
        const standard = standardById.get(chip.setId);
        const nextIndex = reachedCutIndex(chip.ladder, bestHundredths) + 1;
        const next = chip.ladder[nextIndex];
        if (standard === undefined || next === undefined) continue;
        const previous = chip.ladder[nextIndex - 1];
        const percentAway = ((bestHundredths - next.cutHundredths) / bestHundredths) * 100;
        const progress =
          previous === undefined
            ? 1 - percentAway / CUT_RANGE_PERCENT
            : (previous.cutHundredths - bestHundredths) /
              (previous.cutHundredths - next.cutHundredths);
        if (previous === undefined && progress <= 0) continue;
        goals.push({
          percentAway,
          goal: {
            type: "cut",
            progress,
            setKind: chip.setKind,
            setName: standard.name,
            levelName: next.levelName,
            isFirst:
              levelOrder(standard.set, next.levelName) >
              (history.bestLevelOrder.get(chip.setId) ?? -Infinity),
            event: pickEvent(event),
            bestHundredths,
            cutHundredths: next.cutHundredths,
            secondsToGo: (bestHundredths - next.cutHundredths) / 100,
            previous:
              previous === undefined
                ? null
                : { levelName: previous.levelName, cutHundredths: previous.cutHundredths },
          },
        });
      }
    }
  }
  return goals
    .sort((goalA, goalB) => goalA.percentAway - goalB.percentAway)
    .map(({ goal }) => goal);
}

// ── Starts and skills ────────────────────────────────────────────────────────

function gradeLabel(grade: SkillGrade, levels: SkillInsightLevel[]): string {
  if (grade === "not_legal") return "Not legal";
  if (grade === "no_concept") return "No concept";
  return levels.find((level) => level.level === grade)?.label ?? "Not rated";
}

function displayName(skill: SkillInsightSkill): string {
  return skill.parentName === null ? skill.name : `${skill.parentName}: ${skill.name}`;
}

function hasReached(grade: SkillGrade, level: number): boolean {
  return (gradeRank(grade) ?? 0) >= level;
}

// The first evaluation date after which every one of the skills passes.
function firstDateAll(
  skills: SkillInsightSkill[],
  passes: (grade: SkillGrade) => boolean,
): string | null {
  if (skills.length === 0) return null;
  const dates = [
    ...new Set(skills.flatMap((skill) => skill.sessions.map((session) => session.sessionDate))),
  ].sort();
  return (
    dates.find((date) =>
      skills.every((skill) => {
        const known = skill.sessions.filter((session) => session.sessionDate <= date);
        const latest = known[known.length - 1];
        return latest !== undefined && passes(latest.grade);
      }),
    ) ?? null
  );
}

// A part is legal once it has a level. Not legal, no concept and not rated
// all leave it open.
function isLegal(grade: SkillGrade): boolean {
  return typeof grade === "number";
}

interface EarnedAndGoals {
  earned: EarnedAchievement[];
  goals: AchievementGoal[];
}

function startAchievements(
  insights: SkillInsightsResponse,
  skillBySlug: ReadonlyMap<string, SkillInsightSkill>,
): EarnedAndGoals {
  const earned: EarnedAchievement[] = [];
  const goals: AchievementGoal[] = [];
  for (const start of insights.starts) {
    const parts = start.componentSlugs.flatMap((slug) => skillBySlug.get(slug) ?? []);
    const earnedOn = firstDateAll(parts, isLegal);
    if (earnedOn !== null) {
      earned.push({
        type: "legal_start",
        earnedOn,
        startName: start.name,
        partCount: parts.length,
      });
      continue;
    }
    const remaining = parts.filter((part) => !isLegal(part.currentGrade));
    const legalCount = parts.length - remaining.length;
    if (legalCount === 0) continue;
    goals.push({
      type: "legal_start",
      progress: legalCount / parts.length,
      startName: start.name,
      legalCount,
      partCount: parts.length,
      remaining: remaining.map((part) => part.name),
    });
  }
  return { earned, goals };
}

// The first time a skill reached one of the top levels, coming from lower.
function skillLevels(insights: SkillInsightsResponse): EarnedAchievement[] {
  const groupNameBySession = new Map(
    insights.evaluations.map((evaluation) => [evaluation.sessionId, evaluation.groupName]),
  );
  return insights.skills
    .filter((skill) => !skill.isComposite)
    .flatMap((skill) => {
      const earned: EarnedAchievement[] = [];
      let bestRank = gradeRank(skill.sessions[0]?.grade) ?? 0;
      skill.sessions.forEach((session, index) => {
        const previous = skill.sessions[index - 1];
        const rank = gradeRank(session.grade) ?? 0;
        if (previous === undefined || rank <= bestRank) return;
        bestRank = rank;
        if (rank < SKILL_ACHIEVEMENT_MIN_LEVEL) return;
        earned.push({
          type: "skill_level",
          earnedOn: session.sessionDate,
          skillName: skill.name,
          parentName: skill.parentName,
          level: rank,
          levelLabel: gradeLabel(session.grade, insights.levels),
          fromLabel: gradeLabel(previous.grade, insights.levels),
          groupName: groupNameBySession.get(session.sessionId) ?? "",
        });
      });
      return earned;
    });
}

function groupAchievements(
  insights: SkillInsightsResponse,
  skillBySlug: ReadonlyMap<string, SkillInsightSkill>,
): EarnedAndGoals {
  const earned: EarnedAchievement[] = [];
  const goals: AchievementGoal[] = [];
  const targets = insights.levels
    .filter((level) => level.level >= GROUP_GOAL_MIN_LEVEL)
    .sort((levelA, levelB) => levelA.level - levelB.level);
  for (const group of insights.groups) {
    const skills = group.skillSlugs.flatMap((slug) => skillBySlug.get(slug) ?? []);
    if (skills.length === 0) continue;
    // Keyed by date, so passing two levels at once lists only the higher one.
    const earnedByDate = new Map<string, EarnedAchievement>();
    for (const target of targets) {
      const earnedOn = firstDateAll(skills, (grade) => hasReached(grade, target.level));
      if (earnedOn !== null) {
        earnedByDate.set(earnedOn, {
          type: "group_level",
          earnedOn,
          groupName: group.name,
          levelLabel: target.label,
          skillCount: skills.length,
        });
        continue;
      }
      const remaining = skills.filter((skill) => !hasReached(skill.currentGrade, target.level));
      const reachedCount = skills.length - remaining.length;
      if (reachedCount > 0) {
        goals.push({
          type: "group_level",
          progress: reachedCount / skills.length,
          groupName: group.name,
          levelLabel: target.label,
          reachedCount,
          skillCount: skills.length,
          remaining: remaining.map(displayName),
        });
      }
      break;
    }
    earned.push(...earnedByDate.values());
  }
  return { earned, goals };
}

// ── Lessons ──────────────────────────────────────────────────────────────────

function lessonAchievements(lessonDates: string[]): EarnedAndGoals {
  const count = lessonDates.length;
  const target = LESSON_MILESTONES.find((milestone) => milestone > count);
  return {
    earned: LESSON_MILESTONES.flatMap((milestone): EarnedAchievement[] => {
      const earnedOn = lessonDates[milestone - 1];
      return earnedOn === undefined ? [] : [{ type: "lessons", earnedOn, count: milestone }];
    }),
    goals:
      target === undefined || count === 0
        ? []
        : [{ type: "lessons", progress: count / target, count, target }],
  };
}

// ── All of it ────────────────────────────────────────────────────────────────

export function buildAchievements(input: AchievementsInput): AchievementsResponse {
  const { insights } = input;
  const skillBySlug = new Map(insights.skills.map((skill) => [skill.slug, skill]));
  const history = cutHistory(input);
  const starts = startAchievements(insights, skillBySlug);
  const groups = groupAchievements(insights, skillBySlug);
  const lessons = lessonAchievements(input.lessonDates);
  const firstEvaluation = insights.evaluations[0];

  const byProgress = (goalA: AchievementGoal, goalB: AchievementGoal) =>
    goalB.progress - goalA.progress;
  const [closestCut, ...otherCuts] = cutGoals(input, history);
  const swimmingGoals = [...starts.goals, ...groups.goals].sort(byProgress);
  // A cut leads. Lessons add up on their own, so they lead only when there is
  // nothing else.
  const closest = closestCut ?? swimmingGoals[0] ?? lessons.goals[0] ?? null;

  const earned: EarnedAchievement[] = [
    ...skillLevels(insights),
    ...groups.earned,
    ...personalBestMeets(input.timesView),
    ...history.earned,
    ...starts.earned,
    ...lessons.earned,
    ...(firstEvaluation === undefined
      ? []
      : [
          {
            type: "first_evaluation" as const,
            earnedOn: firstEvaluation.sessionDate,
            groupName: firstEvaluation.groupName,
          },
        ]),
  ];

  return {
    closest,
    upNext: [...otherCuts.slice(0, MAX_CUT_GOALS), ...swimmingGoals, ...lessons.goals]
      .filter((goal) => goal !== closest)
      .sort(byProgress)
      .slice(0, MAX_UP_NEXT),
    // The sort is stable, so a day keeps the order above.
    earned: earned.sort((itemA, itemB) => itemB.earnedOn.localeCompare(itemA.earnedOn)),
  };
}

export async function computeAchievements(
  swimmer: TimesViewSwimmer,
): Promise<AchievementsResponse> {
  const [timesView, insights, lessonStarts, standards] = await Promise.all([
    computeTimesView(swimmer),
    computeSkillInsights(swimmer.id),
    fetchLessonStarts(swimmer.id, nowUtc()),
    loadStandards(),
  ]);

  const setById = new Map(standards.resolvedSets.map((set) => [set.id, set]));
  const losAngelesDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  return buildAchievements({
    standards: standards.setRows.map((row) => ({
      set: setById.get(row.id)!,
      name: row.name,
    })),
    timesView,
    insights,
    lessonDates: lessonStarts.map((startsAt) => losAngelesDate.format(startsAt)),
  });
}
