// Who the bookings take off a watch's crewing board for one shift, and who
// they bring in for it. The riding count works the same way on the server
// (backend/lib/strength.ts).
//
// TOIL is off a shift with their own watch, or one they were coming in for
// with another (backend/lib/extraShifts.ts). Then it's the other watch's board
// they come off, and their own isn't touched.

import type { shift_adjustments } from "@/client";
import { asBooking, offWatch, sameWatch, toilOffWith } from "~backend/lib/extraShifts";

type Booking = shift_adjustments.ShiftAdjustment;

export type AwayType = "flexi" | "training" | "h4h" | "toil";
export type InboundType = "flexi_payback" | "orange_day" | "overtime";
export type CoverKind = "H4H" | "TOIL";

export const INBOUND_LABEL: Record<InboundType, string> = { flexi_payback: "Flexi PB", orange_day: "Orange Day", overtime: "Overtime" };

const isAway = (type: string): type is AwayType => ["flexi", "training", "h4h", "toil"].includes(type);
const isInbound = (type: string): type is InboundType => type in INBOUND_LABEL;

export interface BoardPeople {
  /** Not on this shift, and why: the watch's own people, and anyone in takenOff. */
  away: Map<string, AwayType>;
  /** Covering someone's Head for Head or TOIL. A name typed in has no userId. */
  covers: { name: string; userId?: string; kind: CoverKind }[];
  /** In from another watch: a flexi payback, an orange day or overtime. */
  inbound: { userId: string; name: string; type: InboundType; watchUnit: string }[];
  /** Were coming in for this watch, until they took it as TOIL. `was` says what for. */
  takenOff: { userId: string; name: string; watchUnit: string; was: string }[];
}

/** From the watch's own bookings that date and the ones made with it. Each person is listed once, however often they're booked. */
export function boardPeople(watch: string, dayNight: "Day" | "Night", bookings: readonly Booking[]): BoardPeople {
  // An older booking with no Day or Night counts for both.
  const on = bookings.filter((a) => !a.shift_day_night || a.shift_day_night === dayNight);
  const offHere = (a: Booking) => sameWatch(offWatch(asBooking(a)), watch);
  const withUs = (a: Booking) => isInbound(a.type) && sameWatch(a.covering_watch, watch);

  const away: BoardPeople["away"] = new Map();
  const taken = new Map<string, Booking>();
  for (const a of on) {
    if (!isAway(a.type) || !offHere(a)) continue;
    away.set(a.user_id, a.type);
    if (toilOffWith(asBooking(a))) taken.set(a.user_id, a);
  }

  const covers = new Map<string, BoardPeople["covers"][number]>();
  const inbound = new Map<string, BoardPeople["inbound"][number]>();
  const was = new Map<string, string>();
  for (const a of on) {
    if ((a.type === "h4h" || a.type === "toil") && offHere(a) && (a.covering_user_id || a.covering_name)) {
      const kind: CoverKind = a.type === "toil" ? "TOIL" : "H4H";
      const id = a.covering_user_id ?? `name:${a.covering_name}`;
      if (taken.has(id)) was.set(id, `${kind} cover`);
      else if (!covers.has(id)) covers.set(id, { name: a.covering_name || "Unknown cover", userId: a.covering_user_id, kind });
    } else if (withUs(a) && isInbound(a.type)) {
      // Overtime with your own watch: you're on its roster already.
      if (a.type === "overtime" && sameWatch(a.watch_unit, watch)) continue;
      if (taken.has(a.user_id)) was.set(a.user_id, `${INBOUND_LABEL[a.type]}, ${a.watch_unit}`);
      else if (!inbound.has(a.user_id)) inbound.set(a.user_id, { userId: a.user_id, name: a.user_name || "Cover", type: a.type, watchUnit: a.watch_unit });
    }
  }

  return {
    away,
    covers: [...covers.values()],
    inbound: [...inbound.values()],
    takenOff: [...taken].map(([userId, a]) => ({ userId, name: a.user_name || "Cover", watchUnit: a.watch_unit, was: was.get(userId) ?? a.watch_unit })),
  };
}
