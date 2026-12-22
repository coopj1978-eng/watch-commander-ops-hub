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
import type { DayNight } from "./shiftRequests";

/** The least that can be taken at once. */
export const TOIL_MIN_HOURS = 4;

/** Days are 08:00–18:00, nights 18:00–08:00. */
export const wholeShiftHours = (dayNight: DayNight): number => (dayNight === "Night" ? 14 : 10);

/** "10 hours", "1 hour", "13.3 hours". */
export const hoursLabel = (h: number): string => `${Math.round(h * 100) / 100} ${Math.abs(h) === 1 ? "hour" : "hours"}`;

/** Why this TOIL can't be logged, or null if it can. */
export function toilProblem(i: {
  hours: number | null | undefined;
  hasCover: boolean;
  /** Hours they have to take, leaving this booking's own out. */
  available: number;
  /** Logged by a WC or CC. */
  manager: boolean;
}): string | null {
  if (!i.hours || i.hours < TOIL_MIN_HOURS) return `TOIL has to be ${TOIL_MIN_HOURS} hours or more.`;
  if (i.manager) return null;
  if (!i.hasCover) return "Say who's covering. If it's been approved with no cover, ask your Watch or Crew Commander to log it.";
  if (i.available < i.hours) {
    return `That needs ${hoursLabel(i.hours)} of TOIL and there's ${hoursLabel(i.available)} on the hub. Ask your Watch or Crew Commander to add the hours you've earned, or to log it for you.`;
  }
  return null;
}

/** " (covered by Sam Kerr)" for a calendar entry's title, or nothing with no cover. */
export function coveredBy(name: string | null | undefined, userId?: string | null): string {
  return name || userId ? ` (covered by ${name || "cover"})` : "";
}
