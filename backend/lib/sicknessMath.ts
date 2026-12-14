const DAY_MS = 86_400_000;

export type TriggerStage = "None" | "Stage1" | "Stage2" | "Stage3";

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

/** The hub's absence trigger settings (Settings → triggers): episodes or duty days in 6 months. */
export interface TriggerThresholds {
  trigger_stage1_episodes: number; trigger_stage1_days: number;
  trigger_stage2_episodes: number; trigger_stage2_days: number;
  trigger_stage3_episodes: number; trigger_stage3_days: number;
}

/** Which trigger stage six-month totals reach. The hub only ever shows "triggers hit" (any stage). */
export function triggerStageFor(episodes: number, days: number, t: TriggerThresholds | null | undefined): TriggerStage {
  if (!t) return "None";
  if (episodes >= t.trigger_stage3_episodes || days >= t.trigger_stage3_days) return "Stage3";
  if (episodes >= t.trigger_stage2_episodes || days >= t.trigger_stage2_days) return "Stage2";
  if (episodes >= t.trigger_stage1_episodes || days >= t.trigger_stage1_days) return "Stage1";
  return "None";
}
