import { addDaysIso } from "./shiftStrip";

// A skill's dates on the Skills tab. The reminder puts itself on the person's
// calendar and tells them and their Watch Commander that morning (the server's
// lib/skillReminders.ts). Dates are "2027-03-03"; today is the UK's.

const thirtyBefore = (expires: string) => addDaysIso(expires, -30);

/** What the reminder is filled in with: 30 days before it expires, today if that's gone, nothing if it has already expired. */
export function reminderFor(expires: string, today: string): string {
  if (!expires || expires < today) return "";
  const day = thirtyBefore(expires);
  return day < today ? today : day;
}

/** Whose skill it is: your own or somebody else's, and whether they're a Watch Commander, who has nobody above them to tell. */
export interface Whose { own: boolean; wc: boolean }

/** What the reminder will do, for under its box. */
export function reminderHint(dates: { expires: string; remind: string }, today: string, { own, wc }: Whose): string {
  if (dates.remind && dates.remind < today) return "That day has gone. Pick a later one for an alert.";
  const them = own ? "you" : "they";
  const told = wc ? `${them} get an alert` : `${them} and ${own ? "your" : "their"} Watch Commander get an alert`;
  const calendar = own ? "your calendar" : "their calendar";
  if (!dates.remind) return `Pick a day to put it on ${calendar}: ${told} that morning.`;
  const when = dates.expires && dates.remind === thirtyBefore(dates.expires) ? "30 days before it expires. " : "";
  return `${when}It goes on ${calendar}, and ${told} ${dates.remind === today ? "today" : "that morning"}.`;
}

/** The tag on one that's running out. One with a reminder and no expiry date is due once its day comes. */
export function runningOut(daysLeft: number | null | undefined): string {
  if (daysLeft == null) return "Due for renewal";
  return daysLeft <= 0 ? "Expires today" : daysLeft === 1 ? "Expires tomorrow" : `Expires in ${daysLeft} days`;
}
