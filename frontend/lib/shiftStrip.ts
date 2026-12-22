// The row of shifts on the Tasks page (John, Dec 2026: "I need a way to scroll
// through each shift to see what we have that day"). Every day and night shift
// from a few days back to a fortnight ahead, each with the watch working it
// (5WDS rota, lib/shiftRota) and its times in UK time — the same slots the
// server uses (backend/lib/shiftRota shiftSlot).

import { getShiftForDate } from "./shiftRota";

export type SlotType = "day" | "night";

export interface StripShift {
  /** "2026-12-15-day" */
  key: string;
  /** The date the shift starts (a night belongs to the day it began). */
  date: string;
  type: SlotType;
  /** The watch on duty, or null if the rota has nobody (shouldn't happen). */
  watch: string | null;
  /** "1st Day", "2nd Night"… */
  label: string | null;
  start: Date;
  end: Date;
}

const WATCHES = ["Amber", "Green", "Blue", "Red", "White"];

/** UK wall-clock date (YYYY-MM-DD) and hour for an instant. */
const UK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

export function ukParts(now: Date): { date: string; hour: number } {
  const parts = UK.formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** The instant of a UK wall-clock hour on a date — right in GMT and BST. */
export function ukInstant(dateIso: string, hour: number): Date {
  const [y, m, d] = dateIso.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hour));
  const shown = ukParts(guess);
  const shownAsUtc = Date.UTC(+shown.date.slice(0, 4), +shown.date.slice(5, 7) - 1, +shown.date.slice(8, 10), shown.hour);
  return new Date(guess.getTime() - (shownAsUtc - guess.getTime()));
}

export function addDaysIso(dateIso: string, n: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Who works the day or night shift starting on a date. */
export function watchOnShift(date: string, type: SlotType): { watch: string; label: string } | null {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  for (const watch of WATCHES) {
    const s = getShiftForDate(watch, day);
    if (!s?.isWorking) continue;
    const isNight = s.shiftType.endsWith("Night");
    if ((type === "night") === isNight) return { watch, label: s.shiftType };
  }
  return null;
}

export function stripShift(date: string, type: SlotType): StripShift {
  const on = watchOnShift(date, type);
  return {
    key: `${date}-${type}`, date, type,
    watch: on?.watch ?? null, label: on?.label ?? null,
    start: type === "day" ? ukInstant(date, 8) : ukInstant(date, 18),
    end: type === "day" ? ukInstant(date, 18) : ukInstant(addDaysIso(date, 1), 8),
  };
}

/** As far as the server looks back and ahead (backend/task/shift.ts shiftPlan). */
const DAYS_BACK = 62;
const DAYS_AHEAD = 92;

/** The shift named in the page's address ("2026-12-23-day"), if it's one that can be opened. */
export function shiftFromKey(key: string | null | undefined, now: Date): StripShift | null {
  const [, date, type] = /^(\d{4}-\d{2}-\d{2})-(day|night)$/.exec(key ?? "") ?? [];
  if (!date || addDaysIso(date, 0) !== date) return null;
  const today = ukParts(now).date;
  if (date < addDaysIso(today, -DAYS_BACK) || date > addDaysIso(today, DAYS_AHEAD)) return null;
  return stripShift(date, type as SlotType);
}

/** The shift running at `now`. */
export function shiftAt(now: Date): StripShift {
  const { date, hour } = ukParts(now);
  if (hour >= 8 && hour < 18) return stripShift(date, "day");
  return stripShift(hour < 8 ? addDaysIso(date, -1) : date, "night");
}

/** Every shift from `back` days before today to `ahead` days after, in order. */
export function stripShifts(now: Date, back = 3, ahead = 14): StripShift[] {
  const today = ukParts(now).date;
  const out: StripShift[] = [];
  for (let i = -back; i <= ahead; i++) {
    const date = addDaysIso(today, i);
    out.push(stripShift(date, "day"), stripShift(date, "night"));
  }
  return out;
}

export const sameWatch = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The shifts to scroll through: every watch's for a fortnight ahead, or only
 * your own watch's for six weeks (with the one that's on, to get back to it).
 */
export function shiftsToShow(now: Date, myWatch: string | null | undefined, onlyMine: boolean): StripShift[] {
  if (!onlyMine || !myWatch) return stripShifts(now);
  const on = shiftAt(now).key;
  return stripShifts(now, 7, 42).filter((s) => s.key === on || sameWatch(s.watch, myWatch));
}

/** A watch's next shift to start: tomorrow's, for a watch that's on today. */
export function nextShiftOf(watch: string | null | undefined, now: Date): StripShift | null {
  return stripShifts(now, 0, 14).find((s) => s.start > now && sameWatch(s.watch, watch)) ?? null;
}

/** The shift before or after one, among those being shown. */
export function neighbourShift(list: StripShift[], from: Pick<StripShift, "start">, dir: 1 | -1): StripShift | null {
  const at = from.start.getTime();
  return dir > 0
    ? list.find((s) => s.start.getTime() > at) ?? null
    : list.filter((s) => s.start.getTime() < at).at(-1) ?? null;
}

/** "past" | "now" | "ahead" for a shift at `now`. */
export function shiftWhen(s: { start: Date; end: Date }, now: Date): "past" | "now" | "ahead" {
  return now >= s.end ? "past" : now >= s.start ? "now" : "ahead";
}

/** Short day for a chip: "Today", "Tomorrow", "Yesterday" or "Wed 16", with the month once it's another one. */
export function chipDay(date: string, now: Date): string {
  const today = ukParts(now).date;
  if (date === today) return "Today";
  if (date === addDaysIso(today, 1)) return "Tomorrow";
  if (date === addDaysIso(today, -1)) return "Yesterday";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", ...(date.slice(0, 7) !== today.slice(0, 7) ? { month: "short" } : {}), timeZone: "UTC",
  });
}

/** Whether an instant is a date picked without a time: midnight at its start, in UK time or (from a date box) UTC. */
export function isWholeDay(at: Date): boolean {
  return at.getTime() % 86_400_000 === 0 || ukInstant(ukParts(at).date, 0).getTime() === at.getTime();
}

/** Something down for one moment, or for a day with no time, is on the shift it falls in or the shifts of that day. */
export function dateOnShift(at: string | Date, s: { date: string; start: Date; end: Date }): boolean {
  const d = new Date(at);
  return isWholeDay(d) ? ukParts(d).date === s.date : d >= s.start && d < s.end;
}

/** A calendar event belongs on a shift if it overlaps it; an all-day event goes on the shifts that start on its days. */
export function eventOnShift(
  e: { start_time: string | Date; end_time: string | Date; all_day?: boolean | null },
  s: { date: string; start: Date; end: Date },
): boolean {
  const start = new Date(e.start_time);
  const end = new Date(e.end_time);
  if (e.all_day) {
    const first = ukParts(start).date;
    // An all-day event's end is often midnight after its last day.
    const last = ukParts(new Date(Math.max(start.getTime(), end.getTime() - 1))).date;
    return first <= s.date && s.date <= last;
  }
  return start < s.end && end > s.start;
}
