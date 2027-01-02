import { describe, expect, it } from "vitest";
import { toilStatement } from "./toil";
import {
  checkToilRecord, describeToilRecord, recordMark, toTake, whyNotTheirs,
  type Commander, type ToilLine, type ToilRecordCard, type ToilShift,
} from "./toilRecord";
import type { ShiftBooking } from "./extraShifts";

// Blue Watch around the turn of the year: Wed 23 Dec 2nd Day, Thu 24 Dec 1st
// Night, Fri 25 Dec 2nd Night, Thu 31 Dec 2nd Day, Fri 1 Jan 1st Night, Sat 2
// Jan 2nd Night (16 hours). On Mon 30 Nov they were on annual leave.

const TODAY = "2027-01-01";
const amy = { id: "u_amy", name: "Amy Reid", watch: "Blue" as string | null };
const wc: Commander = { id: "u_evan", role: "WC", watch: "Blue" };

let next = 100;
const line = (l: Partial<ToilLine> & Pick<ToilLine, "type" | "hours" | "day">): ToilLine => ({
  id: next++, status: "approved", incident_date: l.day, created_at: `${l.day}T12:00:00Z`, reason: null, job_number: null,
  watch_unit: "Blue", created_by: "u_evan", approved_by: "Evan Shaw", booking: null, ...l,
});
const shift = (s: Partial<ToilShift> & Pick<ToilShift, "id" | "start">): ToilShift => ({ end: s.start, day_night: "Day", watch: "Blue", cover: "Ben Muir", hours: null, ...s });
const bookingOf = (b: ToilShift, more: Partial<ShiftBooking> = {}): ShiftBooking => ({
  id: b.id, type: "toil", user_id: amy.id, start: b.start, end: b.end, day_night: b.day_night, watch_unit: "Blue",
  covering_watch: null, covering_user_id: null, covering_name: b.cover, ...more,
});

const dec = shift({ id: 41, start: "2026-12-31", hours: "10.00" });
const jan = shift({ id: 42, start: "2027-01-02", day_night: "Night", cover: "Kit Moss", hours: "14.00" });
const record = (): ToilLine[] => [
  line({ id: 1, type: "earned", hours: "13.50", day: "2026-11-23", reason: "Carried over" }),
  line({ id: 2, type: "earned", hours: "19.00", day: "2026-12-26", reason: "Corrected amount carried over" }),
  line({ id: 3, type: "earned", hours: "1.00", day: "2026-12-26", reason: "Adjustment" }),
  line({ id: 4, type: "spent", hours: "10.00", day: "2026-12-31", reason: "Shift off", booking: dec }),
  line({ id: 5, type: "spent", hours: "14.00", day: "2027-01-02", reason: "Shift off", booking: jan }),
];
const bookings = [bookingOf(dec), bookingOf(jan)];
/** A record with hours to spare, so only what a test is about is warned of. */
const plenty = (...more: ToilLine[]): ToilLine[] => [line({ id: 1, type: "earned", hours: 60, day: "2026-09-01", reason: "Course" }), ...more];

const check = (input: Record<string, unknown>, ctx: Partial<Parameters<typeof checkToilRecord>[1]> = {}) => {
  const { notes, payload, ...rest } = checkToilRecord(input, { person: amy, by: wc, lines: record(), bookings, today: TODAY, ...ctx });
  return { ...rest, notes: notes.join("\n"), card: payload as unknown as ToilRecordCard };
};
const no = (input: Record<string, unknown>, ctx: Partial<Parameters<typeof checkToilRecord>[1]> = {}): string => {
  try { check(input, ctx); } catch (e) { return (e as Error).message; }
  throw new Error("It was allowed.");
};

const holiday = (date: string, hours: number) => ({ kind: "earned", date, hours, reason: "Public holiday" });
/** The lines on the paper sheet the hub doesn't have. */
const sheet = {
  add: [holiday("2026-12-25", 8), holiday("2026-12-25", 6), holiday("2026-12-26", 8), holiday("2027-01-01", 14)],
  change: [{ line: 5, hours: 16 }],
  remove: [2, 3],
  sheet_balance: { hours: 13, minutes: 30 },
};

describe("a TOIL record put right from a paper sheet", () => {
  it("is one card, with what they have before and after in whole minutes", () => {
    const { kind, summary, card, notes } = check({ ...sheet, add: [...sheet.add, { kind: "taken", date: "2026-11-30", hours: 10, reason: "TOIL, covered by Ben Muir" }] });
    expect(kind).toBe("toil_record");
    expect(summary).toBe("Amy Reid's TOIL record: add 5 lines, change 1, delete 2");
    expect([card.before, card.after, card.sheet]).toEqual([9 * 60 + 30, 13 * 60 + 30, 13 * 60 + 30]);
    expect(card.add).toHaveLength(5);
    expect(card.change).toEqual([{
      id: 5, booking: 42,
      was: { type: "spent", date: "2027-01-02", minutes: 840, reason: "Shift off", job_number: null },
      now: { type: "spent", date: "2027-01-02", minutes: 960, reason: "Shift off", job_number: null },
    }]);
    expect(card.remove.map((l) => [l.id, l.minutes, l.reason])).toEqual([[2, 1140, "Corrected amount carried over"], [3, 60, "Adjustment"]]);
    expect(notes).toContain("Amy Reid has 9 hours 30 minutes to take now, and 13 hours 30 minutes once it's confirmed.");
    expect(notes).toContain("That's what the sheet says too.");
  });
  it("asks about time off on a day they weren't on shift: it may be another day's, written down twice", () => {
    const { card, notes } = check({ add: [{ kind: "taken", date: "2026-11-30", hours: 10, reason: "TOIL" }] }, { lines: plenty() });
    expect(card.warnings).toEqual(["The hub has no shift for Amy Reid on Mon 30 Nov 2026 (Blue Watch on annual leave). Check the date, and that it isn't time off already on the record under another one."]);
    expect(notes).toContain("The card warns: The hub has no shift for Amy Reid on Mon 30 Nov 2026");
    expect(check({ add: [{ kind: "taken", date: "2026-12-28", hours: 10, reason: "TOIL" }] }, { lines: plenty() }).card.warnings[0]).toContain("(Blue Watch on a rest day)");
  });
  it("says how far it is from the sheet, and never makes up the difference", () => {
    const { card, notes } = check(sheet);
    expect([card.after, card.sheet]).toEqual([23 * 60 + 30, 13 * 60 + 30]);
    expect(notes).toContain("The sheet says 13 hours 30 minutes, which is 10 hours less.");
    expect(check({ ...sheet, sheet_balance: { hours: 24 } }).notes).toContain("The sheet says 24 hours, which is 30 minutes more.");
    expect(check({ remove: [3], sheet_balance: { hours: -4, minutes: 30 } }).card.sheet).toBe(-270);
    expect(check({ remove: [3], sheet_balance: { hours: 0, minutes: -30 } }).card.sheet).toBe(-30);
    expect(check({ remove: [3] }).card.sheet).toBeNull();
  });
  it("goes by the sheet's balance when they say to, with one more line for the difference that says what it is", () => {
    const { summary, card, notes } = check({ ...sheet, go_by_sheet: true });
    expect(summary).toBe("Amy Reid's TOIL record: add 5 lines, change 1, delete 2");
    expect(card.add[4]).toEqual({ type: "spent", date: TODAY, minutes: 600, reason: "Adjustment to match the paper sheet", job_number: null });
    expect([card.before, card.after, card.sheet]).toEqual([9 * 60 + 30, 13 * 60 + 30, 13 * 60 + 30]);
    expect(card.warnings).toEqual(["The lines come to 23 hours 30 minutes. The adjustment takes 10 hours off to match the sheet."]);
    expect(notes).toContain("The card warns: The lines come to 23 hours 30 minutes.");
    expect(notes).toContain("That's what the sheet says too.");
    // The other way, and on its own.
    const more = check({ sheet_balance: { hours: 10, minutes: 15 }, go_by_sheet: true });
    expect(more.summary).toBe("Amy Reid's TOIL record: add 1 line");
    expect(more.card.add).toEqual([{ type: "earned", date: TODAY, minutes: 45, reason: "Adjustment to match the paper sheet", job_number: null }]);
    expect(more.card.warnings).toEqual(["The lines come to 9 hours 30 minutes. The adjustment adds 45 minutes to match the sheet."]);
  });
  it("only goes by the sheet when there's a balance to go by, and only when the lines don't come to it", () => {
    expect(no({ remove: [3], go_by_sheet: true })).toContain("Give sheet_balance as well");
    expect(check({ remove: [3], sheet_balance: { hours: 8, minutes: 30 }, go_by_sheet: true }).card).toMatchObject({ add: [], warnings: [], after: 510 });
    expect(no({ sheet_balance: { hours: 9, minutes: 30 }, go_by_sheet: true })).toContain("There's nothing on this to change.");
    expect(no({ sheet_balance: { hours: 9, minutes: 20 }, go_by_sheet: true })).toContain("That's 10 minutes apart, and one line can be from 15 minutes to 99 hours.");
    for (const go_by_sheet of [false, undefined, "false", 0]) expect(check({ ...sheet, go_by_sheet }).card.after).toBe(23 * 60 + 30);
  });
  it("an adjustment isn't time off: what else is on that day makes no difference", () => {
    // Made on the day of their booked night shift, which has 16 hours on the record for that date.
    const { card } = check({ ...sheet, go_by_sheet: true }, { today: "2027-01-02" });
    expect(card.add[4]).toMatchObject({ type: "spent", date: "2027-01-02", minutes: 600 });
    expect(card.warnings).toHaveLength(1);
    // And on a rest day.
    expect(check({ ...sheet, go_by_sheet: true }, { today: "2027-01-04" }).card.warnings).toHaveLength(1);
    // What they'd have below zero is still said.
    expect(check({ remove: [3], sheet_balance: { hours: -4 }, go_by_sheet: true }).card.warnings).toEqual([
      "The lines come to 8 hours 30 minutes. The adjustment takes 12 hours 30 minutes off to match the sheet.",
      "This leaves Amy Reid below zero, with more taken than earned.",
    ]);
  });
  it("adds up as the record on the profile does", () => {
    const lines = [...record(), line({ type: "earned", hours: "3.00", day: "2026-12-30", status: "pending" }), line({ type: "earned", hours: "5.00", day: "2026-12-30", status: "rejected" })];
    expect(toTake(lines) / 60).toBe(toilStatement(lines)[0].after);
    // Three lots of 20 minutes are an hour, not 59 minutes.
    expect(toTake(["0.33", "0.33", "0.33"].map((hours) => line({ type: "earned", hours, day: TODAY })))).toBe(60);
  });
});

describe("hours and minutes", () => {
  const hours = (h: unknown, m?: unknown) => ({ add: [{ kind: "earned", date: "2026-12-25", hours: h, minutes: m, reason: "Public holiday" }] });
  it("are whole numbers, so 13.30 on a sheet can't go in as 13 hours 18", () => {
    for (const bad of [hours(13.3), hours(13.5), hours(13, 60), hours(-8), hours("eight"), hours(undefined, 30)]) {
      expect(no(bad)).toContain("13.30 on a sheet is hours 13, minutes 30");
    }
    expect(check(hours(13, 30)).card.add[0].minutes).toBe(810);
    expect(check(hours("7", "5")).card.add[0].minutes).toBe(425);
  });
  it("are a quarter of an hour to 99", () => {
    expect(no(hours(0, 10))).toBe("Fri 25 Dec 2026: a line can be from 15 minutes to 99 hours.");
    expect(no(hours(100))).toContain("15 minutes to 99 hours");
    expect(check(hours(0, 15)).card.after).toBe(9 * 60 + 45);
  });
});

describe("dates", () => {
  const taken = (date: string) => ({ add: [{ kind: "taken", date, hours: 10, reason: "TOIL" }] });
  it("have to be real, and not a slip of the year", () => {
    expect(no(taken("2026-11-31"))).toBe(`"2026-11-31" isn't a real date.`);
    expect(no(taken("31/12/2026"))).toContain("isn't a date like");
    // The day and month the wrong way round, or a month that doesn't exist: one on a card would stop the page.
    for (const bad of ["2026-25-12", "2026-13-05", "2026-00-12", "2026-12-00", "2026-02-30"]) expect(no(taken(bad))).toBe(`"${bad}" isn't a real date.`);
    expect(no({ add: [holiday("2016-12-25", 8)] })).toBe("Sun 25 Dec 2016 is more than 5 years ago. Check the year.");
  });
  it("hours can't be earned on a day that hasn't come", () => {
    expect(no({ add: [holiday("2027-01-02", 8)] })).toBe("Sat 2 Jan 2027 hasn't come yet, so hours can't have been earned on it. Check the date.");
    expect(check({ add: [holiday(TODAY, 14)] }).card.add).toHaveLength(1);
  });
  it("time off from today on is booked, so they come off the crewing board", () => {
    expect(no(taken(TODAY))).toContain("use propose_toil for Fri 1 Jan 2027, not this");
    expect(no(taken("2027-01-09"))).toContain("use propose_toil");
  });
  it("time off that's booked already isn't added again", () => {
    expect(no(taken("2026-12-31"))).toBe("Amy Reid already has TOIL booked for Thu 31 Dec 2026 (line 4, 10 hours). If its hours are wrong, change that line; don't add it again.");
    // The one they're covering for somebody else isn't theirs.
    const covering = bookingOf(shift({ id: 50, start: "2026-12-23" }), { user_id: "u_ben", covering_user_id: amy.id });
    expect(check(taken("2026-12-23"), { lines: plenty(), bookings: [covering] }).card.warnings).toEqual([]);
  });
});

describe("a booked TOIL shift on the record", () => {
  it("only has its hours changed, from 4 up to the whole shift", () => {
    expect(check({ change: [{ line: 5, hours: 16 }] }).card.after).toBe(7 * 60 + 30);
    expect(no({ change: [{ line: 5, hours: 17 }] })).toBe("The night shift on Sat 2 Jan 2027 is 16 hours, so TOIL for it can't be 17 hours.");
    expect(no({ change: [{ line: 4, hours: 10, minutes: 30 }] })).toBe("The day shift on Thu 31 Dec 2026 is 10 hours, so TOIL for it can't be 10 hours 30 minutes.");
    expect(no({ change: [{ line: 4, hours: 3 }] })).toContain("4 hours or more");
    for (const more of [{ date: "2026-12-30" }, { reason: "Off" }, { job_number: "12" }]) expect(no({ change: [{ line: 4, ...more }] })).toContain("only its hours can be changed here");
    expect(no({ remove: [4] })).toContain("they open the booking on the calendar and delete it");
  });
  it("over several days, or an older one that doesn't say Day or Night", () => {
    const lines = [line({ id: 8, type: "spent", hours: 20, day: "2026-12-23", booking: shift({ id: 60, start: "2026-12-23", end: "2026-12-24" }) })];
    expect(no({ change: [{ line: 8, hours: 24 }] }, { lines, bookings: [] })).toContain("more than one day");
    const old = [line({ id: 9, type: "spent", hours: 8, day: "2026-12-24", booking: shift({ id: 61, start: "2026-12-24", day_night: null }) })];
    expect(check({ change: [{ line: 9, hours: 14 }] }, { lines: old, bookings: [] }).card.after).toBe(-840);
    expect(no({ change: [{ line: 9, hours: 15 }] }, { lines: old, bookings: [] })).toContain("The night shift on Thu 24 Dec 2026 is 14 hours");
  });
});

describe("the other changes", () => {
  const waiting = () => [...record(), line({ id: 6, type: "earned", hours: "6.00", day: "2026-12-25", status: "pending", reason: "Public holiday", approved_by: null })];
  it("hours waiting are approved, as they are or put right first", () => {
    expect(check({ approve: [6] }, { lines: waiting() })).toMatchObject({ summary: "Amy Reid's TOIL record: approve 1 line", card: { before: 570, after: 930 } });
    const both = check({ change: [{ line: 6, hours: 8 }], approve: [6] }, { lines: waiting() });
    expect(both.card).toMatchObject({ after: 570 + 480, approve: [{ id: 6, minutes: 480 }] });
    // It counts once this is confirmed, so the card doesn't say it's waiting.
    expect(both.card.change[0].was.status).toBe("pending");
    expect([both.card.change[0].now.status, both.card.approve[0].status]).toEqual([undefined, undefined]);
    expect(both.notes).not.toContain("Still waiting for approval");
    expect(no({ approve: [1] })).toBe("Line 1 isn't waiting for approval.");
    expect(no({ approve: [5] })).toContain("isn't waiting");
  });
  it("hours that don't count say so: put right but still waiting, or deleted without ever having counted", () => {
    const { card, notes } = check({ change: [{ line: 6, hours: 8 }] }, { lines: waiting() });
    expect(card.after).toBe(570);
    expect(card.change[0]).toMatchObject({ was: { minutes: 360, status: "pending" }, now: { minutes: 480, status: "pending" } });
    expect(notes).toContain("Still waiting for approval after this, so not counted: Fri 25 Dec 2026 (8 hours).");
    const lines = [...waiting(), line({ id: 7, type: "earned", hours: 5, day: "2026-12-30", status: "rejected" })];
    const gone = check({ remove: [6, 7, 3] }, { lines }).card;
    expect(gone.remove.map((l) => l.status)).toEqual(["pending", "rejected", undefined]);
    expect(gone.after).toBe(570 - 60);
    // TOIL taken counts whatever it says about approval.
    expect(check({ remove: [8] }, { lines: [line({ id: 8, type: "spent", hours: 5, day: "2026-12-24", status: "pending" })] }).card.remove[0].status).toBeUndefined();
  });
  it("only what's given is changed", () => {
    expect(check({ change: [{ line: 3, date: "2026-12-25", reason: "  Held on\nat an incident ", job_number: "57999261" }] }).card.change[0].now)
      .toEqual({ type: "earned", date: "2026-12-25", minutes: 60, reason: "Held on at an incident", job_number: "57999261" });
    const lines = [line({ id: 7, type: "earned", hours: 2, day: "2026-12-25", reason: null, job_number: "123" })];
    expect(check({ change: [{ line: 7, job_number: "" }] }, { lines }).card.change[0]).toMatchObject({ was: { reason: "Hours earned", job_number: "123" }, now: { reason: "Hours earned", job_number: null } });
    expect(no({ change: [{ line: 3, hours: 1 }] })).toBe("Line 3 says that already, so leave it out.");
  });
  it("a line has to be on their record, in there once, and not one that was rejected", () => {
    expect(no({ remove: [99] })).toBe("There's no line 99 on Amy Reid's TOIL record. Take the line numbers from toil_record.");
    expect(no({ remove: [2, 2] })).toBe("Line 2 is in there twice.");
    expect(no({ change: [{ line: 2, hours: 5 }], remove: [2] })).toBe("Line 2 is in there twice.");
    expect(no({ change: [{ line: 8, hours: 5 }] }, { lines: [line({ id: 8, type: "earned", hours: 4, day: TODAY, status: "rejected" })] })).toContain("was rejected");
  });
  it("there has to be something on it, and not too much", () => {
    expect(no({})).toContain("There's nothing on this to change");
    expect(no({ add: [], remove: [], sheet_balance: { hours: 9, minutes: 30 } })).toContain("already matches");
    expect(no({ add: Array.from({ length: 41 }, () => holiday("2026-12-25", 1)) })).toContain("That's 41 changes and a card holds 40");
    expect(no({ add: "8 hours" })).toContain("add has to be a list");
    expect(no({ add: [{ kind: "spent", date: TODAY, hours: 1, reason: "x" }] })).toContain(`"earned" or "taken"`);
    expect(no({ add: [{ kind: "earned", date: "2026-12-25", hours: 1, reason: " " }] })).toContain("Say what the hours on Fri 25 Dec 2026 were for");
  });
  it("hours can't be added for someone who isn't on a watch, but lines can come off", () => {
    const person = { ...amy, watch: null };
    expect(no(sheet, { person })).toBe("Amy Reid isn't on a watch in the hub, so hours can't be added for them yet.");
    expect(check({ remove: [3] }, { person }).card.after).toBe(510);
  });
});

describe("who can put a record right", () => {
  const cc = (watch: string | null): Commander => ({ id: "u_neil", role: "CC", watch });
  it("a WC anyone's, a CC their own watch's, and nobody else", () => {
    expect(whyNotTheirs({ ...wc, watch: null }, amy, record())).toBeNull();
    expect(whyNotTheirs(cc("blue"), amy, record())).toBeNull();
    expect(whyNotTheirs(cc("Red"), amy, [])).toBe("Amy Reid isn't on your watch, so a Watch Commander or one of their own Crew Commanders has to do this.");
    expect(whyNotTheirs(cc(null), { ...amy, watch: null }, [])).toContain("isn't on your watch");
    expect(whyNotTheirs({ id: amy.id, role: "FF", watch: "Blue" }, amy, [])).toBe("Only a Watch or Crew Commander can change a TOIL record.");
    expect(no({ remove: [3] }, { by: cc("Red") })).toContain("isn't on your watch");
  });
  it("somebody who can't is told only that, and nothing that's on the record", () => {
    const admin: Commander = { id: "u_fran", role: "FF", watch: "Blue" };
    const tries = [{ add: [{ kind: "taken", date: "2026-12-31", hours: 10, reason: "TOIL" }] }, { change: [{ line: 1, hours: 13, minutes: 30 }] }, { approve: [3] }, { remove: [99] }, {}];
    for (const input of tries) expect(no(input, { by: admin })).toBe("Only a Watch or Crew Commander can change a TOIL record.");
  });
  it("a booked shift goes by whose watch they're on now, as it does on the calendar", () => {
    // Amy booked it on Blue and has moved to Red since.
    const moved = record().map((l) => ({ ...l, watch_unit: "Blue" }));
    const person = { ...amy, watch: "Red" };
    expect(check({ change: [{ line: 5, hours: 16 }] }, { by: cc("Red"), person, lines: moved }).card.after).toBe(570 - 120);
    expect(no({ change: [{ line: 3, hours: 2 }] }, { by: cc("Red"), person, lines: moved })).toContain("logged under Blue Watch");
  });
  it("a CC can't change what another watch logged, unless they logged it", () => {
    const theirs = [line({ id: 1, type: "earned", hours: 4, day: "2026-12-25", watch_unit: "Red" }), line({ id: 2, type: "earned", hours: 4, day: "2026-12-25", watch_unit: "Red", created_by: "u_neil" })];
    expect(no({ remove: [1] }, { by: cc("Blue"), lines: theirs })).toBe("Some of those hours were logged under Red Watch, so a Watch Commander has to change them.");
    expect(check({ remove: [2] }, { by: cc("Blue"), lines: theirs }).card.after).toBe(240);
    expect(check({ remove: [1] }, { lines: theirs }).card.after).toBe(240);
  });
});

describe("what the card warns about", () => {
  const warnings = (input: Record<string, unknown>, ctx = {}) => check(input, { lines: plenty(), ...ctx }).card.warnings;
  it("hours on the record already, whether they count or not", () => {
    const lines = plenty(line({ id: 6, type: "earned", hours: "8.00", day: "2026-12-25", status: "pending", reason: "Public holiday" }), line({ id: 7, type: "spent", hours: "10.00", day: "2026-12-24", reason: "TOIL" }));
    expect(warnings({ add: [holiday("2026-12-25", 8)] }, { lines })).toEqual(["8 hours earned on Fri 25 Dec 2026 are on the record already (Public holiday, waiting for approval)."]);
    // Time off twice on one day is worth a look whatever the hours.
    expect(warnings({ add: [{ kind: "taken", date: "2026-12-24", hours: 14, reason: "TOIL" }] }, { lines })).toEqual(["10 hours taken on Thu 24 Dec 2026 are on the record already (TOIL)."]);
    // Not when that line is coming off.
    expect(warnings({ add: [holiday("2026-12-25", 8)], remove: [6] }, { lines })).toEqual([]);
  });
  it("the same hours on the card twice", () => {
    expect(warnings({ add: [holiday("2026-12-25", 8), holiday("2026-12-25", 8)] })).toEqual(["8 hours earned on Fri 25 Dec 2026 are on this card twice."]);
  });
  it("lines from before a balance was carried over, which may count them already", () => {
    const lines = plenty(...record().slice(0, 2));
    expect(warnings({ add: [{ kind: "earned", date: "2026-10-21", hours: 1, reason: "Incident" }, { kind: "earned", date: "2026-10-22", hours: 1, reason: "Incident" }], remove: [2] }, { lines }))
      .toEqual(["2 of the lines to add are from before Mon 23 Nov 2026, when “Carried over” went on. Check that line doesn't already count them."]);
    // The correction's still on here, and it's the later of the two.
    expect(warnings({ add: [holiday("2026-12-25", 8)] }, { lines })).toEqual(["One of the lines to add is from before Sat 26 Dec 2026, when “Corrected amount carried over” went on. Check that line doesn't already count it."]);
  });
  it("more taken than earned", () => {
    expect(warnings({ remove: [2] }, { lines: record() })).toEqual(["This leaves Amy Reid below zero, with more taken than earned."]);
  });
  it("time off on a day they're booked off already", () => {
    const h4h = bookingOf(shift({ id: 70, start: "2026-12-23" }), { type: "h4h" });
    expect(warnings({ add: [{ kind: "taken", date: "2026-12-23", hours: 10, reason: "TOIL" }] }, { bookings: [h4h] })).toEqual(["Amy Reid is booked off on Wed 23 Dec 2026 already, for a Head for Head."]);
    // An extra shift with another watch is a shift to take it off.
    const orange = bookingOf(shift({ id: 71, start: "2026-12-28" }), { type: "orange_day", covering_watch: "Red", covering_name: null });
    expect(warnings({ add: [{ kind: "taken", date: "2026-12-28", hours: 10, reason: "TOIL" }] }, { bookings: [orange] })).toEqual([]);
  });
  it("time off moved to a day they weren't on", () => {
    const lines = [line({ id: 1, type: "earned", hours: 40, day: "2026-11-01" }), line({ id: 2, type: "spent", hours: 10, day: "2026-12-23", reason: "TOIL" })];
    expect(warnings({ change: [{ line: 2, date: "2026-11-30" }] }, { lines })[0]).toContain("no shift for Amy Reid on Mon 30 Nov 2026");
    expect(warnings({ change: [{ line: 2, hours: 8 }] }, { lines })).toEqual([]);
  });
  it("hours earned on a day they weren't at work are for the assistant to weigh up, not the card", () => {
    const { card, notes } = check({ add: [holiday("2026-12-28", 8), holiday("2026-12-26", 8)] }, { lines: plenty() });
    expect(card.warnings).toEqual([]);
    // Boxing Day is the end of the 25th's night.
    expect(notes).toContain("they weren't at work on Mon 28 Dec 2026, where");
  });
});

describe("knowing the record has changed since", () => {
  it("the same record has the same mark, in any order", () => {
    expect(recordMark(record())).toBe(recordMark(record().reverse()));
    expect(check(sheet).card.mark).toBe(recordMark(record()));
  });
  it("anything added, changed or deleted changes it", () => {
    const was = recordMark(record());
    const changed = (fn: (l: ToilLine[]) => unknown) => { const l = record(); fn(l); return recordMark(l); };
    const marks = [
      changed((l) => l.pop()),
      changed((l) => l.push(line({ id: 9, type: "earned", hours: 1, day: TODAY }))),
      changed((l) => { l[0].hours = "13.75"; }),
      changed((l) => { l[0].status = "pending"; }),
      changed((l) => { l[0].day = "2026-11-24"; }),
      changed((l) => { l[0].reason = "Something else"; }),
      changed((l) => { l[0].job_number = "1"; }),
      changed((l) => { l[4].booking = { ...jan, cover: "Dan Kerr" }; }),
      changed((l) => { l[4].booking = { ...jan, start: "2027-01-01", end: "2027-01-01" }; }),
      changed((l) => { l[4].booking = null; }),
      // Changed on the booking by hand, and its line hasn't caught up yet.
      changed((l) => { l[4].booking = { ...jan, hours: "15.00" }; }),
    ];
    expect(new Set([was, ...marks]).size).toBe(marks.length + 1);
    // The same hours kept another way are the same hours.
    expect(changed((l) => { l[0].hours = 13.5; })).toBe(was);
  });
});

describe("a record for the assistant to read", () => {
  it("is oldest first, in words, with what was left after each line", () => {
    const lines = [...record(), line({ id: 6, type: "earned", hours: "6.00", day: "2026-12-25", status: "pending", approved_by: null, job_number: "57999261" }), line({ id: 7, type: "earned", hours: "2.00", day: "2026-12-24", status: "rejected" })];
    const read = JSON.parse(JSON.stringify(describeToilRecord(amy, lines)));
    expect(read).toMatchObject({ person: "Amy Reid", watch: "Blue", to_take: "9 hours 30 minutes", waiting_for_approval: "6 hours" });
    expect(read.lines.map((l: { line: number }) => l.line)).toEqual([1, 7, 6, 2, 3, 4, 5]);
    expect(read.lines[0]).toEqual({ line: 1, date: "Mon 23 Nov 2026", earned: "13 hours 30 minutes", for: "Carried over", approved_by: "Evan Shaw", left_after: "13 hours 30 minutes" });
    expect(read.lines[1]).toEqual({ line: 7, date: "Thu 24 Dec 2026", earned: "2 hours", for: "Hours earned", status: "rejected, so it doesn't count" });
    expect(read.lines[2]).toEqual({ line: 6, date: "Fri 25 Dec 2026", earned: "6 hours", for: "Hours earned", job_number: "57999261", status: "waiting for approval" });
    expect(read.lines[6]).toMatchObject({ line: 5, date: "Sat 2 Jan 2027", taken: "14 hours", booked_shift: { shift: "night shift", whole_shift: "16 hours", covered_by: "Kit Moss" }, left_after: "9 hours 30 minutes" });
  });
});
