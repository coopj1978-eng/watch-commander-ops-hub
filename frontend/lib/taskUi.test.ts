import { describe, expect, it } from "vitest";
import { autoStatusFor, canTickTask, rewordLine } from "./taskUi";

const cols = ["NotStarted", "InProgress", "Done", "Notes_1"];
const items = (...done: boolean[]) => done.map((d, i) => ({ label: `i${i}`, done: d }));

describe("autoStatusFor", () => {
  it("leaves a card where it is while it's being ticked — In Progress is set by hand", () => {
    expect(autoStatusFor("NotStarted", items(true, false), cols)).toBeNull();
    expect(autoStatusFor("InProgress", items(true, false), cols)).toBeNull();
    expect(autoStatusFor("InProgress", items(false, false), cols)).toBeNull();
  });
  it("moves it to Done on the last tick, from To Do or In Progress", () => {
    expect(autoStatusFor("InProgress", items(true, true), cols)).toBe("Done");
    expect(autoStatusFor("NotStarted", items(true), cols)).toBe("Done");
  });
  it("puts a Done card back in To Do when something is unticked", () => {
    expect(autoStatusFor("Done", items(true, false), cols)).toBe("NotStarted");
  });
  it("leaves custom columns, empty checklists and missing columns alone", () => {
    expect(autoStatusFor("Notes_1", items(true, true), cols)).toBeNull();
    expect(autoStatusFor("NotStarted", [], cols)).toBeNull();
    expect(autoStatusFor("NotStarted", items(true, true), ["NotStarted", "InProgress"])).toBeNull();
  });
});

describe("canTickTask", () => {
  const andy = { id: "andy", watch_unit: "Blue" };
  const blues = { assigned_by: "marge", watch_unit: "Blue" };
  const whites = { assigned_by: "wanda", watch_unit: "White" };

  it("is anyone on the card's watch, and anyone at all for a station check", () => {
    expect(canTickTask(blues, andy, "FF")).toBe(true);
    expect(canTickTask({}, andy, "FF")).toBe(true);
    expect(canTickTask(blues, andy, "RO")).toBe(false);
  });
  it("is another watch's only while they're on duty", () => {
    expect(canTickTask(whites, andy, "FF", { dutyWatch: "White" })).toBe(true);
    expect(canTickTask(whites, andy, "FF", { dutyWatch: "Green" })).toBe(false);
    expect(canTickTask(whites, andy, "CC", { dutyWatch: "Green" })).toBe(false);
  });
  it("is whoever set it or has it, their watch, and an admin, on any shift", () => {
    expect(canTickTask({ ...whites, assigned_to_user_id: "andy" }, andy, "FF")).toBe(true);
    expect(canTickTask({ ...whites, assigned_to_user_id: "bob" }, andy, "FF", { assigneeWatch: "Blue" })).toBe(true);
    expect(canTickTask(whites, { ...andy, is_admin: true }, "FF")).toBe(true);
    expect(canTickTask(whites, null, "WC")).toBe(false);
  });
});

describe("rewordLine", () => {
  const lines = ["Pump test", "BA sets", "Radios"];
  it("changes just that line, tidied", () => {
    expect(rewordLine(lines, 1, "  BA sets  1029 and 1032 ")).toEqual({ labels: ["Pump test", "BA sets 1029 and 1032", "Radios"] });
  });
  it("leaves it alone when blank or unchanged", () => {
    expect(rewordLine(lines, 1, "   ")).toEqual({ skip: "same" });
    expect(rewordLine(lines, 1, "BA sets")).toEqual({ skip: "same" });
    expect(rewordLine(lines, 9, "x")).toEqual({ skip: "same" });
  });
  it("lets a line change its capitals but not copy another line", () => {
    expect(rewordLine(lines, 1, "BA Sets")).toEqual({ labels: ["Pump test", "BA Sets", "Radios"] });
    expect(rewordLine(lines, 1, "radios")).toEqual({ skip: "duplicate" });
  });
});
