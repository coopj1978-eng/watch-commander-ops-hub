// TOIL (time off in lieu): taking a shift, or 4 hours or more of one, off
// using hours you're owed.
//
// Once it's authorised it needs no cover while the crew stays big enough, and
// some of it can be taken before it's earned (SFRS TOIL policy, July 2026). So
// a WC or CC can log it with no cover, and is told what it does to the person's
// hours rather than stopped by them: hours earned outside the hub often aren't
// on it. Before this, approved TOIL that couldn't be booked went on the calendar
// as a note, which left the person on the crewing board (John, Dec 2026).
// Anyone else logging their own still names a cover and needs the hours.
import { hoursWords, toMinutes } from "./hoursMinutes";

/** The least that can be taken at once. The most is the whole shift (lib/shiftHours). */
export const TOIL_MIN_HOURS = 4;

/** Why this TOIL can't be logged, or null if it can. */
export function toilProblem(i: {
  hours: number | null | undefined;
  hasCover: boolean;
  /** Hours they have to take, leaving this booking's own out. */
  available: number;
  /** Logged by a WC or CC. */
  manager: boolean;
}): string | null {
  if (!i.hours || toMinutes(i.hours) < toMinutes(TOIL_MIN_HOURS)) return `TOIL has to be ${TOIL_MIN_HOURS} hours or more.`;
  if (i.manager) return null;
  if (!i.hasCover) return "Say who's covering. If it's been approved with no cover, ask your Watch or Crew Commander to log it.";
  if (toMinutes(i.available) < toMinutes(i.hours)) {
    return `That needs ${hoursWords(i.hours)} of TOIL and there's ${hoursWords(i.available)} on the hub. Ask your Watch or Crew Commander to add the hours you've earned, or to log it for you.`;
  }
  return null;
}

/** " (covered by Sam Kerr)" for a calendar entry's title, or nothing with no cover. */
export function coveredBy(name: string | null | undefined, userId?: string | null): string {
  return name || userId ? ` (covered by ${name || "cover"})` : "";
}

/** What one line of a record can be, in hours: a quarter of an hour to 99. */
export const TOIL_ENTRY = { min: 0.25, max: 99 };

interface LedgerEntry {
  id: number;
  type: string;
  status: string;
  /** Postgres NUMERIC arrives as text ("16.15"). */
  hours: number | string;
  incident_date?: string | Date | null;
  created_at: string | Date;
}

/** Whether an entry changes what's left: approved hours earned, and every hour used. */
export const counts = (e: Pick<LedgerEntry, "type" | "status">): boolean => e.type === "spent" || (e.type === "earned" && e.status === "approved");

const dayOf = (e: LedgerEntry) => new Date(e.incident_date || e.created_at).getTime();
/** Oldest first; two on the same day in the order they were logged. */
const inOrder = (a: LedgerEntry, b: LedgerEntry) => dayOf(a) - dayOf(b) || a.id - b.id;

/**
 * Someone's record as a statement: newest first, each with the hours left once
 * it was counted. The top one is the balance above it. Added up in whole
 * minutes, as the balance is (toil/balance.ts), so the two always agree.
 */
export function toilStatement<T extends LedgerEntry>(entries: readonly T[]): { entry: T; after: number }[] {
  let minutes = 0;
  return [...entries].sort(inOrder).map((entry) => {
    if (counts(entry)) minutes += entry.type === "spent" ? -toMinutes(entry.hours) : toMinutes(entry.hours);
    return { entry, after: minutes / 60 };
  }).reverse();
}
