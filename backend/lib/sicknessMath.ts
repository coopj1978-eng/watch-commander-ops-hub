const DAY_MS = 86_400_000;

/**
 * "Hit" once someone reaches any of the Attendance Management Handbook's
 * absence triggers (an Attendance Support Meeting is then due). There are
 * no count-based stages: the Capability stages are the manager's decision.
 */
export type TriggerStage = "None" | "Hit";

/** Today's date (YYYY-MM-DD) in UK time — the service operates on UK days, not UTC days. */
export function ukTodayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function toIsoDate(v: Date | string): string {
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
}

function isoToDay(iso: string): number {
  return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;
}

const dayToIso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/**
 * Whether a date was one of the person's rostered shifts. Absence counts
 * duty days only — rest days and the rota's leave block aren't days lost.
 * Undefined (count every day) when their watch has no rota.
 */
export type DutyDayCheck = ((iso: string) => boolean) | undefined;

/** Days from start to end (inclusive) that count — duty days when `isDutyDay` is given. */
export function countDays(startIso: string, endIso: string, isDutyDay?: DutyDayCheck): number {
  const start = isoToDay(startIso), end = isoToDay(endIso);
  if (end < start) return 0;
  if (!isDutyDay) return end - start + 1;
  let n = 0;
  for (let d = start; d <= end; d++) if (isDutyDay(dayToIso(d))) n++;
  return n;
}

export interface SicknessRow {
  start_date: Date | string;
  end_date: Date | string;
  returned_to_work_at: Date | string | null;
}

/**
 * Rolling sickness totals for one person over the last six months (or
 * `months`, e.g. 12 to check the 12-month attendance triggers).
 * An open sickness (not booked back fit) counts up to today. Overlapping
 * rows — e.g. a duplicate booking — are merged so they count once. With
 * `isDutyDay`, days are the person's rostered shifts only, and a sickness
 * that missed no shift isn't an episode.
 */
export function rollingSickness(rows: SicknessRow[], todayIso = ukTodayIso(), isDutyDay?: DutyDayCheck, months = 6) {
  const today = isoToDay(todayIso);
  const windowStartDate = new Date(todayIso + "T00:00:00.000Z");
  windowStartDate.setUTCMonth(windowStartDate.getUTCMonth() - months);
  const windowStart = windowStartDate.getTime() / DAY_MS;

  const intervals = rows
    .map((r) => {
      const start = isoToDay(toIsoDate(r.start_date));
      const end = r.returned_to_work_at === null ? today : isoToDay(toIsoDate(r.end_date));
      return { start, end: Math.min(Math.max(end, start), today) };
    })
    .filter((i) => i.start <= today && i.end >= windowStart)
    .sort((a, b) => a.start - b.start);

  const merged: { start: number; end: number }[] = [];
  for (const i of intervals) {
    const last = merged[merged.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else merged.push({ ...i });
  }

  let days = 0;
  let episodes = 0;
  for (const m of merged) {
    const n = countDays(dayToIso(Math.max(m.start, windowStart)), dayToIso(m.end), isDutyDay);
    days += n;
    if (n > 0) episodes++;
  }
  return { episodes, days };
}

/**
 * The absence triggers (Settings). SFRS Attendance Management Handbook,
 * v8.0 (15 Feb 2024), page 12: within a rolling 6 months, 3 separate
 * instances or a total of 6 working days or over; within a rolling 12
 * months, 5 separate instances or 8 working days or over. Working days are
 * counted as rostered shifts (day or night) missed.
 */
export interface TriggerThresholds {
  trigger_6m_instances: number;
  trigger_6m_days: number;
  trigger_12m_instances: number;
  trigger_12m_days: number;
}

export const HANDBOOK_TRIGGERS: TriggerThresholds = {
  trigger_6m_instances: 3,
  trigger_6m_days: 6,
  trigger_12m_instances: 5,
  trigger_12m_days: 8,
};

export interface SicknessCheck {
  six: { episodes: number; days: number };
  twelve: { episodes: number; days: number };
  /** Each trigger reached, e.g. "3 separate absences in 6 months (trigger: 3)". Empty when none. */
  met: string[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Which triggers six- and twelve-month totals reach. */
export function triggersMet(
  six: { episodes: number; days: number },
  twelve: { episodes: number; days: number },
  t: TriggerThresholds = HANDBOOK_TRIGGERS
): string[] {
  const met: string[] = [];
  if (six.episodes >= t.trigger_6m_instances) met.push(`${plural(six.episodes, "separate absence", "separate absences")} in 6 months (trigger: ${t.trigger_6m_instances})`);
  if (six.days >= t.trigger_6m_days) met.push(`${plural(six.days, "working day", "working days")} in 6 months (trigger: ${t.trigger_6m_days})`);
  if (twelve.episodes >= t.trigger_12m_instances) met.push(`${plural(twelve.episodes, "separate absence", "separate absences")} in 12 months (trigger: ${t.trigger_12m_instances})`);
  if (twelve.days >= t.trigger_12m_days) met.push(`${plural(twelve.days, "working day", "working days")} in 12 months (trigger: ${t.trigger_12m_days})`);
  return met;
}

/** Someone's approved sickness checked against the triggers, both windows. */
export function checkSickness(
  rows: SicknessRow[],
  todayIso = ukTodayIso(),
  isDutyDay?: DutyDayCheck,
  t: TriggerThresholds = HANDBOOK_TRIGGERS
): SicknessCheck {
  const six = rollingSickness(rows, todayIso, isDutyDay, 6);
  const twelve = rollingSickness(rows, todayIso, isDutyDay, 12);
  return { six, twelve, met: triggersMet(six, twelve, t) };
}

/** The triggers in a sentence, for screens and the assistant. */
export function triggersSentence(t: TriggerThresholds = HANDBOOK_TRIGGERS): string {
  return `${t.trigger_6m_instances} separate absences or ${t.trigger_6m_days} working days in a rolling 6 months, or ${t.trigger_12m_instances} separate absences or ${t.trigger_12m_days} working days in a rolling 12 months`;
}
