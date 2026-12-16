import { describe, it, expect } from "vitest";
import { needsName, thisMonth } from "./targets";

describe("this month so far", () => {
  const now = new Date(2026, 10, 9, 12); // 9 Nov 2026, local
  it("counts only this month's dates", () => {
    const r = thisMonth([
      new Date(2026, 10, 1, 10).toISOString(),
      new Date(2026, 10, 8, 20).toISOString(),
      new Date(2026, 9, 31, 10).toISOString(),
      null,
      undefined,
    ], 36, now);
    expect(r).toEqual({ month: "November", count: 2, pace: 12 });
  });
  it("community's 6 a quarter is 2 a month", () => {
    expect(thisMonth([], 6, now).pace).toBe(2);
  });
});

describe("engagements that need a proper name", () => {
  it("flags blanks, bare numbers and Untitled", () => {
    for (const t of ["", "  ", null, undefined, "1", "4", "#3", "Untitled", "untitled engagement", "Engagement 2", "Community engagement"]) {
      expect(needsName(t)).toBe(true);
    }
  });
  it("leaves real names alone", () => {
    for (const t of ["Fire safety talk, Springburn Library", "Open day", "Cubs visit 1st Springburn", "Hub 2 open day"]) {
      expect(needsName(t)).toBe(false);
    }
  });
});
