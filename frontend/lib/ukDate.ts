// Dates as the station writes them, whatever the browser's language:
// "10 Apr 2023", and "10 Apr 2023, 14:05" with a time, in UK time.

const DAY: Intl.DateTimeFormatOptions = { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false };

const valid = (d: string | Date | null | undefined): Date | null => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
};

/** "10 Apr 2023" */
export function ukDate(d: string | Date | null | undefined, fallback = "—"): string {
  const x = valid(d);
  return x ? x.toLocaleDateString("en-GB", DAY) : fallback;
}

/** "10 Apr 2023, 14:05" */
export function ukDateTime(d: string | Date | null | undefined, fallback = "—"): string {
  const x = valid(d);
  return x ? `${x.toLocaleDateString("en-GB", DAY)}, ${x.toLocaleTimeString("en-GB", TIME)}` : fallback;
}
