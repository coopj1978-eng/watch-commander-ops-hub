import { describe, expect, it } from "vitest";
import { myDays, type MyBooking } from "./myShifts";

const ME = "me";
// The watch is on days on the 20th, nights on the 22nd, resting on the 24th.
const rota = (day: string) => (day === "2026-11-20" ? "Day" : day === "2026-11-22" ? "Night" : null);
const book = (b: Partial<MyBooking>): MyBooking => ({
  type: "flexi", start_date: "2026-11-20", end_date: "2026-11-20", user_id: ME, ...b,
});

describe("my days", () => {
  it("marks you off your watch's shift for a flexi day", () => {
    const r = myDays([book({ shift_day_night: "Day" })], ME, ["2026-11-20"], rota);
    expect(r.get("2026-11-20")).toEqual({ state: "off", label: "Flexi day" });
  });

  it("names who's covering your H4H", () => {
    const r = myDays([book({ type: "h4h", covering_name: "Jo Bloggs" })], ME, ["2026-11-20"], rota);
    expect(r.get("2026-11-20")?.label).toBe("H4H, Jo Bloggs covering");
  });

  it("ignores a booking for the other shift, and one on a rest day", () => {
    const r = myDays(
      [book({ shift_day_night: "Night" }), book({ start_date: "2026-11-24", end_date: "2026-11-24" })],
      ME, ["2026-11-20", "2026-11-24"], rota,
    );
    expect(r.size).toBe(0);
  });

  it("carries the booking's id, so the label can open it to change or delete", () => {
    // A flexi payback on another watch has no entry on your own watch's calendar.
    const r = myDays(
      [book({ id: "36", type: "flexi_payback", covering_watch: "Red", shift_day_night: "Day", end_date: "2026-11-21" })],
      ME, ["2026-11-20", "2026-11-21"], rota,
    );
    expect(r.get("2026-11-20")).toMatchObject({ state: "in", label: "Flexi payback (Red)", bookingId: 36 });
    expect(r.get("2026-11-21")?.bookingId).toBe(36);
  });

  it("puts you in for an orange day on another watch", () => {
    const r = myDays(
      [book({ type: "orange_day", start_date: "2026-11-24", end_date: "2026-11-24", covering_watch: "Red", shift_day_night: "Day" })],
      ME, ["2026-11-24"], rota,
    );
    expect(r.get("2026-11-24")).toEqual({ state: "in", label: "Orange day (Red)", shift: "Day", tone: "orange" });
  });

  it("puts you in when you cover someone's H4H", () => {
    const r = myDays(
      [book({ type: "h4h", user_id: "jo", user_name: "Jo Bloggs", covering_user_id: ME, watch_unit: "Green", start_date: "2026-11-24", end_date: "2026-11-24", shift_day_night: "Night" })],
      ME, ["2026-11-24"], rota,
    );
    expect(r.get("2026-11-24")).toEqual({ state: "in", label: "H4H for Jo Bloggs (Green)", shift: "Night" });
  });

  describe("TOIL off an extra shift", () => {
    // A rest day (24 November), an orange day with Red, then TOIL for it.
    const rest = { start_date: "2026-11-24", end_date: "2026-11-24", shift_day_night: "Day" as const, watch_unit: "Blue", covering_watch: "Red" };
    const orange = book({ ...rest, id: 44, type: "orange_day" });
    const toil = book({ ...rest, id: 45, type: "toil" });
    const off = { state: "note", label: "You're off: TOIL (Red)", shift: "Day", bookingId: 45 };

    it("says you're off it, and opens the TOIL", () => {
      expect(myDays([orange, toil], ME, ["2026-11-24"], rota).get("2026-11-24")).toEqual(off);
      expect(myDays([toil, orange], ME, ["2026-11-24"], rota).get("2026-11-24")).toEqual(off);
      expect(myDays([orange], ME, ["2026-11-24"], rota).get("2026-11-24")?.state).toBe("in");
    });

    it("leaves your own watch's shift alone, and any other shift that day", () => {
      const own = { start_date: "2026-11-20", end_date: "2026-11-20" };
      expect(myDays([{ ...toil, ...own }], ME, ["2026-11-20"], rota).size).toBe(0);
      const flexi = book({ id: 7, shift_day_night: "Day" });
      const night = { ...own, shift_day_night: "Night" as const, covering_watch: "Amber" };
      // Off your own day as a flexi, and off an extra night: the flexi's line stays.
      expect(myDays([{ ...orange, ...night }, { ...toil, ...night }, flexi], ME, ["2026-11-20"], rota).get("2026-11-20")).toEqual({ state: "off", label: "Flexi day", bookingId: 7 });
      expect(myDays([orange, toil, { ...orange, id: 46, shift_day_night: "Night", covering_watch: "Green" }], ME, ["2026-11-24"], rota).get("2026-11-24"))
        .toMatchObject({ state: "in", label: "Orange day (Green)", bookingId: 46 });
    });

    it("covering it, you're in with the watch it's off", () => {
      const r = myDays([{ ...toil, user_id: "jo", user_name: "Jo Bloggs", watch_unit: "Green", covering_user_id: ME }], ME, ["2026-11-24"], rota);
      expect(r.get("2026-11-24")).toMatchObject({ state: "in", label: "TOIL cover for Jo Bloggs (Red)" });
    });
  });

  it("covers each day of a booking that runs over several days", () => {
    const r = myDays([book({ type: "training", start_date: "2026-11-20", end_date: "2026-11-22" })], ME, ["2026-11-20", "2026-11-21", "2026-11-22"], rota);
    expect([...r.keys()]).toEqual(["2026-11-20", "2026-11-22"]);
    expect(r.get("2026-11-22")?.label).toBe("Training");
  });

  it("shows a flexi you've asked for until it's decided, then the booking", () => {
    const asked = { type: "flexi", status: "with_wc", shift_date: "2026-11-20", day_night: "Day" as const, user_id: ME };
    expect(myDays([], ME, ["2026-11-20"], rota, [asked]).get("2026-11-20")).toEqual({ state: "asked", label: "Flexi day", shift: "Day" });
    expect(myDays([], ME, ["2026-11-20"], rota, [{ ...asked, status: "declined" }]).size).toBe(0);
    expect(myDays([book({ shift_day_night: "Day" })], ME, ["2026-11-20"], rota, [{ ...asked, status: "approved" }]).get("2026-11-20")?.state).toBe("off");
  });

  it("reads dates whether they come as strings or Dates", () => {
    const r = myDays([book({ start_date: new Date("2026-11-20T00:00:00Z"), end_date: "2026-11-20T00:00:00.000Z" })], ME, ["2026-11-20"], rota);
    expect(r.get("2026-11-20")?.state).toBe("off");
  });
});
