import { describe, it, expect } from "vitest";
import { findActiveSeasonId } from "../lib/findActiveSeasonId";

// Minimal shape the function cares about; tests don't need the full
// AvailabilitySeason record.
interface Row {
  id: string;
  startDate: string;
  endDate: string;
}

function row(id: string, startDate: string, endDate: string): Row {
  return { id, startDate, endDate };
}

describe("findActiveSeasonId", () => {
  it("returns null when no seasons exist", () => {
    expect(findActiveSeasonId([], "2026-10-20")).toBeNull();
  });

  it("returns the season whose range contains today (Current)", () => {
    const seasons = [row("fall", "2026-09-01", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-10-20")).toBe("fall");
  });

  it("returns null for an Upcoming season (today is before startDate)", () => {
    const seasons = [row("spring", "2027-03-01", "2027-05-31")];
    expect(findActiveSeasonId(seasons, "2026-12-28")).toBeNull();
  });

  it("returns null for an Ended season (today is after endDate)", () => {
    // Regression for the "November to early December" bug: a season
    // whose startDate is before today was flagged Current even after
    // its endDate had passed. The shared helper now treats it as null.
    const seasons = [row("nov-early-dec", "2026-11-08", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-12-28")).toBeNull();
  });

  it("treats the first day of the season as already Current", () => {
    const seasons = [row("fall", "2026-09-01", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-09-01")).toBe("fall");
  });

  it("treats the last day of the season as still Current", () => {
    const seasons = [row("fall", "2026-09-01", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-12-05")).toBe("fall");
  });

  it("returns null the day after a season ends, even when it's the only one", () => {
    const seasons = [row("fall", "2026-09-01", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-12-06")).toBeNull();
  });

  it("returns null the day before a season starts", () => {
    const seasons = [row("fall", "2026-09-01", "2026-12-05")];
    expect(findActiveSeasonId(seasons, "2026-08-31")).toBeNull();
  });

  it("returns null between two seasons", () => {
    const seasons = [
      row("fall", "2026-09-01", "2026-12-05"),
      row("spring", "2027-03-01", "2027-05-31"),
    ];
    expect(findActiveSeasonId(seasons, "2026-12-15")).toBeNull();
  });

  it("picks the season with the latest startDate when two overlap", () => {
    // Data shouldn't normally let two seasons cover the same day, but if
    // it does (bad import, race on patch), prefer the one that started
    // most recently — the coach's intent is "the newer schedule wins".
    const seasons = [
      row("broad", "2026-09-01", "2026-12-31"),
      row("narrow", "2026-10-10", "2026-10-25"),
    ];
    expect(findActiveSeasonId(seasons, "2026-10-20")).toBe("narrow");
  });

  it("falls back to the broader season once the narrower one ends", () => {
    const seasons = [
      row("broad", "2026-09-01", "2026-12-31"),
      row("narrow", "2026-10-10", "2026-10-25"),
    ];
    expect(findActiveSeasonId(seasons, "2026-11-01")).toBe("broad");
  });

  it("is deterministic regardless of input order", () => {
    const a = [
      row("broad", "2026-09-01", "2026-12-31"),
      row("narrow", "2026-10-10", "2026-10-25"),
    ];
    const b = [...a].reverse();
    expect(findActiveSeasonId(a, "2026-10-20")).toBe(
      findActiveSeasonId(b, "2026-10-20"),
    );
  });
});
