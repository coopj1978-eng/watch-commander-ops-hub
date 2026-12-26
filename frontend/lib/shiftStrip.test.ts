import { describe, expect, it } from "vitest";
import { shiftSlot } from "~backend/lib/shiftRota";
import { chipDay, dateOnShift, eventOnShift, neighbourShift, nextShiftOf, shiftAt, shiftFromKey, shiftsToShow, shiftWhen, stripShift, stripShifts, watchOnShift } from "./shiftStrip";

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

  it("starts Sunday's day at 10:00, and keeps Saturday's night on until then", () => {
    const night = stripShift("2026-12-26", "night");
    const sunday = stripShift("2026-12-27", "day");
    expect(night.end.toISOString()).toBe("2026-12-27T10:00:00.000Z");
    expect(sunday.start.toISOString()).toBe("2026-12-27T10:00:00.000Z");
    expect(sunday.end.toISOString()).toBe("2026-12-27T18:00:00.000Z");
    expect(shiftAt(new Date("2026-12-27T09:59:00Z")).key).toBe("2026-12-26-night");
    expect(shiftAt(new Date("2026-12-27T10:00:00Z")).key).toBe("2026-12-27-day");
    expect(shiftAt(new Date("2026-12-28T08:00:00Z")).key).toBe("2026-12-28-day");
    // A 9 o'clock visit on a Sunday is the night watch's.
    expect([night, sunday].map((x) => dateOnShift("2026-12-27T09:00:00Z", x))).toEqual([true, false]);
  });

  it("has the same shifts as the server, one straight after another, for over a year", () => {
    let last: Date | null = null;
    for (let i = 0; i < 400; i++) {
      const date = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
      for (const type of ["day", "night"] as const) {
        const { start, end } = stripShift(date, type);
        const server = shiftSlot(date, type);
        expect([start, end], `${date} ${type}`).toEqual([server.start, server.end]);
        if (last) expect(start, `${date} ${type}`).toEqual(last);
        last = end;
      }
    }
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
    // "Fri 1" could be any month.
    expect(chipDay("2027-01-01", now)).toBe("Fri 1 Jan");
  });

  it("puts a visit on the shift it falls in, or on both of its day's when it has no time", () => {
    const day = stripShift("2026-12-23", "day");
    const night = stripShift("2026-12-23", "night");
    expect([day, night].map((x) => dateOnShift("2026-12-23T10:30:00Z", x))).toEqual([true, false]);
    // 08:00 is the day's, 18:00 the night's, and 02:00 belongs to the night before.
    expect([day, night].map((x) => dateOnShift("2026-12-23T08:00:00Z", x))).toEqual([true, false]);
    expect([day, night].map((x) => dateOnShift("2026-12-23T18:00:00Z", x))).toEqual([false, true]);
    expect([day, night].map((x) => dateOnShift("2026-12-24T02:00:00Z", x))).toEqual([false, true]);
    expect([day, night].map((x) => dateOnShift("2026-12-23T00:00:00Z", x))).toEqual([true, true]);
    // A date box in summer: midnight UTC, which is 01:00 here.
    expect(dateOnShift("2027-07-06T00:00:00Z", stripShift("2027-07-06", "day"))).toBe(true);
    expect(dateOnShift("2027-07-06T00:00:00Z", stripShift("2027-07-05", "night"))).toBe(false);
  });

  it("opens the shift named in the address, and nothing that isn't one", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    expect(shiftFromKey("2026-12-23-day", now)).toEqual(stripShift("2026-12-23", "day"));
    expect(shiftFromKey("2026-12-24-night", now)?.watch).toBe("Blue");
    for (const bad of [null, "", "tomorrow", "2026-12-23", "2026-13-45-day", "2026-02-30-day", "2026-12-23-evening"]) {
      expect(shiftFromKey(bad, now)).toBeNull();
    }
    // Too far back or ahead for the server to work out.
    expect(shiftFromKey("2026-10-20-day", now)).toBeNull();
    expect(shiftFromKey("2027-03-24-day", now)).not.toBeNull();
    expect(shiftFromKey("2027-03-25-day", now)).toBeNull();
  });

  it("finds your watch's next shift, on or off duty", () => {
    // Blue's 1st Day: the next is tomorrow's 2nd Day.
    expect(nextShiftOf("Blue", new Date("2026-12-22T12:00:00Z"))?.key).toBe("2026-12-23-day");
    // The 2nd Day done: Christmas Eve night.
    expect(nextShiftOf("blue", new Date("2026-12-23T19:00:00Z"))?.key).toBe("2026-12-24-night");
    // Off after the 2nd Night: the next tour.
    expect(nextShiftOf("Blue", new Date("2026-12-26T12:00:00Z"))?.label).toBe("1st Day");
    expect(nextShiftOf(null, new Date("2026-12-22T12:00:00Z"))).toBeNull();
  });

  it("shows only your watch's shifts when asked, with the one that's on", () => {
    const now = new Date("2026-12-22T20:00:00Z"); // White's night
    const mine = shiftsToShow(now, "Blue", true);
    expect(mine.filter((s) => s.watch !== "Blue").map((s) => s.key)).toEqual(["2026-12-22-night"]);
    expect(mine.at(-1)!.date > "2027-01-25").toBe(true);
    expect(shiftsToShow(now, "Blue", false)).toEqual(stripShifts(now));
    expect(shiftsToShow(now, null, true)).toEqual(stripShifts(now));
  });

  it("steps to the shift before or after, even from one that isn't in the list", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const all = shiftsToShow(now, "Blue", false);
    const mine = shiftsToShow(now, "Blue", true);
    const tomorrow = stripShift("2026-12-23", "day");
    expect(neighbourShift(all, tomorrow, 1)?.key).toBe("2026-12-23-night");
    expect(neighbourShift(mine, tomorrow, 1)?.key).toBe("2026-12-24-night");
    expect(neighbourShift(mine, tomorrow, -1)?.key).toBe("2026-12-22-day");
    expect(neighbourShift(mine, stripShift("2026-12-23", "night"), 1)?.key).toBe("2026-12-24-night");
    expect(neighbourShift(all, all.at(-1)!, 1)).toBeNull();
    expect(neighbourShift(all, all[0], -1)).toBeNull();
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
