import { describe, expect, it } from "vitest";
import { boardAge, boardGroups, boardLine, boardSummary, kitMatches, outstanding, problemOf, problemSummary, type BoardDefect } from "./j4Board";

const base: BoardDefect = {
  id: 1,
  defect_type: "appliance",
  appliance_id: 1,
  equipment_item_id: null,
  appliance_call_sign: "B10P1",
  equipment_name: "",
  title: "Tool box",
  description: "Replacement ordered",
  location: null,
  status: "Ordered",
  j7_raised: false,
  watch: "Blue",
  reported_at: "2026-10-22T12:00:00Z",
  reported_by_name: "A Person",
  overdue: false,
};
const appliances = [
  { id: 2, call_sign: "B10P2", name: "2nd pump" },
  { id: 1, call_sign: "B10P1", name: "1st pump" },
];

describe("boardLine", () => {
  it("a typed-in item: the title is the item, the detail is the remarks", () => {
    expect(boardLine(base)).toMatchObject({ item: "Tool box", remarks: "Replacement ordered", status: "Ordered", watch: "Blue", j7: false });
  });

  it("kit from the list: the kit is the item, the check's word is the tag, the detail is the remarks", () => {
    const line = boardLine({ ...base, defect_type: "equipment", equipment_name: "BA Set 1030", title: "Missing", description: "Not on the pump at 0800" });
    expect(line.item).toBe("BA Set 1030");
    expect(line.problem).toBe("Missing");
    expect(line.remarks).toBe("Not on the pump at 0800");
  });

  it("an old J4 check line: the 'Item marked as…' text is only the tag", () => {
    const line = boardLine({ ...base, defect_type: "equipment", equipment_name: "13.5m ladder", title: null, description: "Item marked as Missing during J4 check", status: "Open" });
    expect(line).toMatchObject({ item: "13.5m ladder", problem: "Missing", remarks: "", status: "Open" });
  });

  it("remarks don't repeat the tag", () => {
    const check = { ...base, defect_type: "equipment", equipment_name: "BA Set 193", title: "Defective" };
    expect(boardLine({ ...check, description: "Defective away for repair" }).remarks).toBe("Away for repair");
    expect(boardLine({ ...check, description: "away for repair" }).remarks).toBe("Away for repair");
    expect(boardLine({ ...check, title: "Missing", equipment_name: "Salvage Sheets", description: "1 salvage sheet missing" }).remarks).toBe("1 salvage sheet missing");
    // Typed in: the item, then a detail that's only the word.
    expect(boardLine({ ...base, defect_type: "equipment", equipment_name: "Pager", title: "Pager", description: "Missing" })).toMatchObject({ problem: "Missing", remarks: "" });
    expect(boardLine({ ...base, title: "Key and bar", description: "Defective. Reported 26/10" })).toMatchObject({ problem: "Defective", remarks: "Reported 26/10" });
  });

  it("where the kit lives, from its locker and shelf", () => {
    const kit = { ...base, defect_type: "equipment", equipment_item_id: 7, equipment_name: "Gauntlets" };
    expect(boardLine({ ...kit, equipment_locker: "Offside Front · Locker 7", equipment_shelf: "Shelf 6" }).where).toBe("Offside Front · Locker 7 · Shelf 6");
    expect(boardLine({ ...kit, equipment_locker: "Front Cab", equipment_shelf: null }).where).toBe("Front Cab");
    expect(boardLine({ ...kit, equipment_locker: null, equipment_shelf: "Shelf 2" }).where).toBe("");
    expect(boardLine(base).where).toBe("");
  });

  it("a cleared line keeps when it came off", () => {
    expect(boardLine({ ...base, status: "Resolved", resolved_at: "2026-12-01T09:00:00Z" }).cleared).toBe("2026-12-01T09:00:00Z");
    expect(boardLine(base).cleared).toBeNull();
  });

  it("a cleared line says who cleared it", () => {
    const line = boardLine({ ...base, status: "Resolved", resolved_at: "2026-12-01T09:00:00Z", resolved_by_name: " Iain Lowson " });
    expect(line.clearedBy).toBe("Iain Lowson");
    expect(boardLine({ ...base, status: "Resolved", resolved_at: "2026-12-01T09:00:00Z", resolved_by_name: null }).clearedBy).toBeNull();
    // Back on the board: no one has cleared it.
    expect(boardLine({ ...base, resolved_by_name: "Iain Lowson" }).clearedBy).toBeNull();
  });

  it("station: the place goes into the remarks", () => {
    const line = boardLine({ ...base, defect_type: "station", appliance_id: null, title: "Bay door", location: "Bay 2", description: "Sticks half way" });
    expect(line.item).toBe("Bay door");
    expect(line.remarks).toBe("Bay 2. Sticks half way");
  });

  it("blank watch reads as none", () => {
    expect(boardLine({ ...base, watch: " " }).watch).toBeNull();
  });
});

describe("boardGroups", () => {
  const defects: BoardDefect[] = [
    { ...base, id: 3 },
    { ...base, id: 1, title: "Electrical gauntlets", description: "Test expired", status: "Open", reported_at: "2026-09-27T12:00:00Z", watch: "Red" },
    { ...base, id: 4, defect_type: "station", appliance_id: null, appliance_call_sign: "", title: "Boiler", description: "No hot water" },
  ];

  it("one column per appliance in call-sign order, empty ones included, station last", () => {
    const groups = boardGroups(appliances, defects);
    expect(groups.map((g) => g.heading)).toEqual(["B10P1", "B10P2", "Station"]);
    expect(groups[1].lines).toEqual([]);
  });

  it("oldest line first in a column", () => {
    expect(boardGroups(appliances, defects)[0].lines.map((l) => l.item)).toEqual(["Electrical gauntlets", "Tool box"]);
  });

  it("no station column when the station has nothing", () => {
    expect(boardGroups(appliances, defects.slice(0, 2)).map((g) => g.heading)).toEqual(["B10P1", "B10P2"]);
  });

  it("a line for an appliance that's been taken off keeps a column", () => {
    const groups = boardGroups(appliances, [{ ...base, appliance_id: 9, appliance_call_sign: "B10T1" }]);
    expect(groups.map((g) => g.heading)).toEqual(["B10P1", "B10P2", "B10T1"]);
    expect(groups[2].lines).toHaveLength(1);
  });

  it("summary line", () => {
    expect(boardSummary(boardGroups(appliances, defects))).toBe("2 on B10P1 · 1 on the station");
    expect(boardSummary(boardGroups(appliances, []))).toBe("");
  });
});

describe("outstanding", () => {
  it("open and ordered stay on the board; resolved comes off", () => {
    expect(["Open", "Ordered", "Resolved"].map((status) => outstanding({ status }))).toEqual([true, true, false]);
  });
});

describe("a line and the kit list", () => {
  it("a typed-in line on an appliance can be tied to a kit item", () => {
    expect(boardLine(base)).toMatchObject({ kit: "unlinked", typed: "Tool box", applianceId: 1 });
  });

  it("once tied, the kit item is the item and the tie can be changed", () => {
    const line = boardLine({ ...base, defect_type: "equipment", equipment_item_id: 7, equipment_name: "Gauntlets", title: "Electrical gauntlets", description: "Test expired" });
    expect(line).toMatchObject({ kit: "linked", item: "Gauntlets", remarks: "Electrical gauntlets. Test expired" });
  });

  it("a line a J4 check raised, and a station line, have nothing to tie", () => {
    expect(boardLine({ ...base, defect_type: "equipment", equipment_item_id: 7, equipment_name: "BA Set", title: "Missing" }).kit).toBeNull();
    expect(boardLine({ ...base, defect_type: "equipment", equipment_item_id: 7, equipment_name: "TIC", title: null }).kit).toBeNull();
    expect(boardLine({ ...base, defect_type: "station", appliance_id: null }).kit).toBeNull();
  });

  it("suggests the kit that sounds like what was typed, best first", () => {
    const kit = ["Gauntlets", "Pager", "Tool box", "Large Adjustable Spanner", "Box of Wipes", "Fire Blanket"].map((name) => ({ name }));
    expect(kitMatches("Electrical gauntlets", kit).map((k) => k.name)).toEqual(["Gauntlets"]);
    expect(kitMatches("Pager", kit).map((k) => k.name)).toEqual(["Pager"]);
    expect(kitMatches("Tool box", kit).map((k) => k.name)).toEqual(["Tool box"]);
    expect(kitMatches("Key and bar", kit)).toEqual([]);
  });
});

describe("problemOf", () => {
  it("a J4 check's own word", () => {
    expect(problemOf("Missing", "")).toBe("Missing");
    expect(problemOf("defective", "Strap missing")).toBe("Defective");
  });

  it("typed in: Missing when it says so, else Defective", () => {
    expect(problemOf("Pager", "Missing")).toBe("Missing");
    expect(problemOf("Torch", "Left at the incident on Friday")).toBe("Missing");
    expect(problemOf("Electrical gauntlets", "Test expired")).toBe("Defective");
    expect(problemOf("Hot air blower", "Broken bracket")).toBe("Defective");
    expect(problemOf("Flow control system", "Away for repair")).toBe("Defective");
    expect(problemOf("Hose reel", "Lost pressure at drill")).toBe("Defective");
    expect(problemOf("", "")).toBe("Defective");
  });

  it("whichever word comes first", () => {
    expect(problemOf("", "missing away for repair")).toBe("Missing");
    expect(problemOf("Harness", "Defective – strap missing")).toBe("Defective");
  });
});

describe("problemSummary", () => {
  it("counts each, leaving out a nought", () => {
    const l = (problem: "Missing" | "Defective") => ({ problem });
    expect(problemSummary([l("Missing"), l("Defective"), l("Missing")])).toBe("2 missing · 1 defective");
    expect(problemSummary([l("Defective")])).toBe("1 defective");
    expect(problemSummary([])).toBe("");
  });
});

describe("boardAge", () => {
  const now = new Date("2026-12-16T19:00:00Z");
  it("days, then months, then years", () => {
    expect(boardAge("2026-12-16T08:00:00Z", now)).toBe("Today");
    expect(boardAge("2026-12-15T23:00:00Z", now)).toBe("1 day");
    expect(boardAge("2026-09-27T12:00:00Z", now)).toBe("80 days");
    expect(boardAge("2026-03-06T12:00:00Z", now)).toBe("9 months");
    expect(boardAge("2025-09-14T12:00:00Z", now)).toBe("15 months");
    expect(boardAge("2024-11-01T12:00:00Z", now)).toBe("2 years");
  });
});
