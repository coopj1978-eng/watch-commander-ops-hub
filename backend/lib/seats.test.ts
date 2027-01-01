import { describe, expect, it } from "vitest";
import { PUMPS, SEATS, seatCrew, seatName } from "./seats";
import { RIDE_BOTH, RIDE_ONE } from "./strength";

const on = (name: string, crew_role: string, seat?: number) => ({ name, crew_role, seat });
const names = (list: ({ name: string } | undefined)[]) => list.map((e) => e?.name ?? null);

describe("the seats", () => {
  it("are the ones the riding count needs filled", () => {
    const needed = PUMPS.map((p) => SEATS[p].filter((s) => s.required).length);
    expect(needed).toEqual([RIDE_ONE, RIDE_BOTH - RIDE_ONE]);
  });
  it("each have a name of their own", () => {
    const all = PUMPS.flatMap((pump) => SEATS[pump].map(({ role, n }) => seatName({ pump, role, n })));
    expect(all).toEqual([
      "OIC on B10P1", "Driver on B10P1", "BA1 on B10P1", "BA2 on B10P1", "BA ECO on B10P1",
      "OIC on B10P2", "Driver on B10P2", "BA1 on B10P2", "BA2 on B10P2", "BA ECO on B10P2",
    ]);
  });
});

describe("seatCrew", () => {
  it("puts each in the seat they've got, in the order they're read out", () => {
    const crew = [on("Ben", "ba", 2), on("Tom", "driver", 1), on("Evan", "oic", 1)];
    const { seated, spare } = seatCrew(crew, SEATS.b10p1);
    expect(names(seated)).toEqual(["Evan", "Tom", null, "Ben", null]);
    expect(spare).toEqual([]);
    expect(crew.length).toBe(3);
  });
  it("gives anyone without a number what's free, first come, first served", () => {
    const crew = [on("Amy", "ba"), on("Tom", "driver"), on("Ben", "ba"), on("Evan", "oic")];
    expect(names(seatCrew(crew, SEATS.b10p1).seated)).toEqual(["Evan", "Tom", "Amy", "Ben", null]);
    // BA1 has a number, so Amy's BA2 even though she's first.
    expect(names(seatCrew([on("Amy", "ba"), on("Ben", "ba", 1)], SEATS.b10p2).seated)).toEqual([null, null, "Ben", "Amy", null]);
  });
  it("keeps whoever is left over: two in one seat, or one with no seat to go in", () => {
    const { seated, spare } = seatCrew([on("Tom", "driver", 1), on("Dan", "driver"), on("Kit", "ff")], SEATS.b10p2);
    expect(names(seated)).toEqual([null, "Tom", null, null, null]);
    expect(names(spare)).toEqual(["Dan", "Kit"]);
  });
});
