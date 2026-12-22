import { describe, expect, it } from "vitest";
import { coveredBy, hoursLabel, toilProblem, wholeShiftHours } from "./toil";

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
    expect([hoursLabel(1), hoursLabel(10), hoursLabel(16.15 - 8), hoursLabel(-1)]).toEqual(["1 hour", "10 hours", "8.15 hours", "-1 hour"]);
    expect(coveredBy("Sam Kerr")).toBe(" (covered by Sam Kerr)");
    expect(coveredBy(null, "u-1")).toBe(" (covered by cover)");
    expect(coveredBy(null)).toBe("");
    expect(coveredBy("", "")).toBe("");
  });
});
