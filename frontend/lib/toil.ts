// What a TOIL booking leaves, in words. A WC/CC can log TOIL ahead of the hours
// being on the hub (the rules are in backend/lib/toil.ts), so the form and the
// assistant's card say what it does to them.
import { hoursWords, toMinutes } from "~backend/lib/hoursMinutes";

/**
 * What using `use` hours does to the `available` ones, in a line.
 * `short` when there aren't enough of them on the hub.
 */
export function toilAfter(available: number, use: number, who: "you" | "they" = "they"): { left: number; short: boolean; text: string } {
  const left = (toMinutes(available) - toMinutes(use)) / 60;
  if (left >= 0) {
    return { left, short: false, text: `${hoursWords(available)} of TOIL on the hub, ${left === 0 ? "none" : hoursWords(left)} left after this.` };
  }
  const has = toMinutes(available);
  const now = has > 0 ? `Only ${hoursWords(available)} of TOIL on the hub` : has === 0 ? "No TOIL hours on the hub" : `Already at ${hoursWords(available)} of TOIL on the hub`;
  return { left, short: true, text: `${now}, so this leaves ${hoursWords(left)} until the hours ${who === "you" ? "you've" : "they've"} earned are added.` };
}

/** What one entry can be, in hours: a quarter of an hour to 99. */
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
 * minutes, as the server does, so the two always agree.
 */
export function toilStatement<T extends LedgerEntry>(entries: readonly T[]): { entry: T; after: number }[] {
  let minutes = 0;
  return [...entries].sort(inOrder).map((entry) => {
    if (counts(entry)) minutes += entry.type === "spent" ? -toMinutes(entry.hours) : toMinutes(entry.hours);
    return { entry, after: minutes / 60 };
  }).reverse();
}
