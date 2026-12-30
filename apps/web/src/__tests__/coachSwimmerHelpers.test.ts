import { describe, expect, it, vi } from "vitest";
import {
  formatAxisDate,
  formatDayMonth,
  mapHideApiResponse,
} from "../content/CoachSwimmerDetailContent/helpers";

describe("dates", () => {
  it("show the year only outside the current one", () => {
    vi.setSystemTime(new Date("2027-01-02T20:00:00Z"));
    expect(formatDayMonth("2027-01-01")).toBe("Jan 1");
    expect(formatDayMonth("2026-12-16")).toBe("Dec 16, 2026");
    expect(formatAxisDate("2027-01-01")).toBe("Jan 1");
    expect(formatAxisDate("2026-12-06")).toBe("12/6/26");
  });
});

describe("mapHideApiResponse", () => {
  it("returns idle on 204", () => {
    expect(mapHideApiResponse(204)).toEqual({ status: "idle" });
  });

  it("returns error with not-found message on 404", () => {
    const state = mapHideApiResponse(404);
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.message).toMatch(/not found/i);
    }
  });

  it("returns generic error on unexpected status", () => {
    const state = mapHideApiResponse(500);
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.message).toMatch(/something went wrong/i);
    }
  });

  it("returns generic error on 400", () => {
    const state = mapHideApiResponse(400);
    expect(state.status).toBe("error");
  });
});
