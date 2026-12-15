import { describe, expect, it } from "vitest";
import { chipDay, eventOnShift, shiftAt, shiftWhen, stripShift, stripShifts, watchOnShift } from "./shiftStrip";

describe("shift strip", () => {
  it("names the watch on each shift, as the server does", () => {
    expect(watchOnShift("2026-12-14", "day")).toEqual({ watch: "Blue", label: "1st Day" });
    expect(watchOnShift("2026-12-14", "night")).toEqual({ watch: "White", label: "1st Night" });
    expect(watchOnShift("2026-12-16", "night")).toEqual({ watch: "Blue", label: "1st Night" });
    expect(watchOnShift("2026-12-18", "day")).toEqual({ watch: "Amber", label: "1st Day" });
  });

  it("gives UK times in winter and summer", () => {
    const night = stripShift("2026-12-15", "night");
    expect(night.start.toISOString()).toBe("2026-12-15T18:00:00.000Z");
    expect(night.end.toISOString()).toBe("2026-12-16T08:00:00.000Z");
    const summer = stripShift("2026-06-15", "day");
    expect(summer.start.toISOString()).toBe("2026-06-15T07:00:00.000Z");
    expect(summer.watch).toBe("White");
  });

  it("finds the shift that's on, a night belonging to the day it began", () => {
    expect(shiftAt(new Date("2026-12-15T05:30:00Z")).key).toBe("2026-12-14-night");
    expect(shiftAt(new Date("2026-12-15T12:00:00Z")).key).toBe("2026-12-15-day");
    expect(shiftAt(new Date("2026-12-15T19:00:00Z")).key).toBe("2026-12-15-night");
  });

  it("lists every shift from a few days back to a fortnight ahead", () => {
    const list = stripShifts(new Date("2026-12-15T12:00:00Z"));
    expect(list).toHaveLength(36);
    expect(list[0].key).toBe("2026-12-12-day");
    expect(list[1].key).toBe("2026-12-12-night");
    expect(list.at(-1)!.key).toBe("2026-12-29-night");
  });

  it("says whether a shift is over, on or to come", () => {
    const s = stripShift("2026-12-15", "day");
    expect(shiftWhen(s, new Date("2026-12-15T07:00:00Z"))).toBe("ahead");
    expect(shiftWhen(s, new Date("2026-12-15T08:00:00Z"))).toBe("now");
    expect(shiftWhen(s, new Date("2026-12-15T18:00:00Z"))).toBe("past");
  });

  it("labels chip days", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    expect(chipDay("2026-12-15", now)).toBe("Today");
    expect(chipDay("2026-12-16", now)).toBe("Tomorrow");
    expect(chipDay("2026-12-14", now)).toBe("Yesterday");
    expect(chipDay("2026-12-18", now)).toBe("Fri 18");
  });

  it("puts calendar events on the shifts they fall in", () => {
    const day = stripShift("2026-12-16", "day");
    const night = stripShift("2026-12-16", "night");
    const lastNight = stripShift("2026-12-15", "night");
    const hfsv = { start_time: "2026-12-16T13:00:00Z", end_time: "2026-12-16T14:00:00Z" };
    expect(eventOnShift(hfsv, day)).toBe(true);
    expect(eventOnShift(hfsv, night)).toBe(false);
    const allDay = { start_time: "2026-12-16T00:00:00Z", end_time: "2026-12-17T00:00:00Z", all_day: true };
    expect(eventOnShift(allDay, day)).toBe(true);
    expect(eventOnShift(allDay, night)).toBe(true);
    expect(eventOnShift(allDay, lastNight)).toBe(false);
    const late = { start_time: "2026-12-16T07:30:00Z", end_time: "2026-12-16T08:00:00Z" };
    expect(eventOnShift(late, lastNight)).toBe(true);
    expect(eventOnShift(late, day)).toBe(false);
  });
});
