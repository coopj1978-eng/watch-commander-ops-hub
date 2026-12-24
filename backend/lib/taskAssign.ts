import { addDaysIso } from "./shiftRota";

/**
 * Giving a task to someone (John, Nov 2026): a Watch or Crew Commander — or
 * the admin — can give a task to anyone at this station, on any watch.
 * Anyone can take a task themselves, or hand one back (nobody).
 * No Encore imports, so it can be unit-tested directly.
 */

export const givesTasks = (who: { role: string; isAdmin?: boolean }): boolean =>
  who.role === "WC" || who.role === "CC" || !!who.isAdmin;

/** Why this person can't give the task to `assignee`, or null when they can. */
export function assignRefusal(
  who: { userID: string; role: string; isAdmin?: boolean },
  assignee: string | null,
): string | null {
  if (!assignee || assignee === who.userID) return null;
  if (givesTasks(who)) return null;
  return "Only a Watch or Crew Commander can give a task to someone else.";
}

// ─── To several people at once (crew/bulk_assign.ts) ─────────────────────────

const MOST_DAYS_APART = 60;
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && addDaysIso(day, 0) === day;

/** What's still wanted before a task can go to several people, or null when it's all there. */
export function severalWrong(ask: { title: string; people: string[]; start: string; gap: number }): string | null {
  if (!ask.title) return "Give the task a name first.";
  if (ask.people.length === 0) return "Pick at least one person.";
  if (!isDay(ask.start)) return "Pick the day the first one's due.";
  if (!Number.isInteger(ask.gap) || ask.gap < 0 || ask.gap > MOST_DAYS_APART) return `The days between each person can be 0 to ${MOST_DAYS_APART}.`;
  return null;
}

/** The day each one's due: the first on `start`, the rest `gap` days apart, or all on one day when it's 0. */
export const dueDays = (start: string, gap: number, people: number): string[] =>
  Array.from({ length: people }, (_, i) => addDaysIso(start, i * gap));
