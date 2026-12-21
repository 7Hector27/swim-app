// Deterministic in-memory drive-time service for APP_ENV=local|test (ADR
// 044). Never used on dev/prod — missing key + missing fake there means
// every compute returns null and the slot engine falls back to the 30-min
// default.
//
// Values are stable across runs, non-symmetric (A→B and B→A differ), and
// bounded to [5, 59] minutes so test fixtures naturally land on both
// sides of the 30-min family-pool limit without having to pick specific
// pool ids.

import type { DriveTimeService, MatrixCell, MatrixResult, PoolWaypoint } from "./types";

// Test-only scripted overrides. Keyed by `${fromId}|${toId}`. When set, the
// fake returns the override's values instead of the deterministic hash.
// Also used to simulate routability failures (routable=false) and matrix-
// level failures (the special key "__failMatrix" short-circuits computeMatrix
// to ok:false).
type ScriptedCell = { durationMinutes: number; routable: boolean };
const scriptedCells = new Map<string, ScriptedCell>();
let scriptedMatrixFailure: MatrixResult | null = null;

export function __setFakeDriveTimeCell(
  fromId: string,
  toId: string,
  cell: ScriptedCell | undefined,
): void {
  const key = `${fromId}|${toId}`;
  if (cell === undefined) scriptedCells.delete(key);
  else scriptedCells.set(key, cell);
}

// Force the next computeMatrix call to return this failure instead of a
// deterministic result. Clear with `null`.
export function __setFakeDriveTimeMatrixFailure(result: MatrixResult | null): void {
  scriptedMatrixFailure = result;
}

export function __resetFakeDriveTimeService(): void {
  scriptedCells.clear();
  scriptedMatrixFailure = null;
}

export function createFakeDriveTimeService(): DriveTimeService {
  return {
    async computeMatrix(origins: PoolWaypoint[], destinations: PoolWaypoint[]): Promise<MatrixResult> {
      if (scriptedMatrixFailure !== null) return scriptedMatrixFailure;
      const cells: MatrixCell[] = [];
      for (const origin of origins) {
        for (const destination of destinations) {
          if (origin.id === destination.id) continue;
          const key = `${origin.id}|${destination.id}`;
          const scripted = scriptedCells.get(key);
          if (scripted !== undefined) {
            cells.push({
              fromId: origin.id,
              toId: destination.id,
              durationMinutes: scripted.durationMinutes,
              routable: scripted.routable,
            });
            continue;
          }
          cells.push({
            fromId: origin.id,
            toId: destination.id,
            durationMinutes: deterministicMinutes(origin.id, destination.id),
            routable: true,
          });
        }
      }
      return { ok: true, cells };
    },
  };
}

// FNV-1a hash of `${from}|${to}` mapped into [5, 59].
function deterministicMinutes(from: string, to: string): number {
  const input = `${from}|${to}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // Keep the sign stable.
  const unsigned = hash >>> 0;
  return 5 + (unsigned % 55);
}
