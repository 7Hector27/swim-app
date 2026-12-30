import {
  formatSwimTime,
  type AchievementEvent,
  type AchievementGoal,
  type CutGoal,
  type EarnedAchievement,
} from "@swim-app/shared";

import type { Pronouns } from "@/lib/pronouns";
import { formatSecondsToGo } from "@/lib/eventCuts";
import { courseName, eventName } from "@/lib/swimLabels";

export type AchievementKind = "meets" | "cuts" | "skills";

export const KIND_LABEL: Record<AchievementKind, string> = {
  meets: "Meets",
  cuts: "Cuts and starts",
  skills: "Skills and lessons",
};

const KIND_BY_TYPE: Record<(EarnedAchievement | AchievementGoal)["type"], AchievementKind> = {
  personal_bests: "meets",
  first_cut: "cuts",
  qualifying_time: "cuts",
  cut: "cuts",
  legal_start: "cuts",
  skill_level: "skills",
  group_level: "skills",
  first_evaluation: "skills",
  lessons: "skills",
};

export function kindOf(item: EarnedAchievement | AchievementGoal): AchievementKind {
  return KIND_BY_TYPE[item.type];
}

export interface EarnedText {
  title: string;
  detail: string | null;
}

export interface GoalText {
  title: string;
  detail: string;
  toGo: string;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "a, b and c"
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function eventNames(events: AchievementEvent[]): string {
  return joinNames([...new Set(events.map(eventName))]);
}

// Names the first three, then counts the rest.
function remainingNames(names: string[]): string {
  if (names.length <= 3) return joinNames(names);
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function atMeet(meetName: string | null): string {
  return meetName === null ? "" : ` at ${meetName}`;
}

export function firstCutTitle(goal: CutGoal, pronouns: Pronouns): string {
  return goal.isFirst
    ? `${capitalize(pronouns.possessive)} first ${goal.levelName} cut`
    : `${goal.levelName} cut in ${eventName(goal.event)}`;
}

export function goalText(goal: AchievementGoal, pronouns: Pronouns): GoalText {
  switch (goal.type) {
    case "cut":
      return {
        title: `${goal.levelName} cut in ${eventName(goal.event)}`,
        detail: `PB ${formatSwimTime(goal.bestHundredths)} in ${courseName(goal.event.course).toLowerCase()}. The ${goal.levelName} cut is ${formatSwimTime(goal.cutHundredths)}.`,
        toGo: `${formatSecondsToGo(goal.secondsToGo)} to go`,
      };
    case "legal_start":
      return {
        title: `A legal ${goal.startName.toLowerCase()}`,
        detail: `${goal.legalCount} of ${goal.partCount} parts are legal. Still to go: ${remainingNames(goal.remaining)}.`,
        toGo: `${plural(goal.partCount - goal.legalCount, "part")} left`,
      };
    case "group_level":
      return {
        title: `Every ${goal.groupName} skill at ${goal.levelLabel}`,
        detail: `${goal.reachedCount} of ${goal.skillCount} skills there. Still to go: ${remainingNames(goal.remaining)}.`,
        toGo: `${plural(goal.skillCount - goal.reachedCount, "skill")} left`,
      };
    case "lessons":
      return {
        title: `${capitalize(pronouns.possessive)} ${goal.target}th lesson`,
        detail: `${plural(goal.count, "lesson")} so far.`,
        toGo: `${plural(goal.target - goal.count, "lesson")} left`,
      };
  }
}

export function earnedText(item: EarnedAchievement, pronouns: Pronouns): EarnedText {
  const possessive = capitalize(pronouns.possessive);
  switch (item.type) {
    case "personal_bests":
      return {
        title: `${item.events.length} personal bests in one meet`,
        detail: `${eventNames(item.events)}${atMeet(item.meetName)}`,
      };
    case "first_cut":
      return {
        title: `${possessive} first ${item.levelName} cut`,
        detail: `${eventName(item.event)} in ${formatSwimTime(item.timeHundredths)}${atMeet(item.meetName)}`,
      };
    case "qualifying_time":
      return {
        title: `Qualified for ${item.levelName}`,
        detail: `${eventNames(item.events)}${atMeet(item.meetName)}`,
      };
    case "legal_start":
      return {
        title: `A legal ${item.startName.toLowerCase()}`,
        detail: `All ${item.partCount} parts graded legal`,
      };
    case "skill_level":
      return {
        title: `${item.parentName === null ? "" : `${item.parentName}: `}${item.skillName} reached ${item.levelLabel}`,
        detail: `Up from ${item.fromLabel} in ${pronouns.possessive} ${item.groupName} evaluation`,
      };
    case "group_level":
      return {
        title: `Every ${item.groupName} skill at ${item.levelLabel}`,
        detail: `All ${item.skillCount} skills`,
      };
    case "first_evaluation":
      return { title: "First evaluation", detail: item.groupName };
    case "lessons":
      return {
        title: `${possessive} ${item.count === 1 ? "first" : `${item.count}th`} lesson`,
        detail: null,
      };
  }
}
