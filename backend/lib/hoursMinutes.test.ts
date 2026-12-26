import { describe, expect, it } from "vitest";
import { fromMinutes, hoursShort, hoursTight, hoursWords, toMinutes } from "./hoursMinutes";

describe("hours and minutes", () => {
  it("every minute up to 99 hours comes back as it went in, from the two decimal places it's kept to", () => {
    for (let minute = 1; minute <= 99 * 60; minute++) {
      const kept = fromMinutes(minute);
      expect(toMinutes(kept.toFixed(2))).toBe(minute);
      expect(toMinutes(-kept)).toBe(-minute);
    }
  });
  it("whole hours are kept exactly, so a whole shift is still 10 or 14", () => {
    for (let h = 0; h <= 99; h++) expect(fromMinutes(h * 60)).toBe(h);
    expect([fromMinutes(30), fromMinutes(20), fromMinutes(15), fromMinutes(270)]).toEqual([0.5, 0.33, 0.25, 4.5]);
  });
  it("adds up in minutes: three lots of 20 are an hour, not 59", () => {
    const twenty = fromMinutes(20);
    expect(toMinutes(twenty * 3)).toBe(59);
    expect(toMinutes(twenty) * 3).toBe(60);
  });
  it("what's missing or isn't a number counts as none", () => {
    expect([toMinutes(null), toMinutes(undefined), toMinutes(""), toMinutes("ten"), toMinutes(NaN)]).toEqual([0, 0, 0, 0, 0]);
  });

  it("in a sentence", () => {
    expect([9.5, 10, 1, 1.02, 0.75, 0.02, 0, -4, -0.5, "38.30", 16.15 - 8].map(hoursWords)).toEqual([
      "9 hours 30 minutes", "10 hours", "1 hour", "1 hour 1 minute", "45 minutes", "1 minute", "0 hours", "−4 hours", "−30 minutes", "38 hours 18 minutes", "8 hours 9 minutes",
    ]);
  });
  it("in a figure or a table", () => {
    expect([9.5, 9.08, 10, 0.75, 0, -4, -13.5, "16.15"].map(hoursShort)).toEqual(
      ["9h\u00A030m", "9h\u00A005m", "10h", "45m", "0h", "−4h", "−13h\u00A030m", "16h\u00A009m"],
    );
  });
  it("in a calendar title or an alert: whole hours read as they always have", () => {
    expect([10, 14, 4.5, 0.75].map((h) => hoursTight(h))).toEqual(["10hrs", "14hrs", "4hrs 30mins", "45mins"]);
    expect([2, 1.33, 0.25].map((h) => hoursTight(h, "hr"))).toEqual(["2hr", "1hr 20min", "15min"]);
  });
});
