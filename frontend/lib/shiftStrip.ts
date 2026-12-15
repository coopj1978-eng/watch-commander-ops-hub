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

/** "past" | "now" | "ahead" for a shift at `now`. */
export function shiftWhen(s: { start: Date; end: Date }, now: Date): "past" | "now" | "ahead" {
  return now >= s.end ? "past" : now >= s.start ? "now" : "ahead";
}

/** Short day for a chip: "Today", "Tomorrow", "Yesterday" or "Wed 16". */
export function chipDay(date: string, now: Date): string {
  const today = ukParts(now).date;
  if (date === today) return "Today";
  if (date === addDaysIso(today, 1)) return "Tomorrow";
  if (date === addDaysIso(today, -1)) return "Yesterday";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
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
