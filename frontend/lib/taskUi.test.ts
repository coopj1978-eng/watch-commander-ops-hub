import { describe, expect, it } from "vitest";
import { canTickTask, rewordLine } from "./taskUi";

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
