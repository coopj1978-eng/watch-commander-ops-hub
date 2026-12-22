import { describe, expect, it } from "vitest";
import { jobsOn, moveLine, removeLine, savedLines, startLines, writeLine, type Line } from "./handoverLines";

const said = (lines: Line[]) => lines.map((l) => `${l.kind}: ${l.text}`);
const keyOf = (lines: Line[], text: string, kind?: string) => lines.find((l) => l.text === text && (!kind || l.kind === kind))!.key;

describe("writing a handover's lines", () => {
  it("starts with an empty line in each list", () => {
    expect(said(startLines([]))).toEqual(["action: ", "info: "]);
  });

  it("typing in the empty line keeps its box and brings another", () => {
    const start = startLines([]);
    const key = keyOf(start, "", "action");
    const after = writeLine(start, key, "Kitbag to Stn 12");
    expect(said(after)).toEqual(["action: Kitbag to Stn 12", "action: ", "info: "]);
    expect(after[0].key).toBe(key);
    expect(new Set(after.map((l) => l.key)).size).toBe(3);
  });

  it("emptying the last line doesn't leave two empty ones", () => {
    const start = startLines([]);
    const key = keyOf(start, "", "info");
    const after = writeLine(writeLine(start, key, "A"), key, "");
    expect(said(savedLines(after) as Line[])).toEqual([]);
    expect(after.filter((l) => l.kind === "info" && l.text === "").length).toBeLessThanOrEqual(2);
  });

  it("leaves out the marks a pasted list brings with it, but not ones that are typed", () => {
    const said = (text: string) => writeLine(startLines([]), 1, text).filter((l) => l.kind === "action").map((l) => l.text);
    expect(said("\n- Kitbag to Stn 12\n• Hose reel\n\n3) Ring the depot\n12 cones back to the yard\n")).toEqual(["Kitbag to Stn 12", "Hose reel", "Ring the depot", "12 cones back to the yard", ""]);
    expect(said("- Kitbag")).toEqual(["- Kitbag", ""]);
    expect(said("\n")).toEqual([""]);
  });

  it("splits a pasted list into lines, in order, after what was there", () => {
    const start = startLines([{ kind: "info", text: "First" }]);
    const after = writeLine(start, keyOf(start, "", "info"), "Road closed\n\n  Lift out at No 4 \nBring forms");
    expect(said(after)).toEqual(["action: ", "info: First", "info: Road closed", "info: Lift out at No 4", "info: Bring forms", "info: "]);
  });

  it("moves a line to the end of the other list and drops its date", () => {
    const start = startLines([{ kind: "action", text: "Job" }, { kind: "info", text: "Closed", show_until: "2026-12-25", tag: "road" }]);
    const after = moveLine(start, keyOf(start, "Closed"));
    expect(said(after)).toEqual(["action: Job", "action: Closed", "action: ", "info: "]);
    expect(after[1]).toMatchObject({ tag: "road", show_until: undefined });
  });

  it("removes a line and keeps an empty one", () => {
    const start = startLines([{ kind: "action", text: "Job" }]);
    expect(said(removeLine(start, keyOf(start, "Job")))).toEqual(["action: ", "info: "]);
  });

  it("saves only lines with words in them, without the page's own keys", () => {
    const items = [{ id: 7, kind: "info" as const, text: " Closed ", tag: "road" }, { kind: "action" as const, text: "  " }];
    expect(savedLines(startLines(items))).toEqual([{ id: 7, kind: "info", text: "Closed", tag: "road" }]);
  });
});

describe("where a handover's jobs have got to", () => {
  it("one taken off the board is neither to do nor done", () => {
    const { jobs, done, left } = jobsOn([
      { kind: "action", text: "a", task_id: 1, task_status: "Done" },
      { kind: "action", text: "b", task_id: 2, task_status: "NotStarted" },
      { kind: "action", text: "c" },
      { kind: "info", text: "d" },
    ]);
    expect([jobs.length, done, left]).toEqual([3, 1, 1]);
  });
});
