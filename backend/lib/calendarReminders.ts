/**
 * Reminders on calendar entries (John, Dec 2026: "it should flag up or alert
 * me on the day as a reminder"). Whoever made the entry — the owner of a
 * personal one — gets a bell alert at the time chosen:
 *   day         on the day, 07:00 UK (or an hour before, if it starts earlier)
 *   day_before  the day before, 07:00 UK
 *   hour        an hour before it starts (all-day entries: 07:00 on the day)
 * No Encore imports, so it can be unit-tested directly.
 */
import { addDaysIso, ukInstant, ukParts } from "./shiftRota";

export const REMINDERS = ["day", "day_before", "hour"] as const;
export type Reminder = (typeof REMINDERS)[number];

/** A reminder from a request: one of the three, null for none ("" too), undefined when it doesn't say. */
export function cleanReminder(value: unknown): Reminder | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if ((REMINDERS as readonly string[]).includes(String(value))) return value as Reminder;
  throw new Error("A reminder is 'day', 'day_before', 'hour' or none.");
}

interface EntryTimes {
  start_time: Date | string;
  end_time: Date | string;
  all_day?: boolean | null;
}

/** When the reminder should go. */
export function reminderDueAt(entry: EntryTimes, reminder: Reminder): Date {
  const start = new Date(entry.start_time);
  // An all-day entry's day is the date it's stored on (midnight UTC).
  const day = entry.all_day ? start.toISOString().slice(0, 10) : ukParts(start).date;
  const sevenAm = ukInstant(day, 7);
  if (reminder === "day_before") return ukInstant(addDaysIso(day, -1), 7);
  const hourBefore = new Date(start.getTime() - 60 * 60_000);
  if (reminder === "hour") return entry.all_day ? sevenAm : hourBefore;
  // On the day: 07:00, unless it starts before 08:00 — then an hour before.
  return !entry.all_day && hourBefore < sevenAm ? hourBefore : sevenAm;
}

/** The last moment a reminder is still worth sending: once the entry is over, it isn't. */
export function reminderStaleAfter(entry: EntryTimes): Date {
  if (entry.all_day) {
    const day = new Date(entry.end_time ?? entry.start_time).toISOString().slice(0, 10);
    return ukInstant(addDaysIso(day, 1), 0);
  }
  return new Date(entry.end_time ?? entry.start_time);
}

/** Should it go now? Due, not yet sent, and the entry isn't over. */
export function reminderIsDue(entry: EntryTimes & { reminder: string | null; reminded_at?: Date | string | null; cancelled_at?: Date | string | null }, now: Date): boolean {
  if (!entry.reminder || entry.reminded_at || entry.cancelled_at) return false;
  if (!(REMINDERS as readonly string[]).includes(entry.reminder)) return false;
  return reminderDueAt(entry, entry.reminder as Reminder) <= now && now < reminderStaleAfter(entry);
}

const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const dayName = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });

/** The bell alert: "Today: WC Cooper Appraisal" / "09:00–10:00 · Springburn Community Fire Station". */
export function reminderNote(
  entry: EntryTimes & { title: string; location?: string | null },
  now: Date,
): { title: string; message: string } {
  const start = new Date(entry.start_time);
  const end = new Date(entry.end_time ?? entry.start_time);
  const startDay = entry.all_day ? start.toISOString().slice(0, 10) : ukParts(start).date;
  const today = ukParts(now).date;
  const when = startDay === today ? "Today" : startDay === addDaysIso(today, 1) ? "Tomorrow" : dayName(start);
  const time = entry.all_day ? "All day" : `${hhmm(start)}–${hhmm(end)}`;
  const where = entry.location?.trim() ? ` · ${entry.location.trim()}` : "";
  return { title: `${when}: ${entry.title}`, message: `${when === "Today" || when === "Tomorrow" ? `${when}, ` : ""}${time}${where}` };
}
