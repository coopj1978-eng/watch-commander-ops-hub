// When a shift starts and ends, and how long it is (John, 26 Dec 2026). Days
// run 08:00 to 18:00 and nights 18:00 to 08:00, except at the weekend: Sunday's
// day shift doesn't start until 10:00, so Saturday's night works on until then.
//
//              Day                     Night (dated the day it starts)
//   Mon–Fri    08:00–18:00, 10 hours   18:00–08:00, 14 hours
//   Saturday   08:00–18:00, 10 hours   18:00–10:00, 16 hours
//   Sunday     10:00–18:00,  8 hours   18:00–08:00, 14 hours
//
// This is the only place it's written down: the server and the pages both read
// it from here (a page imports "~backend/lib/shiftHours"). Hours are by the UK
// clock, so a night the clocks change on is still 14 or 16. lib/shiftRota turns
// them into moments and knows which watch is on.

/** Dates are "YYYY-MM-DD" throughout; a night is dated the day it starts. */
type Shift = "day" | "night" | "Day" | "Night";

/** Every day shift ends, and every night starts, at 18:00. */
const EVENING = 18;

const isNight = (shift: Shift) => shift === "night" || shift === "Night";

export function addDaysIso(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 is Sunday. A date box is "" while it's being typed in: that's no day of the week, so it gets the usual hours. */
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const morningOf = (day: number) => (day === 0 ? 10 : 8);

/** The hour a date's day shift starts, which is when the night before it ends: 10 on a Sunday, 8 on any other day. */
export const dayStartsAt = (date: string) => morningOf(weekday(date));

/** The same, as a time in SQL for a date expression. */
export const dayStartsAtSql = (date: string) =>
  `(CASE WHEN EXTRACT(DOW FROM ${date}) = 0 THEN TIME '10:00' ELSE TIME '08:00' END)`;

/** The hours a shift starts and ends by the clock. A night ends the next morning. */
export function shiftFromTo(date: string, shift: Shift): { from: number; to: number } {
  return isNight(shift) ? { from: EVENING, to: morningOf((weekday(date) + 1) % 7) } : { from: dayStartsAt(date), to: EVENING };
}

/** How many hours a whole shift is: 10 or 14, but 8 for Sunday's day and 16 for Saturday's night. */
export function shiftLength(date: string, shift: Shift): number {
  const { from, to } = shiftFromTo(date, shift);
  return isNight(shift) ? 24 - from + to : to - from;
}

const two = (hour: number) => String(hour).padStart(2, "0");

/** "08:00–18:00" */
export function shiftTimes(date: string, shift: Shift): string {
  const { from, to } = shiftFromTo(date, shift);
  return `${two(from)}:00–${two(to)}:00`;
}

/** "08–18", where there's less room. */
export function shiftTimesShort(date: string, shift: Shift): string {
  const { from, to } = shiftFromTo(date, shift);
  return `${two(from)}–${two(to)}`;
}

/** The shift running at an hour of a date. Until the day shift starts, that's still the night before's. */
export function shiftAtHour(date: string, hour: number): { date: string; type: "day" | "night" } {
  if (hour < dayStartsAt(date)) return { date: addDaysIso(date, -1), type: "night" };
  return { date, type: hour < EVENING ? "day" : "night" };
}
