// Drive-time service factory (ADR 044).
//
// Selection rules:
// - NODE_ENV=test → fake deterministic service, always. Tests must stay
//   reproducible and must never hit Google, so a stray real key in the
//   test environment does not promote the real client.
// - APP_ENV=local with GOOGLE_ROUTES_API_KEY set → real Google Routes.
//   Local dev against the real API is useful for verifying addresses +
//   pricing before shipping prod.
// - APP_ENV=local without the key → fake deterministic service. Keeps
//   `pnpm dev` working out of the box for contributors who haven't set
//   up the Google key.
// - APP_ENV=dev or prod with the key set → real Google Routes.
// - APP_ENV=dev or prod with the key missing → null-service: every call
//   returns `{ ok: true, cells: [] }` so callers insert no new rows and
//   the slot engine falls back to the 30-min default. We DO NOT fall
//   back to the fake in deployed envs, intentionally — a fake answer is
//   worse than no answer when it comes to real scheduling.
//
// Tests override via `__setDriveTimeServiceForTests` — same shape as
// `__setStripeClientForTests` in apps/api/src/services/stripe/client.ts.

import { getEnv } from "../../lib/env";
import { createFakeDriveTimeService } from "./fake";
import { createGoogleRoutesDriveTimeService } from "./googleRoutes";
import type { DriveTimeService, MatrixResult } from "./types";

export type { DriveTimeService, MatrixCell, MatrixFailure, MatrixResult, PoolWaypoint } from "./types";
export {
  __setFakeDriveTimeCell,
  __setFakeDriveTimeMatrixFailure,
  __resetFakeDriveTimeService,
} from "./fake";

let override: DriveTimeService | undefined;
let cached: DriveTimeService | undefined;

export function getDriveTimeService(): DriveTimeService {
  if (override) return override;
  if (cached) return cached;
  const env = getEnv();
  // Tests always use the fake, regardless of APP_ENV or a leaked key.
  if (env.nodeEnv === "test") {
    cached = createFakeDriveTimeService();
    return cached;
  }
  if (env.googleRoutesApiKey) {
    cached = createGoogleRoutesDriveTimeService(env.googleRoutesApiKey);
    return cached;
  }
  // No key: fake on local for `pnpm dev` ergonomics; null on dev/prod so
  // deployed envs never fabricate drive times.
  if (env.appEnv === "local") {
    cached = createFakeDriveTimeService();
    return cached;
  }
  cached = nullService;
  return cached;
}

// Test override. Pass a stub implementation, or `undefined` to clear.
export function __setDriveTimeServiceForTests(service: DriveTimeService | undefined): void {
  override = service;
  cached = undefined;
}

// No-op service for dev/prod with no API key. Returns empty cells — the
// slot engine then falls back to the 30-min default for every pair.
const nullService: DriveTimeService = {
  async computeMatrix(): Promise<MatrixResult> {
    return { ok: true, cells: [] };
  },
};
