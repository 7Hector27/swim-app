// Regression guard for the Skills-tab pill filter. The pills are keyed by
// the nine evaluate screen groups (ScreenSlug). If the renderer tries to
// match pills against a different taxonomy — e.g. skill_categories.name —
// four of the nine pills open to an empty card because "Water confidence",
// "Starts and turns", "IM turns", and "Racing" don't have matching
// category rows. This test renders the panel with one `ParentSkillProgress`
// per unique slug in SCREEN_SECTIONS and confirms every pill shows at
// least one skill when activated.

import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type {
  ParentScoreHistoryResponse,
  ParentSkillProgress,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  ScoreHistoryScreenGroupRollup,
  ScreenSlug,
  SkillCurrentLevel,
} from "@swim-app/shared";
import {
  PROGRESS_GROUP_LABELS,
  SCREEN_SLUGS,
  uniqueScreenSkillSlugs,
} from "@swim-app/shared";

import SkillsPanel from "../content/SwimmerPageContent/panels/SkillsPanel";

const SWIMMER: ParentSwimmer = {
  id: "aaaa0000-0000-0000-0000-000000000001",
  firstName: "Lily",
  lastName: "Carbajal",
  birthDate: "2015-01-01",
  sex: "female",
  isPublic: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
  clubs: [],
  currentLeagues: [],
};

function level(grade: 1 | 2 | 3 | 4 | 5): SkillCurrentLevel {
  return {
    grade,
    notLegal: false,
    noConcept: false,
    capacityValue: null,
    capacityUnit: null,
    measurementValue: null,
    measurementUnit: null,
  };
}

function skill(slug: string, name: string): ParentSkillProgress {
  return {
    skillId: `${slug}-id`,
    slug,
    name,
    categoryId: "cat-id",
    // Deliberately use a category name that doesn't match ANY screen-group
    // label — the fix must group by screen slug, not by this field. If the
    // renderer regressed to `skill.categoryName`, every pill would open an
    // empty card and the test would fail across the board.
    categoryName: "Unrelated catalog category",
    type: "rubric",
    unit: null,
    ratedPerSide: false,
    parentSkillId: null,
    current: level(3),
    currentLeft: null,
    currentRight: null,
    history: [],
  };
}

// Pretty-print a slug the way the UI would ("buoyancy-balance" →
// "Buoyancy balance"). Enough to disambiguate rows on screen.
function slugToName(slug: string): string {
  return slug.replace(/-/g, " ").replace(/^./, (character) => character.toUpperCase());
}

function buildFixture(): {
  progress: ParentSwimmerProgressResponse;
  rollups: ScoreHistoryScreenGroupRollup[];
  // Per-screen-group: how many distinct skills render inside the card
  // when that pill is active (matches the panel's own de-dupe-by-slug).
  expectedCountBySlug: Record<ScreenSlug, number>;
} {
  // Collect every unique slug mentioned in SCREEN_SECTIONS so each group
  // resolves to real skills via buildScreenGroups.
  const allSlugs = new Set<string>();
  for (const screenSlug of SCREEN_SLUGS) {
    for (const slug of uniqueScreenSkillSlugs(screenSlug)) {
      allSlugs.add(slug);
    }
  }

  const skills: ParentSkillProgress[] = Array.from(allSlugs)
    .filter((slug) => slug !== "head-position-overall") // rollup display-only
    .map((slug) => skill(slug, slugToName(slug)));

  // Per-group expected count: unique slugs the panel would actually render
  // (same logic as the component — SCREEN_SECTIONS, de-dupe by slug,
  // excluding slugs we didn't create). For every group in SCREEN_SECTIONS
  // this is > 0.
  const expectedCountBySlug = {} as Record<ScreenSlug, number>;
  const haveSlug = new Set(skills.map((candidate) => candidate.slug));
  for (const screenSlug of SCREEN_SLUGS) {
    const seen = new Set<string>();
    for (const slug of uniqueScreenSkillSlugs(screenSlug)) {
      if (haveSlug.has(slug)) seen.add(slug);
    }
    expectedCountBySlug[screenSlug] = seen.size;
  }

  const progress: ParentSwimmerProgressResponse = {
    skills,
    startProgress: [],
    headPositionOverall: 3,
    coachingPriorities: [],
    latestCoachingNotes: [],
    latestCoachingPriority: null,
  };

  // Rollups mirror the "assessed" counts — the pill label shows
  // "<assessed>/<total>". We assert the pill's count equals the number of
  // skill rows in the card, which forces the pill count and the actual
  // list to agree (that was the originally shipping bug's symptom).
  const rollups: ScoreHistoryScreenGroupRollup[] = SCREEN_SLUGS.map((screenSlug) => ({
    screenSlug,
    name: PROGRESS_GROUP_LABELS[screenSlug],
    average: 3,
    assessedCount: expectedCountBySlug[screenSlug],
    totalCount: expectedCountBySlug[screenSlug],
  }));

  return { progress, rollups, expectedCountBySlug };
}

function renderPanel(
  progress: ParentSwimmerProgressResponse,
  rollups: ScoreHistoryScreenGroupRollup[],
) {
  const scoreHistory: ParentScoreHistoryResponse = {
    points: [
      {
        sessionDate: "2026-12-01",
        headPositionOverall: 3,
        categoryRollups: [],
        screenGroupRollups: rollups,
        starts: [],
        counts: {
          level1: 0,
          level2: 0,
          level3: progress.skills.length,
          level4: 0,
          level5: 0,
          notLegal: 0,
          noConcept: 0,
        },
        totalLevelsGained: 0,
        skillsMastered: 0,
        skillsLearned: progress.skills.length,
      },
    ],
    recentChanges: [],
    milestones: [],
    measurements: [],
    seasonSummary: null,
  };

  render(
    <SkillsPanel
      swimmer={SWIMMER}
      progress={progress}
      scoreHistory={{ ok: true, data: scoreHistory }}
      categories={{ ok: false }}
      timesView={{ ok: false }}
    />,
  );
}

describe("SkillsPanel pill filter", () => {
  for (const screenSlug of SCREEN_SLUGS) {
    const label = PROGRESS_GROUP_LABELS[screenSlug];
    it(`"${label}" pill renders skills and the count on the pill matches the card`, () => {
      const { progress, rollups, expectedCountBySlug } = buildFixture();
      renderPanel(progress, rollups);

      // Click the group's pill. Scoping to `role="tab"` keeps us on the
      // skills-filter pills and away from the page-level tablist.
      // React concatenates the label and the "<n>/<n>" span without
      // whitespace in the accessible name ("Fundamentals7/7"), so the
      // regex anchors on the first digit after the label.
      const pill = screen.getByRole("tab", {
        name: new RegExp(`^${label.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\d`),
      });
      fireEvent.click(pill);

      // The "All skills" section contains exactly one card (the active
      // group's); scope row counting to it so the lead block's per-group
      // bars can't interfere.
      const allSkillsSection = screen.getByRole("region", { name: /All skills/i });
      const card = allSkillsSection.querySelector("div.bg-surface-raised");
      expect(card, `active skill card for ${label}`).toBeTruthy();

      // Card heading reads the active group's label.
      expect(within(card as HTMLElement).getByText(label)).toBeTruthy();

      const expectedCount = expectedCountBySlug[screenSlug];

      // 1. The card renders at least one skill when the group has any.
      expect(expectedCount, `expected skill count > 0 for ${label}`).toBeGreaterThan(0);

      // 2. The number of rendered skill rows equals the group's expected
      //    count. SkillRow's name element is a <div class="text-base
      //    font-bold text-heading"> — one per rendered row — so counting
      //    those nodes inside the card gives the row count without
      //    needing a data-testid on the component.
      const rows = (card as HTMLElement).querySelectorAll(
        "div.text-base.font-bold.text-heading",
      );
      expect(rows.length).toBe(expectedCount);

      // 3. The number on the pill itself matches what the card renders.
      expect(pill.textContent).toContain(`${expectedCount}/${expectedCount}`);
    });
  }

  it("shows a friendly placeholder when a group has zero skills", () => {
    // Build a fixture where exactly one group ("Racing") has no skills in
    // `progress.skills` but still appears in the rollup (totalCount 5).
    const racingSlugs = new Set(uniqueScreenSkillSlugs("racing"));
    const skills: ParentSkillProgress[] = Array.from(racingSlugs).length
      ? Array.from(new Set(SCREEN_SLUGS.flatMap((candidate) => uniqueScreenSkillSlugs(candidate))))
          .filter((slug) => !racingSlugs.has(slug) && slug !== "head-position-overall")
          .map((slug) => skill(slug, slugToName(slug)))
      : [];

    const progress: ParentSwimmerProgressResponse = {
      skills,
      startProgress: [],
      headPositionOverall: 3,
      coachingPriorities: [],
      latestCoachingNotes: [],
      latestCoachingPriority: null,
    };

    const rollups: ScoreHistoryScreenGroupRollup[] = SCREEN_SLUGS.map((screenSlug) => ({
      screenSlug,
      name: PROGRESS_GROUP_LABELS[screenSlug],
      average: screenSlug === "racing" ? null : 3,
      assessedCount: screenSlug === "racing" ? 0 : 1,
      totalCount: screenSlug === "racing" ? racingSlugs.size : 1,
    }));

    renderPanel(progress, rollups);

    const pill = screen.getByRole("tab", { name: /^Racing\d/ });
    fireEvent.click(pill);

    expect(screen.getByText(/No skills in this group yet/i)).toBeTruthy();
  });
});
