import { describe, it, expect, vi } from "vitest";

vi.mock("../db", () => ({ default: {} }));
vi.mock("encore.dev/log", () => ({ default: { info: () => {}, error: () => {} } }));

const { CHECKS_LEAD_MS, planStationChecks, slotsToMake } = await import("./stationChecks");
const { shiftSlot, watchForSlot, tourEnd } = await import("./shiftRota");

const base = {
  task_description: null, category: "Other", priority: "Med", checklist: [], per_shift: false, shift_only: null,
  routine_slot: null, routine_rule: null, cover: null, card_links: null, reference_no: null, reference_cadence: null,
  created_by: "u-john", created_at: null,
};

describe("when a shift's checks are made", () => {
  it("two hours ahead, so they're up at least an hour before (the job runs hourly)", () => {
    expect(CHECKS_LEAD_MS).toBe(2 * 60 * 60 * 1000);
    // 15 Dec is GMT, so UK time = UTC.
    expect(slotsToMake(new Date("2026-12-15T05:30:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-12-14 night"]);
    expect(slotsToMake(new Date("2026-12-15T06:00:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-12-14 night", "2026-12-15 day"]);
    expect(slotsToMake(new Date("2026-12-15T06:05:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-12-14 night", "2026-12-15 day"]);
    expect(slotsToMake(new Date("2026-12-15T12:00:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-12-15 day"]);
    expect(slotsToMake(new Date("2026-12-15T16:05:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-12-15 day", "2026-12-15 night"]);
  });

  it("in summer time too (UK = UTC+1)", () => {
    // 06:05 UK on 15 Jun = 05:05 UTC.
    expect(slotsToMake(new Date("2026-06-15T05:05:00Z")).map((s) => `${s.date} ${s.type}`)).toEqual(["2026-06-14 night", "2026-06-15 day"]);
  });

  it("from 08:00 on a Sunday, when the day shift starts at 10:00", () => {
    const made = (time: string) => slotsToMake(new Date(time)).map((s) => `${s.date} ${s.type}`);
    expect(made("2026-12-27T07:05:00Z")).toEqual(["2026-12-26 night"]);
    expect(made("2026-12-27T08:05:00Z")).toEqual(["2026-12-26 night", "2026-12-27 day"]);
    expect(made("2026-12-27T10:05:00Z")).toEqual(["2026-12-27 day"]);
  });
});

describe("what the templates make for a shift", () => {
  const day = shiftSlot("2026-12-16", "day");
  const night = shiftSlot("2026-12-16", "night");
  const templates = [
    { ...base, id: 1, title_template: "Appliance check {shift}", rrule: "FREQ=DAILY", per_shift: true },
    { ...base, id: 2, title_template: "Night routine {date}", rrule: "FREQ=DAILY", per_shift: true, shift_only: "night" as const },
    { ...base, id: 3, title_template: "Daily check", rrule: "FREQ=DAILY" },
    { ...base, id: 4, title_template: "Reference 1", rrule: "FREQ=MONTHLY", reference_no: 1, reference_cadence: "monthly" },
    { ...base, id: 5, title_template: "Hydrant routine", rrule: "FREQ=DAILY", routine_slot: "WE-day", routine_rule: "weekly" },
    { ...base, id: 6, title_template: "Quarterly stock count", rrule: "FREQ=DAILY", routine_slot: "quarter-blue", routine_rule: "quarter-last" },
  ];

  it("an every-shift check is due when its shift ends; a daily one the next morning", () => {
    const plans = planStationChecks(templates as any, day);
    expect(plans.map((p) => p.template.id)).toEqual([1, 3, 5]); // no night-only routine, nor one that waits for a watch's last tour
    const [shiftCheck, daily] = plans;
    expect(shiftCheck).toMatchObject({ title: "Appliance check Day", shiftKey: "day", owner: null });
    expect(shiftCheck.due).toEqual(day.end);
    expect(daily).toMatchObject({ title: "Daily check", shiftKey: "", owner: null });
    expect(daily.due).toEqual(new Date("2026-12-17T08:00:00Z"));
  });

  it("a routine card belongs to the watch on duty, due when their tour ends", () => {
    const routine = planStationChecks(templates as any, day).find((p) => p.template.id === 5)!;
    const w = watchForSlot(day)!;
    expect(routine.owner).toBe(w.watch);
    expect(routine.due).toEqual(tourEnd(day.date, w.label));
  });

  it("Saturday night's checks, and the day's, last until 10:00 on the Sunday", () => {
    const sundayTen = new Date("2026-12-27T10:00:00Z");
    const every = planStationChecks(templates as any, shiftSlot("2026-12-26", "night")).find((p) => p.template.id === 1)!;
    expect(every.due).toEqual(sundayTen);
    const daily = planStationChecks(templates as any, shiftSlot("2026-12-26", "day")).find((p) => p.template.id === 3)!;
    expect(daily.due).toEqual(sundayTen);
    // Sunday's own daily check is due at 08:00 on the Monday, as on any other day.
    const next = planStationChecks(templates as any, shiftSlot("2026-12-27", "day")).find((p) => p.template.id === 3)!;
    expect(next.due).toEqual(new Date("2026-12-28T08:00:00Z"));
  });

  it("the night gets its own routine", () => {
    const plans = planStationChecks(templates as any, night);
    expect(plans.map((p) => p.template.id)).toEqual([1, 2, 3, 5]);
    expect(plans[1]).toMatchObject({ title: "Night routine Wed 16 Dec", shiftKey: "night" });
  });
});
