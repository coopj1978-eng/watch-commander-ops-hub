// What the Station Assistant is told about someone's absences: each record
// and their sickness totals, worked out the way the profile page and the
// hub's trigger check do (rostered shifts missed, overlapping bookings
// counted once, an open sickness counted up to today, approved sickness
// only). Kept free of the database so it can be tested.
import {
  countDays, rollingSickness, triggerStageFor,
  type DutyDayCheck, type SicknessRow, type TriggerThresholds,
} from "./sicknessMath";

export interface AbsenceRecordRow {
  type: string;
  status: string;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD */
  end_date: string;
  returned_to_work_at: Date | string | null;
  reason: string | null;
  /** A sick line (fit note) image is on the record. */
  sick_line: boolean;
  /** The back to work interview's shift, e.g. "1st Day Thu 29 Oct". */
  btw_shift_label: string | null;
  btw_done_at: Date | string | null;
}

/** "Mon 7 Dec 2026" for a date or a moment. */
export type DayLabel = (d: Date | string) => string;

export interface AbsenceOptions {
  /** Today in the UK, YYYY-MM-DD. */
  today: string;
  /** The person's watch rota, or undefined when their watch has none. */
  isDutyDay: DutyDayCheck;
  thresholds: TriggerThresholds | null;
  label: DayLabel;
}

const TYPE_LABEL: Record<string, string> = {
  sickness: "Sickness", AL: "Annual leave", TOIL: "TOIL", parental: "Parental leave", other: "Other absence",
};

/** Still off: a sickness that hasn't been booked back fit. */
const isOpen = (r: AbsenceRecordRow) => r.type === "sickness" && r.status !== "rejected" && r.returned_to_work_at === null;

/** The last day the record covers: today for someone still off. */
function lastDay(r: AbsenceRecordRow, today: string): string {
  return isOpen(r) && r.start_date <= today ? today : r.end_date;
}

export interface SicknessTotals {
  /** Separate sickness absences (a sickness that missed no rostered shift isn't one). */
  absences: number;
  /** Rostered shifts missed; left out when their watch has no rota. */
  duty_days?: number;
  calendar_days: number;
}

function totals(rows: SicknessRow[], o: AbsenceOptions, months: number): SicknessTotals {
  const calendar = rollingSickness(rows, o.today, undefined, months);
  if (!o.isDutyDay) return { absences: calendar.episodes, calendar_days: calendar.days };
  const duty = rollingSickness(rows, o.today, o.isDutyDay, months);
  return { absences: duty.episodes, duty_days: duty.days, calendar_days: calendar.days };
}

function sicknessTotals(rows: AbsenceRecordRow[], o: AbsenceOptions) {
  const counted = rows.filter((r) => r.type === "sickness" && r.status === "approved");
  const six = totals(counted, o, 6);
  const twelve = totals(counted, o, 12);
  // The same rule the hub's own trigger flag uses: duty days when there's a rota.
  const hit = triggerStageFor(six.absences, six.duty_days ?? six.calendar_days, o.thresholds) !== "None";
  return { six, twelve, hit };
}

function triggerNote(hit: boolean, t: TriggerThresholds | null): string {
  if (!t) return "The hub has no trigger settings saved, so it doesn't flag anyone.";
  return `${hit ? "Hit" : "Not hit"}. The hub flags triggers at ${t.trigger_stage1_episodes} sickness absences or ${t.trigger_stage1_days} days lost in 6 months (its own setting, not the Handbook's).`;
}

const openSince = (rows: AbsenceRecordRow[], today: string) =>
  rows.filter((r) => isOpen(r) && r.start_date <= today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];

const outstandingInterview = (rows: AbsenceRecordRow[]) =>
  rows.find((r) => r.type === "sickness" && !isOpen(r) && r.btw_shift_label && !r.btw_done_at);

/** One person's absence record: each absence since `listFrom`, then their sickness totals. */
export function personAbsenceRecord(rows: AbsenceRecordRow[], listFrom: string, o: AbsenceOptions) {
  const { six, twelve, hit } = sicknessTotals(rows, o);
  const off = openSince(rows, o.today);
  const listed = rows
    .filter((r) => lastDay(r, o.today) >= listFrom)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));

  return {
    off_sick_now: off ? `Yes, since ${o.label(off.start_date)} (not booked back fit)` : "No",
    sickness_last_6_months: six,
    sickness_last_12_months: twelve,
    hub_triggers: triggerNote(hit, o.thresholds),
    absences: listed.map((r) => {
      const open = isOpen(r);
      const end = lastDay(r, o.today);
      const sickness = r.type === "sickness";
      return {
        type: TYPE_LABEL[r.type] ?? r.type,
        from: o.label(r.start_date),
        to: open ? `still off (booked to ${o.label(r.end_date)})` : o.label(r.end_date),
        calendar_days: countDays(r.start_date, end),
        duty_days: o.isDutyDay ? countDays(r.start_date, end, o.isDutyDay) : undefined,
        status:
          r.status === "approved" ? undefined
          : r.status === "pending" ? "pending approval: not counted in the totals"
          : "rejected: not counted",
        reason: r.reason?.trim().slice(0, 200) || undefined,
        sick_line_uploaded: sickness ? (r.sick_line ? "yes" : "no") : undefined,
        back_to_work_interview: !sickness || open ? undefined
          : r.btw_done_at ? `done ${o.label(r.btw_done_at)}`
          : r.btw_shift_label ? `not recorded yet (due ${r.btw_shift_label})`
          : "none in the hub",
      };
    }),
  };
}

/** One line of the watch summary, or null when there's nothing to report (no sickness in 12 months). */
export function watchAbsenceLine(rows: AbsenceRecordRow[], o: AbsenceOptions) {
  const { six, twelve, hit } = sicknessTotals(rows, o);
  const off = openSince(rows, o.today);
  const interview = outstandingInterview(rows);
  if (!off && !interview && twelve.absences === 0 && twelve.calendar_days === 0) return null;
  return {
    off_sick_now: off ? `since ${o.label(off.start_date)}` : undefined,
    last_6_months: six,
    last_12_months: twelve,
    hub_triggers_hit: hit || undefined,
    back_to_work_interview_due: interview ? interview.btw_shift_label! : undefined,
  };
}

/** The date `months` before today, YYYY-MM-DD. */
export function monthsBefore(today: string, months: number): string {
  const d = new Date(`${today}T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}
