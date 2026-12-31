import { describe, expect, it } from "vitest";
import { PUMPS, SEATS, seatCrew } from "./seats";
import { RIDE_BOTH, RIDE_ONE } from "./strength";

const on = (name: string, crew_role: string) => ({ name, crew_role });
const names = (list: ({ name: string } | undefined)[]) => list.map((e) => e?.name ?? null);

describe("the seats", () => {
  it("are the ones the riding count needs filled", () => {
    const needed = PUMPS.map((p) => SEATS[p].filter((s) => s.required).length);
    expect(needed).toEqual([RIDE_ONE, RIDE_BOTH - RIDE_ONE]);
  });
});

describe("seatCrew", () => {
  it("puts each in their seat, in the order they're read out", () => {
    const crew = [on("Amy", "ba"), on("Tom", "driver"), on("Ben", "ba"), on("Evan", "oic")];
    const { seated, spare } = seatCrew(crew, SEATS.b10p1);
    expect(names(seated)).toEqual(["Evan", "Tom", "Amy", "Ben", null]);
    expect(spare).toEqual([]);
    expect(crew.length).toBe(4);
  });
  it("keeps whoever is left over: two in one seat, or one with no seat to go in", () => {
    const { seated, spare } = seatCrew([on("Tom", "driver"), on("Dan", "driver"), on("Kit", "ff")], SEATS.b10p2);
    expect(names(seated)).toEqual([null, "Tom", null, null, null]);
    expect(names(spare)).toEqual(["Dan", "Kit"]);
  });
});
