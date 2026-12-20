// ADR 044. One row per directional pool pair. Service inputs carry the
// pool id AND the address string: the id is what the slot engine and
// upsert use as a key, the address is what Google geocodes. The real
// Google client never sees pool ids — they only matter on our side.

export interface PoolWaypoint {
  id: string;
  address: string;
}

// One cell of the matrix. `durationMinutes` is the raw Google duration
// (ceil-up to the next whole minute). Callers are responsible for adding
// the coach's drive-time buffer at read time; the service never adds it.
// `routable` is false when Google returned ROUTE_NOT_FOUND or any non-OK
// status for the pair — the caller treats that as "no row" (missing pair
// → 30-min default in the slot engine, or 422 for the parent create flow).
export interface MatrixCell {
  fromId: string;
  toId: string;
  durationMinutes: number;
  routable: boolean;
}

// Returned by computeMatrix on error. Callers persist a failure flag on
// the pool and leave existing rows alone (ADR 044).
export interface MatrixFailure {
  reason: "no_key" | "non_2xx" | "timeout" | "parse" | "no_route";
  detail: string;
}

export type MatrixResult =
  | { ok: true; cells: MatrixCell[] }
  | { ok: false; failure: MatrixFailure };

export interface DriveTimeService {
  // Compute drive times for every (origin × destination) pair. The
  // implementation may chunk to stay under the Compute Route Matrix
  // 400-element per-request cap and union the results. Returns ok:false
  // on any network or parse failure; individual unroutable cells are
  // returned with routable=false inside an ok:true result.
  computeMatrix(
    origins: PoolWaypoint[],
    destinations: PoolWaypoint[],
  ): Promise<MatrixResult>;
}
