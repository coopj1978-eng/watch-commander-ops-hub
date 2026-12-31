import { describe, expect, it } from "vitest";
import { autoStatusFor, cleanRoutineItems, keepTicks, linesOf, mergeChecklist, routineSlotSpec, stampChecklist, routineRuleFires, ticksOnly, cleanCardLinks, mergeCardLinks } from "./routine";

describe("routineSlotSpec", () => {
  it("makes a weekday's day and night routines", () => {
    expect(routineSlotSpec("MO-day")).toMatchObject({ title: "Monday routine", rrule: "FREQ=WEEKLY;BYDAY=MO;INTERVAL=1", shift_only: "day" });
    expect(routineSlotSpec("FR-night")).toMatchObject({ title: "Friday night routine", rrule: "FREQ=WEEKLY;BYDAY=FR;INTERVAL=1", shift_only: "night" });
  });
  it("makes the every-shift checks for both shifts", () => {
    expect(routineSlotSpec("every")).toMatchObject({ rrule: "FREQ=DAILY;INTERVAL=1", per_shift: true, shift_only: null });
  });
  it("refuses anything else", () => {
    expect(routineSlotSpec("XX-day")).toBeNull();
    expect(routineSlotSpec("MO-evening")).toBeNull();
    expect(routineSlotSpec("")).toBeNull();
  });
});

describe("cleanRoutineItems", () => {
  it("trims, drops blanks and repeats", () => {
    expect(cleanRoutineItems(["  Hydrants ", "", "hydrants", "Pump test"]).map((i) => i.label)).toEqual(["Hydrants", "Pump test"]);
  });
});

describe("mergeChecklist", () => {
  const ticked = { label: "J4", done: true, done_by: "u1", done_by_name: "Amy", done_at: "2026-11-02T09:00:00Z" };
  it("keeps ticks by label and adds new items unticked", () => {
    const out = mergeChecklist([ticked, { label: "Trauma", done: false }], [{ label: "J4", done: false }, { label: "Trauma", done: false }, { label: "BA", done: false }]);
    expect(out).toEqual([ticked, { label: "Trauma", done: false }, { label: "BA", done: false }]);
  });
  it("drops removed items unless someone already ticked them", () => {
    const out = mergeChecklist([ticked, { label: "Trauma", done: false }], [{ label: "BA", done: false }]);
    expect(out.map((i) => i.label)).toEqual(["BA", "J4"]);
  });
});

describe("stampChecklist", () => {
  const who = { id: "u2", name: "Neil" };
  const now = new Date("2026-11-02T10:00:00Z");
  it("stamps newly ticked items with who and when", () => {
    const out = stampChecklist([{ label: "J4", done: false }], [{ label: "J4", done: true }], who, now);
    expect(out[0]).toEqual({ label: "J4", done: true, done_by: "u2", done_by_name: "Neil", done_at: now.toISOString() });
  });
  it("keeps the server's stamp, never the client's", () => {
    const before = [{ label: "J4", done: true, done_by: "u1", done_by_name: "Amy", done_at: "2026-11-02T09:00:00Z" }];
    const out = stampChecklist(before, [{ label: "J4", done: true, done_by: "fake", done_by_name: "Someone else" }], who, now);
    expect(out[0].done_by).toBe("u1");
    expect(out[0].done_by_name).toBe("Amy");
  });
  it("clears the stamp when unticked, and won't take a client's stamp on a new tick", () => {
    expect(stampChecklist([{ label: "J4", done: true, done_by: "u1" }], [{ label: "J4", done: false, done_by: "u1" }], who, now)[0]).toEqual({ label: "J4", done: false });
    expect(stampChecklist([], [{ label: "New", done: true, done_by: "fake" }], who, now)[0].done_by).toBe("u2");
  });
});

describe("a line reworded in place", () => {
  const who = { id: "u2", name: "Neil" };
  const now = new Date("2026-11-17T10:00:00Z");
  const amy = { done: true, done_by: "u1", done_by_name: "Amy", done_at: "2026-11-17T09:00:00Z" };
  it("keeps who ticked it, under the new wording", () => {
    const before = [{ label: "Pump test", done: false }, { label: "BA sets", ...amy }];
    const out = stampChecklist(before, [{ label: "Pump test", done: false }, { label: "BA sets 1029 and 1032", done: true }], who, now);
    expect(out[1]).toEqual({ label: "BA sets 1029 and 1032", ...amy });
  });
  it("a new line added ticked is still stamped with whoever added it", () => {
    const before = [{ label: "BA sets", ...amy }];
    const out = stampChecklist(before, [{ label: "BA sets", done: true }, { label: "Radios", done: true }], who, now);
    expect(out[1].done_by).toBe("u2");
  });
  it("a line swapped for one that was already there is not a rewording", () => {
    const before = [{ label: "A", ...amy }, { label: "B", done: false }];
    // A removed, B now first and ticked, C added: B's tick is new, not Amy's.
    const out = stampChecklist(before, [{ label: "B", done: true }, { label: "C", done: false }], who, now);
    expect(out[0].done_by).toBe("u2");
  });
  it("reaches a routine card on the board without losing or doubling the tick", () => {
    const card = [{ label: "J4 check - pump 1", ...amy }, { label: "Hydrants", done: false }];
    const out = mergeChecklist(card, [{ label: "J4 check - B10P1", done: false }, { label: "Hydrants", done: false }]);
    expect(out).toEqual([{ label: "J4 check - B10P1", ...amy }, { label: "Hydrants", done: false }]);
  });
});

describe("ticksOnly", () => {
  it("applies ticks to the card's own lines and ignores any other change", () => {
    const before = [{ label: "A", done: false }, { label: "B", done: true, done_by: "u1" }, { label: "C", done: false }];
    const sent = [{ label: "A", done: true }, { label: "B reworded", done: false }, { label: "Extra", done: true }];
    expect(ticksOnly(before, sent)).toEqual([{ label: "A", done: true }, { label: "B", done: true, done_by: "u1" }, { label: "C", done: false }]);
  });
});

describe("two people on the same list", () => {
  const lines = [{ label: "Boards", done: false }, { label: "Flags", done: false }, { label: "Keys", done: false }];
  const at = (hm: string) => new Date(`2026-12-31T${hm}:00Z`);
  const press = (list: typeof lines, label: string, done: boolean, who: string, hm: string) =>
    stampChecklist(list, ticksOnly(list, [{ label, done }]), { id: who, name: who }, at(hm));

  it("keep both ticks, whichever was sent first", () => {
    const both = press(press(lines, "Boards", true, "evan", "08:01"), "Keys", true, "joe", "08:02");
    expect(both.map((l) => [l.label, l.done, (l as { done_by?: string }).done_by])).toEqual([
      ["Boards", true, "evan"], ["Flags", false, undefined], ["Keys", true, "joe"],
    ]);
  });
  it("leave a line with whoever ticked it first", () => {
    const twice = press(press(lines, "Boards", true, "evan", "08:01"), "Boards", true, "joe", "08:02");
    expect(twice[0]).toMatchObject({ done: true, done_by: "evan", done_at: "2026-12-31T08:01:00.000Z" });
  });
  it("can untick one without touching the rest", () => {
    const both = press(press(lines, "Boards", true, "evan", "08:01"), "Keys", true, "joe", "08:02");
    expect(press(both, "Boards", false, "joe", "08:03").map((l) => l.done)).toEqual([false, false, true]);
  });
});

describe("keepTicks", () => {
  const evan = { done: true, done_by: "evan", done_by_name: "Evan" };
  const now = [{ label: "Boards", ...evan }, { label: "Flags", done: false }];
  it("goes by the server for what's ticked, not by the screen the wording was changed on", () => {
    // That screen was opened before Evan ticked, and had Flags ticked by mistake.
    const edited = [{ label: "Boards", done: false }, { label: "Flags", done: true }, { label: "Keys", done: false }];
    expect(keepTicks(now, edited).map((l) => l.done)).toEqual([true, false, false]);
  });
  it("moves a tick with the line when it's reworded, and drops it with a line taken off", () => {
    expect(keepTicks(now, [{ label: "Notice boards", done: false }, { label: "Flags", done: false }]).map((l) => l.done)).toEqual([true, false]);
    expect(keepTicks(now, [{ label: "Flags", done: false }])).toEqual([{ label: "Flags", done: false }]);
  });
  it("keeps the tick, and whose it is, when only the capitals are put right", () => {
    const small = [{ label: "check hose", ...evan }, { label: "Flags", done: false }];
    const edited = [{ label: "Check hose", done: true }, { label: "Flags", done: false }];
    const kept = keepTicks(small, edited);
    expect(kept.map((l) => l.done)).toEqual([true, false]);
    expect(stampChecklist(small, kept, { id: "neil", name: "Neil" })[0]).toMatchObject({ label: "Check hose", done: true, done_by: "evan" });
    // With a line added above it at the same time, too.
    expect(keepTicks(small, [{ label: "Keys", done: false }, ...edited]).map((l) => l.done)).toEqual([false, true, false]);
  });
  it("keeps a link put on a line", () => {
    expect(keepTicks(now, [{ label: "Boards", done: false, url: "https://e.com/" }, { label: "Flags", done: false }])[0])
      .toMatchObject({ label: "Boards", done: true, url: "https://e.com/" });
  });
});

describe("autoStatusFor", () => {
  const cols = ["NotStarted", "InProgress", "Done", "Notes_1"];
  const items = (...done: boolean[]) => done.map((d) => ({ done: d }));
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

describe("linesOf", () => {
  it("reads a list however the database gives it, and nothing as an empty one", () => {
    expect(linesOf('[{"label":"Boards","done":true}]')).toEqual([{ label: "Boards", done: true }]);
    expect(linesOf([{ label: "Boards", done: true }])).toEqual([{ label: "Boards", done: true }]);
    expect(linesOf(null)).toEqual([]);
    expect(linesOf("null")).toEqual([]);
  });
});

describe("routineRuleFires", () => {
  it("weekly cards come every week", () => {
    expect(routineRuleFires("weekly", "2026-11-30")).toBe(true);
    expect(routineRuleFires(null, "2026-11-03")).toBe(true);
  });
  it("first = the first of that weekday in the month", () => {
    expect(routineRuleFires("first", "2026-11-02")).toBe(true);  // Mon 2 Nov
    expect(routineRuleFires("first", "2026-11-09")).toBe(false);
    expect(routineRuleFires("first", "2026-11-07")).toBe(true);  // Sat 7 Nov
  });
  it("last = the last of that weekday in the month", () => {
    expect(routineRuleFires("last", "2026-11-27")).toBe(true);   // Fri 27 Nov (4 Dec is next)
    expect(routineRuleFires("last", "2026-11-20")).toBe(false);
    expect(routineRuleFires("last", "2026-02-24")).toBe(true);   // Tue 24 Feb 2026, 28-day month
  });
  it("quarter-last = last of that weekday in Jan, Apr, Jul, Oct", () => {
    expect(routineRuleFires("quarter-last", "2026-10-27")).toBe(true);  // last Tue of Oct
    expect(routineRuleFires("quarter-last", "2026-11-24")).toBe(false); // last Tue of Nov
    expect(routineRuleFires("quarter-last", "2027-01-26")).toBe(true);  // last Tue of Jan
    expect(routineRuleFires("quarter-last", "2026-10-20")).toBe(false);
  });
});

describe("cleanCardLinks", () => {
  it("keeps names, drops repeats and anything that isn't a web address", () => {
    expect(cleanCardLinks(["Risk assessment\nhttps://example.com/ra", "https://example.com/ra", "nope", "javascript:alert(1)", "https://b.com/x"]))
      .toEqual(["Risk assessment\nhttps://example.com/ra", "https://b.com/x"]);
  });
  it("takes no more than ten", () => {
    expect(cleanCardLinks(Array.from({ length: 14 }, (_, i) => `https://e.com/${i}`))).toHaveLength(10);
  });
  it("is empty for anything that isn't a list", () => {
    expect(cleanCardLinks("https://e.com")).toEqual([]);
  });
});

describe("mergeCardLinks", () => {
  it("puts the routine's links first and keeps the card's own", () => {
    const card = ["https://old.com/", "Own\nhttps://mine.com/"];
    expect(mergeCardLinks(card, ["https://old.com/"], ["New\nhttps://new.com/"]))
      .toEqual(["New\nhttps://new.com/", "Own\nhttps://mine.com/"]);
  });
  it("renames a link without doubling it", () => {
    expect(mergeCardLinks(["https://a.com/"], ["https://a.com/"], ["Named\nhttps://a.com/"])).toEqual(["Named\nhttps://a.com/"]);
  });
  it("copes with a card that had none", () => {
    expect(mergeCardLinks(null, [], ["https://a.com/"])).toEqual(["https://a.com/"]);
  });
});
