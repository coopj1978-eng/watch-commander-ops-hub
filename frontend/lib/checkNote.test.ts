import { describe, expect, it } from "vitest";
import { checkNote } from "./checkNote";

const UNTIL_NEXT = "It stays on this watch's board until it's done, and is marked missed when the next one comes round. It never passes to another watch.";

describe("what a station check's card says about itself", () => {
  it("the quarterly ones: Routines, and that they stay until the next", () => {
    const report = checkNote({ template_id: 41, reference_no: 0, reference_cadence: "quarterly" });
    expect(report).toMatchObject({ title: "From Routines", stays: UNTIL_NEXT, change: { place: "routines", button: "Open Routines" } });
    expect(report.change!.words).toContain("Every watch gets this card");
    expect(checkNote({ template_id: 50, routine_slot: "quarter", routine_rule: "quarter-last" })).toEqual(report);
    const ref = checkNote({ template_id: 36, reference_no: 4, reference_cadence: "quarterly" });
    expect(ref).toEqual({ title: "From Routines", stays: UNTIL_NEXT, change: { words: "Change what's on it in Routines.", place: "routines", button: "Open Routines" } });
    for (const slot of ["quarter-blue", "TU-day"]) expect(checkNote({ template_id: 15, routine_slot: slot, routine_rule: "quarter-last" })).toEqual(ref);
  });

  it("the daily, weekly and monthly ones", () => {
    expect(checkNote({ template_id: 8, routine_slot: "every", routine_rule: "weekly" }).stays).toBe("It's due by the end of this shift. Anything not done then is marked missed.");
    expect(checkNote({ template_id: 10, routine_slot: "MO-day", routine_rule: "weekly" }).stays).toMatch(/until it's done or their 2nd Night ends/);
    expect(checkNote({ template_id: 11, routine_slot: "MO-day", routine_rule: "first" })).toMatchObject({ stays: UNTIL_NEXT, change: { place: "routines" } });
  });

  it("a reference's monthly and yearly ones: Watch references", () => {
    for (const cadence of ["monthly", "annual"]) {
      expect(checkNote({ template_id: 35, reference_no: 4, reference_cadence: cadence })).toEqual({
        title: "From Reference 4", stays: UNTIL_NEXT,
        change: { words: "Change what's on it on the Watch references page.", place: "reference", button: "Open Reference 4" },
      });
    }
  });

  it("the other checks, and one whose card has gone", () => {
    expect(checkNote({ template_id: 60 })).toMatchObject({ title: "Station check", change: { place: "other", button: "Open other checks" } });
    const gone = checkNote({});
    expect(gone.change).toBeUndefined();
    expect(gone.stays).toMatch(/deleted/);
  });
});
