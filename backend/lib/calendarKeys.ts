/**
 * Calendar keys (John, Dec 2026): someone makes a key in Settings so a helper
 * (Claude) can put work entries in their personal calendar from a screenshot
 * or a date they send. The key only works on the calendar-key endpoints
 * (calendar/keys.ts) — it is not a login. Only its SHA-256 hash is kept.
 * No Encore imports, so it can be unit-tested directly.
 */
import { createHash, randomBytes } from "node:crypto";
import { cleanReminder, type Reminder } from "./calendarReminders";

/** The start of every key, so one is easy to recognise. */
export const KEY_PREFIX = "shk_";

/** A new key: 32 random bytes, e.g. "shk_Xk3…". */
export function newCalendarKey(): string {
  return KEY_PREFIX + randomBytes(32).toString("base64url");
}

/** What's stored and looked up: never the key itself. */
export function hashCalendarKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

/** The last four characters, shown so a person can tell their keys apart. */
export function keyHint(key: string): string {
  return key.trim().slice(-4);
}

/** Looks like one of ours (cheap check before touching the database). */
export function looksLikeKey(key: string | undefined | null): key is string {
  return !!key && key.trim().startsWith(KEY_PREFIX) && key.trim().length >= KEY_PREFIX.length + 40 && key.trim().length <= 100;
}

export interface KeyEntryInput {
  title?: unknown;
  start_time?: unknown;
  end_time?: unknown;
  all_day?: unknown;
  location?: unknown;
  description?: unknown;
  reminder?: unknown;
}

export interface KeyEntry {
  title: string;
  start_time: Date;
  end_time: Date;
  all_day: boolean;
  location: string | null;
  description: string | null;
  reminder: Reminder | null;
}

const text = (v: unknown, max: number): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};

/**
 * An entry sent with a key, checked: a title, a start and an end (ISO times,
 * end after start, within two years either side of now), and optionally where,
 * notes and a reminder. Throws with a plain message when it isn't right.
 */
export function cleanKeyEntry(input: KeyEntryInput, now: Date = new Date()): KeyEntry {
  const title = text(input.title, 200);
  if (!title) throw new Error("A title is needed.");
  const start = new Date(String(input.start_time ?? ""));
  const end = new Date(String(input.end_time ?? input.start_time ?? ""));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new Error("Start and end must be date-times, e.g. 2026-12-23T09:00:00Z.");
  if (end < start) throw new Error("The end is before the start.");
  const twoYears = 2 * 366 * 86_400_000;
  if (Math.abs(start.getTime() - now.getTime()) > twoYears) throw new Error("That date is more than two years away.");
  if (end.getTime() - start.getTime() > 31 * 86_400_000) throw new Error("An entry can't be longer than a month.");
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 2000) || null : null;
  return {
    title,
    start_time: start,
    end_time: end,
    all_day: input.all_day === true,
    location: text(input.location, 200),
    description,
    reminder: cleanReminder(input.reminder) ?? null,
  };
}
