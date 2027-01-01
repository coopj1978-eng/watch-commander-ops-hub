import { describe, expect, it } from "vitest";
import { aboutWhat, DONE_CHOICES, everything, KIND_CHOICES, readDetails, whatHappened } from "./activityWords";

const NAMES: Record<string, string> = { u1: "Evan Shaw", u2: "Amy Reid" };
const nameOf = (id: string) => NAMES[id];

describe("whatHappened", () => {
  it.each([
    ["sign_in", "auth", "Signed in"],
    ["add_crewing", "shift_crewing", "Put on the crewing board"],
    ["remove_crewing", "shift_crewing", "Taken off the crewing board"],
    ["detach_crewing", "shift_crewing", "Detached to another station"],
    ["change_crewing", "shift_crewing", "Changed the crewing board"],
    ["delete_task", "task", "Deleted a task"],
    ["create_shift_adjustment", "shift_adjustment", "Added a booking"],
    ["update_profile", "profile", "Changed a profile"],
    ["bulletin_created", "bulletin", "Added a bulletin"],
    ["add_shortcut", "assistant_shortcut", "Added an assistant shortcut"],
    ["update_shortcut", "assistant_shortcut", "Changed an assistant shortcut"],
    ["delete_shortcut", "assistant_shortcut", "Deleted an assistant shortcut"],
  ])("%s reads as what someone did", (action, entity_type, words) => {
    expect(whatHappened({ action, entity_type })).toBe(words);
  });
  it("a name it doesn't know still reads as words", () => {
    expect(whatHappened({ action: "archive_old_rota", entity_type: "rota" })).toBe("Archive old rota");
    expect(whatHappened({ action: "delete_widget", entity_type: "widget" })).toBe("Delete widget");
  });
});

describe("aboutWhat", () => {
  it("a seat on the crewing board", () => {
    const details = { user_id: "u1", appliance: "b10p1", shift_type: "2nd Day", shift_date: "2026-12-23", watch: "Blue" };
    expect(aboutWhat({ action: "add_crewing", entity_type: "shift_crewing", details }, nameOf)).toBe("Evan Shaw, B10P1, 2nd Day, 23 Dec 2026, Blue Watch");
  });
  it("someone from another station, by the name typed in", () => {
    expect(aboutWhat({ action: "add_crewing", entity_type: "shift_crewing", details: { external_name: "Neil Lawson", appliance: "detached" } }, nameOf)).toBe("Neil Lawson, detached");
  });
  it("someone detached, by where they've gone", () => {
    const details = { user_id: "u2", external_name: null, to_station: "Maryhill", came_off: "b10p1", shift_type: "1st Day", shift_date: "2026-12-23", watch: "Blue" };
    expect(aboutWhat({ action: "detach_crewing", entity_type: "shift_crewing", details }, nameOf)).toBe("Amy Reid, to Maryhill, 1st Day, 23 Dec 2026, Blue Watch");
    expect(aboutWhat({ action: "remove_crewing", entity_type: "shift_crewing", details: { user_id: "u2", appliance: "detached", to_station: null } }, nameOf)).toBe("Amy Reid, detached");
  });
  it("a change made from the roll call sheet, by what it did", () => {
    const about = (details: object) => aboutWhat({ action: "change_crewing", entity_type: "shift_crewing", details: { shift_type: "2nd Day", ...details } }, nameOf);
    expect(about({ user_id: "u2", to: "BA1 on B10P1", on_canteen: [], not_in: [] })).toBe("Amy Reid, to BA1 on B10P1, 2nd Day");
    expect(about({ user_id: "u2", from: "BA1 on B10P1", to: "Maryhill" })).toBe("Amy Reid, to Maryhill, 2nd Day");
    expect(about({ user_id: "u2", from: "BA1 on B10P1" })).toBe("Amy Reid, off BA1 on B10P1, 2nd Day");
    expect(about({ external_name: "Kit Moss", to: "Driver on B10P1" })).toBe("Kit Moss, to Driver on B10P1, 2nd Day");
    expect(about({ moves: [{ who: "u1", to: "OIC on B10P1" }, { who: "u2", to: "BA1 on B10P1" }] })).toBe("2 people, 2nd Day");
    expect(about({ moves: [], on_canteen: ["u1", "u2"], off_canteen: ["u3"] })).toBe("Evan Shaw and Amy Reid on canteen, 2nd Day");
    expect(about({ moves: [], not_in: ["u1"] })).toBe("Evan Shaw not in, 2nd Day");
    expect(about({ moves: [], in_after_all: ["u1"] })).toBe("Evan Shaw in after all, 2nd Day");
  });
  it("a role change, on the account it was about", () => {
    expect(aboutWhat({ action: "change_role", entity_type: "user", entity_id: "u2", details: { old_role: "FF", new_role: "CC" } }, nameOf)).toBe("Amy Reid, FF to CC");
  });
  it("a task moved on, when that's all it says", () => {
    expect(aboutWhat({ action: "update_task", entity_type: "task", details: { status: "Done" } }, nameOf)).toBe("now done");
  });
  it("TOIL hours in hours and minutes: a number when they were changed, text when they were deleted", () => {
    expect(aboutWhat({ action: "update_toil_entry", entity_type: "toil", details: { hours: 11.75 } }, nameOf)).toBe("11 hours 45 minutes");
    expect(aboutWhat({ action: "delete_toil_entry", entity_type: "toil", details: { hours: "1.00", type: "earned" } }, nameOf)).toBe("1 hour, earned");
  });
  it("a helper key: which key, what it did and where", () => {
    expect(aboutWhat({ action: "helper_key_change", entity_type: "api", details: { key_name: "Helper", method: "DELETE", path: "/tasks/9" } }, nameOf)).toBe("Helper deleted /tasks/9");
  });
  it("nothing for a sign-in, or when nothing was recorded", () => {
    expect(aboutWhat({ action: "sign_in", entity_type: "auth", details: { user_id: "u1" } }, nameOf)).toBe("");
    expect(aboutWhat({ action: "update_profile", entity_type: "profile", details: null }, nameOf)).toBe("");
  });
});

describe("details", () => {
  it("copes with ones kept as text", () => {
    expect(readDetails('{"type":"skill","value":"LGV"}')).toEqual({ type: "skill", value: "LGV" });
    expect(readDetails("just a note")).toEqual({ note: "just a note" });
    expect(readDetails(null)).toEqual({});
    expect(readDetails("[1,2]")).toEqual({});
  });
  it("turns ids into names, dates into UK ones, and leaves out the empty ones", () => {
    expect(everything({ user_id: "u1", shift_date: "2026-12-23", ba: true, notes: null, tags: [], covering_user_id: "u9" }, nameOf)).toEqual([
      { name: "Person", value: "Evan Shaw" },
      { name: "Shift date", value: "23 Dec 2026" },
      { name: "BA", value: "Yes" },
      { name: "Covering user id", value: "u9" },
    ]);
  });
  it("a whole crew, one person at a time", () => {
    expect(everything({ moves: [{ who: "u1", to: "OIC on B10P1" }, { who: "u2", from: "BA1 on B10P1", to: "BA1 on B10P2" }] }, nameOf))
      .toEqual([{ name: "Moves", value: "Evan Shaw, to OIC on B10P1; Amy Reid, from BA1 on B10P1, to BA1 on B10P2" }]);
  });
  it("TOIL hours in hours and minutes", () => {
    expect(everything({ hours: "4.33", type: "spent" }, nameOf)).toEqual([{ name: "Hours", value: "4 hours 20 minutes" }, { name: "Type", value: "spent" }]);
  });
});

describe("the filters", () => {
  // The server looks for any of these words in the action's own name.
  const finds = (label: string, action: string) => DONE_CHOICES.find((c) => c.label === label)!.value.split(",").some((w) => action.includes(w));
  it("each finds its own kind", () => {
    expect(finds("Added", "add_crewing")).toBe(true);
    expect(finds("Changed", "change_role")).toBe(true);
    expect(finds("Deleted or taken off", "remove_crewing")).toBe(true);
    expect(finds("Deleted or taken off", "add_crewing")).toBe(false);
    expect(finds("Signed in", "sign_in")).toBe(true);
  });
  it("kinds are in alphabetical order, each named once", () => {
    const labels = KIND_CHOICES.map((k) => k.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, "en-GB")));
    expect(new Set(labels).size).toBe(labels.length);
  });
});
