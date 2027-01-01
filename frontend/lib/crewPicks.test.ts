import { describe, expect, it } from "vitest";
import type { crewing } from "@/client";
import { planChange, type BoardNow, type BoardRow, type CrewChange, type Place } from "~backend/lib/crewChange";
import { rollCall } from "~backend/lib/rollCall";
import { PUMPS, SEATS, type Pump, type SeatPlace, type SeatRole } from "~backend/lib/seats";
import {
  bringBack, canteenIs, canteenLine, copyLast, detach, detachedLine, fillCrew, gapHints, howFilled, inOne, lastAway, lastCanteen, markNotIn, officersWhoCouldGo, onDay,
  outWord, personKey, putIn, seatKey, seatOffers, seatsFor, seatsOn, stationOf, stationsUsed, swapOffers, takeOff, type Press,
} from "./crewPicks";

// The sheet here is the one the server makes, and a press is saved the way the
// server saves it, so these say what really happens when something's pressed.

type Can = Partial<Pick<crewing.Rider, "ba" | "driver_lgv" | "driver_erd" | "oic">>;
interface Crew extends Can { name: string; role?: string; watch?: string }
const DRIVES: Can = { driver_lgv: true, driver_erd: true };
const CREW: Record<string, Crew> = {
  evan: { name: "Evan Shaw", role: "WC", oic: true }, neil: { name: "Neil Lawson", role: "CC", oic: true },
  tom: { name: "Tom Weir", ...DRIVES }, dan: { name: "Dan Kerr", ...DRIVES },
  amy: { name: "Amy Reid" }, ben: { name: "Ben Muir" }, fay: { name: "Fay Boyd" }, lee: { name: "Lee Hope" }, max: { name: "Max Bell" },
  hugh: { name: "Hugh Lamb", ba: false, driver_lgv: true },
  // In from other watches.
  ed: { name: "Ed Reid", watch: "Amber" }, isla: { name: "Isla Kidd", watch: "Red" },
};
const OWN = Object.keys(CREW).filter((id) => !CREW[id].watch);

interface Day {
  rows: BoardRow[];
  canteen: string[];
  not_in: string[];
  away: Record<string, string>;
  covers: { id?: string; name: string; inFor?: string }[];
  picks: Partial<crewing.SheetPicks>;
}
const seat = (pump: Pump, role: SeatRole, n = 1): SeatPlace => ({ pump, role, n });
const P1 = { oic: seat("b10p1", "oic"), driver: seat("b10p1", "driver"), ba1: seat("b10p1", "ba"), ba2: seat("b10p1", "ba", 2), eco: seat("b10p1", "baeco") };
const P2 = { oic: seat("b10p2", "oic"), driver: seat("b10p2", "driver"), ba1: seat("b10p2", "ba"), ba2: seat("b10p2", "ba", 2), eco: seat("b10p2", "baeco") };

let next = 0;
const line = (who: string, at: SeatPlace | string): BoardRow => ({
  id: ++next,
  ...(CREW[who] ? { user_id: who, user_name: CREW[who].name } : { external_name: who }),
  ...(typeof at === "string" ? { appliance: "detached", crew_role: "detached", seat: null, to_station: at } : { appliance: at.pump, crew_role: at.role, seat: at.n }),
});
const day = (seats: [string, SeatPlace | string][] = [], more: Partial<Day> = {}): Day =>
  ({ rows: seats.map(([who, at]) => line(who, at)), canteen: [], not_in: [], away: {}, covers: [], picks: {}, ...more });

const rider = (id: string): crewing.Rider => {
  const { name, role = "FF", ba = true, driver_lgv = false, driver_erd = false, oic = false } = CREW[id];
  return { id, name, system_role: role, ba, driver_lgv, driver_erd, oic };
};
function sheetOf(d: Day): crewing.CrewSheet {
  const visitors = Object.keys(CREW).filter((id) => CREW[id].watch && (d.rows.some((r) => r.user_id === id) || d.covers.some((c) => c.id === id)));
  const away = new Map(Object.entries(d.away).map(([id, why]) => [id, { why: why as crewing.SheetReason["why"] }] as const));
  for (const id of d.not_in) if (!away.has(id)) away.set(id, { why: "Not in" });
  const ff = OWN.filter((id) => !CREW[id].role).map((id) => ({ id }));
  return {
    watch: "Blue", shift_date: "2026-12-31", shift_type: "2nd Day", at: "2026-12-31T07:58:00Z",
    picks: { riders: [...OWN, ...visitors].map(rider), canteen: ff, detached: ff, stations: [], ...d.picks },
    ...rollCall({
      watch: OWN.map((id) => ({ id, name: CREW[id].name })),
      board: d.rows, canteen: d.canteen.map((id) => ({ user_id: id, user_name: CREW[id].name })), away, covers: d.covers,
      fromWatch: new Map(visitors.map((id) => [id, CREW[id].watch!])),
    }),
  };
}

const boardOf = (d: Day): BoardNow => ({ rows: d.rows, canteen: d.canteen.map((id) => ({ id, name: CREW[id].name })), not_in: d.not_in, records: [] });
const putAt = (r: BoardRow, to: Place): BoardRow => ({ ...r, ...line("x", "seat" in to ? to.seat : to.detached.to_station ?? ""), id: r.id, external_name: r.external_name });
function save(d: Day, change: CrewChange): { day: Day; undo: CrewChange } {
  const plan = planChange(boardOf(d), change);
  const rows = d.rows.filter((r) => !plan.off.includes(r.id)).map((r) => { const to = plan.move.find((m) => m.row === r.id)?.to; return to ? putAt(r, to) : r; });
  for (const { who, to } of plan.on) rows.push(putAt(line(who.id ?? who.name!, ""), to));
  return {
    undo: plan.undo,
    day: {
      ...d, rows,
      canteen: [...d.canteen.filter((id) => !plan.canteen.off.includes(id)), ...plan.canteen.on],
      not_in: [...d.not_in.filter((id) => !plan.not_in.off.includes(id)), ...plan.not_in.on],
    },
  };
}
const pressed = (d: Day, p: Press) => sheetOf(save(d, p.change).day);
/** "BA1 on B10P2: Amy Reid". */
const seated = (s: crewing.CrewSheet) => seatsOn(s).flatMap((x) => (x.who ? [`${x.label} on ${x.pump.toUpperCase()}: ${x.who.name}`] : []));
const offered = (d: Day, at: SeatPlace) => { const s = sheetOf(d); return seatOffers(s, at, seatsOn(s).find((x) => seatKey(x) === seatKey(at))?.who); };
const inWords = (offers: { name: string; about?: string; warn?: string }[]) => offers.map((o) => [o.name, o.about, o.warn].filter(Boolean).join(" | "));

/** Everybody riding but the last few, as on a day with a gap or two. */
const FULL: [string, SeatPlace][] = [
  ["evan", P1.oic], ["tom", P1.driver], ["amy", P1.ba1], ["ben", P1.ba2], ["isla", P1.eco],
  ["neil", P2.oic], ["dan", P2.driver], ["ed", P2.ba1], ["fay", P2.ba2],
];
const without = (...who: string[]) => FULL.filter(([w]) => !who.includes(w));
const IN_FOR_MAX = { away: { max: "TOIL" }, covers: [{ id: "ed", name: "Ed Reid", inFor: "Max Bell" }] };

describe("who could take a seat", () => {
  it("is whoever's in to cover, then anyone not placed, and says who hasn't the skill", () => {
    const d = day(without("ed"), IN_FOR_MAX);
    expect(inWords(offered(d, P2.ba1))).toEqual([
      "Ed Reid | Amber Watch, covering Max Bell",
      "Lee Hope | BA",
      "Hugh Lamb | Not BA qualified",
    ]);
    const s = pressed(d, offered(d, P2.ba1)[0]);
    expect(seated(s)).toContain("BA1 on B10P2: Ed Reid");
    expect(s.short).toBe(0);
    expect(offered(d, P2.ba1)[0].said).toBe("Ed Reid is BA1 on B10P2");
  });

  it("says who's next to be detached, and of two who'd both do leaves them free to go", () => {
    const d = day([], { picks: { detached: ["lee", "amy", "ben"].map((id) => ({ id })) } });
    const names = inWords(offered(d, P2.ba1)).slice(0, 5);
    expect(names.indexOf("Lee Hope | BA, next in line to be detached")).toBeGreaterThan(names.indexOf("Ben Muir | BA"));
  });

  it("is somebody riding in a seat that's easier to fill when nobody's free to", () => {
    const d = day([...without("tom", "ed"), ["tom", P2.ba1]], { away: { max: "TOIL" } });
    const offers = offered(d, P1.driver);
    // Hugh has passed LGV only. Dan drives the other pump, so taking him would only move the gap.
    expect(inWords(offers)).toEqual(["Tom Weir | Driver, now BA1 on B10P2", "Lee Hope | BA | Not a Driver (hasn't passed ERD)", "Hugh Lamb | Passed LGV but not ERD, so not a Driver yet"]);
    expect(offers[0].also).toBe("BA1 on B10P2 is empty now");
    expect(seated(pressed(d, offers[0]))).toContain("Driver on B10P1: Tom Weir");
  });

  it("empties the seat B10P2 can ride without first, and doesn't call that a gap", () => {
    const d = day([...without("fay"), ["fay", P2.eco]], { away: { max: "TOIL", lee: "Sick", hugh: "Sick" } });
    const [fay] = offered(d, P2.ba2);
    expect(inWords([fay])).toEqual(["Fay Boyd | BA, now BA ECO on B10P2"]);
    expect(fay.also).toBeUndefined();
  });

  it("is somebody at another station only when nobody's free", () => {
    const d = day([...without("fay"), ["lee", "Maryhill"]], { away: { max: "TOIL", hugh: "Sick" } });
    expect(inWords(offered(d, P2.ba2))).toEqual(["Fay Boyd | BA"]);
    const gone = day([...without("fay"), ["lee", "Maryhill"]], { away: { max: "TOIL", hugh: "Sick", fay: "Sick" } });
    const [lee] = offered(gone, P2.ba2);
    expect(inWords([lee])).toEqual(["Lee Hope | BA, detached to Maryhill"]);
    expect(lee.said).toBe("Lee Hope is back, as BA2 on B10P2");
    const s = pressed(gone, lee);
    expect(seated(s)).toContain("BA2 on B10P2: Lee Hope");
    expect(s.detached).toEqual([]);
  });

  it("takes the seat of somebody who didn't turn up", () => {
    const d = day(FULL, { not_in: ["evan"], away: { max: "TOIL" } });
    const s = sheetOf(d);
    expect(seatsOn(s)[0].who).toMatchObject({ name: "Evan Shaw", out: true });
    // Neil's already in charge of the other pump, and nobody else can be.
    expect(inWords(offered(d, P1.oic))).toEqual(["Lee Hope | BA | Not OIC qualified", "Hugh Lamb | Not OIC qualified"]);
    const after = pressed(d, offered(d, P1.oic)[0]);
    expect(seated(after)[0]).toBe("OIC on B10P1: Lee Hope");
    expect(after.off.map((p) => p.name)).toEqual(["Evan Shaw", "Max Bell"]);
  });

  it("knows nothing of what a typed name can do, so doesn't say they can't", () => {
    const d = day(without("ed"), { away: { max: "TOIL", lee: "Sick", hugh: "Sick" }, covers: [{ name: "J Park", inFor: "Max Bell" }] });
    expect(inWords(offered(d, P2.ba1))).toEqual(["J Park | Covering Max Bell"]);
    expect(seated(pressed(d, offered(d, P2.ba1)[0]))).toContain("BA1 on B10P2: J Park");
  });
});

describe("what a gap says", () => {
  const last = { date: "2026-12-23", seats: [{ ...P2.ba2, id: "max" }] };
  const hints = (d: Day) => Object.fromEntries(gapHints(sheetOf(d)));

  it("names whoever's in to cover, on the seat of whoever they're in for", () => {
    expect(hints(day(without("ed", "fay"), { ...IN_FOR_MAX, picks: { last } }))).toEqual({ [seatKey(P2.ba2)]: "Ed Reid is covering Max Bell" });
    // No knowing where Max sat: the first one Ed can do.
    expect(hints(day(without("ed", "fay", "tom"), IN_FOR_MAX))).toEqual({ [seatKey(P2.ba1)]: "Ed Reid is covering Max Bell" });
    expect(hints(day(FULL, IN_FOR_MAX))).toEqual({});
  });

  it("says so when they're still down for the seat themselves", () => {
    const d = day([...without("ed"), ["max", P2.ba1]], IN_FOR_MAX);
    expect(hints(d)).toEqual({ [seatKey(P2.ba1)]: "Not in, but Ed Reid is covering" });
  });
});

describe("swapping seats", () => {
  it("lists every other seat in order, and says who can't do the other's job", () => {
    const d = day(without("fay"));
    const offers = swapOffers(sheetOf(d), P1.driver, { id: "tom", name: "Tom Weir" });
    expect(inWords(offers)).toEqual([
      "Dan Kerr | Driver on B10P2",
      "Empty | BA2 on B10P2",
      "Empty | BA ECO on B10P2",
      "Evan Shaw | OIC on B10P1 | Tom W isn't OIC qualified, and Evan S isn't a Driver",
      "Amy Reid | BA1 on B10P1 | Amy R isn't a Driver",
      "Ben Muir | BA2 on B10P1 | Ben M isn't a Driver",
      "Isla Kidd | BA ECO on B10P1 | Isla K isn't a Driver",
      "Neil Lawson | OIC on B10P2 | Tom W isn't OIC qualified, and Neil L isn't a Driver",
      "Ed Reid | BA1 on B10P2 | Ed R isn't a Driver",
    ]);
    const dan = offers.find((o) => o.name === "Dan Kerr")!;
    expect(dan.said).toBe("Tom Weir and Dan Kerr have swapped");
    expect(seated(pressed(d, dan))).toEqual(expect.arrayContaining(["Driver on B10P1: Dan Kerr", "Driver on B10P2: Tom Weir"]));
    const into = offers.find((o) => o.about === "BA2 on B10P2")!;
    expect(into).toMatchObject({ said: "Tom Weir is BA2 on B10P2", also: "Driver on B10P1 is empty now" });
  });

  it("moves into the seat of somebody who isn't in, and they come off it", () => {
    const d = day(FULL, { not_in: ["dan"] });
    const s = sheetOf(d);
    const dan = swapOffers(s, P1.ba1, { id: "amy", name: "Amy Reid" }).find((o) => o.name === "Dan Kerr")!;
    expect(dan).toMatchObject({ about: "Driver on B10P2, but not in", said: "Amy Reid is Driver on B10P2", also: "BA1 on B10P1 is empty now" });
    expect(seated(pressed(d, dan)).filter((x) => /Amy|Dan/.test(x))).toEqual(["Driver on B10P2: Amy Reid"]);
  });
});

describe("a seat for somebody who isn't placed", () => {
  it("is a gap first, then one that somebody comes off: what they can do before what they can't", () => {
    const d = day(without("fay"), { away: { max: "TOIL" } });
    const offers = seatsFor(sheetOf(d), { id: "lee", name: "Lee Hope" });
    expect(inWords(offers).slice(0, 3)).toEqual(["BA2 on B10P2 | Empty", "BA ECO on B10P2 | Empty, and it can ride without", "BA1 on B10P1 | Amy Reid comes off it"]);
    expect(inWords(offers).slice(-4)).toEqual([
      "OIC on B10P1 | Evan Shaw comes off it | Not OIC qualified", "Driver on B10P1 | Tom Weir comes off it | Not a Driver (hasn't passed ERD)",
      "OIC on B10P2 | Neil Lawson comes off it | Not OIC qualified", "Driver on B10P2 | Dan Kerr comes off it | Not a Driver (hasn't passed ERD)",
    ]);
    const amy = offers.find((o) => o.name === "BA1 on B10P1")!;
    expect(amy).toMatchObject({ said: "Lee Hope is BA1 on B10P1", also: "Amy Reid isn't placed now" });
    expect(pressed(d, amy).not_placed.map((p) => p.name)).toContain("Amy Reid");
  });

  it("says a visitor is off the board, as they may not be booked to be here", () => {
    const into = (d: Day, at: string) => seatsFor(sheetOf(d), { id: "lee", name: "Lee Hope" }).find((o) => o.name === at)!;
    expect(into(day(FULL), "BA ECO on B10P1").also).toBe("Isla Kidd is off the board");
    expect(into(day([["J Park", P1.ba1]]), "BA1 on B10P1").also).toBe("J Park is off the board");
    const booked = day([["ed", P1.ba1]], IN_FOR_MAX);
    expect(into(booked, "BA1 on B10P1").also).toBe("Ed Reid is off the board");
    expect(pressed(booked, into(booked, "BA1 on B10P1")).not_placed.map((p) => p.name)).toContain("Ed Reid");
  });

  it("is left empty when somebody's only taken off", () => {
    const d = day(FULL);
    const off = takeOff(P1.ba1, { id: "amy", name: "Amy Reid" });
    expect(off).toMatchObject({ said: "BA1 on B10P1 is empty now", also: "Amy Reid isn't placed now" });
    expect(pressed(d, off)).toMatchObject({ riding: 8, short: 1 });
  });
});

describe("the whole crew in one press", () => {
  it("fills the seats from who's in, and leaves what nobody can do", () => {
    const d = day([], { away: { dan: "Sick", max: "TOIL" }, covers: IN_FOR_MAX.covers });
    const s = pressed(d, { change: fillCrew(sheetOf(d))!, said: "" });
    expect(seated(s)).toEqual(expect.arrayContaining(["OIC on B10P1: Evan Shaw", "OIC on B10P2: Neil Lawson", "Driver on B10P1: Tom Weir"]));
    // One Driver in, and Hugh can't wear BA or drive yet.
    expect(seatsOn(s).filter((x) => x.required && !x.who).map(seatKey)).toEqual([seatKey(P2.driver)]);
    expect(howFilled(s)).toEqual({ said: "8 of 9 filled", also: "What's left is marked" });
    expect(s.not_placed.map((p) => p.name)).toEqual(["Hugh Lamb"]);
  });

  it("only says all of them are filled when they are", () => {
    expect(howFilled(sheetOf(day(FULL)))).toEqual({ said: "All 9 seats are filled", also: "Canteen's still to pick" });
    expect(howFilled(sheetOf(day(FULL, { canteen: ["tom"] })))).toEqual({ said: "All 9 seats are filled" });
  });

  it("can't be done when nobody's in", () => {
    expect(fillCrew(sheetOf(day([], { away: Object.fromEntries(OWN.map((id) => [id, "Leave"])) })))).toBeNull();
  });

  it("puts everyone back where they were last time, if they're in", () => {
    const last = { date: "2026-12-23", seats: [{ ...P1.oic, id: "evan" }, { ...P1.driver, id: "tom" }, { ...P2.ba1, id: "max" }, { ...P2.ba2, id: "fay" }] };
    const d = day([["fay", "Maryhill"]], { ...IN_FOR_MAX, picks: { last } });
    // Max is off and Fay's at Maryhill.
    expect(seated(pressed(d, { change: copyLast(sheetOf(d))!, said: "" }))).toEqual(["OIC on B10P1: Evan Shaw", "Driver on B10P1: Tom Weir"]);
    expect(copyLast(sheetOf(day()))).toBeNull();
  });
});

describe("not coming in", () => {
  it("marks them for the shift, and can be taken back", () => {
    const d = day(FULL);
    const evan = { id: "evan", name: "Evan Shaw" };
    expect(markNotIn(evan).said).toBe("Evan Shaw is marked as not in");
    const marked = save(d, markNotIn(evan).change).day;
    expect(sheetOf(marked)).toMatchObject({ riding: 8, short: 1, why: [{ id: "evan", why: "Not in" }] });
    expect(pressed(marked, markNotIn(evan, false))).toMatchObject({ riding: 9, short: 0 });
  });

  it("and whoever takes the seat are undone together", () => {
    const d = day(FULL, { away: { max: "TOIL" } });
    const marked = save(d, markNotIn({ id: "evan", name: "Evan Shaw" }).change);
    const offer = offered(marked.day, P1.oic).find((o) => o.name === "Neil Lawson") ?? offered(marked.day, P1.oic)[0];
    const filled = save(marked.day, offer.change);
    expect(seated(sheetOf(filled.day))[0]).toBe("OIC on B10P1: Lee Hope");
    const back = save(filled.day, inOne(filled.undo, marked.undo)).day;
    expect(sheetOf(back)).toMatchObject({ riding: 9, short: 0, why: [{ id: "max", why: "TOIL" }] });
    expect(seated(sheetOf(back))).toEqual(seated(sheetOf(d)));
  });

  it("puts a typed name back too, though they're nowhere on the sheet by then", () => {
    const d = day([...without("amy"), ["J Park", P1.ba1]]);
    const off = save(d, takeOff(P1.ba1, { name: "J Park" }).change);
    const filled = save(off.day, putIn(sheetOf(off.day), P1.ba1, undefined, { id: "amy", name: "Amy Reid" }).change);
    const undo = inOne(filled.undo, off.undo);
    expect(undo.seats).toEqual([{ ...P1.ba1, was: { id: "amy" }, now: { name: "J Park" } }]);
    expect(seated(sheetOf(save(filled.day, undo).day))).toEqual(seated(sheetOf(d)));
  });

  it("doesn't empty the seat when the same visitor's picked for it again: they're in after all", () => {
    const d = day(FULL, { not_in: ["isla"] });
    const s = sheetOf(d);
    const again = putIn(s, P1.eco, seatsOn(s).find((x) => seatKey(x) === seatKey(P1.eco))!.who, { id: "isla", name: "Isla Kidd" });
    expect(again).toMatchObject({ said: "Isla Kidd is BA ECO on B10P1", also: undefined });
    const after = pressed(d, again);
    expect(after).toMatchObject({ riding: 9, short: 0, why: [] });
    expect(seated(after)).toEqual(seated(s));
  });
});

describe("two changes as one", () => {
  const amy = { id: "amy" }, ben = { id: "ben" };
  it("is as the first finds it, and as the second leaves it", () => {
    expect(inOne(
      { seats: [{ ...P1.ba1, was: amy, now: ben }, { ...P1.ba2, was: ben }], canteen: { was: ["tom"], now: [] }, not_in: [{ id: "amy", now: true }] },
      { seats: [{ ...P1.ba1, was: ben, now: amy }, { ...P1.ba2, now: amy }], canteen: { was: [], now: ["fay"] }, not_in: [{ id: "amy", now: false }, { id: "ben", now: true }] },
    )).toMatchObject({
      // BA1 ends up as it was, so there's nothing to change there.
      seats: [{ ...P1.ba2, was: ben, now: amy }],
      canteen: { was: ["tom"], now: ["fay"] },
      not_in: [{ id: "amy", now: false }, { id: "ben", now: true }],
    });
    expect(inOne({ canteen: { was: ["tom"], now: [] } }, {}).canteen).toEqual({ was: ["tom"], now: [] });
    expect(inOne({ detached: [{ who: amy, was: { to_station: "Calton" }, now: { to_station: "Maryhill" } }] }, { detached: [{ who: amy, was: { to_station: "Maryhill" }, rota: { to_station: "Govan" } }] }).detached)
      .toEqual([{ who: amy, was: { to_station: "Calton" }, rota: { to_station: "Govan" } }]);
  });
});

describe("canteen", () => {
  const turns = ["max", "fay", "tom", "amy"].map((id, i) => ({ id, last: ["2026-12-01", "2026-12-04", "2026-12-18", undefined][i] }));
  it("is a firefighter who's in, whoever's gone longest without first", () => {
    const s = sheetOf(day([...without("ben"), ["ben", "Maryhill"]], { away: { max: "TOIL" }, picks: { canteen: turns } }));
    // Max is off and Ben's at Maryhill. Ed and Isla are in from other watches, so they've no turn here.
    expect(canteenLine(s).map((t) => t.name)).toEqual(["Fay Boyd", "Tom Weir", "Amy Reid", "Isla Kidd", "Ed Reid"]);
  });

  it("says when they last did it", () => {
    const s = sheetOf(day());
    const last = (date?: string) => lastCanteen(s, { id: "x", name: "X", last: date });
    expect(last("2026-12-18")).toBe("last did it 18 December");
    expect(last("2025-12-18")).toBe("last did it 18 December 2025");
    expect(last("2027-01-02")).toBe("down for it 2 January");
    expect(last()).toBe("hasn't done it yet");
    expect(lastAway(s, { id: "x", name: "X", last: "2026-12-04" })).toBe("last went 4 December");
    expect(onDay("2026-12-31", "2027-01-01")).toBe("31 December");
  });

  it("is one or two, and can be changed", () => {
    const d = day(FULL);
    const one = canteenIs(sheetOf(d), [{ id: "fay", name: "Fay Boyd" }]);
    expect(one.said).toBe("Fay Boyd is on canteen");
    const two = save(d, one.change).day;
    const both = canteenIs(sheetOf(two), [{ id: "fay", name: "Fay Boyd" }, { id: "tom", name: "Tom Weir" }]);
    expect(both.said).toBe("Fay Boyd and Tom Weir are on canteen");
    expect(pressed(two, both).canteen.map((p) => p.name)).toEqual(["Fay Boyd", "Tom Weir"]);
    expect(pressed(two, canteenIs(sheetOf(two), [])).canteen).toEqual([]);
  });
});

describe("another station", () => {
  it("is offered to firefighters in turn, then the watch's officers, never anyone in from another watch", () => {
    const s = sheetOf(day([...without("fay"), ["fay", "Maryhill"]], { away: { max: "TOIL" }, picks: { detached: ["fay", "max", "lee", "amy"].map((id) => ({ id })) } }));
    expect(detachedLine(s).map((t) => t.name)).toEqual(["Lee Hope", "Amy Reid"]);
    expect(officersWhoCouldGo(s).map((p) => p.name)).toEqual(["Evan Shaw", "Neil Lawson"]);
  });

  it("takes them off their seat, and says what's left to sort", () => {
    const d = day(FULL, { canteen: ["amy"] });
    const go = detach(sheetOf(d), { id: "amy", name: "Amy Reid" }, "Maryhill");
    expect(go).toMatchObject({ said: "Amy Reid is detached to Maryhill", also: "BA1 on B10P1 is empty now. Canteen needs somebody else" });
    const gone = save(d, go.change).day;
    const s = sheetOf(gone);
    expect(s).toMatchObject({ short: 1, detached: [{ name: "Amy Reid", to: "Maryhill" }], canteen: [{ name: "Amy Reid", out: true }] });
    expect(outWord(s, s.canteen[0])).toBe("Detached");
    const back = bringBack(s, s.detached[0]);
    expect(back.said).toBe("Amy Reid is back with Blue Watch");
    expect(pressed(gone, back).detached).toEqual([]);
  });

  it("is stopped if they've been given another seat since, and doesn't take them off it", () => {
    const d = day(without("dan"));
    const go = detach(sheetOf(d), { id: "amy", name: "Amy Reid" }, "Maryhill");
    const moved = save(d, putIn(sheetOf(d), P2.driver, undefined, { id: "amy", name: "Amy Reid" }).change).day;
    expect(() => save(moved, go.change)).toThrow("Amy Reid is already down for Driver on B10P2.");
  });

  it("reads a station however it was typed", () => {
    expect(["Bellshill", "D02 Bellshill", "CO2 - Clydesmill", "Kirky E01", "B01", " b09  maryhill ", "Hamilton (D01)", "NTC"].map(stationOf))
      .toEqual(["Bellshill", "Bellshill", "Clydesmill", "Kirkintilloch", "Cowcaddens", "Maryhill", "Hamilton", "NTC"]);
  });

  it("lists the ones the watch has used, the most used first", () => {
    const s = sheetOf(day([], { picks: { stations: ["Cumbernauld", "B01", "D02 Bellshill", "Cowcaddens", "Bellshill", "bellshill"] } }));
    expect(stationsUsed(s)).toEqual(["Bellshill", "Cowcaddens", "Cumbernauld"]);
  });
});

// ── Everything it offers, on boards nobody would think of ───────────────────

describe("whatever's offered", () => {
  let n = 20270101;
  const roll = (max: number) => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor((n / 2147483648) * max); };
  const some = <T,>(from: T[], most: number) => { const left = [...from]; return Array.from({ length: roll(most + 1) }, () => left.splice(roll(left.length), 1)[0]).filter((x) => x !== undefined); };
  const SEATS_ALL: SeatPlace[] = PUMPS.flatMap((pump) => SEATS[pump].map(({ role, n: no }) => ({ pump, role, n: no })));

  const anyDay = (): Day => {
    const people = some([...Object.keys(CREW), "J Park", "S Moss"], 14);
    const places: (SeatPlace | string)[] = some<SeatPlace | string>([...SEATS_ALL, "Maryhill", "Cowcaddens"], 12);
    const placed = people.slice(0, places.length).map((who, i) => [who, places[i]] as [string, SeatPlace | string]);
    return day(placed, {
      canteen: some(OWN.filter((id) => !CREW[id].role), 2),
      not_in: some(Object.keys(CREW), 3),
      away: Object.fromEntries(some(OWN, 3).map((id) => [id, "Sick"])),
      covers: some([{ id: "ed", name: "Ed Reid", inFor: "Max Bell" }, { id: "isla", name: "Isla Kidd" }, { name: "J Park", inFor: "Lee Hope" }], 3),
      picks: { last: { date: "2026-12-23", seats: some(SEATS_ALL, 9).map((at, i) => ({ ...at, id: OWN[i % OWN.length] })).filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i) } },
    });
  };
  /** Everyone on the board once, with where they are. */
  const places = (s: crewing.CrewSheet) => [...seated(s), ...s.detached.map((p) => `${p.to}: ${p.name}`), ...s.canteen.map((p) => `Canteen: ${p.name}`)].sort();
  const names = (s: crewing.CrewSheet) => [...seatsOn(s).flatMap((x) => (x.who ? [x.who.name] : [])), ...s.detached.map((p) => p.name)];

  it("can be saved as the sheet stands, does what it says, and can be undone", () => {
    let tried = 0;
    const wrong: string[] = [];
    for (let i = 0; i < 40; i++) {
      const d = anyDay(), s = sheetOf(d), before = places(s).join("\n");
      const check = (what: string, p: Press, then: (after: crewing.CrewSheet) => boolean) => {
        tried += 1;
        const done = save(d, p.change);
        const after = sheetOf(done.day), back = places(sheetOf(save(done.day, done.undo).day)).join("\n");
        if (then(after) && new Set(names(after)).size === names(after).length && back === before) return;
        wrong.push(`${what}\n${before}\n→ ${JSON.stringify(p.change)}\n${places(after).join("\n")}\nundone →\n${back}`);
      };
      const inSeat = (after: crewing.CrewSheet, at: SeatPlace) => seatsOn(after).find((x) => seatKey(x) === seatKey(at))?.who?.name;

      for (const x of seatsOn(s)) {
        if (!x.who || x.who.out) {
          const offers = seatOffers(s, x, x.who);
          expect(new Set(offers.map((o) => o.key)).size).toBe(offers.length);
          for (const o of offers) check(`${o.name} into ${seatKey(x)}`, o, (after) => inSeat(after, x) === o.name);
        } else {
          for (const o of swapOffers(s, x, x.who)) {
            const to = seatsOn(s).find((y) => seatKey(y) === o.key)!;
            check(`${x.who.name} swaps with ${o.name}`, o, (after) => inSeat(after, to) === x.who!.name && (!to.who || to.who.out || inSeat(after, x) === to.who.name));
          }
          check("taken off", takeOff(x, x.who), (after) => !inSeat(after, x));
        }
      }
      for (const p of s.not_placed) for (const o of seatsFor(s, p)) check(`a seat for ${p.name}`, o, (after) => seatsOn(after).some((x) => seatKey(x) === o.key && x.who?.name === p.name));
      for (const change of [fillCrew(s), copyLast(s)]) {
        if (!change) continue;
        check("the whole crew", { change, said: "" }, (after) => after.riding === s.riding + change.seats!.length && seated(s).every((line) => seated(after).includes(line)));
      }
      for (const t of canteenLine(s)) if (!s.canteen.some((c) => c.id === t.id)) check("canteen", canteenIs(s, [t]), (after) => after.canteen.map((c) => c.name).join() === t.name && !after.canteen[0].out);
      for (const t of detachedLine(s)) check("detached", detach(s, t, "Castlemilk"), (after) => after.detached.some((p) => p.name === t.name && p.to === "Castlemilk") && !seated(after).some((x) => x.endsWith(t.name)));
      for (const p of s.detached) check("back", bringBack(s, p), (after) => !after.detached.some((x) => personKey(x) === personKey(p)));
      for (const [seatAt, words] of gapHints(s)) expect(`${seatAt} ${words}`).toMatch(/covering/);
    }
    expect(wrong[0]).toBeUndefined();
    expect(tried).toBeGreaterThan(1000);
  });
});
