// A change to one shift's crewing board, worked out before any of it is saved.
//
// Two commanders can have the same board open. So a change says who the page
// showed in each seat as well as who should be there, and it only goes in if
// that's still so: the second of two is told who's there now, and nobody loses
// a seat to somebody who didn't know they were in it (John, Jan 2027). It's all
// of it or none of it, and it comes with the change that undoes it.
//
// No database, so the pages use the same shapes ("~backend/lib/crewChange").

import { PUMPS, SEATS, seatCrew, seatName, type Pump, type SeatPlace } from "./seats";

/** Somebody in the hub, or a name typed in for somebody who isn't. */
export interface Who {
  id?: string;
  name?: string;
}

/** Who has a seat: as the page showed it, and as it should be. Left out means nobody. */
export interface SeatChange extends SeatPlace {
  was?: Who;
  now?: Who;
}

/** At another station for the shift. */
export interface Detached {
  to_station?: string;
  reason?: string;
  notes?: string;
}

/** Somebody going to another station or, with no `now`, back from it. */
export interface DetachedChange {
  who: Who;
  was?: Detached;
  now?: Detached;
  /** Only in an undo: the rota had them down that day before this board did, so coming off the board leaves it saying this. */
  rota?: Detached;
}

/** Everyone on canteen, by id. */
export interface CanteenChange {
  was: string[];
  now: string[];
}

/** Somebody who didn't turn up, or who's in after all. */
export interface NotInChange {
  id: string;
  now: boolean;
}

export interface CrewChange {
  seats?: SeatChange[];
  /** Somebody going from a seat comes off it in `seats`. */
  detached?: DetachedChange[];
  canteen?: CanteenChange;
  not_in?: NotInChange[];
}

/** One or two people a shift, and they still ride. */
export const CANTEEN_MOST = 2;

/** Somebody on the board, as it's saved. */
export interface BoardRow {
  id: number;
  appliance: string;
  crew_role: string;
  seat?: number | null;
  user_id?: string | null;
  user_name?: string | null;
  external_name?: string | null;
  to_station?: string | null;
  notes?: string | null;
}

export interface BoardNow {
  /** In the order they're shown. */
  rows: BoardRow[];
  canteen: { id: string; name: string }[];
  not_in: string[];
  /** That day's lines on the detachment rota. They say why somebody went; the board doesn't. */
  records: { id: string; to_station?: string | null; reason?: string | null; notes?: string | null }[];
}

export type Place = { seat: SeatPlace } | { detached: Detached };

/** What to save. */
export interface CrewPlan {
  /** Lines that go. */
  off: number[];
  /** Somebody who moves gets a new line, and this one goes: a page that still shows them on it can't take them off where they are now. */
  move: { row: number; to: Place }[];
  /** Lines saved before seats had numbers, which get the one they're shown in. */
  number: { row: number; n: number }[];
  /** People who weren't on the board. */
  on: { who: Who; to: Place }[];
  /** What the detachment rota should say for that day about everyone who's going or back: with no `to`, nothing. */
  rota: { who: Who; to?: Detached }[];
  canteen: { on: string[]; off: string[] };
  not_in: { on: string[]; off: string[] };
  /** Who went from where to where, for the activity log. */
  moved: (Who & { from?: string; to?: string })[];
  /** Sent back, it puts everything as it was. Empty when it was like this already. */
  undo: CrewChange;
}

/** It can't go in as the board is now. The words say who or what's in the way. */
export class Stopped extends Error {}

const PLACES: SeatPlace[] = PUMPS.flatMap((pump) => SEATS[pump].map(({ role, n }) => ({ pump, role, n })));
const keyOf = (s: SeatPlace) => `${s.pump} ${s.role} ${s.n}`;
const tidy = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** One person: their id or, when a name's all there is, the name. */
export const whoKey = (w: Who): string => (w.id ? `#${w.id}` : tidy(w.name));
export const samePerson = (a: Who | undefined, b: Who | undefined): boolean => (a && b ? whoKey(a) === whoKey(b) : !a && !b);

const sameStation = (a: Detached, b: Detached) => tidy(a.to_station) === tidy(b.to_station);
const toWhere = (d: Detached) => (d.to_station ? ` to ${d.to_station}` : "");
export const whoIs = (r: BoardRow): Who => (r.user_id ? { id: r.user_id } : { name: r.external_name ?? "" });

/** Who's in each seat. */
function rowsIn(rows: BoardRow[]): Map<string, BoardRow> {
  const at = new Map<string, BoardRow>();
  for (const pump of PUMPS) {
    const { seated } = seatCrew(rows.filter((r) => r.appliance === pump), SEATS[pump]);
    SEATS[pump].forEach(({ role, n }, i) => { const row = seated[i]; if (row) at.set(keyOf({ pump, role, n }), row); });
  }
  return at;
}

/** A seat of that name on a pump: one that's free, or the first when none is. */
export function seatFor(rows: BoardRow[], pump: Pump, role: string): SeatPlace | undefined {
  const all = PLACES.filter((s) => s.pump === pump && s.role === role);
  const taken = rowsIn(rows);
  return all.find((s) => !taken.has(keyOf(s))) ?? all[0];
}

/** Every seat, and who's in it. */
export const seatsNow = (rows: BoardRow[]): (SeatPlace & { who?: Who })[] => {
  const at = rowsIn(rows);
  return PLACES.map((s) => { const row = at.get(keyOf(s)); return { ...s, who: row && whoIs(row) }; });
};

type Seats = Map<string, Who>;
type Away = Map<string, { who: Who; to: Detached }>;

/** Where somebody is: one place, or nowhere. */
function placeOf(w: Who, seats: Seats, away: Away): Place | undefined {
  const seat = PLACES.find((s) => samePerson(seats.get(keyOf(s)), w));
  const gone = away.get(whoKey(w));
  return seat ? { seat } : gone && { detached: gone.to };
}
const inWords = (p: Place | undefined) => p && ("seat" in p ? seatName(p.seat) : p.detached.to_station ?? "Detached");

/** Sends somebody to another station from wherever they are now, for a page that only says who and where. */
export function sendTo({ rows }: BoardNow, who: Who, now: Detached): CrewChange {
  const line = rows.find((r) => r.appliance === "detached" && samePerson(whoIs(r), who));
  return {
    seats: seatsNow(rows).filter((s) => samePerson(s.who, who)).map(({ who: was, ...seat }) => ({ ...seat, was })),
    detached: [{ who, was: line && { to_station: line.to_station ?? undefined }, now }],
  };
}

export function planChange(board: BoardNow, change: CrewChange): CrewPlan {
  const names = new Map(board.rows.map((r) => [whoKey(whoIs(r)), r.user_name ?? r.external_name ?? "Somebody"]));
  const nameOf = (w: Who) => names.get(whoKey(w)) ?? w.name ?? "Somebody";

  // As it is.
  const rowIn = rowsIn(board.rows);
  const seatOfRow = new Map([...rowIn].map(([seat, row]) => [row.id, seat]));
  const wereIn: Seats = new Map([...rowIn].map(([seat, row]) => [seat, whoIs(row)]));
  const wereAway: Away = new Map(board.rows.filter((r) => r.appliance === "detached")
    .map((r) => [whoKey(whoIs(r)), { who: whoIs(r), to: { to_station: r.to_station ?? undefined, notes: r.notes ?? undefined } }]));
  const onRota = (w: Who): Detached | undefined => {
    const r = board.records.find((x) => x.id === w.id);
    return r && { to_station: r.to_station ?? undefined, reason: r.reason ?? undefined, notes: r.notes ?? undefined };
  };

  // As it should be.
  const seats: Seats = new Map(wereIn);
  const away: Away = new Map(wereAway);
  for (const c of change.seats ?? []) {
    const seat = keyOf(c);
    if (!PLACES.some((s) => keyOf(s) === seat)) throw new Stopped("That seat isn't on the board.");
    const here = wereIn.get(seat);
    if (samePerson(here, c.now)) continue;
    if (here && !samePerson(here, c.was)) throw new Stopped(`${nameOf(here)} is already down for ${seatName(c)}.`);
    if (c.now) seats.set(seat, c.now);
    else seats.delete(seat);
  }
  /** Everyone who's going or back. */
  const trips = new Map<string, DetachedChange>();
  for (const d of change.detached ?? []) {
    const { who, was, now } = d;
    const here = wereAway.get(whoKey(who))?.to;
    if (!here && !now) continue;
    // Two commanders had the same idea. One who could see them there is changing why they've gone.
    if (here && now && !was && sameStation(here, now)) continue;
    if (here && !(was && sameStation(here, was))) throw new Stopped(`${nameOf(who)} is already detached${toWhere(here)}.`);
    const seat = now && PLACES.find((s) => samePerson(seats.get(keyOf(s)), who));
    if (seat) throw new Stopped(`${nameOf(who)} is already down for ${seatName(seat)}.`);
    if (now) away.set(whoKey(who), { who, to: now });
    else away.delete(whoKey(who));
    trips.set(whoKey(who), d);
  }

  // Nobody's in two places.
  for (const c of change.seats ?? []) {
    if (!c.now) continue;
    const other = PLACES.find((s) => keyOf(s) !== keyOf(c) && samePerson(seats.get(keyOf(s)), c.now));
    if (other) throw new Stopped(`${nameOf(c.now)} is already down for ${seatName(other)}.`);
    const gone = away.get(whoKey(c.now));
    if (gone) throw new Stopped(`${nameOf(c.now)} is detached${toWhere(gone.to)}.`);
  }

  const plan: CrewPlan = {
    off: [], move: [], number: [], on: [], rota: [],
    canteen: { on: [], off: [] }, not_in: { on: [], off: [] }, moved: [], undo: {},
  };

  // Which lines that takes. Anybody it doesn't mention stays as they are, and so
  // does somebody left over on a pump with no seat to be in: a person sorts that.
  const asked = new Set([...(change.seats ?? []).flatMap((c) => (c.now ? [whoKey(c.now)] : [])), ...trips.keys()]);
  const stays = (r: BoardRow) => {
    const w = whoIs(r), seat = seatOfRow.get(r.id);
    if (seat) return samePerson(seats.get(seat), w);
    return !(r.appliance === "detached" ? trips : asked).has(whoKey(w));
  };
  const settled = new Set<string>();
  for (const r of board.rows.filter(stays)) {
    settled.add(whoKey(whoIs(r)));
    const seat = PLACES.find((s) => keyOf(s) === seatOfRow.get(r.id));
    if (seat && !r.seat) plan.number.push({ row: r.id, n: seat.n });
  }
  for (const r of board.rows.filter((row) => !stays(row))) {
    const w = whoIs(r);
    const to = settled.has(whoKey(w)) ? undefined : placeOf(w, seats, away);
    if (to) plan.move.push({ row: r.id, to });
    else plan.off.push(r.id);
    settled.add(whoKey(w));
  }
  for (const w of [...seats.values(), ...[...away.values()].map((g) => g.who)]) {
    const to = placeOf(w, seats, away);
    if (to && !settled.has(whoKey(w))) plan.on.push({ who: w, to });
    settled.add(whoKey(w));
  }

  // What's different, and how to put it back.
  const seatsBack = PLACES.flatMap((s): SeatChange[] => {
    const was = seats.get(keyOf(s)), now = wereIn.get(keyOf(s));
    return samePerson(was, now) ? [] : [{ ...s, was, now }];
  });
  const awayBack = [...trips].map(([person, { who, rota }]): DetachedChange => {
    const was = wereAway.get(person)?.to, now = away.get(person)?.to, record = onRota(who);
    plan.rota.push({ who, to: now ?? rota });
    if (!was) return { who, was: now, rota: record };
    // The board says where they went, and the rota why.
    return { who, was: now, now: { to_station: was.to_station ?? record?.to_station, reason: record?.reason, notes: record?.notes ?? was.notes } };
  });
  if (seatsBack.length) plan.undo.seats = seatsBack;
  if (awayBack.length) plan.undo.detached = awayBack;
  const people = new Map([...seatsBack.flatMap((s) => [s.now, s.was]), ...awayBack.map((d) => d.who)].flatMap((w) => (w ? [[whoKey(w), w] as const] : [])));
  plan.moved = [...people.values()].map((w) => ({
    ...w, from: inWords(placeOf(w, wereIn, wereAway)), to: inWords(placeOf(w, seats, away)),
  }));

  if (change.canteen) {
    const { was, now } = change.canteen;
    const here = board.canteen.map((c) => c.id);
    const unseen = board.canteen.find((c) => !now.includes(c.id) && !was.includes(c.id));
    if (unseen) throw new Stopped(`${unseen.name} is already on canteen.`);
    // Only what's different from what they saw: somebody who's come off it since stays off.
    const on = [...new Set(now)].filter((id) => !was.includes(id) && !here.includes(id));
    const off = here.filter((id) => !now.includes(id));
    const then = [...here.filter((id) => !off.includes(id)), ...on];
    if (on.length && then.length > CANTEEN_MOST) throw new Stopped("Canteen takes one or two people.");
    plan.canteen = { on, off };
    if (on.length || off.length) plan.undo.canteen = { was: then, now: here };
  }
  for (const { id, now } of change.not_in ?? []) {
    const was = board.not_in.includes(id);
    if (was === now) continue;
    (now ? plan.not_in.on : plan.not_in.off).push(id);
    (plan.undo.not_in ??= []).push({ id, now: was });
  }
  return plan;
}
