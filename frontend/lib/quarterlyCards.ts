// What a quarterly card in Routines says about itself: who does it, when it's
// next due, and its name when that changes. When one comes round is the
// server's rule (backend/lib/quarterly).

import { tourCard, tourCardPlans, WATCH_NAMES, type CardRound, type TourCard } from "~backend/lib/quarterly";
import { referenceCardPeriod } from "~backend/lib/referenceRota";
import { addDaysIso } from "~backend/lib/shiftHours";
import { shiftSlot, watchForSlot } from "~backend/lib/shiftRota";
import { DAY_NAMES, routineRuleFires } from "./routineRules";

/**
 * A card's name once it's for another day, or for none: "Tuesday quarterly
 * checks" becomes "Friday quarterly checks", or "Quarterly checks".
 */
export function nameForDay(name: string, from: string | undefined, to: string): string {
  const [was, is] = [from, to].map((slot) => DAY_NAMES[slot?.split("-")[0] ?? ""]);
  if (!was || was === is) return name;
  if (is) return name.replace(was, is);
  const rest = name.replace(new RegExp(`^${was}(?: night)?\\s+`), "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

const DAY_KEYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const noon = (iso: string) => new Date(`${iso}T12:00:00`);
const dayWords = (iso: string) => noon(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

interface Next {
  watch: string | null;
  date: string;
}

/** This quarter's, while its tour is on or still to come; otherwise the next quarter's. (As lib/referenceRota nextReferenceCard.) */
function nextTour(card: TourCard, today: string): Next | null {
  let from = today;
  for (let i = 0; i < 2; i++) {
    const [first] = tourCardPlans(card, from)
      .filter((p) => addDaysIso(p.tourStart, 3) >= today)
      .sort((a, b) => a.tourStart.localeCompare(b.tourStart));
    if (first) return { watch: first.watch, date: first.tourStart };
    from = referenceCardPeriod(card.cadence, from)!.endDate;
  }
  return null;
}

/** The next last Tuesday, say, of January, April, July or October, and the watch on duty then. */
function nextDay(slot: string, today: string): Next | null {
  const [day, shift] = slot.split("-");
  for (let i = 0, date = today; i < 130; i++, date = addDaysIso(date, 1)) {
    if (DAY_KEYS[noon(date).getDay()] === day && routineRuleFires("quarter-last", date)) {
      return { date, watch: watchForSlot(shiftSlot(date, shift === "night" ? "night" : "day"))?.watch ?? null };
    }
  }
  return null;
}

/**
 * Who does a quarterly card, and when it's next due, in words. For a card
 * every watch does, the date is the one for the watch that's asking.
 */
export function quarterlyWords(card: CardRound, today: string, myWatch?: string | null): { who: string; next: string | null } {
  const tour = tourCard(card);
  if (!tour) {
    const [day, shift] = (card.routine_slot ?? "").split("-");
    const next = nextDay(card.routine_slot ?? "", today);
    return {
      who: `Whoever's on duty on the ${shift === "night" ? "night of the " : ""}last ${DAY_NAMES[day] ?? ""} of Jan, Apr, Jul and Oct`,
      next: next && `${next.date === today ? "Today" : `Next on ${dayWords(next.date)}`}${next.watch ? `, ${next.watch} Watch` : ""}`,
    };
  }
  const everyWatch = tour.ref === 0 && !tour.only;
  const mine = everyWatch ? WATCH_NAMES.find((w) => w.toLowerCase() === (myWatch ?? "").trim().toLowerCase()) : undefined;
  const next = nextTour(mine ? { ...tour, only: mine } : tour, today);
  const when = next && (next.date <= today ? `this tour, from ${dayWords(next.date)}` : `next on ${dayWords(next.date)}`);
  const last = "on its last tour of the quarter";
  return {
    // A reference's is the watch holding it.
    who: `${everyWatch ? "Every watch" : `${tour.only ?? next?.watch} Watch`}, ${last}`,
    next: when && (everyWatch ? `${next.watch} Watch: ${when}` : when.charAt(0).toUpperCase() + when.slice(1)),
  };
}
