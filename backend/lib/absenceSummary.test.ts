import { describe, it, expect } from "vitest";
import { monthsBefore, personAbsenceRecord, watchAbsenceLine, type AbsenceOptions, type AbsenceRecordRow } from "./absenceSummary";
import { HANDBOOK_TRIGGERS, checkSickness, countDays, rollingSickness, triggersMet, triggersSentence, type TriggerThresholds } from "./sicknessMath";
import { watchShiftOn } from "./shiftRota";

const TODAY = "2026-12-14";
const label = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const thresholds: TriggerThresholds = HANDBOOK_TRIGGERS;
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

  it("says which Handbook triggers are reached, without naming a stage", () => {
    // 6 months: 2 absences, 9 days (trigger 6). 12 months: 3 absences, 19 days (trigger 8).
    expect(out.absence_triggers).toBe(
      "Reached: 9 working days in 6 months (trigger: 6); 19 working days in 12 months (trigger: 8). An Attendance Support Meeting is due."
    );
    expect(out.absence_triggers).not.toMatch(/stage/i);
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
    expect(r.absence_triggers).toBe(`Not reached. The triggers are ${triggersSentence()}.`);
  });

  it("uses the triggers saved in Settings", () => {
    const strict = { ...thresholds, trigger_12m_days: 100, trigger_6m_days: 100 };
    expect(personAbsenceRecord(record, TODAY, { ...noRota, thresholds: strict }).absence_triggers).toMatch(/^Not reached/);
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
      triggers_reached: ["9 working days in 6 months (trigger: 6)", "19 working days in 12 months (trigger: 8)"],
      back_to_work_interview_due: undefined,
    });
    const due = watchAbsenceLine([row({ start_date: "2026-12-01", end_date: "2026-12-01", btw_shift_label: "1st Day Wed 16 Dec" })], noRota)!;
    expect(due.back_to_work_interview_due).toBe("1st Day Wed 16 Dec");
    expect(due.triggers_reached).toBeUndefined();
  });
});

describe("sickness windows and triggers", () => {
  it("rollingSickness looks back 12 months when asked", () => {
    const rows = [{ start_date: "2026-03-01", end_date: "2026-03-02", returned_to_work_at: "2026-03-03" }];
    expect(rollingSickness(rows, TODAY)).toEqual({ episodes: 0, days: 0 });
    expect(rollingSickness(rows, TODAY, undefined, 12)).toEqual({ episodes: 1, days: 2 });
  });

  it("the Handbook's triggers: 3 absences or 6 days in 6 months, 5 or 8 in 12", () => {
    const none = { episodes: 0, days: 0 };
    expect(triggersMet({ episodes: 2, days: 5 }, { episodes: 4, days: 7 })).toEqual([]);
    expect(triggersMet({ episodes: 3, days: 3 }, { episodes: 3, days: 3 })).toEqual(["3 separate absences in 6 months (trigger: 3)"]);
    expect(triggersMet({ episodes: 1, days: 6 }, { episodes: 1, days: 6 })).toEqual(["6 working days in 6 months (trigger: 6)"]);
    expect(triggersMet(none, { episodes: 5, days: 5 })).toEqual(["5 separate absences in 12 months (trigger: 5)"]);
    expect(triggersMet(none, { episodes: 2, days: 8 })).toEqual(["8 working days in 12 months (trigger: 8)"]);
    expect(triggersMet({ episodes: 1, days: 1 }, { episodes: 1, days: 1 })).toEqual([]);
  });

  it("checkSickness looks at both windows", () => {
    // Five one-day absences spread over the year: under the 6-month triggers, but 5 in 12 months.
    const days = ["2026-01-05", "2026-03-02", "2026-05-04", "2026-07-06", "2026-11-02"];
    const rows = days.map((d) => ({ start_date: d, end_date: d, returned_to_work_at: `${d}T18:00:00Z` }));
    const c = checkSickness(rows, TODAY);
    expect(c.six).toEqual({ episodes: 2, days: 2 });
    expect(c.twelve).toEqual({ episodes: 5, days: 5 });
    expect(c.met).toEqual(["5 separate absences in 12 months (trigger: 5)"]);
  });

  it("monthsBefore", () => {
    expect(monthsBefore(TODAY, 6)).toBe("2026-06-14");
    expect(monthsBefore(TODAY, 12)).toBe("2025-12-14");
  });
});
