// TOIL said and added up as the crew count it, in hours and minutes (John,
// Dec 2026: on a profile it was "in decimal"). 38.3 read as 38 hours 30 and is
// 38 hours 18.
//
// Hours are still kept as decimals to two places, which is finer than a minute,
// so any whole minute comes back as it went in. Adding the decimals doesn't
// work: three lots of 20 minutes are 0.33 each and come to 59. Turn each one
// into minutes first, then add. The pages and the server both use this file.

/** Whole minutes in some hours, from a number or the text the database gives: "1.33" is 80. */
export const toMinutes = (hours: number | string | null | undefined): number => Math.round((Number(hours) || 0) * 60);

/** Hours as they're kept: 80 minutes is 1.33. */
export const fromMinutes = (minutes: number): number => Math.round((minutes * 100) / 60) / 100;

function split(hours: number | string | null | undefined) {
  const total = toMinutes(hours);
  const all = Math.abs(total);
  return { minus: total < 0 ? "−" : "", h: Math.floor(all / 60), m: all % 60 };
}

/** In a sentence: "9 hours 30 minutes", "1 hour", "45 minutes", "−4 hours". */
export function hoursWords(hours: number | string | null | undefined): string {
  const { minus, h, m } = split(hours);
  const parts = [
    (h > 0 || m === 0) && `${h} ${h === 1 ? "hour" : "hours"}`,
    m > 0 && `${m} ${m === 1 ? "minute" : "minutes"}`,
  ];
  return minus + parts.filter(Boolean).join(" ");
}

/** For a figure or a table: "9h 30m", "9h 05m", "10h", "45m", "−4h". The space inside it never breaks over two lines. */
export function hoursShort(hours: number | string | null | undefined): string {
  const { minus, h, m } = split(hours);
  return minus + (m === 0 ? `${h}h` : h === 0 ? `${m}m` : `${h}h\u00A0${String(m).padStart(2, "0")}m`);
}

/**
 * For a calendar title or an alert, as they've always been written: "10hrs",
 * and now "4hrs 30mins". With "hr", before a word: "1hr 20min TOIL request".
 */
export function hoursTight(hours: number | string | null | undefined, unit: "hrs" | "hr" = "hrs"): string {
  const { minus, h, m } = split(hours);
  const parts = [(h > 0 || m === 0) && `${h}${unit}`, m > 0 && `${m}${unit === "hr" ? "min" : "mins"}`];
  return minus + parts.filter(Boolean).join(" ");
}
