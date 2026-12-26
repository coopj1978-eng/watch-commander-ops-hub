import { describe, expect, it } from "vitest";
import {
  asBooking, extraShift, isWholeShift, offWatch, pickShift, shiftsDue, toilLeftBehind, toilOffExtra, toilOffWith, toilTakes, type ShiftBooking,
} from "./extraShifts";

// Mon 28 Dec 2026: Red 1st Day, Amber 1st Night, Blue resting. Tue 29: Red 2nd
// Day, Amber 2nd Night. Wed 30: Blue 1st Day, Red 1st Night. Thu 31: Blue 2nd
// Day, Red 2nd Night.
const EVAN = "evan"; // Blue
const book = (b: Partial<ShiftBooking>): ShiftBooking => ({
  id: 1, type: "orange_day", user_id: EVAN, user_name: "Evan Shaw", start: "2026-12-28", end: "2026-12-28", day_night: "Day",
  watch_unit: "Blue", covering_watch: null, covering_user_id: null, covering_name: null, ...b,
});
const orange = book({ covering_watch: "Red" });
const toil = book({ id: 2, type: "toil", covering_watch: "Red", toil_hours: 10 });
const due = (date: string, bookings: ShiftBooking[]) => shiftsDue({ userId: EVAN, watch: "Blue", date, bookings });
const takes = (o: Partial<Parameters<typeof toilTakes>[0]>) =>
  toilTakes({ userId: EVAN, watch: "Blue", start: "2026-12-28", end: "2026-12-28", dayNight: "Day", bookings: [orange], ...o });

describe("whose shift TOIL is off", () => {
  it("their own watch's, unless it says another", () => {
    expect(toilOffWith(toil)).toBe("Red");
    expect(offWatch(toil)).toBe("Red");
    for (const own of [null, "Blue", "blue"]) {
      expect(toilOffWith(book({ type: "toil", covering_watch: own }))).toBeNull();
      expect(offWatch(book({ type: "toil", covering_watch: own }))).toBe("Blue");
    }
    // On anything else that watch means something else.
    expect(toilOffWith(orange)).toBeNull();
    expect(offWatch(book({ type: "h4h" }))).toBe("Blue");
  });
});

describe("an extra shift", () => {
  it("an orange day or a flexi payback, with the watch it's for", () => {
    expect(extraShift(orange, EVAN, "2026-12-28")).toEqual({ date: "2026-12-28", dayNight: "Day", watch: "Red", why: "Orange day" });
    expect(extraShift(book({ type: "flexi_payback", covering_watch: "Amber", day_night: "Night" }), EVAN, "2026-12-28"))
      .toMatchObject({ dayNight: "Night", watch: "Amber", why: "Flexi payback" });
    expect(extraShift(orange, EVAN, "2026-12-29")).toBeNull();
    expect(extraShift(orange, "someone", "2026-12-28")).toBeNull();
  });

  it("covering someone's Head for Head or TOIL, with the watch they're off", () => {
    const h4h = book({ type: "h4h", user_id: "joe", watch_unit: "Red", covering_user_id: EVAN });
    expect(extraShift(h4h, EVAN, "2026-12-28")).toMatchObject({ dayNight: "Day", watch: "Red", why: "H4H cover" });
    expect(extraShift(h4h, "joe", "2026-12-28")).toBeNull();
    // Joe, on Red, has TOIL off an orange day with Amber: that's where his cover goes.
    const off = book({ type: "toil", user_id: "joe", watch_unit: "Red", covering_watch: "Amber", covering_user_id: EVAN, day_night: "Night" });
    expect(extraShift(off, EVAN, "2026-12-28")).toMatchObject({ dayNight: "Night", watch: "Amber", why: "TOIL cover" });
  });

  it("an older one with no watch, or no Day or Night, is worked out from the rota", () => {
    expect(extraShift(book({}), EVAN, "2026-12-28")).toMatchObject({ dayNight: "Day", watch: "Red" });
    expect(extraShift(book({ covering_watch: "Amber", day_night: null }), EVAN, "2026-12-28")).toMatchObject({ dayNight: "Night", watch: "Amber" });
    expect(extraShift(book({ day_night: null }), EVAN, "2026-12-28")).toBeNull();
  });

  it("not overtime, a flexi day or their own TOIL", () => {
    for (const type of ["overtime", "flexi", "toil", "training"]) {
      expect(extraShift(book({ type, covering_watch: "Red" }), EVAN, "2026-12-28")).toBeNull();
    }
  });
});

describe("the TOIL that takes someone off one", () => {
  const red = { date: "2026-12-28", dayNight: "Day" as const, watch: "Red" };
  it("the same date, Day or Night, and watch", () => {
    expect(toilOffExtra([orange, toil], EVAN, red)).toBe(toil);
    expect(toilOffExtra([toil], EVAN, { ...red, watch: null })).toBe(toil);
    expect(toilOffExtra([toil], EVAN, { ...red, dayNight: "Night" })).toBeUndefined();
    expect(toilOffExtra([toil], EVAN, { ...red, date: "2026-12-29" })).toBeUndefined();
    expect(toilOffExtra([toil], EVAN, { ...red, watch: "Amber" })).toBeUndefined();
    expect(toilOffExtra([toil], "someone", red)).toBeUndefined();
  });
  it("not TOIL off their own watch's shift", () => {
    expect(toilOffExtra([book({ type: "toil" })], EVAN, red)).toBeUndefined();
  });
});

describe("the shifts someone is down for", () => {
  it("their own watch's, from the rota", () => {
    expect(due("2026-12-30", [])).toEqual([{ date: "2026-12-30", dayNight: "Day", watch: "Blue" }]);
    expect(due("2026-12-28", [])).toEqual([]);
    expect(due("", [])).toEqual([]);
    expect(shiftsDue({ userId: EVAN, watch: null, date: "2026-12-30", bookings: [] })).toEqual([]);
  });

  it("an extra one on a rest day", () => {
    expect(due("2026-12-28", [orange])).toEqual([{ date: "2026-12-28", dayNight: "Day", watch: "Red", extra: "Orange day" }]);
  });

  it("both, when an extra night follows their own day", () => {
    const night = book({ start: "2026-12-30", end: "2026-12-30", day_night: "Night", covering_watch: "Red" });
    expect(due("2026-12-30", [night]).map((s) => `${s.watch} ${s.dayNight}`)).toEqual(["Blue Day", "Red Night"]);
    // An orange day on the shift their own watch is working anyway is that shift.
    expect(due("2026-12-30", [book({ start: "2026-12-30", end: "2026-12-30", covering_watch: "Blue" })])).toEqual([{ date: "2026-12-30", dayNight: "Day", watch: "Blue" }]);
  });

  it("says what already takes them off it", () => {
    expect(due("2026-12-28", [orange, toil])[0].off).toBe(toil);
    const flexi = book({ type: "flexi", start: "2026-12-30", end: "2026-12-30" });
    expect(due("2026-12-30", [flexi])[0].off).toBe(flexi);
    // Off another watch's shift isn't off their own, nor the other way round.
    const stray = book({ type: "toil", start: "2026-12-30", end: "2026-12-30", covering_watch: "Red" });
    expect(due("2026-12-30", [stray])[0].off).toBeUndefined();
    expect(due("2026-12-28", [orange, book({ type: "toil" })])[0].off).toBeUndefined();
  });

  it("overtime on its own gives them nothing to take TOIL off", () => {
    expect(due("2026-12-28", [book({ type: "overtime", covering_watch: "Red" })])).toEqual([]);
  });
});

describe("which of them TOIL is off", () => {
  const own = { date: "2026-12-30", dayNight: "Day" as const, watch: "Blue" };
  const extra = { date: "2026-12-30", dayNight: "Night" as const, watch: "Red", extra: "Orange day" as const };
  it("the only one, or the one asked for", () => {
    expect(pickShift([own])).toEqual({ shift: own });
    expect(pickShift([own, extra], "Night")).toEqual({ shift: extra });
    expect(pickShift([own, { ...extra, off: toil }])).toEqual({ shift: own });
  });
  it("otherwise says why not", () => {
    expect(pickShift([])).toEqual({ why: "none" });
    expect(pickShift([own], "Night")).toEqual({ why: "none" });
    expect(pickShift([own, extra])).toEqual({ why: "which" });
    expect(pickShift([{ ...extra, off: toil }])).toEqual({ why: "off" });
  });
});

describe("saving TOIL", () => {
  it("off an orange day with another watch", () => {
    expect(takes({})).toEqual({ watch: "Red", dayNight: "Day", mixed: false });
    // Nobody said Day or Night, and there's only the one shift.
    expect(takes({ dayNight: null })).toEqual({ watch: "Red", dayNight: "Day", mixed: false });
    expect(takes({ dayNight: "Night" })).toEqual({ watch: null, dayNight: "Night", mixed: false });
  });
  it("off their own watch's shift, or a date with no shift, as before", () => {
    expect(takes({ start: "2026-12-30", end: "2026-12-31" })).toEqual({ watch: null, dayNight: "Day", mixed: false });
    expect(takes({ bookings: [] })).toEqual({ watch: null, dayNight: "Day", mixed: false });
    expect(takes({ bookings: [], dayNight: null })).toEqual({ watch: null, dayNight: null, mixed: false });
  });
  it("comes to the same answer when it's already booked", () => {
    expect(takes({ bookings: [orange, toil] })).toMatchObject({ watch: "Red" });
  });
  it("two days with the same watch are one booking; two watches aren't", () => {
    const tue = book({ id: 3, start: "2026-12-29", end: "2026-12-29", covering_watch: "Red" });
    expect(takes({ end: "2026-12-29", bookings: [orange, tue] })).toEqual({ watch: "Red", dayNight: "Day", mixed: false });
    expect(takes({ end: "2026-12-30", bookings: [orange, tue] })).toMatchObject({ mixed: true });
    expect(takes({ start: "2026-12-29", end: "2026-12-30", bookings: [] })).toEqual({ watch: null, dayNight: "Day", mixed: false });
  });
  it("a slip of the year doesn't tie the server up", () => {
    expect(takes({ start: "2026-12-30", end: "9999-12-31", bookings: [] })).toMatchObject({ watch: null, dayNight: "Day" });
  });
  it("the whole shift, or part of it", () => {
    expect(isWholeShift(toil, "2026-12-28", "Day")).toBe(true);
    expect(isWholeShift({ toil_hours: "10.00" }, "2026-12-28", "Day")).toBe(true);
    expect(isWholeShift({ toil_hours: 4 }, "2026-12-28", "Day")).toBe(false);
    // Sunday's day is 8 hours; Saturday's night is 16.
    expect(isWholeShift({ toil_hours: 8 }, "2026-12-27", "Day")).toBe(true);
    expect(isWholeShift({ toil_hours: 14 }, "2026-12-26", "Night")).toBe(false);
  });
});

describe("an extra shift with TOIL on it", () => {
  const all = [orange, toil];
  it("can't be deleted or moved from under it", () => {
    expect(toilLeftBehind(all, 1)).toBe(toil);
    expect(toilLeftBehind(all, 1, { ...orange, start: "2026-12-29", end: "2026-12-29" })).toBe(toil);
    expect(toilLeftBehind(all, 1, { ...orange, day_night: "Night", covering_watch: "Amber" })).toBe(toil);
  });
  it("can still have its note changed, and anything else can go", () => {
    expect(toilLeftBehind(all, 1, { ...orange })).toBeUndefined();
    expect(toilLeftBehind(all, 2)).toBeUndefined();
    expect(toilLeftBehind([orange], 1)).toBeUndefined();
    expect(toilLeftBehind(all, 99)).toBeUndefined();
    // Booked twice by mistake: one can go, as the other is still there.
    expect(toilLeftBehind([...all, { ...orange, id: 3 }], 1)).toBeUndefined();
  });
  it("covering someone: the cover can't change, though the person off still can delete their own", () => {
    const h4h = book({ id: 5, type: "h4h", user_id: "joe", user_name: "Joe Barr", watch_unit: "Red", covering_user_id: EVAN });
    expect(toilLeftBehind([h4h, toil], 5)).toBe(toil);
    expect(toilLeftBehind([h4h, toil], 5, { ...h4h, covering_user_id: "amy" })).toBe(toil);
    expect(toilLeftBehind([h4h, toil], 5, { ...h4h, covering_name: "Evan S" })).toBeUndefined();
  });
});

describe("a booking from the API", () => {
  it("has plain dates and no blanks", () => {
    expect(asBooking({
      id: "7", type: "toil", user_id: EVAN, start_date: "2026-12-28T00:00:00.000Z", end_date: new Date("2026-12-28T00:00:00Z"),
      shift_day_night: "Day", watch_unit: "Blue", covering_watch: "", toil_hours: "10.00",
    })).toEqual({
      id: 7, type: "toil", user_id: EVAN, user_name: undefined, start: "2026-12-28", end: "2026-12-28", day_night: "Day",
      watch_unit: "Blue", covering_watch: null, covering_user_id: null, covering_name: null, toil_hours: "10.00",
    });
  });
});
