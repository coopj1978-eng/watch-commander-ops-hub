// Setting a shift up from the roll call sheet (John, Jan 2027): who to offer
// for a seat, for canteen and for another station, whose turn it is, and the
// change each press sends. It's all worked out from the sheet and the `picks`
// that come with it, so nothing's waited for. The server has the last word: it
// stops a change if somebody's in the way who wasn't on the sheet
// (backend/lib/crewChange.ts).
//
// People go by their full names, as they're read out: a watch can have two of
// the same first name.

import type { crewing } from "@/client";
import { samePerson, whoKey } from "~backend/lib/crewChange";
import { seatName, type SeatPlace } from "~backend/lib/seats";
import { isDriver, officerLevel, qualifiesFor, seatCost, seatWarning, suggestCrew, type Seat, type SeatRole } from "./autoCrew";
import { HOME_STATION, STATION_OPTIONS } from "./constants";
import { shortName } from "./shiftToday";

type Sheet = crewing.CrewSheet;
type Person = crewing.SheetPerson;

/** What pressing something does: the change to send, and what to say once it's saved. */
export interface Press {
  change: crewing.CrewChange;
  said: string;
  /** What that leaves to sort, on the line under it. */
  also?: string;
}

/** Somebody, or a seat, to choose from a list. */
export interface Offer extends Press {
  key: string;
  name: string;
  about?: string;
  /** It can be done, but: "Not BA qualified". */
  warn?: string;
}

/** Two changes as one, `first` and `then`. It's how one Undo takes back two presses. */
export function inOne(first: crewing.CrewChange, then: crewing.CrewChange): crewing.CrewChange {
  /** Each once: as the first finds it, and as the second leaves it. */
  const join = <T extends { was?: unknown }>(a: T[] = [], b: T[] = [], keyOf: (x: T) => string): T[] => {
    const found = new Map(a.map((x) => [keyOf(x), x]));
    const left = new Set(b.map(keyOf));
    return [...a.filter((x) => !left.has(keyOf(x))), ...b.map((x) => ({ ...x, was: (found.get(keyOf(x)) ?? x).was }))];
  };
  return {
    seats: join(first.seats, then.seats, seatKey).filter((x) => !samePerson(x.was, x.now)),
    detached: join(first.detached, then.detached, (d) => whoKey(d.who)),
    canteen: then.canteen ? { was: (first.canteen ?? then.canteen).was, now: then.canteen.now } : first.canteen,
    not_in: [...new Map([...(first.not_in ?? []), ...(then.not_in ?? [])].map((m) => [m.id, m])).values()],
  };
}

// ── Seats and people on the sheet ───────────────────────────────────────────

export type PumpPlace = SeatPlace & crewing.SheetSeat;

export const seatsOn = (s: Sheet): PumpPlace[] => s.pumps.flatMap((p) => p.seats.map((x) => ({ ...x, pump: p.pump })));
export const seatKey = (s: SeatPlace) => `${s.pump} ${s.role} ${s.n}`;
const justSeat = ({ pump, role, n }: SeatPlace): SeatPlace => ({ pump, role, n });

const whoOf = (p: Person): crewing.Who => (p.id ? { id: p.id } : { name: p.name });
export const personKey = (p: Person) => p.id ?? p.name;
const same = (a: Person, b: Person) => samePerson(whoOf(a), whoOf(b));
const riderOf = (s: Sheet, p: Person) => s.picks?.riders.find((r) => r.id === p.id);
const seatOf = (s: Sheet, p: Person) => seatsOn(s).find((x) => x.who && same(x.who, p));
const isIn = (x: crewing.SheetSeat) => !!x.who && !x.who.out;
/** In from another watch, or not on the hub at all. */
const visiting = (p: Person) => !p.id || !!p.from;
/** Only marked for this shift, rather than booked off, so it can be taken back from here. */
export const onlyMarked = (s: Sheet, p: Person) => s.why.some((w) => w.id === p.id && w.why === "Not in");
/** Why somebody on canteen can't do it. */
export const outWord = (s: Sheet, p: Person) => (s.detached.some((d) => same(d, p)) ? "Detached" : "Not in");

/** Everyone who's in and at the station, placed or not. */
const here = (s: Sheet): Person[] => [
  ...seatsOn(s).flatMap((x) => (x.who && !x.who.out ? [x.who] : [])),
  ...s.pumps.flatMap((p) => p.extra.filter((x) => !x.out)),
  ...s.not_placed,
];

const upper = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const list = (...words: (string | false | undefined)[]) => upper(words.filter(Boolean).join(", "));
const both = (people: Person[]) => people.map((p) => p.name).join(" and ");

// ── What they can do ────────────────────────────────────────────────────────

const OFFICER = ["Watch Commander", "Crew Commander"];

/** The skill a seat needs, as whoever has it holds it. */
const holds = (r: crewing.Rider, role: SeatRole) => (role === "driver" ? "Driver" : role === "oic" ? OFFICER[officerLevel(r)] ?? "OIC" : "BA");
/** "a Driver": what somebody in a seat isn't, when they can't do it. */
const NEEDS: Record<SeatRole, string> = { oic: "OIC qualified", driver: "a Driver", ba: "BA qualified", baeco: "BA qualified" };

const skills = (r: crewing.Rider) => list(OFFICER[officerLevel(r)] ?? (r.oic && "OIC"), isDriver(r) && "Driver", r.ba && "BA");

/** They hold the skill, or there's no knowing: somebody who isn't on the hub has no record here. */
function can(s: Sheet, p: Person, role: SeatRole): boolean {
  const r = riderOf(s, p);
  return !r || qualifiesFor(r, role);
}

const nextAway = (s: Sheet, p: Person) => !!p.id && detachedLine(s)[0]?.id === p.id;

/** Who somebody not placed is: where they're in from and who for, or what they can do. */
export function aboutSpare(s: Sheet, p: Person, role?: SeatRole): string {
  const r = riderOf(s, p);
  const skill = r && (role && qualifiesFor(r, role) ? holds(r, role) : skills(r));
  if (!visiting(p)) return list(skill, nextAway(s, p) && "next in line to be detached");
  return list(p.from, p.in_for ? `covering ${p.in_for}` : skill) || "From outside";
}

// ── A seat ──────────────────────────────────────────────────────────────────

/** Somebody who's lost their seat. The watch's own wait for another, but a visitor may not be booked to be here: then they're nowhere on the sheet. */
const unseated = (p: Person) => `${p.name} ${visiting(p) ? "is off the board" : "isn't placed now"}`;

/** Puts somebody in a seat, from wherever the sheet has them: out of the one they were in, or back from another station. */
export function putIn(s: Sheet, at: SeatPlace, was: Person | undefined, now: Person): Press {
  const had = seatOf(s, now);
  const from = had && seatKey(had) !== seatKey(at) ? had : undefined;
  const gone = s.detached.find((d) => same(d, now));
  return {
    change: {
      seats: [{ ...justSeat(at), was: was && whoOf(was), now: whoOf(now) }, ...(from ? [{ ...justSeat(from), was: whoOf(now) }] : [])],
      ...(gone && { detached: [{ who: whoOf(now), was: { to_station: gone.to } }] }),
      // They've turned up after all.
      ...(now.id && onlyMarked(s, now) && { not_in: [{ id: now.id, now: false }] }),
    },
    said: gone ? `${now.name} is back, as ${seatName(at)}` : `${now.name} is ${seatName(at)}`,
    also: [from?.required && `${seatName(from)} is empty now`, was && !was.out && !same(was, now) && unseated(was)].filter(Boolean).join(". ") || undefined,
  };
}

/** Takes somebody off their seat, and leaves it empty. */
export const takeOff = (at: SeatPlace, who: Person): Press => ({
  change: { seats: [{ ...justSeat(at), was: whoOf(who) }] },
  said: `${seatName(at)} is empty now`,
  also: who.out ? undefined : unseated(who),
});

const BA_SEATS: SeatRole[] = ["ba", "baeco"];

/**
 * Who could take a seat, best first: anyone in to cover, then whoever isn't
 * placed yet, then somebody riding in a seat that's easier to fill. Somebody at
 * another station is only offered when none of those can. Anyone not placed who
 * hasn't the skill is last, and it says so.
 */
export function seatOffers(s: Sheet, at: SeatPlace, was?: Person): Offer[] {
  const { role } = at;
  const offer = (p: Person, about: string): Offer => {
    const r = riderOf(s, p);
    return { key: personKey(p), name: p.name, about, warn: (r && seatWarning(r, role)) ?? undefined, ...putIn(s, at, was, p) };
  };
  const seat: Seat = { key: "", appliance: at.pump, role, required: true, label: "" };
  const cost = (p: Person) => { const r = riderOf(s, p); return r ? seatCost(r, seat) : 0; };
  const turns = detachedLine(s).map((t) => t.id);
  const lastHere = s.picks?.last?.seats.find((x) => seatKey(x) === seatKey(at));
  const theirs = was?.name ?? s.picks?.riders.find((r) => r.id === lastHere?.id)?.name;

  const free = s.not_placed.filter((p) => can(s, p, role));
  const covers = free.filter(visiting).sort((a, b) => Number(b.in_for === theirs) - Number(a.in_for === theirs));
  // Of two who'd do as well, whoever's nearer to being detached is left free to go.
  const own = free.filter((p) => !visiting(p)).sort((a, b) => cost(a) - cost(b) || turns.indexOf(b.id ?? "") - turns.indexOf(a.id ?? ""));
  const riding = seatsOn(s)
    .filter((x) => x.who?.id && isIn(x) && seatKey(x) !== seatKey(at) && can(s, x.who, role))
    .filter((x) => !x.required || (!BA_SEATS.includes(role) && BA_SEATS.includes(x.role)))
    .sort((a, b) => Number(a.required) - Number(b.required) || cost(a.who!) - cost(b.who!));
  const away = free.length + riding.length ? [] : s.detached.filter((d) => d.id && !d.out && can(s, d, role));
  const without = s.not_placed.filter((p) => !can(s, p, role));

  const skill = (p: Person) => { const r = riderOf(s, p); return r && holds(r, role); };
  return [
    ...covers.map((p) => offer(p, aboutSpare(s, p, role))),
    ...own.map((p) => offer(p, aboutSpare(s, p, role))),
    ...riding.map((x) => offer(x.who!, list(skill(x.who!), `now ${seatName(x)}`))),
    ...away.map((d) => offer(d, list(skill(d), d.to ? `detached to ${d.to}` : "detached"))),
    ...without.map((p) => offer(p, aboutSpare(s, p))),
  ];
}

/**
 * Who's in to cover and not placed yet, said on the gap they'd fill: the seat
 * of whoever they're in for, or the first one they can do.
 */
export function gapHints(s: Sheet): Map<string, string> {
  const hints = new Map<string, string>();
  const gaps = seatsOn(s).filter((x) => x.required && !isIn(x));
  const hadSeat = (name: string) => s.picks?.last?.seats.find((x) => s.picks?.riders.some((r) => r.id === x.id && r.name === name));
  for (const p of s.not_placed) {
    if (!p.in_for) continue;
    const fits = gaps.filter((x) => !hints.has(seatKey(x)) && can(s, p, x.role) && (!x.who || x.who.name === p.in_for));
    const last = hadSeat(p.in_for);
    const gap = fits.find((x) => x.who) ?? fits.find((x) => last && seatKey(x) === seatKey(last)) ?? fits[0];
    if (gap) hints.set(seatKey(gap), gap.who ? `Not in, but ${p.name} is covering` : `${p.name} is covering ${p.in_for}`);
  }
  return hints;
}

/** What they can do comes first. Otherwise it's in the order of the sheet. */
const ableFirst = (offers: Offer[]) => [...offers].sort((a, b) => Number(!!a.warn) - Number(!!b.warn));

/** Every other seat, for two people to swap. Into an empty one it's only a move. */
export function swapOffers(s: Sheet, at: SeatPlace, me: Person): Offer[] {
  const mine = riderOf(s, me);
  return ableFirst(seatsOn(s).filter((x) => seatKey(x) !== seatKey(at)).map((x): Offer => {
    const other = isIn(x) ? x.who : undefined;
    const theirs = other && riderOf(s, other);
    const warn = [
      mine && seatWarning(mine, x.role) && `${shortName(me.name)} isn't ${NEEDS[x.role]}`,
      theirs && seatWarning(theirs, at.role) && `${shortName(theirs.name)} isn't ${NEEDS[at.role]}`,
    ].filter(Boolean).join(", and ") || undefined;
    if (!other) return { key: seatKey(x), name: x.who?.name ?? "Empty", about: `${seatName(x)}${x.who ? ", but not in" : ""}`, warn, ...putIn(s, x, x.who, me) };
    return {
      key: seatKey(x), name: other.name, about: seatName(x), warn,
      change: { seats: [{ ...justSeat(at), was: whoOf(me), now: whoOf(other) }, { ...justSeat(x), was: whoOf(other), now: whoOf(me) }] },
      said: `${me.name} and ${other.name} have swapped`,
    };
  }));
}

/** A seat for somebody who isn't placed: the gaps, then the ones with somebody in. */
export function seatsFor(s: Sheet, p: Person): Offer[] {
  const r = riderOf(s, p);
  const offer = (x: PumpPlace): Offer => ({
    key: seatKey(x), name: seatName(x),
    about: !x.who ? (x.required ? "Empty" : "Empty, and it can ride without") : x.who.out ? `${x.who.name} isn't in` : `${x.who.name} comes off it`,
    warn: (r && seatWarning(r, x.role)) ?? undefined,
    ...putIn(s, x, x.who, p),
  });
  const seats = seatsOn(s);
  return [seats.filter((x) => !isIn(x) && x.required), seats.filter((x) => !isIn(x) && !x.required), seats.filter(isIn)]
    .flatMap((some) => ableFirst(some.map(offer)));
}

// ── The whole crew ──────────────────────────────────────────────────────────

/** Everybody who's in, each in a seat they can do. What nobody's left for stays empty. Nothing if nobody could be placed. */
export function fillCrew(s: Sheet): crewing.CrewChange | null {
  const free = s.not_placed.flatMap((p) => riderOf(s, p) ?? []);
  const empty = new Map(seatsOn(s).filter((x) => !x.who).map((x) => [seatKey(x), x]));
  const seats: Seat[] = [...empty].map(([key, x]) => ({ key, appliance: x.pump, role: x.role, required: x.required, label: x.label }));
  const { picks } = suggestCrew(seats, free);
  if (picks.length === 0) return null;
  return { seats: picks.map(({ seat, member }) => ({ ...justSeat(empty.get(seat.key)!), now: { id: member.id } })) };
}

/** Where the watch sat the last time it had this kind of shift: everyone who's in this time. Nothing if there's no such crew. */
export function copyLast(s: Sheet): crewing.CrewChange | null {
  const free = new Set(s.not_placed.map((p) => p.id));
  const empty = new Set(seatsOn(s).filter((x) => !x.who).map(seatKey));
  const seats = (s.picks?.last?.seats ?? []).filter((x) => free.has(x.id) && empty.has(seatKey(x)));
  return seats.length ? { seats: seats.map((x) => ({ ...justSeat(x), now: { id: x.id } })) } : null;
}

/** How far that got, from the sheet as it is now. */
export function howFilled(s: Sheet): Pick<Press, "said" | "also"> {
  const seats = seatsOn(s).filter((x) => x.required).length;
  if (s.short) return { said: `${seats - s.short} of ${seats} filled`, also: "What's left is marked" };
  return { said: `All ${seats} seats are filled`, also: s.canteen.length ? undefined : "Canteen's still to pick" };
}

// ── Not coming in ───────────────────────────────────────────────────────────

/** For this shift only: it isn't a sickness record. */
export const markNotIn = (p: Person, now = true): Press => ({
  change: { not_in: [{ id: p.id!, now }] },
  said: now ? `${p.name} is marked as not in` : `${p.name} is in after all`,
});

// ── Whose turn it is ────────────────────────────────────────────────────────

/** Somebody's place in line, for canteen or to be detached. */
export interface InLine {
  id: string;
  name: string;
  /** YYYY-MM-DD, the last time they did it. */
  last?: string;
  /** In from another watch, so they've no turn here. */
  from?: string;
}

const DAY = 24 * 60 * 60 * 1000;
/** "4 December", with the year if it's a long way from the shift. */
export function onDay(date: string, shiftDate: string): string {
  const far = Math.abs(Date.parse(shiftDate) - Date.parse(date)) > 300 * DAY;
  return new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(far && { year: "numeric" }), timeZone: "UTC" });
}

/** "last went 4 December", or that they haven't. One that's planned further ahead isn't a last time. */
const whenLast = (s: Sheet, t: InLine, did: string, never: string, ahead: string) =>
  !t.last ? never : t.last > s.shift_date ? `${ahead} ${onDay(t.last, s.shift_date)}` : `${did} ${onDay(t.last, s.shift_date)}`;
export const lastCanteen = (s: Sheet, t: InLine) => whenLast(s, t, "last did it", "hasn't done it yet", "down for it");
export const lastAway = (s: Sheet, t: InLine) => whenLast(s, t, "last went", "hasn't been yet", "going");

const inTurn = (turns: crewing.Turn[], people: Person[]): InLine[] =>
  turns.flatMap((t) => people.filter((p) => p.id === t.id).map((p) => ({ id: t.id, name: p.name, last: t.last })));

// ── Canteen ─────────────────────────────────────────────────────────────────

/** Every firefighter who's in, whoever's gone longest without it first, then any in from another watch. */
export function canteenLine(s: Sheet): InLine[] {
  const people = here(s);
  const own = inTurn(s.picks?.canteen ?? [], people);
  const others = people.filter((p) => p.from && riderOf(s, p)?.system_role === "FF" && !own.some((t) => t.id === p.id));
  return [...own, ...others.map((p) => ({ id: p.id!, name: p.name, from: p.from }))];
}

/** "Tom Weir and Fay Boyd are on canteen". */
export const onCanteen = (now: Person[]) => (now.length === 0 ? "Nobody's on canteen now" : `${both(now)} ${now.length === 1 ? "is" : "are"} on canteen`);

/** Who canteen should be, from now on. */
export const canteenIs = (s: Sheet, now: Person[]): Press => ({
  change: { canteen: { was: s.canteen.flatMap((c) => c.id ?? []), now: now.flatMap((p) => p.id ?? []) } },
  said: onCanteen(now),
});

// ── Detached ────────────────────────────────────────────────────────────────

/** The reason every detachment has had. The crewing board's own form can say another. */
const REASON = "Operational cover";

/** The watch's firefighters who are in and could go, whoever's gone longest without first. */
export const detachedLine = (s: Sheet): InLine[] => inTurn(s.picks?.detached ?? [], here(s));

/** The watch's Watch and Crew Commanders. They have no turn: they arrange their own. */
export const officersWhoCouldGo = (s: Sheet): Person[] => here(s).filter((p) => !p.from && officerLevel(riderOf(s, p) ?? {}) < 2);

/** Sends somebody to another station, off the seat the sheet has them in. */
export function detach(s: Sheet, who: Person, station: string): Press {
  const from = seatOf(s, who);
  return {
    change: {
      ...(from && { seats: [{ ...justSeat(from), was: whoOf(who) }] }),
      detached: [{ who: whoOf(who), now: { to_station: station, reason: REASON } }],
    },
    said: `${who.name} is detached to ${station}`,
    also: [from?.required && `${seatName(from)} is empty now`, s.canteen.some((c) => same(c, who)) && "Canteen needs somebody else"].filter(Boolean).join(". ") || undefined,
  };
}

/** They aren't going after all. That also takes the day off the detachment rota. */
export const bringBack = (s: Sheet, who: crewing.SheetDetached): Press => ({
  change: { detached: [{ who: whoOf(who), was: { to_station: who.to } }] },
  said: who.out ? `${who.name} isn't down to go now` : `${who.name} is back with ${visiting(who) ? "the crew" : `${s.watch} Watch`}`,
});

/** "B09 Maryhill" → "Maryhill", "D02 Bellshill" → "Bellshill", "E01" → "Kirkintilloch". People type stations all ways. */
export function stationOf(typed: string): string {
  const words = typed.trim().replace(/\s+/g, " ");
  const code = /\b([a-z])([0o]\d|1\d)\b/i.exec(words);
  if (!code) return words;
  const known = STATION_OPTIONS.find((o) => o.value.startsWith(`${code[1].toUpperCase()}${code[2].replace(/o/i, "0")} `));
  if (known) return known.value.slice(4);
  return words.replace(code[0], "").replace(/^[\s,:–—-]+|[\s,:–—(-]+\)?$/g, "") || words;
}

/** The stations the watch sends people to, the most used first. One spelling of each. */
export function stationsUsed(s: Sheet): string[] {
  const used = new Map<string, { name: string; times: number }>();
  for (const typed of s.picks?.stations ?? []) {
    const name = stationOf(typed);
    const had = used.get(name.toLowerCase());
    if (had) had.times += 1;
    else if (name) used.set(name.toLowerCase(), { name, times: 1 });
  }
  return [...used.values()].sort((a, b) => b.times - a.times).map((x) => x.name);
}

/** Every station there's a name for here, apart from this one. */
export const STATIONS: string[] = STATION_OPTIONS.map((o) => o.value).filter((v) => v !== HOME_STATION).map(stationOf);
