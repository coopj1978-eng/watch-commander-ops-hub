import { describe, expect, it } from "vitest";
import type { crewing, schedule, task } from "@/client";
import {
  awayCounts, boardLink, checkDue, checkName, checkRows, dayLists, dayWords, emptyBoard, howOften, leftOn, notesForShift, offList, outOnBoard, sheetShift, sheetShifts, sheetState, whyWords,
} from "./rollCall";

// The rota: Thu 31 Dec 2026 Blue 2nd Day, Red 2nd Night; Fri 1 Jan Green 1st Day, Blue 1st Night; Sat 2 Jan Blue 2nd Night; Thu 7 Jan Blue 1st Day.
const at = (iso: string) => new Date(iso);
const blueDay = sheetShift("2026-12-31", "2nd Day")!;

describe("which shift the sheet is for", () => {
  it("is the one your watch is on, then its next", () => {
    const s = sheetShifts(at("2026-12-31T10:00:00Z"), "Blue");
    expect(s.slice(0, 4).map((x) => x.key)).toEqual(["2026-12-31-day", "2027-01-01-night", "2027-01-02-night", "2027-01-07-day"]);
    expect(s[0]).toMatchObject({ watch: "Blue", label: "2nd Day" });
  });

  it("moves on when the shift ends", () => {
    expect(sheetShifts(at("2026-12-31T17:59:00Z"), "Blue")[0].key).toBe("2026-12-31-day");
    expect(sheetShifts(at("2026-12-31T18:00:00Z"), "Blue")[0].key).toBe("2027-01-01-night");
  });

  it("stays on a night until its morning, and Saturday's runs to 10:00", () => {
    expect(sheetShifts(at("2027-01-02T07:59:00Z"), "Blue")[0].key).toBe("2027-01-01-night");
    expect(sheetShifts(at("2027-01-03T09:59:00Z"), "Blue")[0].key).toBe("2027-01-02-night");
    expect(sheetShifts(at("2027-01-03T10:00:00Z"), "Blue")[0].key).toBe("2027-01-07-day");
  });

  it("finds the shift back from a watch's leave", () => {
    // Every day of a whole turn of the rota has one to show, for every watch.
    for (const watch of ["Amber", "Green", "Blue", "Red", "White"]) {
      for (let d = 0; d < 70; d++) {
        expect(sheetShifts(new Date(Date.UTC(2027, 0, 1 + d, 12)), watch).length, `${watch}, day ${d}`).toBeGreaterThan(0);
      }
    }
  });

  it("takes in an extra shift with another watch, but not a day off", () => {
    const mine = [
      { date: "2027-01-04", shift_type: "2nd Day", watch: "Amber", state: "extra" },
      { date: "2027-01-05", shift_type: "Day", watch: "Red", state: "extra" }, // the board can't open that one
      { date: "2027-01-07", shift_type: "1st Day", watch: "Blue", state: "off" },
    ] as crewing.MyShift[];
    const s = sheetShifts(at("2027-01-03T12:00:00Z"), "Blue", mine);
    expect(s[0]).toMatchObject({ key: "2027-01-04-day", watch: "Amber", label: "2nd Day" });
    expect(s[1]).toMatchObject({ key: "2027-01-07-day", watch: "Blue" });
  });

  it("is nothing for somebody with no watch", () => {
    expect(sheetShifts(at("2026-12-31T10:00:00Z"), undefined)).toEqual([]);
  });

  it("opens the crewing board on that shift", () => {
    expect(boardLink(blueDay)).toBe("/handover?tab=crewing&date=2026-12-31&shift=2nd%20Day&watch=Blue");
  });
});

describe("the day, in words", () => {
  const on = (date: string, label: string, now: string) => dayWords(sheetShift(date, label)!, at(now));
  it("is the date for the shift that's on", () => {
    expect(on("2026-12-31", "2nd Day", "2026-12-31T10:00:00Z")).toBe("Thu 31 Dec");
    expect(on("2026-12-31", "2nd Night", "2027-01-01T03:00:00Z")).toBe("Thu 31 Dec");
  });
  it("is today, tonight or tomorrow for one to come", () => {
    expect(on("2026-12-31", "2nd Day", "2026-12-31T06:30:00Z")).toBe("Today");
    expect(on("2026-12-31", "2nd Night", "2026-12-31T10:00:00Z")).toBe("Tonight");
    expect(on("2027-01-01", "1st Night", "2026-12-31T19:00:00Z")).toBe("Tomorrow night");
    expect(on("2027-01-07", "1st Day", "2027-01-06T19:00:00Z")).toBe("Tomorrow");
    expect(on("2027-01-02", "2nd Night", "2026-12-31T19:00:00Z")).toBe("Sat 2 Jan");
  });
});

// ── The sheet ───────────────────────────────────────────────────────────────
type P = crewing.SheetPerson;
const seat = (role: crewing.SheetSeat["role"], label: string, who?: P, required = true): crewing.SheetSeat => ({ role, n: label === "BA2" ? 2 : 1, label, required, who });
const evan: P = { id: "evan", name: "Evan Shaw" };
const sheet = (o: Partial<crewing.CrewSheet> = {}): crewing.CrewSheet => ({
  watch: "Blue", shift_date: "2026-12-31", shift_type: "2nd Day", at: "2026-12-31T07:58:00Z",
  pumps: [
    { pump: "b10p1", seats: [seat("oic", "OIC", evan), seat("driver", "Driver", { id: "tom", name: "Tom Weir" })], extra: [] },
    { pump: "b10p2", seats: [seat("oic", "OIC", { id: "amy", name: "Amy Reid" })], extra: [] },
  ],
  canteen: [{ id: "amy", name: "Amy Reid" }], detached: [], not_placed: [], off: [], why: [],
  riding: 3, short: 0, total: 5, available: 3, ...o,
});
const none = { pumps: [{ pump: "b10p1" as const, seats: [seat("oic", "OIC")], extra: [] }], riding: 0, short: 9 };

describe("what's left to sort", () => {
  it("is ready the night before, and counts who's riding on the day", () => {
    expect(sheetState(sheet(), true)).toEqual({ words: "Ready", gap: false });
    expect(sheetState(sheet(), false)).toEqual({ words: "3 riding", gap: false });
  });
  it("counts empty seats, and the canteen until the shift's on", () => {
    expect(sheetState(sheet({ short: 2, canteen: [] }), true)).toEqual({ words: "3 to fill", gap: true });
    expect(sheetState(sheet({ short: 2, canteen: [] }), false)).toEqual({ words: "2 short", gap: true });
    expect(sheetState(sheet({ canteen: [] }), false)).toEqual({ words: "3 riding", gap: false });
    // Down for canteen but booked off since: it wants picking again.
    expect(sheetState(sheet({ canteen: [{ name: "Amy Reid", out: true }] }), true)).toEqual({ words: "1 to fill", gap: true });
  });
  it("says two in one seat want sorting", () => {
    const s = sheet();
    s.pumps[0].extra = [{ id: "joe", name: "Joe Barr", label: "Driver" }];
    expect(sheetState(s, false)).toEqual({ words: "1 to sort", gap: true });
  });
  it("doesn't call an empty board nine short", () => {
    expect(emptyBoard(sheet(none))).toBe(true);
    expect(emptyBoard(sheet())).toBe(false);
    expect(sheetState(sheet(none), true)).toEqual({ words: "Not set", gap: true });
  });
  it("finds who's down for a seat but isn't in", () => {
    const s = sheet();
    s.pumps[0].seats[1].who = { id: "tom", name: "Tom Weir", out: true };
    s.pumps[1].extra = [{ id: "joe", name: "Joe Barr", label: "OIC", out: true }];
    expect(outOnBoard(s)).toEqual([
      { id: "tom", name: "Tom Weir", label: "Driver", pump: "b10p1", out: true },
      { id: "joe", name: "Joe Barr", label: "OIC", pump: "b10p2", out: true },
    ]);
  });
  it("lists everyone who's off once, those still down for something first", () => {
    const s = sheet({
      detached: [{ id: "ben", name: "Ben Muir", to: "C02" }, { id: "kit", name: "Kit Moss", out: true }],
      off: [{ id: "lee", name: "Lee Hope" }],
      why: [{ id: "tom", why: "TOIL" }, { id: "kit", why: "Sick" }, { id: "lee", why: "Leave" }, { id: "joe", why: "Sick" }],
      total: 7, available: 3,
    });
    s.pumps[0].seats[1].who = { id: "tom", name: "Tom Weir", out: true };
    s.pumps[1].extra = [{ id: "joe", name: "Joe Barr", from: "Red Watch", label: "OIC", out: true }];
    // Somebody detached who's in isn't off.
    expect(offList(s).map((p) => p.name)).toEqual(["Tom Weir", "Joe Barr", "Kit Moss", "Lee Hope"]);
    // Only the watch's own are counted, as the total is only them.
    expect(awayCounts(s)).toEqual({ sick: 1, off: 2, detached: 1 });
    expect(awayCounts(sheet({ total: 3 }))).toEqual({ sick: 0, off: 0, detached: 0 });
  });
  it("says why, and who's in for them", () => {
    expect(whyWords({ id: "a", why: "TOIL", cover: "Tom Weir" })).toBe("TOIL, covered by Tom Weir");
    expect(whyWords({ id: "a", why: "Sick" })).toBe("Off sick");
    expect(whyWords({ id: "a", why: "Not in" })).toBe("Not in"); // marked at roll call, for that shift
    expect(whyWords({ id: "a" })).toBe("Off"); // leave on another watch: not ours to say
    expect(whyWords()).toBe("Off");
  });
});

// ── The lists ───────────────────────────────────────────────────────────────
let id = 0;
const card = (o: Partial<task.ShiftTask>): task.ShiftTask => ({
  id: ++id, title: "Something", category: "Other", status: "NotStarted", priority: "Med", kind: "watch",
  created_at: "2026-12-31T06:00:00Z", updated_at: "2026-12-31T06:00:00Z", ...o,
});
const event = (o: Partial<schedule.ScheduleEvent>): schedule.ScheduleEvent => ({
  id: `cal-${++id}`, type: "other", when: "2026-12-31T10:30:00Z", what: "A visit", crew: [], link: "/calendar", ...o,
});

describe("what goes in which list", () => {
  it("puts timed things first, by the clock, and opens the calendar on their day", () => {
    const l = dayLists(blueDay, [], [
      event({ what: "Care home visit", when: "2026-12-31T14:00:00Z" }),
      event({ what: "Hydrants", when: "2026-12-31T10:30:00Z" }),
      event({ what: "Station open day", when: "2026-12-31T00:00:00Z", all_day: true }),
      event({ what: "Tonight's", when: "2026-12-31T19:00:00Z" }),
    ]);
    expect(l.timed.map((t) => `${t.time ?? "-"} ${t.what}`)).toEqual(["- Station open day", "10:30 Hydrants", "14:00 Care home visit"]);
    expect(l.timed[0].to).toBe("/calendar?date=2026-12-31");
  });

  it("joins a calendar entry to its card, so it's listed once and can be ticked", () => {
    const visit = event({ id: "cal-77", what: "Care home visit" });
    const open = card({ title: "Care home visit", kind: "calendar", calendar_event_id: 77 });
    let l = dayLists(blueDay, [open, card({ title: "Charge radios" })], [visit]);
    expect(l.timed[0].card?.id).toBe(open.id);
    expect(l.jobs.map((t) => t.title)).toEqual(["Charge radios"]);
    // Done: it's one of the finished jobs, not still to come at 10:30.
    l = dayLists(blueDay, [{ ...open, status: "Done" }], [visit]);
    expect(l.timed).toEqual([]);
    expect(l.done.map((t) => t.id)).toEqual([open.id]);
  });

  it("leaves out bookings and other watches' entries: who's off is on the sheet", () => {
    const l = dayLists(blueDay, [], [
      event({ what: "TOIL: somebody", booking: true, all_day: true, when: "2026-12-31T00:00:00Z" }),
      event({ what: "Red's meeting", watch: "Red" }),
      event({ what: "Blue's meeting", watch: "blue" }),
    ]);
    expect(l.timed.map((t) => t.what)).toEqual(["Blue's meeting"]);
  });

  it("keeps what only you can see off the list that's read out", () => {
    const l = dayLists(blueDay, [card({ title: "Phone the dentist", only_me: true }), card({ title: "Charge radios" })], [event({ what: "Dentist", personal: true })]);
    expect(l.timed).toEqual([]);
    expect(l.jobs.map((t) => t.title)).toEqual(["Charge radios"]);
    expect(l.mine.events.map((t) => t.what)).toEqual(["Dentist"]);
    expect(l.mine.tasks.map((t) => t.title)).toEqual(["Phone the dentist"]);
  });

  it("puts 1:1s with the office's work, by name only", () => {
    const l = dayLists(blueDay, [], [event({
      id: "oto-dan", type: "one_to_one", when: "2026-12-31T00:00:00Z", all_day: true, watch: "blue",
      what: "1:1 with Dan Kerr (absence triggers reached)", crew: [{ id: "dan", name: "Dan Kerr", initials: "DK" }], link: "/people/dan",
    })]);
    expect(l.timed).toEqual([]);
    expect(l.oneToOnes).toEqual([{ key: "oto-dan", name: "Dan Kerr", to: "/people/dan" }]);
    expect(JSON.stringify(l)).not.toContain("trigger");
  });

  it("splits the checks into the crew's and the office's", () => {
    const l = dayLists(blueDay, [
      card({ kind: "check", title: "Start of shift – Crew" }),
      card({ kind: "check", title: "Start of shift – Office staff", for_office: true }),
      card({ kind: "check", title: "Yesterday's", status: "Missed" }),
    ], []);
    expect(l.crew.map((t) => t.title)).toEqual(["Start of shift – Crew"]);
    expect(l.office.map((t) => t.title)).toEqual(["Start of shift – Office staff"]);
  });
});

describe("the check lists' lines", () => {
  const routine = (slot: string, rule = "weekly") => card({ kind: "check", check_freq: "routine", routine_slot: slot, routine_rule: rule });
  const reference = (no: number, cadence: string) => card({ kind: "check", check_freq: cadence, reference_no: no, reference_cadence: cadence });

  it("says how often each comes", () => {
    expect(howOften(routine("every"))).toBe("Daily");
    expect(howOften(routine("TH-day"))).toBe("Weekly");
    expect(howOften(routine("MO-day", "first"))).toBe("Monthly");
    expect(howOften(routine("FR-day", "last"))).toBe("Monthly");
    expect(howOften(routine("TU-day", "quarter-last"))).toBe("Quarterly");
    expect(howOften(routine("quarter"))).toBe("Quarterly");
    expect(howOften(reference(4, "monthly"))).toBe("Monthly");
    expect(howOften(reference(4, "annual"))).toBe("Yearly");
    expect(howOften(reference(0, "quarterly"))).toBe("Quarterly");
    expect(howOften(card({ kind: "check", check_freq: "shift" }))).toBe("Daily");
    expect(howOften(card({ kind: "check", check_freq: "repeat" }))).toBe("Repeats");
  });

  it("drops what the page already says from a name", () => {
    const names: Record<string, string> = {
      "Start of shift – Crew": "Start of shift",
      "Start of shift – Office staff": "Office staff",
      "Thursday weekly checks": "Thursday",
      "Monday monthly checks": "Monday",
      "Tuesday quarterly checks": "Tuesday",
      "Friday – last of the month": "Friday",
      "Reference 4 · Monthly": "Reference 4",
      "Quarterly report to the SC": "Report to the SC",
      "Tuesday night bins": "Tuesday night bins",
      "J4 check – B10P1": "J4 check – B10P1",
      "Daily vehicle checks": "Vehicle checks",
      // Nothing would be left of these.
      "Weekly checks": "Weekly checks",
      "Monthly": "Monthly",
    };
    for (const [title, name] of Object.entries(names)) expect(checkName(title), title).toBe(name);
  });

  it("dates a reference by its tour's last night, and says what was carried over", () => {
    const now = at("2026-12-31T10:00:00Z");
    const start = "2026-12-31T08:00:00Z";
    const ref = { kind: "check", check_freq: "monthly", reference_no: 4, reference_cadence: "monthly", available_at: "2026-12-30T08:00:00Z" } as const;
    expect(checkDue(card({ ...ref, due_at: "2027-01-03T10:00:00Z" }), start, now)).toBe("By Sat 2 Jan");
    expect(checkDue(card({ ...ref, due_at: "2026-12-27T08:00:00Z", available_at: "2026-12-23T08:00:00Z" }), start, now)).toBe("Carried from Wed 23 Dec");
    expect(checkDue(card({ ...ref, due_at: "2027-01-03T10:00:00Z", status: "Done" }), start, now)).toBeUndefined();
    const wed = { ...routine("WE-day"), available_at: "2026-12-30T08:00:00Z", due_at: "2027-01-03T10:00:00Z" };
    expect(checkDue(wed, start, now)).toBe("Carried from Wed 30 Dec");
    expect(checkDue({ ...wed, routine_slot: "TH-day", available_at: "2026-12-31T08:00:00Z" }, start, now)).toBeUndefined();
    // Put up two hours before its own shift isn't carried over from anywhere.
    expect(checkDue({ ...wed, routine_slot: "TH-day", available_at: undefined, created_at: "2026-12-31T06:00:00Z" }, start, now)).toBeUndefined();
    expect(checkDue({ ...routine("every"), available_at: "2026-12-30T08:00:00Z" }, start, now)).toBeUndefined();
    expect(checkDue(card({ kind: "check", check_freq: "weekly", due_at: "2027-01-08T00:00:00Z" }), start, now)).toBe("By Thu 7 Jan");
  });

  it("puts the daily ones first, and tells two of the same name apart", () => {
    const now = at("2026-12-31T10:00:00Z");
    const rows = checkRows([
      { ...reference(4, "monthly"), title: "Reference 4 · Monthly", due_at: "2027-01-03T10:00:00Z", checklist: [{ label: "a", done: true }, { label: "b", done: false }] },
      { ...routine("TH-day"), title: "Thursday weekly checks" },
      { ...routine("TH-day"), title: "Thursday weekly" },
      { ...routine("every"), title: "Start of shift – Crew", checklist: [{ label: "a", done: false }, { label: "b", done: false }] },
    ], blueDay.start, now);
    expect(rows.map((r) => `${r.often}: ${r.name}, ${r.left} left`)).toEqual([
      "Daily: Start of shift, 2 left", "Weekly: Thursday weekly checks, 1 left", "Weekly: Thursday weekly, 1 left", "Monthly: Reference 4, 1 left",
    ]);
    expect(leftOn({ status: "Done", checklist: [{ label: "a", done: false }] })).toBe(0);
  });
});

describe("the handover for a shift", () => {
  const notes = [
    { id: 1, shift_date: "2026-12-31", shift_type: "Day" as const },
    { id: 2, shift_date: "2026-12-30", shift_type: "Night" as const },
    { id: 3, shift_date: "2026-12-30", shift_type: "Day" as const },
    { id: 4, shift_date: "2026-12-26", shift_type: "Night" as const },
  ];
  it("is the one from the shift before", () => {
    expect(notesForShift({ date: "2026-12-31", type: "day" }, notes, []).map((n) => n.id)).toEqual([2]);
    expect(notesForShift({ date: "2026-12-31", type: "night" }, notes, []).map((n) => n.id)).toEqual([1]);
  });
  it("and any the watch hasn't read", () => {
    expect(notesForShift({ date: "2026-12-31", type: "day" }, notes, [4, 2]).map((n) => n.id)).toEqual([2, 4]);
  });
});
