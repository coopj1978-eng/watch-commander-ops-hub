// The roll call sheet for one shift: who's riding what, who's on canteen,
// who's detached and who's off, as a WC or CC reads it out (John, Dec 2026).
//
// Everyone on the watch is on it once, so nobody's forgotten. Somebody who was
// given a seat and then went sick, was booked off or didn't turn up stays on
// that seat and is marked: it's the seat that needs sorting.
//
// Why somebody's off is kept apart from the names (`why`). The sheet is read
// out, and left lying about, so it only says who.

import { PUMPS, SEATS, seatCrew, type Pump, type SeatRole } from "./seats";
import type { OffWhy } from "./strength";

export interface SheetPerson {
  /** Nobody in the hub, just a name typed in, hasn't one. */
  id?: string;
  name: string;
  /** Whose watch they're from, when it isn't this one: "Red Watch". */
  from?: string;
  /** They're down for this, but they aren't in. */
  out?: boolean;
  /** Who they're covering, until they've been given a seat. */
  in_for?: string;
}

export interface SheetSeat {
  role: SeatRole;
  /** Which seat of that role: 2 for BA2, 1 for the rest. */
  n: number;
  label: string;
  required: boolean;
  who?: SheetPerson;
}

/** Down for a seat somebody else is already in. */
export interface SheetExtra extends SheetPerson {
  label: string;
}

export interface SheetPump {
  pump: Pump;
  seats: SheetSeat[];
  extra: SheetExtra[];
}

export interface SheetDetached extends SheetPerson {
  /** The station, when it's been said. */
  to?: string;
}

export interface SheetReason {
  id: string;
  /** Not there when it's leave on a watch that isn't the reader's own. */
  why?: OffWhy;
  /** Who's in for them. */
  cover?: string;
}

export interface RollCall {
  pumps: SheetPump[];
  canteen: SheetPerson[];
  detached: SheetDetached[];
  /** In for this shift, but not on the board yet. */
  not_placed: SheetPerson[];
  /** Not in, and nothing to do about it on the board. */
  off: SheetPerson[];
  why: SheetReason[];
  /** Seats with somebody in them who's in. */
  riding: number;
  /** Seats the two pumps can't go without that haven't. */
  short: number;
  /** The watch's own people, and how many of them are in and not detached. */
  total: number;
  available: number;
}

export interface BoardLine {
  appliance: string;
  crew_role: string;
  seat?: number | null;
  user_id?: string | null;
  user_name?: string | null;
  external_name?: string | null;
  to_station?: string | null;
}

const labelOf = (pump: Pump, role: string) => SEATS[pump].find((s) => s.role === role)?.short.replace(/\d$/, "") ?? "Crew";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function rollCall(i: {
  /** Everyone on the watch, in the order they're listed. */
  watch: { id: string; name: string }[];
  /** The crewing board, in the order it's shown. */
  board: BoardLine[];
  canteen: { user_id: string; user_name: string | null }[];
  /** Why they aren't in: the watch's own, and anyone from another watch it touches. */
  away: Map<string, Omit<SheetReason, "id">>;
  /** Coming in from another watch, or from outside. */
  covers: { id?: string; name: string; inFor?: string }[];
  /** The other watch somebody's from, by id. */
  fromWatch: Map<string, string>;
}): RollCall {
  const own = new Set(i.watch.map((m) => m.id));
  const nameOf = new Map(i.watch.map((m) => [m.id, m.name]));

  const person = (id: string | null | undefined, name: string | null | undefined): SheetPerson => {
    if (!id) return { name: name?.trim() || "Unknown" };
    const watch = own.has(id) ? undefined : i.fromWatch.get(id);
    return {
      id,
      name: name || nameOf.get(id) || "Unknown",
      ...(watch ? { from: `${watch} Watch` } : {}),
      ...(i.away.has(id) ? { out: true } : {}),
    };
  };
  const onLine = (e: BoardLine) => person(e.user_id, e.user_name ?? e.external_name);

  const pumps = PUMPS.map((pump): SheetPump => {
    const { seated, spare } = seatCrew(i.board.filter((e) => e.appliance === pump), SEATS[pump]);
    return {
      pump,
      seats: SEATS[pump].map(({ role, n, short, required }, i) => ({
        role, n, label: short, required, ...(seated[i] ? { who: onLine(seated[i]) } : {}),
      })),
      extra: spare.map((e) => ({ ...onLine(e), label: labelOf(pump, e.crew_role) })),
    };
  });
  const detached = i.board.filter((e) => e.appliance === "detached")
    .map((e) => ({ ...onLine(e), ...(e.to_station ? { to: e.to_station } : {}) }));

  // Everyone the board hasn't got yet: the watch, then whoever's coming in.
  const placed = new Set(i.board.flatMap((e) => (e.user_id ? [e.user_id] : [])));
  const typed = i.board.flatMap((e) => (!e.user_id && e.external_name ? [e.external_name] : []));
  const coming = i.covers.filter((c) => (c.id ? !own.has(c.id) : true) && !typed.some((n) => same(n, c.name)));
  const waiting = [...i.watch, ...coming].filter((p) => !p.id || !placed.has(p.id))
    .map((p): SheetPerson => ({ ...person(p.id, p.name), ...("inFor" in p && p.inFor ? { in_for: p.inFor } : {}) }));

  const seats = pumps.flatMap((p) => p.seats);
  const isIn = (s: SheetSeat) => !!s.who && !s.who.out;
  const goneElsewhere = new Set(detached.flatMap((d) => (d.id ? [d.id] : [])));
  return {
    pumps,
    canteen: i.canteen.map((c) => {
      const p = person(c.user_id, c.user_name);
      return goneElsewhere.has(c.user_id) ? { ...p, out: true } : p;
    }),
    detached,
    not_placed: waiting.filter((p) => !p.out),
    off: waiting.filter((p) => p.out).map(({ out: _, ...p }) => p),
    why: [...i.away].map(([id, reason]) => ({ id, ...reason })),
    riding: seats.filter(isIn).length,
    short: seats.filter((s) => s.required && !isIn(s)).length,
    total: i.watch.length,
    available: i.watch.filter((m) => !i.away.has(m.id) && !goneElsewhere.has(m.id)).length,
  };
}
