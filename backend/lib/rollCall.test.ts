import { describe, expect, it } from "vitest";
import { rollCall, type BoardLine } from "./rollCall";

const watch = ["Evan Shaw", "Neil Lawson", "Tom Weir", "Dan Kerr", "Amy Reid", "Ben Muir", "Fay Boyd", "Lee Hope", "Max Bell"]
  .map((name) => ({ id: name.split(" ")[0].toLowerCase(), name }));
const on = (id: string, appliance: string, crew_role: string, more: Partial<BoardLine> = {}): BoardLine => ({
  user_id: id, user_name: watch.find((m) => m.id === id)?.name, appliance, crew_role, ...more,
});
const board: BoardLine[] = [
  on("evan", "b10p1", "oic"), on("tom", "b10p1", "driver"), on("amy", "b10p1", "ba"), on("ben", "b10p1", "ba"),
  on("isla", "b10p1", "baeco", { user_name: "Isla Kidd" }),
  on("neil", "b10p2", "oic"), on("dan", "b10p2", "driver"), on("ed", "b10p2", "ba", { user_name: "Ed Reid" }), on("fay", "b10p2", "ba"),
  on("lee", "detached", "detached", { to_station: "Maryhill" }),
];
const sheet = (o: Partial<Parameters<typeof rollCall>[0]> = {}) => rollCall({
  watch, board, canteen: [{ user_id: "tom", user_name: "Tom Weir" }],
  away: new Map([["max", { why: "TOIL", cover: "Ed Reid" }]]),
  covers: [{ id: "ed", name: "Ed Reid" }],
  fromWatch: new Map([["isla", "Red"], ["ed", "Amber"]]),
  ...o,
});
const read = (s: ReturnType<typeof rollCall>) => s.pumps.map((p) => p.seats.filter((x) => x.who || x.required).map((x) => `${x.label} ${x.who?.name ?? "-"}`));
const names = (list: { name: string }[]) => list.map((p) => p.name);

describe("the roll call sheet", () => {
  it("reads each pump from the officer in charge down", () => {
    const s = sheet();
    expect(read(s)).toEqual([
      ["OIC Evan Shaw", "Driver Tom Weir", "BA1 Amy Reid", "BA2 Ben Muir", "BA ECO Isla Kidd"],
      ["OIC Neil Lawson", "Driver Dan Kerr", "BA1 Ed Reid", "BA2 Fay Boyd"],
    ]);
    expect(s).toMatchObject({ riding: 9, short: 0, not_placed: [], total: 9, available: 7 });
    expect(s.pumps[0].seats[4].who).toEqual({ id: "isla", name: "Isla Kidd", from: "Red Watch" });
    expect(s.detached).toEqual([{ id: "lee", name: "Lee Hope", to: "Maryhill" }]);
    expect(s.canteen).toEqual([{ id: "tom", name: "Tom Weir" }]);
  });

  it("says who's off by name, and why somewhere else", () => {
    const s = sheet();
    expect(s.off).toEqual([{ id: "max", name: "Max Bell" }]);
    expect(s.why).toEqual([{ id: "max", why: "TOIL", cover: "Ed Reid" }]);
    expect(JSON.stringify({ ...s, why: [] })).not.toContain("TOIL");
  });

  it("marks a seat when whoever has it isn't in, and doesn't list them as off too", () => {
    const s = sheet({ away: new Map([["amy", { why: "Sick" as const }], ["ed", { why: "Sick" as const }], ["lee", { why: "H4H" as const }], ["tom", { why: "Leave" as const }]]) });
    expect(s.pumps[0].seats[2].who).toEqual({ id: "amy", name: "Amy Reid", out: true });
    expect(s.pumps[1].seats[2].who).toEqual({ id: "ed", name: "Ed Reid", from: "Amber Watch", out: true });
    expect(s.detached[0].out).toBe(true);
    expect(s.canteen[0].out).toBe(true);
    expect(s).toMatchObject({ riding: 6, short: 3, off: [], available: 6 });
    expect(names(s.not_placed)).toEqual(["Max Bell"]);
  });

  it("has everyone on it once", () => {
    const all = (s: ReturnType<typeof rollCall>) => [
      ...s.pumps.flatMap((p) => [...p.seats.flatMap((x) => x.who ?? []), ...p.extra]), ...s.detached, ...s.not_placed, ...s.off,
    ].map((p) => p.name).sort();
    const everyone = [...names(watch), "Isla Kidd", "Ed Reid"].sort();
    expect(all(sheet())).toEqual(everyone);
    // Dan's put on a seat Tom already has; Fay hasn't been given one.
    const muddled = board.filter((e) => e.user_id !== "fay").map((e) => (e.user_id === "dan" ? { ...e, appliance: "b10p1" } : e));
    const s = sheet({ board: muddled });
    expect(all(s)).toEqual(everyone);
    expect(s.pumps[0].extra).toEqual([{ id: "dan", name: "Dan Kerr", label: "Driver" }]);
    expect(names(s.not_placed)).toEqual(["Fay Boyd"]);
    expect(s).toMatchObject({ riding: 7, short: 2 });
  });

  it("asks for a seat for anyone coming in who hasn't one", () => {
    const covers = [{ id: "ed", name: "Ed Reid" }, { name: "Jo Park" }, { id: "neil", name: "Neil Lawson" }];
    const without = board.filter((e) => e.user_id !== "ed");
    expect(sheet({ board: without, covers }).not_placed).toEqual([{ id: "ed", name: "Ed Reid", from: "Amber Watch" }, { name: "Jo Park" }]);
    // Typed in on the board, however it was spelled.
    const typed = [...without, { appliance: "b10p2", crew_role: "ba", external_name: "jo park " }];
    expect(names(sheet({ board: typed, covers }).not_placed)).toEqual(["Ed Reid"]);
  });

  it("doesn't put somebody on canteen who's been detached", () => {
    expect(sheet({ canteen: [{ user_id: "lee", user_name: "Lee Hope" }] }).canteen).toEqual([{ id: "lee", name: "Lee Hope", out: true }]);
  });

  it("is short of all nine with nobody on the board", () => {
    const s = sheet({ board: [], canteen: [], covers: [] });
    expect(s).toMatchObject({ riding: 0, short: 9, detached: [], canteen: [] });
    expect(s.not_placed.length).toBe(8);
  });
});
