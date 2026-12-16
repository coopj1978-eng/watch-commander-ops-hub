import { describe, expect, it } from "vitest";
import { changedLines, linesToSwitch, MAX_NOTE, problemOf, switchedLine } from "./j4Problem";
import { MAX_FOUND } from "./j4Found";

describe("problemOf (the board's own rule)", () => {
  it("a check's title says it", () => {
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
    expect(problemOf(null, null)).toBe("Defective");
  });

  it("whichever word comes first", () => {
    expect(problemOf("", "missing away for repair")).toBe("Missing");
    expect(problemOf("Harness", "Defective – strap missing")).toBe("Defective");
  });
});

describe("linesToSwitch", () => {
  const missing = { id: 1, title: "Missing", description: "1 salvage sheet missing" };
  const defective = { id: 2, title: "Defective", description: "Torn" };
  const typedMissing = { id: 3, title: "Pager", description: "Missing" };

  it("missing kit back but defective: its missing line changes", () => {
    expect(linesToSwitch([missing], "Defective").map((l) => l.id)).toEqual([1]);
    expect(linesToSwitch([typedMissing], "Defective").map((l) => l.id)).toEqual([3]);
  });

  it("defective kit now gone: its line changes", () => {
    expect(linesToSwitch([defective], "Missing").map((l) => l.id)).toEqual([2]);
  });

  it("nothing changes when the board already says it", () => {
    expect(linesToSwitch([missing], "Missing")).toEqual([]);
    expect(linesToSwitch([defective], "Defective")).toEqual([]);
    expect(linesToSwitch([], "Defective")).toEqual([]);
  });

  it("two lines for one kit: still missing leaves both; defective changes only the missing one", () => {
    expect(linesToSwitch([missing, defective], "Missing")).toEqual([]);
    expect(linesToSwitch([missing, defective], "Defective").map((l) => l.id)).toEqual([1]);
  });
});

describe("switchedLine", () => {
  it("a line a check wrote takes the new word as its title, keeping its remarks", () => {
    expect(switchedLine({ title: "Missing", description: "Pulse oximeter" }, "Defective")).toEqual({
      title: "Defective",
      description: "Pulse oximeter",
    });
    expect(switchedLine({ title: "Defective", description: "" }, "Missing")).toEqual({ title: "Missing", description: "" });
  });

  it("what the crew wrote at the check becomes the remarks", () => {
    expect(switchedLine({ title: "Missing", description: "1 salvage sheet missing" }, "Defective", "  Torn ")).toEqual({
      title: "Defective",
      description: "Torn",
    });
  });

  it("a blank note keeps the remarks", () => {
    expect(switchedLine({ title: "Missing", description: "Pulse oximeter" }, "Defective", "   ")).toEqual({
      title: "Defective",
      description: "Pulse oximeter",
    });
  });

  it("a line typed in keeps its wording, with the new word in front", () => {
    expect(switchedLine({ title: "Pager", description: "Missing" }, "Defective")).toEqual({
      title: "Pager",
      description: "Defective",
    });
    expect(switchedLine({ title: "BA Set 1029", description: "Defective – away for repair" }, "Missing")).toEqual({
      title: "BA Set 1029",
      description: "Missing – away for repair",
    });
    expect(switchedLine({ title: "Salvage Sheets", description: "1 salvage sheet missing" }, "Defective")).toEqual({
      title: "Salvage Sheets",
      description: "Defective – 1 salvage sheet missing",
    });
  });

  it("the board reads the changed line as the new problem", () => {
    const cases: [{ title: string; description: string }, "Missing" | "Defective", string?][] = [
      [{ title: "Missing", description: "1 salvage sheet missing" }, "Defective"],
      [{ title: "Pager", description: "Missing" }, "Defective"],
      [{ title: "Torch", description: "Left at the incident on Friday" }, "Defective", "Lens cracked"],
      [{ title: "Salvage Sheets", description: "1 salvage sheet missing" }, "Defective"],
      [{ title: "Hot air blower", description: "Broken bracket" }, "Missing"],
      [{ title: "Defective", description: "Away for repair" }, "Missing"],
      [{ title: "", description: "" }, "Missing"],
    ];
    for (const [line, to, note] of cases) {
      const next = switchedLine(line, to, note);
      expect(problemOf(next.title, next.description)).toBe(to);
    }
  });
});

describe("changedLines", () => {
  it("keeps whole positive ids with Missing or Defective, each line once", () => {
    expect(
      changedLines([
        { id: 4, problem: "Defective", note: " Torn " },
        { id: 4, problem: "Missing" },
        { id: 9, problem: "Missing" },
      ]),
    ).toEqual([
      { id: 4, problem: "Defective", note: "Torn" },
      { id: 9, problem: "Missing", note: "" },
    ]);
  });

  it("drops anything that isn't a line and a problem", () => {
    expect(
      changedLines([
        { id: 0, problem: "Missing" },
        { id: 2.5, problem: "Missing" },
        { id: "7", problem: "Missing" },
        { id: 8, problem: "OK" },
        { id: 10, problem: "defective" },
        null,
        5,
        { id: 11, problem: "Defective", note: 42 },
      ]),
    ).toEqual([{ id: 11, problem: "Defective", note: "" }]);
  });

  it("is empty when nothing (or not a list) was sent", () => {
    expect(changedLines(undefined)).toEqual([]);
    expect(changedLines({ id: 1, problem: "Missing" })).toEqual([]);
  });

  it("caps the note and the number of lines", () => {
    expect(changedLines([{ id: 1, problem: "Missing", note: "x".repeat(MAX_NOTE + 20) }])[0].note).toHaveLength(MAX_NOTE);
    const many = Array.from({ length: MAX_FOUND + 5 }, (_, i) => ({ id: i + 1, problem: "Missing" }));
    expect(changedLines(many)).toHaveLength(MAX_FOUND);
  });
});
