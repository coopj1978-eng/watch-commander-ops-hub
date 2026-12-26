// When a task counts as overdue (Nov 2026) — the same rule as the server's
// lib/taskDue.ts. A task made on the shift board is due on that shift's date,
// and a night shift runs into the next morning, so nothing is overdue until
// that night ends: 08:00 on the day after its due date, or 10:00 on a Sunday.
// (A card created after midnight on a night shift used to show "Overdue 1d"
// straight away.)

import { dayStartsAt } from "~backend/lib/shiftHours";
import { localDay } from "./myNextShifts";

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Days from today to the due date: 0 = due today, 2 = in two days, -3 = three
 * days overdue. Until this morning's day shift starts, yesterday's date still
 * counts as today — its night shift is still running.
 */
export function dueDayDiff(due: Date, now: Date = new Date()): number {
  const diff = Math.round((startOfDay(due).getTime() - startOfDay(now).getTime()) / 86_400_000);
  return diff === -1 && now.getHours() < dayStartsAt(localDay(now)) ? 0 : diff;
}

export function isTaskOverdue(due: Date | string | null | undefined, now: Date = new Date()): boolean {
  return !!due && dueDayDiff(new Date(due), now) < 0;
}
