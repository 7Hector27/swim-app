import { eq, inArray, isNull } from "drizzle-orm";
import {
  latestEffectiveRatings,
  type BuiltOnGraph,
  type RatingRecord,
  type SortOrderMap,
} from "@swim-app/shared";

import { db } from "../db/client";
import { skillDependencies, skillRatings, skills } from "../db/schema";
import { rankCoachingPriorities } from "./coachingPriorities";
import { collapseSidedGrades } from "./scoreHistory";

// The top skill each swimmer is working on, by swimmer id. Ranked the same way
// as the "Working on next" list on the swimmer page, so the two always agree.
// A swimmer with nothing to work on is left out.
export async function loadFocusSkillNames(swimmerIds: string[]): Promise<Map<string, string>> {
  const [ratingRows, skillRows, dependencyRows] = await Promise.all([
    db
      .select({
        swimmerId: skillRatings.swimmerId,
        slug: skills.slug,
        grade: skillRatings.grade,
        notLegal: skillRatings.notLegal,
        noConcept: skillRatings.noConcept,
        side: skillRatings.side,
        ratedAt: skillRatings.ratedAt,
        voidedAt: skillRatings.voidedAt,
        supersededAt: skillRatings.supersededAt,
      })
      .from(skillRatings)
      .innerJoin(skills, eq(skills.id, skillRatings.skillId))
      .where(inArray(skillRatings.swimmerId, swimmerIds)),
    db
      .select({
        id: skills.id,
        slug: skills.slug,
        name: skills.name,
        sortOrder: skills.sortOrder,
      })
      .from(skills)
      .where(isNull(skills.archivedAt)),
    db
      .select({
        skillId: skillDependencies.skillId,
        dependsOnSkillId: skillDependencies.dependsOnSkillId,
      })
      .from(skillDependencies),
  ]);

  const slugById = new Map(skillRows.map((skill) => [skill.id, skill.slug]));
  const nameBySlug = new Map(skillRows.map((skill) => [skill.slug, skill.name]));
  const sortOrder: SortOrderMap = {};
  for (const skill of skillRows) sortOrder[skill.slug] = skill.sortOrder;
  const graph: BuiltOnGraph = {};
  for (const dependency of dependencyRows) {
    const slug = slugById.get(dependency.skillId);
    const dependsOnSlug = slugById.get(dependency.dependsOnSkillId);
    if (!slug || !dependsOnSlug) continue;
    graph[slug] = [...(graph[slug] ?? []), dependsOnSlug];
  }

  const recordsBySwimmer = new Map<string, RatingRecord[]>();
  for (const row of ratingRows) {
    const records = recordsBySwimmer.get(row.swimmerId) ?? [];
    records.push({
      skillSlug: row.slug,
      side: row.side,
      grade: row.grade as RatingRecord["grade"],
      notLegal: row.notLegal,
      noConcept: row.noConcept,
      ratedAt: row.ratedAt.toISOString(),
      voidedAt: row.voidedAt?.toISOString() ?? null,
      supersededAt: row.supersededAt?.toISOString() ?? null,
    });
    recordsBySwimmer.set(row.swimmerId, records);
  }

  const focusNames = new Map<string, string>();
  for (const [swimmerId, records] of recordsBySwimmer) {
    const [top] = rankCoachingPriorities({
      grades: collapseSidedGrades(latestEffectiveRatings(records)),
      graph,
      sortOrder,
      nameBySlug,
    });
    if (top) focusNames.set(swimmerId, top.targetName);
  }
  return focusNames;
}
