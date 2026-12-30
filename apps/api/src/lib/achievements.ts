// The coach's Achievements tab. Everything is worked out from swims,
// evaluations and lessons, so there is nothing to enter or store. Only
// routes/coachAchievements.ts uses this file, so the tab can be removed whole.

import { and, asc, eq, isNotNull } from "drizzle-orm";
import {
  ageGroupForSwimmer,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  gradeRank,
  type AchievementEvent,
  type AchievementGoal,
  type AchievementsResponse,
  type CutGoal,
  type CutLookup,
  type EarnedAchievement,
  type ResolvedSet,
  type Sex,
  type SkillGrade,
  type SkillInsightLevel,
  type SkillInsightSkill,
  type SkillInsightsResponse,
  type TimesViewResponse,
} from "@swim-app/shared";

import { db } from "../db/client";
import { meetSwims, meets } from "../db/schema";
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

export interface AchievementSwim extends AchievementEvent {
  swumOn: string;
  timeHundredths: number;
  meetName: string | null;
}

export interface AchievementStandardSet {
  set: ResolvedSet;
  name: string;
  validFrom: string;
  validTo: string;
  cuts: CutLookup;
}

export interface AchievementsInput {
  swimmer: { sex: Sex; birthDate: string };
  // Meet swims that count (no DQs), oldest first.
  swims: AchievementSwim[];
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
  // Highest level ever reached in any event, as a displayOrder.
  bestLevelOrder: number;
  // Ids of the qualifying sets met at least once.
  qualifiedSetIds: Set<string>;
}

// Each swim is checked against the standards and age group of its own day, so
// an achievement stays earned after a birthday or a new season's times.
function cutHistory(input: AchievementsInput): CutHistory {
  const { sex, birthDate } = input.swimmer;
  const earned: EarnedAchievement[] = [];
  const qualifiedSetIds = new Set<string>();
  const qualifiedEvents = new Set<string>();
  const qualifyingByMeet = new Map<
    string,
    Extract<EarnedAchievement, { type: "qualifying_time" }>
  >();
  let bestLevelOrder = 0;

  for (const swim of input.swims) {
    const event = pickEvent(swim);
    for (const { set, validFrom, validTo, cuts } of input.standards) {
      if (swim.swumOn < validFrom || swim.swumOn > validTo) continue;
      const ageGroup = ageGroupForSwimmer(birthDate, swim.swumOn, set);
      if (ageGroup === null) continue;
      const lookup = { ...event, pbHundredths: swim.timeHundredths, ageGroup, sex, set, cuts };

      if (set.kind === "levels") {
        const { reached } = cutsForLevelsSet(lookup);
        if (reached === null || reached.displayOrder <= bestLevelOrder) continue;
        bestLevelOrder = reached.displayOrder;
        earned.push({
          type: "first_cut",
          earnedOn: swim.swumOn,
          levelName: reached.name,
          event,
          timeHundredths: swim.timeHundredths,
          meetName: swim.meetName,
        });
        continue;
      }

      const eventKey = `${set.id}|${swim.eventDistance}|${swim.eventStroke}|${swim.course}`;
      const { cut, qualified } = cutsForQualifyingSet(lookup);
      if (cut === null || !qualified || qualifiedEvents.has(eventKey)) continue;
      qualifiedEvents.add(eventKey);
      qualifiedSetIds.add(set.id);
      const meetKey = `${set.id}|${swim.swumOn}|${swim.meetName}`;
      const existing = qualifyingByMeet.get(meetKey);
      if (existing) {
        existing.events.push(event);
        continue;
      }
      const achievement = {
        type: "qualifying_time" as const,
        earnedOn: swim.swumOn,
        levelName: cut.level.name,
        events: [event],
        meetName: swim.meetName,
      };
      qualifyingByMeet.set(meetKey, achievement);
      earned.push(achievement);
    }
  }
  return { earned, bestLevelOrder, qualifiedSetIds };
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
        // Slowest first, so the first cut not made yet is the next one.
        const nextIndex = chip.ladder.findIndex((cut) => bestHundredths > cut.cutHundredths);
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
        const order =
          standard.set.levels.find((level) => level.name === next.levelName)?.displayOrder ?? 0;
        goals.push({
          percentAway,
          goal: {
            type: "cut",
            progress,
            setKind: chip.setKind,
            setName: standard.name,
            levelName: next.levelName,
            isFirst:
              chip.setKind === "levels"
                ? order > history.bestLevelOrder
                : !history.qualifiedSetIds.has(chip.setId),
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
  const [timesView, insights, lessonStarts, standards, swims] = await Promise.all([
    computeTimesView(swimmer),
    computeSkillInsights(swimmer.id),
    fetchLessonStarts(swimmer.id, nowUtc()),
    loadStandards("all"),
    db
      .select({
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        swumOn: meetSwims.swumOn,
        meetName: meets.name,
      })
      .from(meetSwims)
      .leftJoin(meets, eq(meets.id, meetSwims.meetId))
      .where(
        and(
          eq(meetSwims.swimmerId, swimmer.id),
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
        ),
      )
      .orderBy(asc(meetSwims.swumOn), asc(meetSwims.createdAt)),
  ]);

  const setById = new Map(standards.resolvedSets.map((set) => [set.id, set]));
  const losAngelesDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  return buildAchievements({
    swimmer,
    swims: swims.flatMap((swim) =>
      swim.timeHundredths === null ? [] : [{ ...swim, timeHundredths: swim.timeHundredths }],
    ),
    standards: standards.setRows.map((row) => ({
      set: setById.get(row.id)!,
      name: row.name,
      validFrom: row.validFrom,
      validTo: row.validTo,
      cuts: standards.cutsBySetLookup.get(row.id)!,
    })),
    timesView,
    insights,
    lessonDates: lessonStarts.map((startsAt) => losAngelesDate.format(startsAt)),
  });
}
