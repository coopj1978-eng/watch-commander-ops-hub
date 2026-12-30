/**
 * The quarterly cards. In Routines they have a section of their own under the
 * daily, weekly and monthly ones (John, Dec 2026), whatever brings them round:
 *   - by the watch: on the last tour of the quarter a watch works. The report to
 *     the SC (every watch sends one), a reference's quarterly card (the watch
 *     holding it does it), and any others added there, for every watch or one;
 *   - by the day: the last Tuesday, say, of January, April, July and October,
 *     for whoever's on duty (lib/routine 'quarter-last').
 * No Encore imports, so the server and the pages both go by it.
 */

import { referenceCardPlans, type ReferenceCardPlan } from "./referenceRota";
import { routineSlotSpec } from "./routine";

/** The parts of a card's template that say when it comes round. */
export interface CardRound {
  routine_slot?: string | null;
  routine_rule?: string | null;
  reference_no?: number | null;
  reference_cadence?: string | null;
}

/** The Quarterly section of Routines. Also the slot of a card every watch does, on its own last tour. */
export const QUARTER = "quarter";

export const WATCH_NAMES = ["Amber", "Blue", "Green", "Red", "White"] as const;

/** A card that comes up on a watch's last tour of the month, quarter or year. */
export interface TourCard {
  /** Reference 1–5, done by the watch holding it. 0 = not a reference: every watch does it, or `only` one. */
  ref: number;
  cadence: string;
  only: string | null;
}

/** How a card follows the watches' tours, or null for one that goes by the day of the week. */
export function tourCard(t: CardRound): TourCard | null {
  if (t.reference_no != null) return { ref: t.reference_no, cadence: t.reference_cadence ?? "", only: null };
  const slot = /^quarter(?:-([a-z]+))?$/.exec(t.routine_slot ?? "");
  if (!slot) return null;
  const only = slot[1] ? WATCH_NAMES.find((w) => w.toLowerCase() === slot[1]) : null;
  return only === undefined ? null : { ref: 0, cadence: "quarterly", only };
}

/** The slot of a quarterly card one watch does. */
export const quarterSlotFor = (watch: string): string => `${QUARTER}-${watch.toLowerCase()}`;

/** Whose card it is and when it comes up, in the period a date is in. */
export function tourCardPlans(c: TourCard, dateIso: string): ReferenceCardPlan[] {
  return referenceCardPlans(c.ref, c.cadence, dateIso).filter((p) => !c.only || p.watch === c.only);
}

/**
 * What marks a tour card as made for its period: one for a reference, one a
 * watch for the rest. It's the same whether every watch does the card or only
 * this one, so changing that never makes a watch a second one.
 */
export const tourKey = (c: TourCard, watch: string): string => (c.ref === 0 ? `ref-${watch.toLowerCase()}` : "ref");

/** Whether a card belongs in Routines' Quarterly section. */
export function isQuarterly(t: CardRound): boolean {
  if (t.reference_no != null) return t.reference_cadence === "quarterly";
  return !!t.routine_slot && t.routine_slot !== "every" && t.routine_rule === "quarter-last";
}

/** The same, for a query on task_templates. */
export const QUARTERLY_SQL =
  "(CASE WHEN reference_no IS NOT NULL THEN reference_cadence = 'quarterly' ELSE COALESCE(routine_slot, 'every') <> 'every' AND routine_rule = 'quarter-last' END)";

/** How a quarterly card is kept for who does it: 'quarter', 'quarter-blue', or a weekday's shift such as 'TU-day'. */
export function quarterlySpec(who: string): { rrule: string; per_shift: boolean; shift_only: "day" | "night" | null } | null {
  if (tourCard({ routine_slot: who })) return { rrule: "FREQ=MONTHLY;INTERVAL=3", per_shift: false, shift_only: null };
  const day = who === "every" ? null : routineSlotSpec(who);
  return day && { rrule: day.rrule, per_shift: day.per_shift, shift_only: day.shift_only };
}

/**
 * The section's order: as it was last saved, and until then the report to the
 * SC, the references 1 to 5, then the others.
 */
export function byQuarterlyOrder(
  a: CardRound & { id: number; routine_position?: number | null },
  b: CardRound & { id: number; routine_position?: number | null },
): number {
  return (a.routine_position ?? 0) - (b.routine_position ?? 0) || (a.reference_no ?? 9) - (b.reference_no ?? 9) || a.id - b.id;
}

/**
 * A card deleted from the section is kept out of sight rather than wiped, so
 * Undo brings it back as it was, with its cards on the boards. This place in
 * the order marks it.
 */
export const REMOVED = -1;
