import { describe, expect, it } from "vitest";
import type { calendar, task } from "~backend/client";
import { calendarName, carriedOver, comingCard, entryWhen, jobPlace, keepFinished, patchPlanItems, planParts, shiftEvents } from "./shiftPlan";
import { stripShift } from "./shiftStrip";
import { tourCard } from "~backend/lib/quarterly";

const tuesdayDay = stripShift("2026-12-22", "day"); // Blue, 1st Day
const wednesdayDay = stripShift("2026-12-23", "day"); // Blue, 2nd Day
const christmasEve = stripShift("2026-12-24", "night"); // Blue, 1st Night
const NOW = new Date("2026-12-22T12:00:00Z");

describe("what's left over from an earlier shift", () => {
  it("is a job whose due date is over", () => {
    expect(carriedOver("2026-12-01T00:00:00Z", tuesdayDay.start, NOW)).toBe(true);
    expect(carriedOver("2026-12-14T08:00:00Z", tuesdayDay.start, NOW)).toBe(true);
    expect(carriedOver(null, tuesdayDay.start, NOW)).toBe(false);
    expect(carriedOver("2026-12-01T00:00:00Z", undefined, NOW)).toBe(false);
  });

  it("gives a date with no time the whole of its day", () => {
    // Dated today: due today, not carried from today.
    expect(carriedOver("2026-12-22T00:00:00Z", tuesdayDay.start, NOW)).toBe(false);
    expect(carriedOver("2026-12-22T00:00:00Z", wednesdayDay.start, new Date("2026-12-23T09:00:00Z"))).toBe(true);
    // In summer a date box gives 01:00 UK, a calendar day 00:00 UK: both are the day.
    const june = stripShift("2026-06-15", "day");
    const thatDay = new Date("2026-06-15T10:00:00Z");
    expect(carriedOver("2026-06-15T00:00:00Z", june.start, thatDay)).toBe(false);
    expect(carriedOver("2026-06-14T23:00:00Z", june.start, thatDay)).toBe(false);
    expect(carriedOver("2026-06-14T00:00:00Z", june.start, thatDay)).toBe(true);
  });

  it("isn't said of a job made for the shift itself", () => {
    expect(carriedOver(tuesdayDay.start, tuesdayDay.start, NOW)).toBe(false);
  });

  it("isn't said ahead of time: due between now and a later shift is just due", () => {
    expect(carriedOver("2026-12-23T10:30:00Z", christmasEve.start, NOW)).toBe(false);
    expect(carriedOver("2026-12-14T08:00:00Z", christmasEve.start, NOW)).toBe(true);
  });
});

describe("where a job goes on a shift", () => {
  it("is on it, before it, or has no date", () => {
    expect(jobPlace("2026-12-23T10:30:00Z", wednesdayDay)).toBe("on");
    expect(jobPlace(wednesdayDay.start, wednesdayDay)).toBe("on");
    expect(jobPlace("2026-12-23T00:00:00Z", wednesdayDay)).toBe("on");
    expect(jobPlace("2026-12-22T18:00:00Z", wednesdayDay)).toBe("before");
    expect(jobPlace(undefined, wednesdayDay)).toBe("undated");
  });

  it("puts a day's own date on that night's shift too", () => {
    expect(jobPlace("2026-12-24T00:00:00Z", christmasEve)).toBe("on");
    expect(jobPlace("2026-12-24T10:30:00Z", christmasEve)).toBe("before");
  });
});

const item = (over: Partial<task.PlanItem> & { id?: number }): task.PlanItem => {
  const { id, ...rest } = over;
  return {
    kind: "watch", title: "Job", status: "NotStarted",
    ...(id ? { task_id: id, task: { id, title: over.title ?? "Job", kind: "watch", status: "NotStarted" } as unknown as task.ShiftTask } : {}),
    ...rest,
  };
};

describe("a shift's cards, sorted", () => {
  it("puts its own jobs and checks first and what carries on into it last", () => {
    const parts = planParts([
      item({ id: 1, title: "Quarterly report", due_at: "2026-12-01T00:00:00Z" }),
      item({ id: 2, title: "Appraisals", due_at: "2026-12-23T08:00:00Z" }),
      item({ id: 3, title: "Some day" }),
      item({ kind: "check", title: "Start of shift", status: "Coming", check_freq: "shift" }),
      item({ kind: "routine", title: "Wednesday weekly checks", status: "Coming", check_freq: "routine" }),
      item({ id: 4, kind: "routine", title: "Tuesday weekly checks", carried: true, due_at: "2026-12-26T08:00:00Z" }),
      item({ id: 5, title: "Ring the workshop", due_at: "2026-12-22T08:00:00Z" }),
      item({ id: 6, title: "TTR", due_at: "2026-12-23T10:30:00Z" }),
    ], wednesdayDay);
    expect(parts.jobs.map((i) => i.title)).toEqual(["Appraisals", "TTR"]);
    expect(parts.undated.map((i) => i.title)).toEqual(["Some day"]);
    expect(parts.checks.map((i) => i.title)).toEqual(["Wednesday weekly checks", "Start of shift"]);
    expect(parts.before.map((i) => i.title)).toEqual(["Quarterly report", "Ring the workshop", "Tuesday weekly checks"]);
  });

  it("doesn't list a job again when it's shown with its calendar entry", () => {
    const parts = planParts([item({ id: 6, title: "TTR", due_at: "2026-12-23T10:30:00Z" })], wednesdayDay, new Set([6]));
    expect(parts.jobs).toEqual([]);
  });
});

describe("ticking a card off while the shift is open", () => {
  const list = [
    item({ id: 1, title: "Quarterly report", due_at: "2026-12-01T00:00:00Z" }),
    item({ id: 2, title: "Appraisals", due_at: "2026-12-23T08:00:00Z" }),
    item({ kind: "check", title: "Start of shift", status: "Coming" }),
  ];

  it("shows at once, on that card only", () => {
    const ticked = patchPlanItems(list, 1, { status: "Done" });
    expect(ticked.map((i) => i.status)).toEqual(["Done", "NotStarted", "Coming"]);
    expect(ticked[0].task!.status).toBe("Done");
    expect(list[0].status).toBe("NotStarted");
  });

  it("keeps it on the shift as done when the server stops sending it", () => {
    const ticked = patchPlanItems(list, 1, { status: "Done" });
    const kept = keepFinished(ticked, [list[1], list[2]]);
    expect(kept.map((i) => [i.title, i.status])).toEqual([["Appraisals", "NotStarted"], ["Start of shift", "Coming"], ["Quarterly report", "Done"]]);
    // Still where it was: left from before.
    expect(planParts(kept, wednesdayDay).before.map((i) => i.title)).toEqual(["Quarterly report"]);
  });

  it("goes by what the server says for everything else", () => {
    // Unticked again: the server has it back.
    expect(keepFinished(patchPlanItems(list, 1, { status: "Done" }), list)).toEqual(list);
    // Not done, and gone: somebody moved or deleted it.
    expect(keepFinished(list, [list[1]])).toEqual([list[1]]);
    expect(keepFinished(undefined, list)).toEqual(list);
  });
});

describe("a check still to come, as its card", () => {
  it("has every line unticked, its links and its header", () => {
    const card = comingCard({
      kind: "routine", title: "Wednesday weekly checks", status: "Coming", check_freq: "routine", due_at: "2026-12-26T08:00:00Z", watch: "Blue",
      preview: {
        comes_up_at: "2026-12-23T06:00:00Z", description: null, links: ["Sheet\nhttps://example.com/x"], priority: "Med",
        checklist: [{ label: "Weigh the BA cylinders" }, { label: "Log it", url: "https://example.com" }],
        routine_slot: "WE-day", routine_rule: null, cover: null, link_url: null, reference_no: null,
      },
    });
    expect(card).toMatchObject({
      id: 0, kind: "check", status: "NotStarted", routine_slot: "WE-day", routine_rule: "weekly", watch_unit: "Blue",
      checklist: [{ label: "Weigh the BA cylinders", done: false }, { label: "Log it", url: "https://example.com", done: false }],
      attachments: ["Sheet\nhttps://example.com/x"],
    });
    expect(card.reference_no).toBeUndefined();
  });

  it("knows a quarterly card that goes by the watch's tours", () => {
    const card = comingCard({
      kind: "routine", title: "Quarterly checks", status: "Coming", check_freq: "quarterly", due_at: "2027-01-03T10:00:00Z", watch: "Blue",
      preview: {
        comes_up_at: "2026-12-30T06:00:00Z", description: null, links: [], priority: "Med", checklist: [{ label: "Hose tests" }],
        routine_slot: "quarter-blue", routine_rule: "quarter-last", cover: "teal", link_url: null, reference_no: null, reference_period: "2026-10-01",
      },
    });
    expect(card).toMatchObject({ kind: "check", routine_slot: "quarter-blue", routine_rule: "quarter-last", reference_period: "2026-10-01", cover_colour: "teal" });
    expect(tourCard(card)).toEqual({ ref: 0, cadence: "quarterly", only: "Blue" });
  });
});

const event = (over: Partial<calendar.CalendarEvent>): calendar.CalendarEvent => ({
  id: 1, title: "TTR", event_type: "watch", calendar_visibility: "watch", start_time: "2026-12-23T10:30:00Z", end_time: "2026-12-23T12:00:00Z",
  all_day: false, is_watch_event: true, created_by: "john", created_at: "", updated_at: "", ...over,
} as calendar.CalendarEvent);

describe("the calendar on a shift", () => {
  const john = { me: "john", ownWatch: true, watchCalendar: true };

  it("has the station's, the watch's and your own, all-day ones first", () => {
    const list = shiftEvents([
      event({ id: 1 }),
      event({ id: 2, calendar_visibility: "station", all_day: true, start_time: "2026-12-23T00:00:00Z", end_time: "2026-12-23T23:59:00Z" }),
      event({ id: 3, calendar_visibility: "personal", user_id: "john", start_time: "2026-12-23T09:00:00Z", end_time: "2026-12-23T10:00:00Z" }),
      event({ id: 3, calendar_visibility: "personal", user_id: "john", start_time: "2026-12-23T09:00:00Z", end_time: "2026-12-23T10:00:00Z" }),
      event({ id: 4, start_time: "2026-12-24T10:30:00Z", end_time: "2026-12-24T12:00:00Z" }),
    ], wednesdayDay, john);
    expect(list.map((e) => e.id)).toEqual([2, 3, 1]);
  });

  it("leaves out cancelled ones, and what you booked on somebody else's calendar", () => {
    const list = shiftEvents([
      event({ id: 1, cancelled_at: "2026-12-20T10:00:00Z" }),
      event({ id: 2, calendar_visibility: "personal", user_id: "ewan", created_by: "john" }),
      event({ id: 3, calendar_visibility: "personal", event_type: "reminder", created_by: "john" }),
    ], wednesdayDay, john);
    expect(list.map((e) => e.id)).toEqual([3]);
  });

  it("shows a booking of your own once, and everyone else's from the watch's calendar", () => {
    const booking = (over: Partial<calendar.CalendarEvent>) => event({ all_day: true, start_time: "2026-12-23T12:00:00Z", end_time: "2026-12-23T12:00:00Z", ...over });
    const events = [
      booking({ id: 1, title: "John – Flexi Day", user_id: "john", shift_adjustment_id: 7 }),
      booking({ id: 2, title: "Flexi Day", calendar_visibility: "personal", user_id: "john", shift_adjustment_id: 7 }),
      booking({ id: 3, title: "Evan Shaw – TOIL", user_id: "evan", shift_adjustment_id: 8 }),
      booking({ id: 4, title: "TOIL – Off 10hrs", calendar_visibility: "personal", user_id: "evan", created_by: "john", shift_adjustment_id: 8 }),
    ];
    expect(shiftEvents(events, wednesdayDay, john).map((e) => e.title)).toEqual(["Flexi Day", "Evan Shaw – TOIL"]);
  });

  it("on another watch's shift, has their calendar only for a WC/CC and never your own entries", () => {
    const events = [event({ id: 1 }), event({ id: 2, calendar_visibility: "personal", user_id: "john" }), event({ id: 3, calendar_visibility: "station" })];
    expect(shiftEvents(events, wednesdayDay, { me: "john", ownWatch: false, watchCalendar: true }).map((e) => e.id)).toEqual([1, 3]);
    expect(shiftEvents(events, wednesdayDay, { me: "john", ownWatch: false, watchCalendar: false }).map((e) => e.id)).toEqual([3]);
  });
});

describe("when an entry is", () => {
  it("gives its times, with the day only when it isn't the shift's", () => {
    expect(entryWhen(event({}), wednesdayDay)).toBe("10:30–12:00");
    expect(entryWhen(event({ start_time: "2026-12-25T07:30:00Z", end_time: "2026-12-25T08:00:00Z" }), christmasEve)).toBe("Fri 25 Dec, 07:30–08:00");
    expect(entryWhen(event({ start_time: "2026-12-24T18:00:00Z", end_time: "2026-12-25T08:00:00Z" }), christmasEve)).toBe("18:00–08:00");
    expect(entryWhen(event({ start_time: "2026-12-23T10:30:00Z", end_time: "2026-12-23T10:30:00Z" }), wednesdayDay)).toBe("10:30");
  });

  it("says all day, or the days it runs over", () => {
    expect(entryWhen(event({ all_day: true, start_time: "2026-12-23T12:00:00Z", end_time: "2026-12-23T12:00:00Z" }), wednesdayDay)).toBe("All day");
    expect(entryWhen(event({ all_day: true, start_time: "2026-12-23T00:00:00Z", end_time: "2026-12-24T00:00:00Z" }), wednesdayDay)).toBe("All day");
    expect(entryWhen(event({ all_day: true, start_time: "2026-12-22T00:00:00Z", end_time: "2026-12-24T23:59:00Z" }), wednesdayDay)).toBe("Tue 22 Dec – Thu 24 Dec");
  });
});

describe("whose calendar", () => {
  it("is named as on the calendar page", () => {
    expect(calendarName({ calendar_visibility: "watch", event_type: "watch" }, "Blue")).toBe("Blue Watch");
    expect(calendarName({ calendar_visibility: "station", event_type: "meeting" }, "Blue")).toBe("Springburn Station, everyone");
    expect(calendarName({ calendar_visibility: "personal", event_type: "personal" }, "Blue")).toBe("Personal, only you see it");
    expect(calendarName({ calendar_visibility: "personal", event_type: "reminder" }, "Blue")).toBe("Private reminder, only you see it");
  });
});
