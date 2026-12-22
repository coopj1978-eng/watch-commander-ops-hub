// TOIL hours in words. A WC/CC can log TOIL ahead of the hours being on the
// hub (the rules are in backend/lib/toil.ts), so the form and the assistant's
// card say what it leaves.

/** 13.3, 0, −10 (with a proper minus). */
export const toilNumber = (h: number): string => String(Math.round(h * 100) / 100).replace("-", "−");

const hours = (h: number) => `${toilNumber(h)} ${Math.abs(h) === 1 ? "hour" : "hours"}`;

/**
 * What using `use` hours does to the `available` ones, in a line.
 * `short` when there aren't enough of them on the hub.
 */
export function toilAfter(available: number, use: number, who: "you" | "they" = "they"): { left: number; short: boolean; text: string } {
  const left = Math.round((available - use) * 100) / 100;
  if (left >= 0) return { left, short: false, text: `${hours(available)} of TOIL on the hub, ${toilNumber(left)} left after this.` };
  const now = available > 0 ? `Only ${hours(available)} of TOIL on the hub` : available === 0 ? "No TOIL hours on the hub" : `Already at ${hours(available)} of TOIL on the hub`;
  return { left, short: true, text: `${now}, so this leaves ${toilNumber(left)} until the hours ${who === "you" ? "you've" : "they've"} earned are added.` };
}
