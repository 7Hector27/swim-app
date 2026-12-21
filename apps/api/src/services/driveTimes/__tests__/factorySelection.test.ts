// Covers the selection rules in getDriveTimeService (services/driveTimes/
// index.ts). The real/fake/null services all implement the same
// interface, so each test identifies which service the factory picked by
// calling computeMatrix once and reading the shape of the response:
//   - fake  → routable cells with deterministic durations in [5, 59]
//   - null  → always `{ ok: true, cells: [] }`
//   - real  → issues an outbound fetch to the Google Routes endpoint
//
// dev/prod selection paths are unchanged by this test suite (they need a
// deployed-env env parse with half-a-dozen other required vars); the
// factory comment documents them.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __setDriveTimeServiceForTests,
  getDriveTimeService,
} from "..";
import { __resetEnvCacheForTests } from "../../../lib/env";

const KEYS = ["NODE_ENV", "APP_ENV", "GOOGLE_ROUTES_API_KEY"] as const;
const saved: Record<string, string | undefined> = {};

// Must be ≥ 32 chars to satisfy the env schema's z.string().min(32).
const FAKE_KEY = "x".repeat(40);

function setEnv(overrides: Partial<Record<(typeof KEYS)[number], string | undefined>>): void {
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  __resetEnvCacheForTests();
  // Clears both override and cached inside the factory so the next
  // getDriveTimeService call re-selects.
  __setDriveTimeServiceForTests(undefined);
}

beforeEach(() => {
  for (const key of KEYS) saved[key] = process.env[key];
});

afterEach(() => {
  for (const key of KEYS) {
    const original = saved[key];
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
  __resetEnvCacheForTests();
  __setDriveTimeServiceForTests(undefined);
  vi.restoreAllMocks();
});

describe("getDriveTimeService — NODE_ENV=test always picks the fake", () => {
  it("falls back to the fake when no key is set", async () => {
    setEnv({ NODE_ENV: "test", APP_ENV: "local", GOOGLE_ROUTES_API_KEY: undefined });
    const service = getDriveTimeService();
    const result = await service.computeMatrix(
      [{ id: "a", address: "1 Any St" }],
      [{ id: "b", address: "2 Any St" }],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cells).toHaveLength(1);
    expect(result.cells[0]).toMatchObject({ fromId: "a", toId: "b", routable: true });
    // Fake minutes are deterministic and land in [5, 59].
    expect(result.cells[0]!.durationMinutes).toBeGreaterThanOrEqual(5);
    expect(result.cells[0]!.durationMinutes).toBeLessThanOrEqual(59);
  });

  it("still picks the fake when a key IS set — tests must never hit Google", async () => {
    // Guards against a stray real key leaking from a developer's shell
    // into the test environment and silently promoting the real client.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    setEnv({ NODE_ENV: "test", APP_ENV: "local", GOOGLE_ROUTES_API_KEY: FAKE_KEY });
    const service = getDriveTimeService();
    await service.computeMatrix(
      [{ id: "a", address: "1 Any St" }],
      [{ id: "b", address: "2 Any St" }],
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("getDriveTimeService — APP_ENV=local picks real when key set, fake otherwise", () => {
  it("falls back to the fake on local with no key (keeps pnpm dev working out of the box)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    setEnv({ NODE_ENV: "development", APP_ENV: "local", GOOGLE_ROUTES_API_KEY: undefined });
    const service = getDriveTimeService();
    const result = await service.computeMatrix(
      [{ id: "a", address: "1 Any St" }],
      [{ id: "b", address: "2 Any St" }],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Fake answers deterministically; null service would return empty.
    expect(result.cells).toHaveLength(1);
    expect(result.cells[0]).toMatchObject({ fromId: "a", toId: "b", routable: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses Google Routes on local when GOOGLE_ROUTES_API_KEY is set", async () => {
    // Stub the outbound fetch so the test stays hermetic. We only care
    // that the real client was selected; its behavior is covered by the
    // integration suite.
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    setEnv({ NODE_ENV: "development", APP_ENV: "local", GOOGLE_ROUTES_API_KEY: FAKE_KEY });
    const service = getDriveTimeService();
    await service.computeMatrix(
      [{ id: "a", address: "1 Any St" }],
      [{ id: "b", address: "2 Any St" }],
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const url = fetchSpy.mock.calls[0]![0];
    expect(String(url)).toContain("routes.googleapis.com");
  });
});
