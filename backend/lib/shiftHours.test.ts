import { describe, expect, it } from "vitest";
import { addDaysIso, dayStartsAt, dayStartsAtSql, shiftAtHour, shiftFromTo, shiftLength, shiftTimes, shiftTimesShort } from "./shiftHours";

// Mon 21 Dec 2026 to Sun 27 Dec 2026.
const WEEK = Array.from({ length: 7 }, (_, i) => addDaysIso("2026-12-21", i));
const [, , , , FRI, SAT, SUN] = WEEK;

describe("a shift's hours", () => {
  it("the day shift starts at 08:00, and at 10:00 on a Sunday", () => {
    expect(WEEK.map(dayStartsAt)).toEqual([8, 8, 8, 8, 8, 8, 10]);
  });
  it("a day is 10 hours, and 8 on a Sunday", () => {
    expect(WEEK.map((d) => shiftLength(d, "day"))).toEqual([10, 10, 10, 10, 10, 10, 8]);
    expect(shiftFromTo(SUN, "day")).toEqual({ from: 10, to: 18 });
  });
  it("a night is 14 hours, and 16 on a Saturday: it works on until Sunday's day shift starts", () => {
    expect(WEEK.map((d) => shiftLength(d, "night"))).toEqual([14, 14, 14, 14, 14, 16, 14]);
    expect(shiftFromTo(SAT, "night")).toEqual({ from: 18, to: 10 });
    expect(shiftFromTo(SUN, "night")).toEqual({ from: 18, to: 8 });
  });
  it("the two shifts from one day's start to the next fill it, with no gap and nothing counted twice", () => {
    for (const d of WEEK) {
      const next = addDaysIso(d, 1);
      expect(shiftLength(d, "day") + shiftLength(d, "night")).toBe(24 + dayStartsAt(next) - dayStartsAt(d));
      expect(shiftFromTo(d, "day").to).toBe(shiftFromTo(d, "night").from);
      expect(shiftFromTo(d, "night").to).toBe(shiftFromTo(next, "day").from);
    }
    // A whole week is still a week.
    expect(WEEK.reduce((n, d) => n + shiftLength(d, "day") + shiftLength(d, "night"), 0)).toBe(7 * 24);
  });
  it("takes a booking's Day and Night as well as a slot's day and night", () => {
    expect([shiftLength(SUN, "Day"), shiftLength(SAT, "Night")]).toEqual([8, 16]);
  });
  it("is the same in summer, over a new year and on the weekends the clocks change", () => {
    expect([shiftTimes("2026-07-05", "day"), shiftTimes("2026-07-04", "night")]).toEqual(["10:00–18:00", "18:00–10:00"]);
    expect([shiftTimes("2027-01-02", "night"), shiftTimes("2027-01-03", "day")]).toEqual(["18:00–10:00", "10:00–18:00"]);
    expect([shiftLength("2026-10-24", "night"), shiftLength("2027-03-27", "night")]).toEqual([16, 16]);
  });
  it("a date box that's empty while it's being typed in gets the usual hours", () => {
    for (const date of ["", "2026-13-45"]) {
      expect([shiftLength(date, "day"), shiftLength(date, "night")]).toEqual([10, 14]);
      expect(shiftTimes(date, "night")).toBe("18:00–08:00");
    }
  });
  it("in words", () => {
    expect([shiftTimes(FRI, "day"), shiftTimes(FRI, "night")]).toEqual(["08:00–18:00", "18:00–08:00"]);
    expect([shiftTimesShort(FRI, "day"), shiftTimesShort(FRI, "night")]).toEqual(["08–18", "18–08"]);
    expect([shiftTimesShort(SUN, "day"), shiftTimesShort(SAT, "night")]).toEqual(["10–18", "18–10"]);
  });
});

describe("the shift running at an hour", () => {
  it("changes over at 08:00 and 18:00", () => {
    expect(shiftAtHour(FRI, 7)).toEqual({ date: "2026-12-24", type: "night" });
    expect(shiftAtHour(FRI, 8)).toEqual({ date: FRI, type: "day" });
    expect(shiftAtHour(FRI, 17)).toEqual({ date: FRI, type: "day" });
    expect(shiftAtHour(FRI, 18)).toEqual({ date: FRI, type: "night" });
    expect(shiftAtHour(FRI, 23)).toEqual({ date: FRI, type: "night" });
  });
  it("on a Sunday it's still Saturday's night until 10:00", () => {
    for (const hour of [0, 7, 8, 9]) expect(shiftAtHour(SUN, hour)).toEqual({ date: SAT, type: "night" });
    expect(shiftAtHour(SUN, 10)).toEqual({ date: SUN, type: "day" });
    expect(shiftAtHour(SUN, 18)).toEqual({ date: SUN, type: "night" });
    // The Sunday night ends at 08:00 on Monday, like any other.
    expect(shiftAtHour("2026-12-28", 8)).toEqual({ date: "2026-12-28", type: "day" });
  });
  it("agrees with the hours, for every hour of the week", () => {
    for (const d of WEEK) {
      for (let hour = 0; hour < 24; hour++) {
        const on = shiftAtHour(d, hour);
        const { from, to } = shiftFromTo(on.date, on.type);
        expect(on.date === d ? hour >= from : hour < to).toBe(true);
      }
    }
  });
});

describe("in SQL", () => {
  it("asks for the day of the week of the date it's given (the figures are checked against a real database)", () => {
    expect(dayStartsAtSql("d.day")).toBe("(CASE WHEN EXTRACT(DOW FROM d.day) = 0 THEN TIME '10:00' ELSE TIME '08:00' END)");
  });
});
