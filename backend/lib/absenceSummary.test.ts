import { describe, it, expect } from "vitest";
import { monthsBefore, personAbsenceRecord, watchAbsenceLine, type AbsenceOptions, type AbsenceRecordRow } from "./absenceSummary";
import { countDays, rollingSickness, triggerStageFor, type TriggerThresholds } from "./sicknessMath";
import { watchShiftOn } from "./shiftRota";

const TODAY = "2026-12-14";
const label = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const thresholds: TriggerThresholds = {
  trigger_stage1_episodes: 2, trigger_stage1_days: 5,
  trigger_stage2_episodes: 3, trigger_stage2_days: 10,
  trigger_stage3_episodes: 4, trigger_stage3_days: 15,
};
const noRota: AbsenceOptions = { today: TODAY, isDutyDay: undefined, thresholds, label };

// Blue Watch: 21–24 Oct 2026 on (day, day, night, night), 25–28 Oct rest.
const blueDuty = (iso: string) => {
  const s = watchShiftOn("Blue", iso);
  return s === "1st Day" || s === "2nd Day" || s === "1st Night" || s === "2nd Night";
};

const row = (r: Partial<AbsenceRecordRow> & Pick<AbsenceRecordRow, "start_date" | "end_date">): AbsenceRecordRow => ({
  type: "sickness", status: "approved", returned_to_work_at: `${r.end_date}T08:00:00Z`, reason: null, sick_line: false,
  btw_shift_label: null, btw_done_at: null, ...r,
});

const record: AbsenceRecordRow[] = [
  row({ start_date: "2026-06-01", end_date: "2026-06-10", sick_line: true, reason: "Back injury" }),
  row({ start_date: "2026-10-21", end_date: "2026-10-22", btw_shift_label: "1st Day Thu 29 Oct", btw_done_at: new Date("2026-10-29T09:00:00Z") }),
  row({ start_date: "2026-11-01", end_date: "2026-11-02", status: "pending" }),
  row({ start_date: "2026-12-08", end_date: "2026-12-10", returned_to_work_at: null }),
  row({ type: "AL", start_date: "2026-11-20", end_date: "2026-11-23", returned_to_work_at: null }),
];

describe("one person's absence record", () => {
  const out = personAbsenceRecord(record, monthsBefore(TODAY, 3), noRota);

  it("says they're still off when a sickness hasn't been booked back fit", () => {
    expect(out.off_sick_now).toBe("Yes, since 2026-12-08 (not booked back fit)");
    const open = out.absences.find((a) => a.from === "2026-12-08")!;
    expect(open.to).toBe("still off (booked to 2026-12-10)");
    expect(open.calendar_days).toBe(7); // 8–14 Dec, up to today
    expect(open.back_to_work_interview).toBeUndefined();
  });

  it("totals approved sickness over 6 and 12 months, the open one up to today", () => {
    expect(out.sickness_last_6_months).toEqual({ absences: 2, calendar_days: 2 + 7 });
    expect(out.sickness_last_12_months).toEqual({ absences: 3, calendar_days: 10 + 2 + 7 });
  });

  it("flags the hub's triggers from its own settings, without naming a stage", () => {
    expect(out.hub_triggers).toMatch(/^Hit\. The hub flags triggers at 2 sickness absences or 5 days lost in 6 months/);
    expect(out.hub_triggers).not.toMatch(/stage/i);
  });

  it("lists the asked-for months newest first, with pending ones marked and not counted", () => {
    expect(out.absences.map((a) => `${a.type} ${a.from}`)).toEqual([
      "Sickness 2026-12-08", "Annual leave 2026-11-20", "Sickness 2026-11-01", "Sickness 2026-10-21",
    ]);
    expect(out.absences[2].status).toMatch(/pending approval: not counted/);
    expect(out.absences[0].status).toBeUndefined();
  });

  it("shows the sick line and back to work interview for sickness only", () => {
    const oct = out.absences.find((a) => a.from === "2026-10-21")!;
    expect(oct.sick_line_uploaded).toBe("no");
    expect(oct.back_to_work_interview).toBe("done 2026-10-29");
    const leave = out.absences.find((a) => a.type === "Annual leave")!;
    expect(leave.sick_line_uploaded).toBeUndefined();
    expect(leave.back_to_work_interview).toBeUndefined();
    const june = personAbsenceRecord(record, monthsBefore(TODAY, 12), noRota).absences.find((a) => a.from === "2026-06-01")!;
    expect(june).toMatchObject({ sick_line_uploaded: "yes", reason: "Back injury", back_to_work_interview: "none in the hub" });
  });

  it("a rejected sickness isn't still off", () => {
    const r = personAbsenceRecord([row({ start_date: "2026-12-01", end_date: "2026-12-02", returned_to_work_at: null, status: "rejected" })], "2026-01-01", noRota);
    expect(r.off_sick_now).toBe("No");
    expect(r.sickness_last_6_months.absences).toBe(0);
  });

  it("counts rostered shifts missed when their watch has a rota", () => {
    const rows = [row({ start_date: "2026-10-21", end_date: "2026-10-30" })];
    const r = personAbsenceRecord(rows, "2026-01-01", { ...noRota, isDutyDay: blueDuty });
    expect(r.absences[0].duty_days).toBe(countDays("2026-10-21", "2026-10-30", blueDuty));
    expect(r.sickness_last_6_months.duty_days).toBe(r.absences[0].duty_days);
    expect(r.sickness_last_6_months.calendar_days).toBe(10);
  });

  it("a sickness on rest days only isn't an absence, and doesn't hit the triggers", () => {
    const rows = [row({ start_date: "2026-10-25", end_date: "2026-10-28" })];
    const r = personAbsenceRecord(rows, "2026-01-01", { ...noRota, isDutyDay: blueDuty });
    expect(r.sickness_last_6_months).toEqual({ absences: 0, duty_days: 0, calendar_days: 4 });
    expect(r.hub_triggers).toMatch(/^Not hit/);
  });

  it("says so when the hub has no trigger settings", () => {
    expect(personAbsenceRecord(record, TODAY, { ...noRota, thresholds: null }).hub_triggers).toMatch(/no trigger settings/);
  });
});

describe("the watch summary", () => {
  it("leaves out people with no sickness in 12 months", () => {
    expect(watchAbsenceLine([], noRota)).toBeNull();
    expect(watchAbsenceLine([row({ type: "AL", start_date: "2026-11-20", end_date: "2026-11-23" })], noRota)).toBeNull();
    expect(watchAbsenceLine([row({ start_date: "2025-10-01", end_date: "2025-10-03" })], noRota)).toBeNull();
  });

  it("shows who's off now, their totals, triggers and an interview still to do", () => {
    expect(watchAbsenceLine(record, noRota)).toEqual({
      off_sick_now: "since 2026-12-08",
      last_6_months: { absences: 2, calendar_days: 9 },
      last_12_months: { absences: 3, calendar_days: 19 },
      hub_triggers_hit: true,
      back_to_work_interview_due: undefined,
    });
    const due = watchAbsenceLine([row({ start_date: "2026-12-01", end_date: "2026-12-01", btw_shift_label: "1st Day Wed 16 Dec" })], noRota)!;
    expect(due.back_to_work_interview_due).toBe("1st Day Wed 16 Dec");
    expect(due.hub_triggers_hit).toBeUndefined();
  });
});

describe("sickness windows and triggers", () => {
  it("rollingSickness looks back 12 months when asked", () => {
    const rows = [{ start_date: "2026-03-01", end_date: "2026-03-02", returned_to_work_at: "2026-03-03" }];
    expect(rollingSickness(rows, TODAY)).toEqual({ episodes: 0, days: 0 });
    expect(rollingSickness(rows, TODAY, undefined, 12)).toEqual({ episodes: 1, days: 2 });
  });

  it("triggerStageFor uses the highest stage reached", () => {
    expect(triggerStageFor(1, 4, thresholds)).toBe("None");
    expect(triggerStageFor(2, 0, thresholds)).toBe("Stage1");
    expect(triggerStageFor(0, 10, thresholds)).toBe("Stage2");
    expect(triggerStageFor(4, 0, thresholds)).toBe("Stage3");
    expect(triggerStageFor(9, 99, null)).toBe("None");
  });

  it("monthsBefore", () => {
    expect(monthsBefore(TODAY, 6)).toBe("2026-06-14");
    expect(monthsBefore(TODAY, 12)).toBe("2025-12-14");
  });
});
