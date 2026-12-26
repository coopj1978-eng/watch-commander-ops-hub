import { describe, expect, it } from "vitest";
import { coveredBy, toilProblem, wholeShiftHours } from "./toil";

describe("logging TOIL", () => {
  const crew = { hours: 10, hasCover: true, available: 10, manager: false };
  const wc = { hours: 10, hasCover: false, available: 0, manager: true };

  it("a WC/CC can log it with no cover, and before the hours are on the hub", () => {
    expect(toilProblem(wc)).toBeNull();
  });
  it("someone logging their own needs a cover and the hours", () => {
    expect(toilProblem(crew)).toBeNull();
    expect(toilProblem({ ...crew, hasCover: false })).toMatch(/Say who's covering/);
    expect(toilProblem({ ...crew, available: 4 })).toMatch(/needs 10 hours of TOIL and there's 4 hours on the hub/);
    expect(toilProblem({ ...crew, hours: 4.5, available: 4.33 })).toMatch(/needs 4 hours 30 minutes of TOIL and there's 4 hours 20 minutes on the hub/);
  });
  it("goes by the minute, not the last decimal place", () => {
    // 4 hours 20, kept as 4.33 and added up as 4.3333…: enough for each other.
    expect(toilProblem({ ...crew, hours: 13 / 3, available: 4.33 })).toBeNull();
    expect(toilProblem({ ...crew, hours: 4.33, available: 13 / 3 })).toBeNull();
    expect(toilProblem({ ...crew, hours: 4.35, available: 4.33 })).toMatch(/4 hours 21 minutes/);
  });
  it("changing something else on it isn't checked against the hours", () => {
    expect(toilProblem({ ...crew, available: Infinity })).toBeNull();
  });
  it("is never under 4 hours, whoever logs it", () => {
    for (const hours of [undefined, null, 0, 3.5, NaN]) {
      expect(toilProblem({ ...wc, hours })).toMatch(/4 hours or more/);
      expect(toilProblem({ ...crew, hours })).toMatch(/4 hours or more/);
    }
    expect(toilProblem({ ...wc, hours: 4 })).toBeNull();
  });
  it("a day is 10 hours and a night 14", () => {
    expect([wholeShiftHours("Day"), wholeShiftHours("Night")]).toEqual([10, 14]);
  });
  it("wording", () => {
    expect(coveredBy("Sam Kerr")).toBe(" (covered by Sam Kerr)");
    expect(coveredBy(null, "u-1")).toBe(" (covered by cover)");
    expect(coveredBy(null)).toBe("");
    expect(coveredBy("", "")).toBe("");
  });
});
