// What the card of a station check says about itself: how long it stays on the
// board, and where what's on it is changed (it comes round again from there, so
// a change on the card itself is only for this once).

import { isQuarterly, tourCard, type CardRound } from "~backend/lib/quarterly";

export interface CheckNote {
  title: string;
  /** How long it stays. */
  stays: string;
  /** For whoever can change it: where. Nothing for a card that has since been deleted. */
  change?: { words: string; place: "routines" | "reference" | "other"; button: string };
}

export function checkNote(card: CardRound & { template_id?: number }): CheckNote {
  const untilTheNext = "It stays on this watch's board until it's done, and is marked missed when the next one comes round. It never passes to another watch.";
  if (card.template_id == null) {
    return { title: "Station check", stays: "The card this came from has been deleted, so it won't come round again." };
  }
  const tour = tourCard(card);
  if (tour && tour.cadence !== "quarterly") {
    return {
      title: `From Reference ${tour.ref}`, stays: untilTheNext,
      change: { words: "Change what's on it on the Watch references page.", place: "reference", button: `Open Reference ${tour.ref}` },
    };
  }
  if (tour || card.routine_slot) {
    const everyWatch = tour?.ref === 0 && !tour.only;
    return {
      title: "From Routines",
      stays: card.routine_slot === "every" ? "It's due by the end of this shift. Anything not done then is marked missed."
        : isQuarterly(card) || card.routine_rule === "first" || card.routine_rule === "last" ? untilTheNext
        : "It stays on this watch's board until it's done or their 2nd Night ends, then it's marked missed. It never passes to another watch.",
      change: {
        words: `Change what's on it in Routines.${everyWatch ? " Every watch gets this card, so a change there is for all of them." : ""}`,
        place: "routines", button: "Open Routines",
      },
    };
  }
  return {
    title: "Station check",
    stays: "It's due by the end of its shift, or before the next one is made. Anything not done then is marked missed.",
    change: { words: "Change what's on it in the other checks.", place: "other", button: "Open other checks" },
  };
}
