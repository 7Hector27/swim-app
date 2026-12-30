import type { AchievementKind } from "./achievementWording";

export const KIND_TEXT: Record<AchievementKind, string> = {
  meets: "text-pending",
  cuts: "text-cut",
  skills: "text-accent",
};

export const KIND_FILL: Record<AchievementKind, string> = {
  meets: "bg-pending",
  cuts: "bg-cut",
  skills: "bg-accent",
};
