import { describe, it, expect } from "vitest";
import { shiftStrength, type StrengthAdjustment } from "./strength";

const roster = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));
const adj = (o: Partial<StrengthAdjustment>): StrengthAdjustment => ({
  user_id: "a", user_name: "A", type: "flexi", start: "2026-11-10", end: "2026-11-10", day_night: null,
  watch_unit: "Blue", covering_watch: null, covering_user_id: null, covering_name: null, ...o,
});
const run = (o: Partial<Parameters<typeof shiftStrength>[0]>) =>
  shiftStrength({ watch: "Blue", date: "2026-11-10", dayNight: "Day", roster, absences: [], adjustments: [], ...o });

describe("riding strength", () => {
  it("everyone available with nothing booked", () => {
    expect(run({})).toMatchObject({ total: 4, available: 4, away: [], covers: [] });
  });

  it("an open sickness counts until booked back fit", () => {
    const sick = { person: "a", type: "sickness", start: "2026-11-01", end: "2026-11-03", back: null };
    expect(run({ absences: [sick] }).away).toEqual([{ id: "a", name: "A", why: "Sick" }]);
    // Back fit sets end_date to the day before the return.
    expect(run({ absences: [{ ...sick, end: "2026-11-09", back: "2026-11-10" }] }).available).toBe(4);
    expect(run({ absences: [{ ...sick, end: "2026-11-10", back: "2026-11-11" }] }).available).toBe(3);
  });

  it("leave runs its dates only", () => {
    const al = { person: "b", type: "AL", start: "2026-11-08", end: "2026-11-09", back: null };
    expect(run({ absences: [al] }).available).toBe(4);
    expect(run({ absences: [{ ...al, end: "2026-11-10" }] }).away[0].why).toBe("Leave");
  });

  it("a Day booking doesn't touch the night", () => {
    const a = adj({ type: "toil", day_night: "Day" });
    expect(run({ adjustments: [a] }).available).toBe(3);
    expect(run({ adjustments: [a], dayNight: "Night" }).available).toBe(4);
  });

  it("an H4H with a named cover nets out", () => {
    const r = run({ adjustments: [adj({ type: "h4h", covering_user_id: "x", covering_name: "X" })] });
    expect(r.available).toBe(4);
    expect(r.away[0].why).toBe("H4H");
    expect(r.covers).toEqual([{ id: "x", name: "X", why: "H4H cover", inFor: "A" }]);
  });

  it("says who's in for somebody, when the booking does", () => {
    const h4h = adj({ type: "h4h", covering_user_id: "x", covering_name: "X" });
    expect(run({ adjustments: [h4h] }).away).toEqual([{ id: "a", name: "A", why: "H4H", cover: "X" }]);
    expect(run({ adjustments: [adj({ type: "toil" })] }).away).toEqual([{ id: "a", name: "A", why: "TOIL" }]);
    // Off sick after all: nobody was asked to cover that.
    const sick = { person: "a", type: "sickness", start: "2026-11-10", end: "2026-11-10", back: null };
    expect(run({ adjustments: [h4h], absences: [sick] }).away).toEqual([{ id: "a", name: "A", why: "Sick" }]);
  });

  it("someone from another watch on Flexi payback adds one", () => {
    const r = run({ adjustments: [adj({ user_id: "y", user_name: "Y", type: "flexi_payback", watch_unit: "Red", covering_watch: "blue" })] });
    expect(r.available).toBe(5);
    expect(r.covers[0]).toMatchObject({ name: "Y", why: "Flexi payback" });
  });

  describe("TOIL off a shift someone was coming in for", () => {
    // Y, from Red, had an orange day with Blue, then got TOIL for it.
    const orange = adj({ user_id: "y", user_name: "Y", type: "orange_day", watch_unit: "Red", covering_watch: "Blue", day_night: "Day" });
    const toil = adj({ ...orange, type: "toil" });

    it("they aren't coming, whichever was booked first", () => {
      expect(run({ adjustments: [orange] }).available).toBe(5);
      expect(run({ adjustments: [orange, toil] })).toMatchObject({ total: 4, available: 4, away: [], covers: [] });
      expect(run({ adjustments: [toil, orange] })).toMatchObject({ available: 4, covers: [] });
      expect(run({ adjustments: [orange, toil] }).notComing).toEqual([{ id: "y", name: "Y", why: "TOIL" }]);
      expect(run({ adjustments: [orange, { ...toil, covering_name: "Z" }] }).notComing).toEqual([{ id: "y", name: "Y", why: "TOIL", cover: "Z" }]);
      expect(run({ adjustments: [adj({ type: "toil" })] }).notComing).toEqual([]);
      // The night's another shift.
      expect(run({ adjustments: [{ ...orange, day_night: "Night" }, toil], dayNight: "Night" }).available).toBe(5);
    });

    it("whoever covers that TOIL is coming instead", () => {
      const covered = { ...toil, covering_user_id: "z", covering_name: "Z" };
      expect(run({ adjustments: [orange, covered] }).covers).toEqual([{ id: "z", name: "Z", why: "TOIL cover", inFor: "Y" }]);
    });

    it("their own watch's count isn't touched, or its cover's", () => {
      const own = { watch: "Red", roster: [{ id: "y", name: "Y" }] };
      expect(run({ ...own, adjustments: [orange, { ...toil, covering_user_id: "z", covering_name: "Z" }] }))
        .toMatchObject({ total: 1, available: 1, away: [], covers: [] });
      // TOIL off their own watch's shift still is.
      expect(run({ ...own, adjustments: [{ ...toil, covering_watch: null }] }).away).toEqual([{ id: "y", name: "Y", why: "TOIL" }]);
      expect(run({ ...own, adjustments: [{ ...toil, covering_watch: "red" }] }).available).toBe(0);
    });

    it("the same when they were covering a Head for Head", () => {
      const h4h = adj({ type: "h4h", covering_user_id: "y", covering_name: "Y" });
      expect(run({ adjustments: [h4h] }).available).toBe(4);
      expect(run({ adjustments: [h4h, toil] })).toMatchObject({ available: 3, covers: [], away: [{ id: "a", why: "H4H" }] });
    });
  });

  describe("marked as not in at roll call", () => {
    it("is off the count, unless something booked says why already", () => {
      const r = run({ notInIds: new Set(["a", "b"]), adjustments: [adj({ type: "flexi" })] });
      expect(r.away.map((x) => `${x.id}:${x.why}`)).toEqual(["a:Flexi", "b:Not in"]);
      expect(r.available).toBe(2);
    });
    it("comes before being detached: they never got to either", () => {
      expect(run({ notInIds: new Set(["a"]), detachedIds: new Set(["a"]) }).away).toEqual([{ id: "a", name: "A", why: "Not in" }]);
    });
    it("somebody coming in from another watch who didn't isn't cover", () => {
      const h4h = adj({ type: "h4h", covering_user_id: "x", covering_name: "X" });
      const r = run({ adjustments: [h4h], notInIds: new Set(["x"]) });
      expect(r).toMatchObject({ available: 3, covers: [], notComing: [{ id: "x", name: "X", why: "Not in" }] });
      // Nobody who was never coming is listed.
      expect(run({ notInIds: new Set(["zz"]) })).toMatchObject({ available: 4, notComing: [] });
    });
  });

  it("counts each person once, sickness first", () => {
    const r = run({
      absences: [{ person: "a", type: "sickness", start: "2026-11-10", end: "2026-11-10", back: null }],
      adjustments: [adj({ type: "flexi" })],
      detachedIds: new Set(["a", "c"]),
    });
    expect(r.away.map((x) => `${x.id}:${x.why}`)).toEqual(["a:Sick", "c:Detached"]);
    expect(r.available).toBe(2);
  });

  it("ignores people who aren't on the watch", () => {
    const r = run({ absences: [{ person: "zz", type: "AL", start: "2026-11-10", end: "2026-11-10", back: null }] });
    expect(r.available).toBe(4);
  });
});
