import {
  findDeepestLowFoundation,
  type BuiltOnGraph,
  type ChainEntry,
  type GradeMap,
  type ProgressCoachingPriority,
  type SortOrderMap,
} from "@swim-app/shared";

export interface CoachingPrioritiesInput {
  // Current grade per plain skill slug.
  grades: GradeMap;
  graph: BuiltOnGraph;
  sortOrder: SortOrderMap;
  // Active skills only.
  nameBySlug: Map<string, string>;
}

const NOT_ASSESSED_SCORE = 999;

// Every low skill with the chain of weak skills under it, most urgent first:
// not legal chains, then the lowest grade at the bottom of the chain, then
// catalog order.
export function rankCoachingPriorities({
  grades,
  graph,
  sortOrder,
  nameBySlug,
}: CoachingPrioritiesInput): ProgressCoachingPriority[] {
  function deepestScore(chain: ChainEntry[]): number {
    const deepest = chain[chain.length - 1];
    if (deepest === undefined || deepest.notAssessed) return NOT_ASSESSED_SCORE;
    const grade = grades[deepest.slug];
    if (grade === "not_legal") return -1;
    if (grade === "no_concept") return 0;
    return typeof grade === "number" ? grade : NOT_ASSESSED_SCORE;
  }

  const priorities: ProgressCoachingPriority[] = [];
  for (const slug of Object.keys(grades)) {
    // No name means the skill was archived. Nobody works on those.
    const name = nameBySlug.get(slug);
    if (name === undefined) continue;
    const chain = findDeepestLowFoundation(slug, grades, graph, sortOrder);
    if (chain === null) continue;
    priorities.push({
      targetSlug: slug,
      targetName: name,
      chain: chain.map((entry) => ({
        slug: entry.slug,
        name: nameBySlug.get(entry.slug) ?? entry.slug,
        notAssessed: entry.notAssessed,
      })),
    });
  }
  return priorities.sort(
    (priorityA, priorityB) =>
      deepestScore(priorityA.chain) - deepestScore(priorityB.chain) ||
      (sortOrder[priorityA.targetSlug] ?? 0) - (sortOrder[priorityB.targetSlug] ?? 0) ||
      // Catalog order restarts in each category, so the slug settles the rest.
      priorityA.targetSlug.localeCompare(priorityB.targetSlug),
  );
}
