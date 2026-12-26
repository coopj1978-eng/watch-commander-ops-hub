import { dayStartsAtSql } from "./shiftHours";
import { shiftSlot, slotAt, ukParts } from "./shiftRota";

// When a task counts as overdue (Nov 2026). A task made on the shift board is
// due on that shift's date, and a night shift runs into the next morning, so
// nothing is overdue until that date's night shift has ended: 08:00 the next
// day, or 10:00 on a Sunday (lib/shiftHours). (It used to be "the moment the
// due time passes", which made a card created during a shift overdue at once:
// a red Tasks badge and an alert for a brand-new task.)

/** The instant a task due at `dueAt` becomes overdue: when that date's night shift ends. */
export function overdueFrom(dueAt: Date | string): Date {
  return shiftSlot(ukParts(new Date(dueAt)).date, "night").end;
}

export function isOverdue(dueAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  return !!dueAt && now.getTime() >= overdueFrom(dueAt).getTime();
}

const dayNumber = (date: string) => Date.parse(`${date}T12:00:00Z`) / 86_400_000;

/**
 * Whole days overdue, counting from the day after the due date (1 on the first
 * morning). A day changes over with the shifts, so in the small hours it's
 * still the day the night began.
 */
export function daysOverdue(dueAt: Date | string, now: Date = new Date()): number {
  return Math.max(1, dayNumber(slotAt(now).date) - dayNumber(ukParts(new Date(dueAt)).date));
}

/** The same rule in SQL, for a timestamptz column or expression. */
export const overdueSql = (col: string) => {
  const nextDay = `((${col} AT TIME ZONE 'Europe/London')::date + 1)`;
  return `(${nextDay} + ${dayStartsAtSql(nextDay)}) <= (NOW() AT TIME ZONE 'Europe/London')`;
};
