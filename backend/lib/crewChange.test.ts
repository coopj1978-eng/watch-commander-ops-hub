import { describe, expect, it } from "vitest";
import { planChange, seatFor, seatsNow, sendTo, Stopped, type BoardNow, type BoardRow, type CrewChange, type Detached, type Place, type Who } from "./crewChange";
import { PUMPS, SEATS, seatName, type Pump, type SeatPlace, type SeatRole } from "./seats";

// ── A board, and saving a plan to it the way crewing/board.ts does ──────────

const NAMES: Record<string, string> = { evan: "Evan Shaw", tom: "Tom Weir", amy: "Amy Reid", ben: "Ben Muir", ed: "Ed Reid", lee: "Lee Hope", fay: "Fay Boyd", max: "Max Bell" };
const seat = (pump: Pump, role: SeatRole, n = 1): SeatPlace => ({ pump, role, n });
const BA1 = seat("b10p2", "ba", 1), BA2 = seat("b10p2", "ba", 2), DRIVER = seat("b10p2", "driver");

let next = 0;
const row = (who: string, at: SeatPlace | string, more: Partial<BoardRow> = {}): BoardRow => ({
  id: ++next,
  ...(who in NAMES ? { user_id: who, user_name: NAMES[who] } : { external_name: who }),
  ...(typeof at === "string"
    ? { appliance: "detached", crew_role: "detached", seat: null, to_station: at }
    : { appliance: at.pump, crew_role: at.role, seat: at.n }),
  ...more,
});
const board = (rows: BoardRow[], more: Partial<BoardNow> = {}): BoardNow => ({ rows, canteen: [], not_in: [], records: [], ...more });
const person = (who: string): Who => (who in NAMES ? { id: who } : { name: who });

const putAt = (r: BoardRow, to: Place): BoardRow => ({
  ...r, id: ++next,
  ...("seat" in to
    ? { appliance: to.seat.pump, crew_role: to.seat.role, seat: to.seat.n, to_station: null, notes: null }
    : { appliance: "detached", crew_role: "detached", seat: null, to_station: to.detached.to_station, notes: to.detached.notes }),
});
function saved(b: BoardNow, change: CrewChange): { board: BoardNow; undo: CrewChange } {
  const plan = planChange(b, change);
  const rows = b.rows.filter((r) => !plan.off.includes(r.id)).map((r) => {
    const to = plan.move.find((m) => m.row === r.id)?.to, n = plan.number.find((x) => x.row === r.id)?.n;
    return to ? putAt(r, to) : n ? { ...r, seat: n } : r;
  });
  for (const { who, to } of plan.on) rows.push(putAt(row(who.id ?? who.name!, "x"), to));
  return {
    undo: plan.undo,
    board: {
      rows,
      canteen: [...b.canteen.filter((c) => !plan.canteen.off.includes(c.id)), ...plan.canteen.on.map((id) => ({ id, name: NAMES[id] }))],
      not_in: [...b.not_in.filter((id) => !plan.not_in.off.includes(id)), ...plan.not_in.on],
      records: [
        ...b.records.filter((r) => !plan.rota.some((x) => x.who.id === r.id)),
        ...plan.rota.flatMap(({ who, to }) => (who.id && to ? [{ id: who.id, ...to }] : [])),
      ],
    },
  };
}
/** "BA1 on B10P2: Amy Reid", and who's detached where. */
const read = (b: BoardNow) => [
  ...seatsNow(b.rows).flatMap((s) => (s.who ? [`${seatName(s)}: ${s.who.id ? NAMES[s.who.id] : s.who.name}`] : [])),
  ...b.rows.filter((r) => r.appliance === "detached").map((r) => `${r.to_station}: ${r.user_name ?? r.external_name}`),
];
/** Somebody going to another station, as a page sends it: off the seat it shows them in. */
const going = (b: BoardNow, who: string, now: Detached) => sendTo(b, person(who), now);
const stopped = (b: BoardNow, change: CrewChange) => {
  try { planChange(b, change); } catch (e) { if (e instanceof Stopped) return e.message; throw e; }
  return null;
};

// ── What it does ────────────────────────────────────────────────────────────

describe("a change to the board", () => {
  it("puts somebody in an empty seat, and undoing it takes them off", () => {
    const b = board([row("ben", DRIVER)]);
    const s = saved(b, { seats: [{ ...BA1, now: { id: "amy" } }] });
    expect(read(s.board)).toEqual(["Driver on B10P2: Ben Muir", "BA1 on B10P2: Amy Reid"]);
    expect(s.undo).toEqual({ seats: [{ ...BA1, was: { id: "amy" }, now: undefined }] });
    expect(read(saved(s.board, s.undo).board)).toEqual(read(b));
  });

  it("stops the second of two people filling the same seat, and says who's there", () => {
    const b = saved(board([]), { seats: [{ ...BA1, now: { id: "amy" } }] }).board;
    expect(stopped(b, { seats: [{ ...BA1, now: { id: "ben" } }] })).toBe("Amy Reid is already down for BA1 on B10P2.");
    // Both had the same idea: nothing to say, and nothing to undo.
    expect(planChange(b, { seats: [{ ...BA1, now: { id: "amy" } }] })).toMatchObject({ off: [], move: [], on: [], moved: [], undo: {} });
    // They could see Amy there, so they mean it.
    expect(read(saved(b, { seats: [{ ...BA1, was: { id: "amy" }, now: { id: "ben" } }] }).board)).toEqual(["BA1 on B10P2: Ben Muir"]);
    // Whoever they saw there has gone, so the seat's free.
    expect(stopped(b, { seats: [{ ...BA2, was: { id: "tom" }, now: { id: "ben" } }] })).toBeNull();
  });

  it("swaps two seats in one go", () => {
    const b = board([row("amy", BA1), row("ben", DRIVER)]);
    const swap = { seats: [{ ...BA1, was: { id: "amy" }, now: { id: "ben" } }, { ...DRIVER, was: { id: "ben" }, now: { id: "amy" } }] };
    expect(planChange(b, swap)).toMatchObject({ off: [], on: [], move: [{ to: { seat: DRIVER } }, { to: { seat: BA1 } }] });
    const s = saved(b, swap);
    expect(read(s.board)).toEqual(["Driver on B10P2: Amy Reid", "BA1 on B10P2: Ben Muir"]);
    expect(read(saved(s.board, s.undo).board)).toEqual(read(b));
  });

  it("gives whoever moves a new line, so an old page can't take them off where they are now", () => {
    const b = board([row("amy", BA1), row("ben", BA2)]);
    const after = saved(b, { seats: [{ ...BA1, was: { id: "amy" } }, { ...DRIVER, now: { id: "amy" } }] }).board;
    expect(read(after)).toEqual(["Driver on B10P2: Amy Reid", "BA2 on B10P2: Ben Muir"]);
    expect(after.rows.map((r) => r.id)).not.toContain(b.rows[0].id);
    expect(after.rows.map((r) => r.id)).toContain(b.rows[1].id);
  });

  it("taking BA1 off leaves BA2 where they are", () => {
    const b = board([row("amy", BA1), row("ben", BA2)]);
    expect(read(saved(b, { seats: [{ ...BA1, was: { id: "amy" } }] }).board)).toEqual(["BA2 on B10P2: Ben Muir"]);
  });

  it("doesn't put somebody in two places", () => {
    const b = board([row("amy", DRIVER), row("lee", "Maryhill"), row("J Park", BA2)]);
    const into = (w: string) => stopped(b, { seats: [{ ...BA1, now: person(w) }] });
    expect(into("amy")).toBe("Amy Reid is already down for Driver on B10P2.");
    expect(into("lee")).toBe("Lee Hope is detached to Maryhill.");
    expect(into(" j park ")).toBe("J Park is already down for BA2 on B10P2.");
    expect(stopped(b, { seats: [{ ...BA1, now: { id: "ed" } }, { ...seat("b10p1", "ba"), now: { id: "ed" } }] })).toContain("is already down for");
  });

  it("detaching somebody takes them off their seat, and undoing it puts both back", () => {
    const b = board([row("amy", BA1), row("ben", BA2)]);
    const go = going(b, "amy", { to_station: "Maryhill", reason: "Operational cover" });
    const s = saved(b, go);
    expect(read(s.board)).toEqual(["BA2 on B10P2: Ben Muir", "Maryhill: Amy Reid"]);
    expect(s.board.records).toEqual([{ id: "amy", to_station: "Maryhill", reason: "Operational cover" }]);
    expect(planChange(b, go).moved).toEqual([{ id: "amy", from: "BA1 on B10P2", to: "Maryhill" }]);
    const undone = saved(s.board, s.undo).board;
    expect(read(undone)).toEqual(read(b));
    expect(undone.records).toEqual([]);
  });

  it("doesn't take somebody off a seat they've been given since", () => {
    const b = board([row("tom", DRIVER)]);
    const now = { to_station: "Maryhill" };
    // The page had them as not placed, or in another seat.
    expect(stopped(b, { detached: [{ who: { id: "tom" }, now }] })).toBe("Tom Weir is already down for Driver on B10P2.");
    expect(stopped(b, { seats: [{ ...BA1, was: { id: "tom" } }], detached: [{ who: { id: "tom" }, now }] })).toBe("Tom Weir is already down for Driver on B10P2.");
    expect(stopped(b, { seats: [{ ...DRIVER, was: { id: "tom" } }], detached: [{ who: { id: "tom" }, now }] })).toBeNull();
  });

  it("undoing it leaves the rota as it was, if somebody had put them on it for that day already", () => {
    const b = board([row("amy", BA1)], { records: [{ id: "amy", to_station: "Bellshill", reason: "Training" }] });
    const s = saved(b, going(b, "amy", { to_station: "Maryhill", reason: "Operational cover" }));
    expect(s.board.records).toEqual([{ id: "amy", to_station: "Maryhill", reason: "Operational cover" }]);
    const undone = saved(s.board, s.undo).board;
    expect(read(undone)).toEqual(read(b));
    expect(undone.records).toEqual([{ id: "amy", to_station: "Bellshill", reason: "Training" }]);
  });

  it("can say something else about why they've gone", () => {
    const b = saved(board([]), going(board([]), "lee", { to_station: "Maryhill", reason: "Training" })).board;
    const s = saved(b, going(b, "lee", { to_station: "Maryhill", reason: "Mutual aid", notes: "Back at noon" }));
    expect(read(s.board)).toEqual(["Maryhill: Lee Hope"]);
    expect(s.board.records).toEqual([{ id: "lee", to_station: "Maryhill", reason: "Mutual aid", notes: "Back at noon" }]);
    expect(saved(s.board, s.undo).board.records).toMatchObject([{ id: "lee", to_station: "Maryhill", reason: "Training" }]);
  });

  it("brings somebody back, and undoing it says why they went again", () => {
    const b = board([row("lee", "Maryhill")], { records: [{ id: "lee", reason: "Training", notes: "Ask for the WC" }] });
    const s = saved(b, { detached: [{ who: { id: "lee" }, was: { to_station: "Maryhill" } }] });
    expect(read(s.board)).toEqual([]);
    expect(s.board.records).toEqual([]);
    const undone = saved(s.board, s.undo).board;
    expect(read(undone)).toEqual(["Maryhill: Lee Hope"]);
    expect(undone.records).toEqual([{ id: "lee", to_station: "Maryhill", reason: "Training", notes: "Ask for the WC" }]);
  });

  it("keeps what was noted about a typed name, who isn't on the rota", () => {
    const b = board([row("J Park", "Maryhill", { notes: "Agency" })]);
    const s = saved(b, { detached: [{ who: { name: "J Park" }, was: { to_station: "Maryhill" } }] });
    expect(saved(s.board, s.undo).board.rows).toMatchObject([{ external_name: "J Park", to_station: "Maryhill", notes: "Agency" }]);
  });

  it("leaves alone anybody it doesn't mention, even two of the same name", () => {
    const b = board([row("J Park", "Maryhill"), row("J Park", "Calton")]);
    expect(read(saved(b, { seats: [{ ...BA1, now: { id: "amy" } }] }).board)).toEqual(["BA1 on B10P2: Amy Reid", "Maryhill: J Park", "Calton: J Park"]);
  });

  it("says where somebody's going when another commander has sent them somewhere", () => {
    const b = board([row("lee", "Maryhill")]);
    expect(stopped(b, { detached: [{ who: { id: "lee" }, now: { to_station: "Cowcaddens" } }] })).toBe("Lee Hope is already detached to Maryhill.");
    expect(stopped(b, { detached: [{ who: { id: "lee" }, was: { to_station: "Calton" } }] })).toBe("Lee Hope is already detached to Maryhill.");
    expect(planChange(b, { detached: [{ who: { id: "lee" }, now: { to_station: " maryhill" } }] }).undo).toEqual({});
    expect(read(saved(b, { detached: [{ who: { id: "lee" }, was: { to_station: "Maryhill" }, now: { to_station: "Cowcaddens" } }] }).board)).toEqual(["Cowcaddens: Lee Hope"]);
    // Brought back already.
    expect(planChange(board([]), { detached: [{ who: { id: "lee" }, was: { to_station: "Maryhill" } }] }).undo).toEqual({});
  });

  it("brings somebody back into a seat in one go", () => {
    const b = board([row("lee", "Maryhill")]);
    const s = saved(b, { seats: [{ ...BA1, now: { id: "lee" } }], detached: [{ who: { id: "lee" }, was: { to_station: "Maryhill" } }] });
    expect(read(s.board)).toEqual(["BA1 on B10P2: Lee Hope"]);
    expect(read(saved(s.board, s.undo).board)).toEqual(read(b));
  });

  it("canteen is one or two, and nobody's taken off it unseen", () => {
    const b = board([], { canteen: [{ id: "tom", name: "Tom Weir" }] });
    const on = (was: string[], now: string[]) => stopped(b, { canteen: { was, now } });
    expect(on([], ["fay"])).toBe("Tom Weir is already on canteen.");
    expect(on(["tom"], ["tom", "fay", "ben"])).toBe("Canteen takes one or two people.");
    const s = saved(b, { canteen: { was: ["tom"], now: ["fay"] } });
    expect(s.board.canteen.map((c) => c.id)).toEqual(["fay"]);
    expect(saved(s.board, s.undo).board.canteen.map((c) => c.id)).toEqual(["tom"]);
    expect(planChange(b, { canteen: { was: [], now: ["tom"] } }).undo).toEqual({});
  });

  it("canteen doesn't bring back somebody who's been taken off it since", () => {
    const after = saved(board([]), { canteen: { was: ["tom"], now: ["tom", "fay"] } });
    expect(after.board.canteen.map((c) => c.id)).toEqual(["fay"]);
    expect(saved(after.board, after.undo).board.canteen).toEqual([]);
  });

  it("marks somebody as not in without moving them, and back again", () => {
    const b = board([row("amy", BA1)]);
    const s = saved(b, { not_in: [{ id: "amy", now: true }] });
    expect(s.board.not_in).toEqual(["amy"]);
    expect(read(s.board)).toEqual(read(b));
    expect(saved(s.board, s.undo).board.not_in).toEqual([]);
    expect(planChange(b, { not_in: [{ id: "amy", now: false }] }).undo).toEqual({});
  });

  it("numbers a seat saved before seats had numbers, and leaves somebody with no seat for a person to sort", () => {
    const old = [row("amy", BA1, { seat: null }), row("ben", BA2, { seat: null }), row("tom", DRIVER), row("fay", DRIVER, { seat: null })];
    const plan = planChange(board(old), { seats: [{ ...seat("b10p1", "oic"), now: { id: "evan" } }] });
    expect(plan).toMatchObject({ off: [], move: [], number: [{ row: old[0].id, n: 1 }, { row: old[1].id, n: 2 }] });
    // This is what sorts them.
    expect(planChange(board(old), { seats: [{ ...seat("b10p1", "driver"), now: { id: "fay" } }] }).move).toContainEqual({ row: old[3].id, to: { seat: seat("b10p1", "driver") } });
  });

  it("finds a seat that's free, or the first when none is", () => {
    const rows = [row("amy", BA1)];
    expect(seatFor(rows, "b10p2", "ba")).toEqual(BA2);
    expect(seatFor([...rows, row("ben", BA2)], "b10p2", "ba")).toEqual(BA1);
    expect(seatFor(rows, "b10p2", "ff")).toBeUndefined();
  });
});

// ── Whatever's pressed, in any order ────────────────────────────────────────

describe("any run of changes", () => {
  const PLACES = PUMPS.flatMap((pump) => SEATS[pump].map(({ role, n }) => seat(pump, role, n)));
  const PEOPLE = [...Object.keys(NAMES), "J Park", "K Moss"];
  /** What's on it, whatever order it was put on. */
  const sorted = (b: BoardNow) => JSON.stringify([read(b).sort(), b.canteen.map((c) => c.id).sort(), [...b.not_in].sort(), b.records.map((r) => `${r.id} ${r.to_station} ${r.reason}`).sort()]);

  it("never has two in a seat or anybody in two places, and every undo puts it back", () => {
    let seed = 7;
    const pick = <T,>(list: T[]): T => list[(seed = (seed * 48271) % 2147483647) % list.length];
    let went = 0, refused = 0;
    for (let run = 0; run < 400; run++) {
      // Somebody's on the rota for that day before anyone's touched the board.
      let b = board([], { records: [{ id: "max", to_station: "Bellshill", reason: "Booked" }] });
      for (let step = 0; step < 25; step++) {
        const at = seatsNow(b.rows);
        const shown = (s: SeatPlace) => at.find((x) => seatName(x) === seatName(s))?.who;
        const a = pick(PLACES), c = pick(PLACES), w = person(pick(PEOPLE)), station = { to_station: pick(["Maryhill", "Cowcaddens"]), reason: pick(["Training", "Mutual aid"]) };
        const gone = b.rows.find((r) => r.appliance === "detached" && (r.user_id ?? r.external_name) === (w.id ?? w.name));
        const change = pick<() => CrewChange>([
          () => ({ seats: [{ ...a, was: shown(a), now: w }] }),
          () => ({ seats: [{ ...a, now: w }] }), // didn't see who's there
          () => ({ seats: [{ ...a, was: shown(a) }] }),
          () => (seatName(a) === seatName(c) ? {} : { seats: [{ ...a, was: shown(a), now: shown(c) }, { ...c, was: shown(c), now: shown(a) }] }),
          () => going(b, w.id ?? w.name!, station),
          () => ({ detached: [{ who: w, was: gone && { to_station: gone.to_station! }, now: station }] }), // didn't see them in a seat
          () => ({ detached: [{ who: w, was: gone && { to_station: gone.to_station! } }] }),
          () => ({ seats: [{ ...a, was: shown(a), now: w }], detached: gone ? [{ who: w, was: { to_station: gone.to_station! } }] : [] }),
          () => ({ canteen: { was: b.canteen.map((x) => x.id), now: [pick(["tom", "fay"]), pick(["ben", "lee"])].slice(0, 1 + (seed % 2)) } }),
          () => ({ not_in: [{ id: pick(Object.keys(NAMES)), now: seed % 2 === 0 }] }),
        ])();
        if (stopped(b, change)) { refused++; continue; }
        const s = saved(b, change);
        went++;
        const where = s.board.rows.map((r) => (r.appliance === "detached" ? r.id : `${r.appliance} ${r.crew_role} ${r.seat}`));
        const who = s.board.rows.map((r) => r.user_id ?? r.external_name!.toLowerCase());
        expect(new Set(where).size).toBe(where.length);
        expect(new Set(who).size).toBe(who.length);
        const away = s.board.rows.filter((r) => r.appliance === "detached" && r.user_id);
        expect(s.board.records.map((r) => r.id).filter((id) => id !== "max").sort()).toEqual(away.map((r) => r.user_id).filter((id) => id !== "max").sort());
        for (const r of away) expect(s.board.records.find((x) => x.id === r.user_id)?.to_station).toBe(r.to_station);
        expect(sorted(saved(s.board, s.undo).board)).toBe(sorted(b));
        b = s.board;
      }
    }
    expect(went).toBeGreaterThan(3000);
    expect(refused).toBeGreaterThan(500);
  });
});
