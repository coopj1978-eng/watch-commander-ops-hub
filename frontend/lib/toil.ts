// What a TOIL booking leaves, in words. A WC/CC can log TOIL ahead of the hours
// being on the hub (the rules are in backend/lib/toil.ts), so the form and the
// assistant's card say what it does to them.
import { hoursWords, toMinutes } from "~backend/lib/hoursMinutes";

// A record added up line by line: the server does it the same way.
export { TOIL_ENTRY, counts, toilStatement } from "~backend/lib/toil";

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
