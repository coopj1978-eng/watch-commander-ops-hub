import { describe, expect, it } from "vitest";
import { answersFor, boardEntries, foundLabel, foundLineIds, isFound } from "./j4Check";
import type { BoardDefect } from "./j4Board";

const line = (over: Partial<BoardDefect>): BoardDefect => ({
  id: 1,
  defect_type: "equipment",
  appliance_id: 1,
  equipment_item_id: null,
  appliance_call_sign: "B10P1",
  equipment_name: "",
  title: "Missing",
  description: "",
  location: null,
  status: "Open",
  j7_raised: false,
  watch: "Blue",
  reported_at: "2026-12-16T08:00:00Z",
  reported_by_name: "A Person",
  overdue: false,
  ...over,
});

// The walk-round's order: Front Cab (31, 34), then the Rear Crew Cab (49, 50).
const kitOrder = [31, 34, 49, 50];

describe("boardEntries", () => {
  const defects = [
    line({ id: 20, equipment_item_id: 50, equipment_name: "Box of Midgie Nets", description: "Don't think we carry these", equipment_locker: "Rear Crew Cab" }),
    line({ id: 5, equipment_item_id: 31, equipment_name: "Pager", reported_at: "2025-09-14T08:00:00Z", equipment_locker: "Front Cab" }),
    line({ id: 16, equipment_item_id: 34, equipment_name: "Dosimeter", title: "Defective", description: "OTR", equipment_locker: "Front Cab" }),
    line({ id: 9, defect_type: "appliance", title: "Hot air blower", description: "Broken bracket", reported_at: "2026-03-06T08:00:00Z" }),
    line({ id: 7, defect_type: "appliance", title: "Rear step", description: "Cracked", reported_at: "2026-02-01T08:00:00Z" }),
    // Another appliance's line, a cleared line and a station line: not this check's.
    line({ id: 30, appliance_id: 2, equipment_item_id: 31, equipment_name: "Pager" }),
    line({ id: 31, equipment_item_id: 49, equipment_name: "Box of Overshoes", status: "Resolved" }),
    line({ id: 32, appliance_id: null, defect_type: "station", title: "Bay door" }),
  ];

  it("lists kit in walk-round order, then typed-in lines oldest first", () => {
    const entries = boardEntries(defects, 1, kitOrder);
    expect(entries.map((e) => e.key)).toEqual(["kit:31", "kit:34", "kit:50", "line:7", "line:9"]);
  });

  it("carries what the board says about each line", () => {
    const [pager, dosimeter, nets, step] = boardEntries(defects, 1, kitOrder);
    expect(pager).toMatchObject({ item: "Pager", problem: "Missing", where: "Front Cab", since: "2025-09-14T08:00:00Z", kitId: 31, lineIds: [5] });
    expect(dosimeter).toMatchObject({ item: "Dosimeter", problem: "Defective", remarks: "OTR", kitId: 34 });
    expect(nets).toMatchObject({ remarks: "Don't think we carry these", where: "Rear Crew Cab" });
    expect(step).toMatchObject({ item: "Rear step", problem: "Defective", remarks: "Cracked", kitId: null, lineIds: [7] });
  });

  it("puts two lines about the same kit together, missing over defective", () => {
    const entries = boardEntries(
      [
        line({ id: 40, equipment_item_id: 34, equipment_name: "Dosimeter", title: "Defective", description: "OTR" }),
        line({ id: 41, equipment_item_id: 34, equipment_name: "Dosimeter", title: "Missing", description: "Not in the cab", reported_at: "2026-12-16T09:00:00Z" }),
      ],
      1,
      kitOrder,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ lineIds: [40, 41], problem: "Missing", remarks: "OTR · Not in the cab" });
  });

  it("a line for kit no longer on the list stands on its own", () => {
    const [entry] = boardEntries([line({ id: 50, equipment_item_id: 999, equipment_name: "Old torch" })], 1, kitOrder);
    expect(entry).toMatchObject({ key: "line:50", kitId: null, item: "Old torch" });
  });

  it("is empty when nothing is on the board for the appliance", () => {
    expect(boardEntries(defects, 3, kitOrder)).toEqual([]);
  });
});

describe("answersFor", () => {
  it("found or still missing; fixed or still defective", () => {
    expect(answersFor("Missing")).toEqual({ found: "Found it", still: "Still missing" });
    expect(answersFor("Defective")).toEqual({ found: "Fixed", still: "Still defective" });
  });
});

describe("foundLabel", () => {
  it("says found for missing kit, fixed for defects, both when there are both", () => {
    expect(foundLabel([{ problem: "Missing" }, { problem: "Missing" }])).toBe("2 found");
    expect(foundLabel([{ problem: "Defective" }])).toBe("1 fixed");
    expect(foundLabel([{ problem: "Missing" }, { problem: "Defective" }, { problem: "Missing" }])).toBe("3 found or fixed");
  });
});

describe("found lines", () => {
  const entries = boardEntries(
    [
      line({ id: 5, equipment_item_id: 31, equipment_name: "Pager" }),
      line({ id: 16, equipment_item_id: 34, equipment_name: "Dosimeter", title: "Defective" }),
      line({ id: 9, defect_type: "appliance", title: "Hot air blower" }),
    ],
    1,
    kitOrder,
  );
  const status: Record<number, string> = { 31: "OK", 34: "Defective" };
  const statusOf = (id: number) => status[id];

  it("kit counts as found when the check marks it OK; a typed-in line when it's ticked", () => {
    expect(entries.map((e) => isFound(e, statusOf, new Set([9])))).toEqual([true, false, true]);
    expect(entries.map((e) => isFound(e, statusOf, new Set()))).toEqual([true, false, false]);
  });

  it("only the found lines come off the board", () => {
    expect(foundLineIds(entries, statusOf, new Set([9]))).toEqual([5, 9]);
    expect(foundLineIds(entries, () => "Missing", new Set())).toEqual([]);
  });
});
