// Real Google Routes API implementation (ADR 044). Compute Route Matrix,
// TRAFFIC_AWARE, departure set to the next Tuesday 3 PM America/Los_Angeles.
// Batched to stay under the 400-element per-request cap.
//
// Never throws — all failures surface as `MatrixResult.ok === false` so
// the caller can leave existing rows alone and flag the triggering pool
// for retry (ADR 044).

import { withTimeout, OutboundTimeoutError } from "../../lib/outboundTimeout";
import { logger as rootLogger } from "../../logger";
import type { DriveTimeService, MatrixCell, MatrixResult, PoolWaypoint } from "./types";

const log = rootLogger.child({ component: "google-routes" });

const ENDPOINT = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix";
const FIELD_MASK = "originIndex,destinationIndex,duration,condition,status";
// Compute Route Matrix per-request cap is 625 elements. We hold at 400
// to leave headroom and stay well within the free monthly credit.
const MAX_ELEMENTS_PER_REQUEST = 400;

interface RouteMatrixElement {
  originIndex?: number;
  destinationIndex?: number;
  duration?: string;
  condition?: string;
  status?: { code?: number; message?: string };
}

export function createGoogleRoutesDriveTimeService(apiKey: string): DriveTimeService {
  return {
    async computeMatrix(origins, destinations): Promise<MatrixResult> {
      if (origins.length === 0 || destinations.length === 0) {
        return { ok: true, cells: [] };
      }
      // Chunk so no request exceeds the element cap. Keep origins whole
      // in each chunk (one origin vs N destinations), picking the chunk
      // destination count to cap at MAX_ELEMENTS_PER_REQUEST per request.
      const maxDestsPerRequest = Math.max(1, Math.floor(MAX_ELEMENTS_PER_REQUEST / origins.length));
      const chunks: PoolWaypoint[][] = [];
      for (let i = 0; i < destinations.length; i += maxDestsPerRequest) {
        chunks.push(destinations.slice(i, i + maxDestsPerRequest));
      }

      const departureTimeIso = nextWeekdayAfternoonIso();
      const cells: MatrixCell[] = [];

      for (const chunk of chunks) {
        let response: Response;
        try {
          response = await withTimeout(
            fetch(ENDPOINT, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": apiKey,
                "X-Goog-FieldMask": FIELD_MASK,
              },
              body: JSON.stringify({
                origins: origins.map((wp) => ({ waypoint: { address: wp.address } })),
                destinations: chunk.map((wp) => ({ waypoint: { address: wp.address } })),
                travelMode: "DRIVE",
                routingPreference: "TRAFFIC_AWARE",
                departureTime: departureTimeIso,
              }),
            }),
            "googleRoutes.computeRouteMatrix",
          );
        } catch (error) {
          if (error instanceof OutboundTimeoutError) {
            log.warn({ err: error.message }, "google routes timeout");
            return { ok: false, failure: { reason: "timeout", detail: error.message } };
          }
          const detail = error instanceof Error ? error.message : String(error);
          log.warn({ err: detail }, "google routes fetch threw");
          return { ok: false, failure: { reason: "non_2xx", detail } };
        }
        if (!response.ok) {
          const detail = await extractErrorDetail(response);
          // Log at the service call site so the raw HTTP status + the
          // parsed error.status / error.message land in the API log no
          // matter where the error is surfaced upstream. The API key
          // lives in request headers only — nothing about the key is
          // in `detail`.
          log.warn(
            { status: response.status, detail },
            "google routes returned non-2xx",
          );
          return {
            ok: false,
            failure: { reason: "non_2xx", detail: `HTTP ${response.status}: ${detail}` },
          };
        }
        let elements: RouteMatrixElement[];
        try {
          const parsed: unknown = await response.json();
          if (Array.isArray(parsed)) {
            elements = parsed as RouteMatrixElement[];
          } else {
            // 2xx with a non-array body is a Routes API error shape (the
            // key is valid but the request shape is wrong, or the
            // service returned an error envelope). Surface the shape so
            // we can diagnose instead of silently returning no cells.
            const preview = summarizeUnexpectedBody(parsed);
            log.warn({ preview }, "google routes 2xx non-array response");
            return {
              ok: false,
              failure: { reason: "parse", detail: `unexpected response shape: ${preview}` },
            };
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          log.warn({ err: detail }, "google routes response parse failed");
          return { ok: false, failure: { reason: "parse", detail } };
        }
        for (const element of elements) {
          const originIndex = element.originIndex ?? -1;
          const destinationIndex = element.destinationIndex ?? -1;
          const origin = origins[originIndex];
          const destination = chunk[destinationIndex];
          if (!origin || !destination) continue;
          const okStatus = (element.status?.code ?? 0) === 0;
          const routable = okStatus && element.condition === "ROUTE_EXISTS" && typeof element.duration === "string";
          const durationMinutes = routable ? parseDurationSecondsToMinutes(element.duration!) : 0;
          cells.push({
            fromId: origin.id,
            toId: destination.id,
            durationMinutes,
            routable,
          });
        }
      }
      return { ok: true, cells };
    },
  };
}

// Pull Google's error payload out of a non-2xx response so the caller
// can log *why* the request failed (Routes API disabled, key invalid,
// billing not enabled, bad field mask, etc.) instead of just "HTTP 403".
// The API key lives in request headers only — response bodies are safe
// to surface. Truncated to keep logs/clients from drowning in noise.
async function extractErrorDetail(response: Response): Promise<string> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return response.statusText || "no response body";
  }
  if (text.length === 0) return response.statusText || "empty response body";
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === "object" && "error" in parsed) {
      const err = (parsed as { error?: { message?: unknown; status?: unknown } }).error;
      const parts: string[] = [];
      if (err && typeof err.status === "string") parts.push(err.status);
      if (err && typeof err.message === "string") parts.push(err.message);
      if (parts.length > 0) return truncate(parts.join(" — "), 500);
    }
  } catch {
    // Not JSON — fall through and surface the raw text, truncated.
  }
  return truncate(text, 500);
}

function summarizeUnexpectedBody(body: unknown): string {
  if (body === null) return "null";
  if (typeof body !== "object") return `${typeof body}: ${truncate(String(body), 200)}`;
  if ("error" in body) {
    const err = (body as { error?: { message?: unknown; status?: unknown } }).error;
    const parts: string[] = [];
    if (err && typeof err.status === "string") parts.push(err.status);
    if (err && typeof err.message === "string") parts.push(err.message);
    if (parts.length > 0) return truncate(parts.join(" — "), 500);
  }
  try {
    return truncate(JSON.stringify(body), 200);
  } catch {
    return "object (unserializable)";
  }
}

function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  return `${input.slice(0, max)}…`;
}

// Duration is returned as a string like "1234s". Ceil up so a 61-second
// drive doesn't disappear into 1 minute when a traffic spike lands us at
// 61.9s on the next call — 2 min and 1 min differ at the scale of the
// slot grid.
function parseDurationSecondsToMinutes(duration: string): number {
  const seconds = Number(duration.replace(/s$/, ""));
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.ceil(seconds / 60);
}

// Returns the next Tuesday at 3 PM America/Los_Angeles as an ISO string
// in UTC. "Typical weekday afternoon" per ADR 044 — a representative
// commute slice that won't be skewed by weekend or rush-hour edges.
function nextWeekdayAfternoonIso(): string {
  const nowUtc = Date.now();
  // Find the LA-local date for right now.
  const laParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date(nowUtc));
  const weekday = laParts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const todayIso = weekdayMap[weekday] ?? 1;
  const daysUntilTuesday = (2 - todayIso + 7) % 7 || 7; // always "next" Tuesday, never today
  const year = Number(laParts.find((p) => p.type === "year")?.value);
  const month = Number(laParts.find((p) => p.type === "month")?.value);
  const day = Number(laParts.find((p) => p.type === "day")?.value);
  // Build a UTC date for 3 PM LA on the target day. LA is UTC-8 standard,
  // UTC-7 daylight. Computing precisely: construct a wall-clock timestamp
  // at 15:00 LA, then use toLocaleString tricks to resolve the UTC offset.
  const targetDayUtcMs = Date.UTC(year, month - 1, day + daysUntilTuesday, 15, 0, 0);
  // Correct the offset: find the LA offset at target day.
  const offsetMinutes = getLaOffsetMinutesAt(new Date(targetDayUtcMs));
  return new Date(targetDayUtcMs + offsetMinutes * 60_000).toISOString();
}

function getLaOffsetMinutesAt(date: Date): number {
  const laWall = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => Number(laWall.find((p) => p.type === type)?.value ?? 0);
  const laEpoch = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return (date.getTime() - laEpoch) / 60_000;
}
