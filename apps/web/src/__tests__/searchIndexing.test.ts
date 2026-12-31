import { afterEach, describe, expect, it, vi } from "vitest";

const { mockFetchSummary } = vi.hoisted(() => ({ mockFetchSummary: vi.fn() }));
vi.mock("@/lib/api/leaderboard", () => ({ fetchLeaderboardSummary: mockFetchSummary }));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));

import robots from "../app/robots";
import sitemap from "../app/sitemap";
import {
  isIndexableDeployment,
  noindexHeaderRules,
  PRIVATE_PATHS,
  PUBLIC_PATHS,
} from "../lib/searchIndexing";

afterEach(() => vi.unstubAllEnvs());

describe("search indexing", () => {
  it.each([undefined, "", "dev", "local", "production"])(
    "keeps every page out of search when the deployment is %s",
    (environment) => {
      expect(isIndexableDeployment(environment)).toBe(false);
      expect(noindexHeaderRules(environment)).toEqual([
        { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      ]);
    },
  );

  it("hides only the private areas in production", () => {
    const sources = noindexHeaderRules("prod").map((rule) => rule.source);
    expect(sources).toEqual(PRIVATE_PATHS.map((path) => `${path}/:path*`));
    expect(sources).toEqual(
      expect.arrayContaining(["/dashboard/:path*", "/coach/:path*", "/invite/:path*", "/claim/:path*"]),
    );
  });

  it("publishes no sitemap outside production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "dev");
    expect(await sitemap()).toEqual([]);
    expect(robots()).not.toHaveProperty("sitemap");
  });

  it("lists the leaderboard only while a board is public", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "prod");
    mockFetchSummary.mockResolvedValue({ qualifying: [] });
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toHaveLength(PUBLIC_PATHS.length);
    expect(urls).toContain("https://example.test/pricing");

    mockFetchSummary.mockResolvedValue({ qualifying: ["master"] });
    expect((await sitemap()).map((entry) => entry.url)).toContain("https://example.test/leaderboard");
    expect(robots().sitemap).toBe("https://example.test/sitemap.xml");
  });
});
