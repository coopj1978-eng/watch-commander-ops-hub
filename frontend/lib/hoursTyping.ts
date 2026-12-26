// What typing into the two boxes of HoursMinutesInput does.
import { fromMinutes } from "~backend/lib/hoursMinutes";

/** Hours and minutes as they're being typed: "" is an empty box. */
export interface Typed { h: string; m: string }

export const typedMinutes = (t: Typed): number => Number(t.h) * 60 + Number(t.m);
export const typedHours = (t: Typed): number => fromMinutes(typedMinutes(t));

/** The digits a keystroke put into a box, wherever in it the cursor was. */
function added(was: string, now: string): string {
  if (now.length <= was.length) return now;
  let at = 0;
  while (at < was.length && was[at] === now[at]) at++;
  return now.slice(at, at + now.length - was.length);
}

/**
 * What the boxes hold once `text` is in one of them, or null to leave them be.
 * `onward` moves on to the minutes: a dot or a colon does it, so 38.30 is 38
 * hours 30, typed or pasted. `fresh` is the first thing typed since going into
 * the box, which replaces what was there.
 */
export function typeInto(box: "h" | "m", text: string, shown: Typed, { fresh, digits = 2 }: { fresh: boolean; digits?: number }): { typed: Typed; onward: boolean } | null {
  const now = text.trim();
  const [, front, rest, minutes] = /^(\d*)([.,:h ]+(\d*)m?)?$/i.exec(fresh && /^\d+$/.test(now) ? added(shown[box], now) : now) ?? [];
  if (front === undefined) return null;
  if (box === "m") return rest || front.length > 2 ? null : { typed: { ...shown, m: front }, onward: false };
  if (front.length > digits) return null;
  return { typed: { h: front, m: minutes ? minutes.slice(0, 2) : shown.m }, onward: !!rest };
}
