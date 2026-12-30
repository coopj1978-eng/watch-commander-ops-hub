import { describe, expect, it } from "vitest";
import { byQuarterlyOrder, isQuarterly, quarterSlotFor, quarterlySpec, tourCard, tourCardPlans, tourKey } from "./quarterly";

// John, Dec 2026: the quarterly tasks (the report to the SC and the others) are
// edited in Routines with the weekly ones, in a section of their own.

const scReport = { reference_no: 0, reference_cadence: "quarterly" };
const reference = (n: number, cadence = "quarterly") => ({ reference_no: n, reference_cadence: cadence });
const routine = (slot: string, rule = "weekly") => ({ routine_slot: slot, routine_rule: rule, reference_no: null, reference_cadence: null });

describe("which cards are in the Quarterly section", () => {
  it("the report to the SC and each reference's quarterly, not its monthly or annual", () => {
    expect([scReport, reference(1), reference(5)].map(isQuarterly)).toEqual([true, true, true]);
    expect([reference(4, "monthly"), reference(4, "annual")].map(isQuarterly)).toEqual([false, false]);
  });

  it("one that comes round on a weekday in January, April, July and October", () => {
    expect(isQuarterly(routine("TU-day", "quarter-last"))).toBe(true);
    expect(["weekly", "first", "last"].map((r) => isQuarterly(routine("TU-day", r)))).toEqual([false, false, false]);
  });

  it("one added there, for every watch or for one", () => {
    expect(isQuarterly(routine("quarter", "quarter-last"))).toBe(true);
    expect(isQuarterly(routine("quarter-blue", "quarter-last"))).toBe(true);
  });

  it("nothing from the every-shift cards or the other checks", () => {
    expect(isQuarterly(routine("every", "quarter-last"))).toBe(false);
    expect(isQuarterly({})).toBe(false);
  });
});

describe("a card that comes up on a watch's last tour", () => {
  it("a reference goes to its holder, the rest to every watch or the one it's for", () => {
    expect(tourCard(reference(4, "monthly"))).toEqual({ ref: 4, cadence: "monthly", only: null });
    expect(tourCard(scReport)).toEqual({ ref: 0, cadence: "quarterly", only: null });
    expect(tourCard(routine("quarter"))).toEqual({ ref: 0, cadence: "quarterly", only: null });
    expect(tourCard(routine("quarter-blue"))).toEqual({ ref: 0, cadence: "quarterly", only: "Blue" });
    expect(tourCard({ routine_slot: quarterSlotFor("White") })?.only).toBe("White");
  });

  it("not one that goes by the day of the week, nor a watch there isn't", () => {
    expect(["every", "TU-day", "SA-night", "quarter-purple", "quarterly", "quarter-", ""].map((s) => tourCard(routine(s)))).toEqual(Array(7).fill(null));
    expect(tourCard({})).toBeNull();
  });

  it("comes up for each watch on its own last tour of the quarter, or for that watch alone", () => {
    const up = (slot: string) => tourCardPlans(tourCard(routine(slot))!, "2026-11-02").map((p) => `${p.watch} ${p.tourStart}`);
    expect(up("quarter")).toEqual(["Green 2026-12-24", "Blue 2026-12-30", "White 2026-12-20", "Red 2026-12-28", "Amber 2026-12-26"]);
    expect(up("quarter-red")).toEqual(["Red 2026-12-28"]);
    // The same tours as the report to the SC.
    expect(tourCardPlans(tourCard(scReport)!, "2026-11-02")).toEqual(tourCardPlans(tourCard(routine("quarter"))!, "2026-11-02"));
  });

  it("is a watch's one card for the quarter, whether it's every watch's or only theirs", () => {
    const key = (t: Parameters<typeof tourCard>[0]) => tourKey(tourCard(t)!, "Blue");
    expect([scReport, routine("quarter"), routine("quarter-blue")].map(key)).toEqual(["ref-blue", "ref-blue", "ref-blue"]);
    expect(key(reference(4))).toBe("ref");
  });
});

describe("who does a new quarterly card", () => {
  it("every watch or one of them, on its last tour", () => {
    const byTour = { rrule: "FREQ=MONTHLY;INTERVAL=3", per_shift: false, shift_only: null };
    expect(quarterlySpec("quarter")).toEqual(byTour);
    expect(quarterlySpec("quarter-amber")).toEqual(byTour);
  });

  it("or whoever's on duty on a weekday's shift", () => {
    expect(quarterlySpec("TU-day")).toEqual({ rrule: "FREQ=WEEKLY;BYDAY=TU;INTERVAL=1", per_shift: true, shift_only: "day" });
    expect(quarterlySpec("SA-night")).toEqual({ rrule: "FREQ=WEEKLY;BYDAY=SA;INTERVAL=1", per_shift: true, shift_only: "night" });
  });

  it("nobody else", () => {
    expect(["every", "quarter-purple", "Blue", "", "XX-day"].map(quarterlySpec)).toEqual(Array(5).fill(null));
  });
});

describe("the section's order", () => {
  it("starts with the report to the SC, then references 1 to 5, then the others", () => {
    const cards = [
      { id: 15, routine_position: 2, ...routine("TU-day", "quarter-last") },
      ...[5, 3, 1].map((n) => ({ id: 20 + n, routine_position: 0, ...reference(n) })),
      { id: 41, routine_position: 0, ...scReport },
      { id: 9, routine_position: 0, ...routine("quarter", "quarter-last") },
    ];
    expect([...cards].sort(byQuarterlyOrder).map((c) => c.id)).toEqual([41, 21, 23, 25, 9, 15]);
  });

  it("then goes by where they've been put", () => {
    const cards = [{ id: 1, routine_position: 1, ...scReport }, { id: 2, routine_position: 0, ...routine("quarter", "quarter-last") }];
    expect([...cards].sort(byQuarterlyOrder).map((c) => c.id)).toEqual([2, 1]);
  });
});
