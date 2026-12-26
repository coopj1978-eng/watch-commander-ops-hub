import { describe, expect, it } from "vitest";
import type { shift_adjustments } from "@/client";
import { boardPeople } from "./boardPeople";

type Booking = shift_adjustments.ShiftAdjustment;
let id = 0;
const book = (b: Partial<Booking>): Booking => ({
  id: ++id, user_id: "neil", user_name: "Neil Lawson", type: "flexi", start_date: "2026-12-28", end_date: "2026-12-28",
  shift_day_night: "Day", watch_unit: "Red", created_by_user_id: "neil", created_at: "", updated_at: "", ...b,
});
const red = (...bookings: Booking[]) => boardPeople("Red", "Day", bookings);

describe("who the bookings take off the board", () => {
  it("the watch's own people who are off, and why", () => {
    const r = red(book({}), book({ user_id: "amy", type: "training" }), book({ user_id: "joe", type: "toil", shift_day_night: "Night" }), book({ user_id: "ed", type: "h4h", shift_day_night: undefined }));
    expect([...r.away]).toEqual([["neil", "flexi"], ["amy", "training"], ["ed", "h4h"]]);
    expect(r.takenOff).toEqual([]);
  });

  it("not someone away working an extra shift elsewhere", () => {
    expect(red(book({ type: "orange_day", covering_watch: "Blue" }))).toMatchObject({ inbound: [] });
    expect(red(book({ type: "orange_day", covering_watch: "Blue" })).away.size).toBe(0);
  });
});

describe("who they bring in", () => {
  it("covers, once each, by name when they aren't in the hub", () => {
    const evan = { covering_user_id: "evan", covering_name: "Evan Shaw" };
    expect(red(book({ type: "h4h", ...evan }), book({ user_id: "amy", type: "toil", ...evan }), book({ user_id: "joe", type: "toil", covering_name: "Tom Weir" }), book({ user_id: "ed", type: "toil" })).covers).toEqual([
      { name: "Evan Shaw", userId: "evan", kind: "H4H" },
      { name: "Tom Weir", userId: undefined, kind: "TOIL" },
    ]);
  });

  it("anyone booked with this watch, but overtime with your own is already on the roster", () => {
    const evan = { user_id: "evan", user_name: "Evan Shaw", watch_unit: "Blue", covering_watch: "red" };
    expect(red(book({ ...evan, type: "orange_day" }), book({ ...evan, type: "overtime" }), book({ type: "overtime", covering_watch: "Red" })).inbound)
      .toEqual([{ userId: "evan", name: "Evan Shaw", type: "orange_day", watchUnit: "Blue" }]);
  });
});

describe("TOIL off a shift someone was coming in for", () => {
  const evan = { user_id: "evan", user_name: "Evan Shaw", watch_unit: "Blue", covering_watch: "Red" };
  const orange = book({ ...evan, type: "orange_day" });
  const toil = book({ ...evan, type: "toil", covering_user_id: "tom", covering_name: "Tom Weir" });

  it("takes them off this board, whoever covers the TOIL comes in", () => {
    for (const all of [[orange, toil], [toil, orange]]) {
      const r = red(...all);
      expect(r.inbound).toEqual([]);
      expect(r.away.get("evan")).toBe("toil");
      expect(r.takenOff).toEqual([{ userId: "evan", name: "Evan Shaw", watchUnit: "Blue", was: "Orange Day, Blue" }]);
      expect(r.covers).toEqual([{ name: "Tom Weir", userId: "tom", kind: "TOIL" }]);
    }
  });

  it("the same when they were covering someone", () => {
    const h4h = book({ type: "h4h", covering_user_id: "evan", covering_name: "Evan Shaw" });
    const r = red(h4h, { ...toil, covering_user_id: undefined, covering_name: undefined });
    expect(r.covers).toEqual([]);
    expect(r.takenOff).toMatchObject([{ userId: "evan", was: "H4H cover" }]);
    expect([...r.away.keys()]).toEqual(["neil", "evan"]);
  });

  it("leaves their own watch's board alone", () => {
    expect(boardPeople("Blue", "Day", [orange, toil])).toEqual({ away: new Map(), covers: [], inbound: [], takenOff: [] });
    // TOIL off their own shift is still off it.
    expect(boardPeople("Blue", "Day", [{ ...toil, covering_watch: undefined }]).away.get("evan")).toBe("toil");
  });
});
