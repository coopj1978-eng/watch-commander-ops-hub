import { describe, expect, it } from "vitest";
import {
  answerOf,
  answersFor,
  boardEntries,
  changedDefects,
  changedLabel,
  changesProblem,
  countFor,
  foundLabel,
  foundLineIds,
  isFound,
  type Answer,
} from "./j4Check";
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
  it("the lockers' three answers, what the board says reading Still …", () => {
    expect(answersFor("Missing")).toEqual([
      { value: "OK", label: "OK" },
      { value: "Defective", label: "Defect" },
      { value: "Missing", label: "Still missing" },
    ]);
    expect(answersFor("Defective").map((a) => a.label)).toEqual(["OK", "Still defective", "Missing"]);
  });
});

describe("countFor", () => {
  const item = (o: Partial<Parameters<typeof countFor>[0]> = {}) => ({ status: "OK" as const, expected_quantity: 4, quantity_checked: 4, ...o });

  it("none are there once it's missing, and all of them again once it's back", () => {
    expect(countFor(item(), "Missing")).toBe(0);
    expect(countFor(item({ status: "Missing", quantity_checked: 0 }), "OK")).toBe(4);
    expect(countFor(item({ status: "Missing", quantity_checked: 0 }), "Defective")).toBe(4);
  });

  it("keeps a number counted before the answer", () => {
    expect(countFor(item({ quantity_checked: 3 }), "Missing")).toBe(3);
    expect(countFor(item({ quantity_checked: 3 }), "Defective")).toBe(3);
  });

  it("one that was missing already goes back to what the last check counted", () => {
    const was = { boardProblem: "Missing" as const, status: "OK" as const, quantity_checked: 4 };
    expect(countFor(item({ ...was, lastCount: 2 }), "Missing")).toBe(2);
    expect(countFor(item(was), "Missing")).toBe(0);
  });

  it("a single item is there or it isn't", () => {
    expect(countFor(item({ expected_quantity: 1, quantity_checked: 1 }), "Missing")).toBe(0);
    expect(countFor(item({ expected_quantity: 1, quantity_checked: 0, status: "Missing" }), "OK")).toBe(1);
  });
});

describe("labels", () => {
  it("counts the lines coming off the board", () => {
    expect(foundLabel([1, 2])).toBe("2 OK");
  });

  it("says what the changed lines become", () => {
    expect(changedLabel(["Defective"])).toBe("1 now defective");
    expect(changedLabel(["Missing", "Missing"])).toBe("2 now missing");
    expect(changedLabel(["Missing", "Defective", "Defective"])).toBe("3 changed");
  });
});

describe("answers", () => {
  // Pager: kit, missing (line 5). Dosimeter: kit, defective (16). Hot air blower: typed in, defective (9).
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
  const none = new Map<string, Answer>();

  it("kit's answer is its own row's, a typed-in line's its own; unanswered, what the board says", () => {
    expect(entries.map((e) => answerOf(e, statusOf, none))).toEqual(["OK", "Defective", "Defective"]);
    expect(entries.map((e) => answerOf(e, () => undefined, new Map([["line:9", "Missing"]])))).toEqual([
      "Missing",
      "Defective",
      "Missing",
    ]);
  });

  it("kit counts as found when the check marks it OK; a typed-in line when it's answered OK", () => {
    expect(entries.map((e) => isFound(e, statusOf, new Map([["line:9", "OK"]])))).toEqual([true, false, true]);
    expect(entries.map((e) => isFound(e, statusOf, none))).toEqual([true, false, false]);
  });

  it("only the OK lines come off the board", () => {
    expect(foundLineIds(entries, statusOf, new Map([["line:9", "OK"]]))).toEqual([5, 9]);
    expect(foundLineIds(entries, () => "Missing", none)).toEqual([]);
  });

  it("only the other problem changes a line", () => {
    const [pager] = entries;
    expect(changesProblem(pager, "Defective")).toBe(true);
    expect(changesProblem(pager, "Missing")).toBe(false);
    expect(changesProblem(pager, "OK")).toBe(false);
  });

  it("typed-in lines found to be the other problem go with the check, note and all; kit says so on its own row", () => {
    const answers = new Map<string, Answer>([
      ["line:9", "Missing"],
      ["kit:31", "Defective"],
    ]);
    expect(changedDefects(entries, answers, new Map([["line:9", " Away for repair "]]))).toEqual([
      { id: 9, problem: "Missing", note: "Away for repair" },
    ]);
    expect(changedDefects(entries, answers, new Map())).toEqual([{ id: 9, problem: "Missing" }]);
    // Left as the board says, or OK: nothing to change.
    expect(changedDefects(entries, new Map([["line:9", "Defective"]]), new Map())).toEqual([]);
    expect(changedDefects(entries, new Map([["line:9", "OK"]]), new Map())).toEqual([]);
  });
});
