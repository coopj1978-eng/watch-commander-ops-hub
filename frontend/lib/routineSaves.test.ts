import { describe, expect, it } from "vitest";
import type { TaskTemplate } from "~backend/task/types";
import { cardsByPart, partOf, roundOf, routineSaver, withSaved, type PlanCard, type PlanParts } from "./routineSaves";

const template = (id: number, over: Partial<TaskTemplate> = {}): TaskTemplate => ({
  id, name: `Card ${id}`, title_template: `Card ${id}`, category: "Other", priority: "Med", rrule: "", per_shift: true, is_active: true,
  checklist: [{ label: "Line one", done: false }, { label: "Line two", done: false, url: "https://example.test/two" }], card_links: [], routine_position: 0, for_office: false,
  created_by: "u", created_at: new Date(0), updated_at: new Date(0), ...over,
});
const REPORT = template(41, { name: "Quarterly report to the SC", reference_no: 0, reference_cadence: "quarterly", per_shift: false, for_office: true });
const REF4 = template(36, { name: "Reference 4 · Quarterly", reference_no: 4, reference_cadence: "quarterly", per_shift: false });
const REF4_MONTHLY = template(35, { reference_no: 4, reference_cadence: "monthly", per_shift: false });
const MON = template(10, { name: "Monday weekly checks", routine_slot: "MO-day", routine_rule: "weekly" });
const MON_MONTHLY = template(11, { name: "Monday monthly checks", routine_slot: "MO-day", routine_rule: "first", routine_position: 1 });
const SWAH = template(15, { name: "Tuesday quarterly checks", routine_slot: "TU-day", routine_rule: "quarter-last", routine_position: 2 });
const EVERY = template(8, { routine_slot: "every", routine_rule: "weekly" });
const OTHER = template(60, { routine_slot: null });
const ALL = [REF4, SWAH, MON_MONTHLY, REPORT, MON, EVERY, OTHER, REF4_MONTHLY];

describe("which part of Routines a card is in", () => {
  it("has the quarterly ones together, in order, and the rest by their day", () => {
    const parts = cardsByPart(ALL);
    expect([...parts].map(([part, cards]) => [part, cards.map((c) => c.id)]).sort()).toEqual([["MO-day", [10, 11]], ["every", [8]], ["quarter", [41, 36, 15]]]);
    expect(parts.get("quarter")!.map((c) => [c.refNo ?? null, c.who, c.office])).toEqual([[0, undefined, true], [4, undefined, false], [null, "TU-day", false]]);
    expect(parts.get("MO-day")![0]).toMatchObject({ key: "10", items: ["Line one", "Line two"], links: { "line two": "https://example.test/two" } });
    expect(partOf(OTHER)).toBeNull();
    expect(partOf(REF4_MONTHLY)).toBeNull();
    expect(roundOf("quarter", parts.get("quarter")![1])).toEqual({ routine_slot: null, routine_rule: "weekly", reference_no: 4, reference_cadence: "quarterly" });
  });

  it("takes what a save sent back in place of what was there", () => {
    const moved = { ...MON, routine_rule: "quarter-last" };
    const quarter = withSaved(ALL, "quarter", [REPORT, REF4, moved]); // Tuesday's was deleted, Monday's made quarterly
    expect(quarter.map((t) => t.id).sort((a, b) => a - b)).toEqual([8, 10, 11, 35, 36, 41, 60]);
    expect(cardsByPart(quarter).get("quarter")!.map((c) => c.id)).toEqual([41, 36, 10]);
    // A day's answer has its own quarterly card with it.
    expect(withSaved(ALL, "TU-day", [SWAH]).filter((t) => t.id === 15)).toEqual([SWAH]);
  });
});

/** Routines, with the hub's side played by hand: `answer()` lets the save that's waiting through, as saveRoutine does it. */
function desk() {
  const calls: { part: string; body: any; done: (r: any) => void; fail: (e: Error) => void }[] = [];
  let hub = ALL; // on the hub now
  let seen = ALL, parts = cardsByPart(seen); // as Routines last had it
  const see = (templates: TaskTemplate[]) => { seen = templates; parts = cardsByPart(seen); };
  let shown: PlanParts = {};
  const failures: string[] = [];
  let nextId = 100;
  const saver = routineSaver({
    onServer: (part) => parts.get(part) ?? [],
    put: (part, body) => new Promise((done, fail) => { calls.push({ part, body, done, fail }); }),
    show: (d) => { shown = d; },
    saved: (part, cards) => { see(withSaved(seen, part, cards as unknown as TaskTemplate[])); },
    failed: (e) => { failures.push(e.message); },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  let answered = 0;
  const waiting = async () => { await settle(); return calls[answered]; };
  const save = (part: string, body: any) => {
    const keys: { key: string; id: number }[] = [];
    body.cards.forEach((c: any, routine_position: number) => {
      const had = hub.find((t) => t.id === c.id);
      if (c.name === undefined) { if (had) hub = hub.map((t) => (t === had ? { ...had, routine_position } : t)); return; }
      const id = had?.id ?? nextId++;
      keys.push({ key: c.key, id });
      const checklist = c.items.map((label: string) => ({ label, done: false, url: c.links.find((l: any) => l.label === label)?.url }));
      hub = [...hub.filter((t) => t !== had), template(id, { ...had, name: c.name, routine_slot: part === "quarter" ? c.who ?? null : part, routine_rule: c.rule, cover: c.cover, card_links: c.card_links, for_office: c.for_office, checklist, routine_position })];
    });
    hub = hub.filter((t) => !body.removed.includes(t.id));
    return { cards: hub.filter((t) => partOf(t) === part), keys };
  };
  const answer = async () => {
    const call = await waiting();
    if (!call) throw new Error("nothing is being saved");
    answered++;
    call.done(save(call.part, call.body));
    await settle();
    return call;
  };
  const refuse = async (why = "No signal") => { const call = await waiting(); answered++; call.fail(new Error(why)); await settle(); };
  const patch = (part: string, key: string, over: Partial<PlanCard>) => saver.change({ [part]: saver.cards(part).map((c) => (c.key === key ? { ...c, ...over } : c)) });
  /** Somebody else changes a card on the hub. */
  const elsewhere = (id: number, over: Partial<TaskTemplate>) => { hub = hub.map((t) => (t.id === id ? { ...t, ...over } : t)); };
  return { saver, calls, waiting, answer, refuse, patch, elsewhere, failures, shown: () => shown, refetch: () => { see(hub); } };
}

describe("saving as you go", () => {
  it("sends the card that changed whole, and the rest for their place", async () => {
    const d = desk();
    d.patch("quarter", "41", { name: "Report to the GC" });
    expect(d.shown().quarter[0].name).toBe("Report to the GC"); // at once
    const { part, body } = await d.answer();
    expect(part).toBe("quarter");
    expect(body.removed).toEqual([]);
    expect(body.cards).toEqual([
      { key: "41", id: 41, name: "Report to the GC", rule: "weekly", cover: null, items: ["Line one", "Line two"], links: [{ label: "Line two", url: "https://example.test/two" }], card_links: [], for_office: true },
      { key: "36", id: 36 }, { key: "15", id: 15 },
    ]);
    // Next time, that one's only there for its place as well.
    d.patch("quarter", "15", { who: "quarter-blue" });
    expect((await d.answer()).body.cards).toEqual([{ key: "41", id: 41 }, { key: "36", id: 36 }, expect.objectContaining({ id: 15, who: "quarter-blue", rule: "quarter-last" })]);
  });

  it("sends one at a time, and several quick changes together", async () => {
    const d = desk();
    d.patch("MO-day", "10", { items: ["A"] });
    await d.waiting();
    d.patch("MO-day", "10", { items: ["A", "B"] });
    d.patch("MO-day", "10", { items: ["A", "B", "C"] });
    d.patch("quarter", "36", { items: ["D"] });
    await d.waiting();
    expect(d.calls.length).toBe(1);
    await d.answer();
    expect((await d.answer()).body.cards[0].items).toEqual(["A", "B", "C"]);
    expect((await d.answer()).part).toBe("quarter");
    expect(d.calls.length).toBe(3); // the third change to Monday went with the second
  });

  it("knows a new card by its id once it's back, and deletes one it added", async () => {
    const d = desk();
    d.saver.change({ quarter: [...d.saver.cards("quarter"), { key: "new-a", name: "Stock", rule: "quarter-last", who: "quarter", cover: null, items: [] }] });
    await d.waiting();
    d.saver.remove("quarter", "new-a"); // before the hub has answered
    expect((await d.answer()).body.cards.at(-1)).toMatchObject({ key: "new-a", id: undefined, name: "Stock", who: "quarter" });
    expect((await d.answer()).body).toEqual({ cards: [{ key: "41", id: 41 }, { key: "36", id: 36 }, { key: "15", id: 15 }], removed: [100] });
  });

  it("deletes once, by name; undoing puts the card back whole, where it was", async () => {
    const d = desk();
    const card = d.saver.cards("quarter")[0];
    d.saver.remove("quarter", "41");
    expect((await d.answer()).body).toEqual({ cards: [{ key: "36", id: 36 }, { key: "15", id: 15 }], removed: [41] });
    d.saver.restore("quarter", card, 0);
    d.saver.restore("quarter", card, 0); // pressed twice
    const { body } = await d.answer();
    expect(body.removed).toEqual([]);
    expect(body.cards.map((c: any) => [c.id, c.name])).toEqual([[41, "Quarterly report to the SC"], [36, undefined], [15, undefined]]);
    expect(await d.waiting()).toBeUndefined();
  });

  it("undone before it was sent, nothing's deleted", async () => {
    const d = desk();
    d.patch("quarter", "36", { name: "First" });
    await d.waiting();
    const card = d.saver.cards("quarter")[0];
    d.saver.remove("quarter", "41");
    d.saver.restore("quarter", card, 0);
    await d.answer();
    expect((await d.answer()).body.removed).toEqual([]);
    expect(await d.waiting()).toBeUndefined();
  });

  it("a day's card that was really deleted gets a new id when it's put back, and is known by it", async () => {
    const d = desk();
    const card = d.saver.cards("MO-day")[1];
    d.saver.remove("MO-day", "11");
    await d.answer();
    d.saver.restore("MO-day", card, 1);
    await d.answer();
    d.saver.remove("MO-day", "11");
    expect((await d.answer()).body.removed).toEqual([100]);
  });

  it("moves a card from its day to the quarterly ones in one save", async () => {
    const d = desk();
    const [card, ...rest] = d.saver.cards("MO-day");
    d.saver.change({ "MO-day": rest, quarter: [...d.saver.cards("quarter"), { ...card, rule: "quarter-last", who: "MO-day" }] }, ["quarter"]);
    expect(d.shown()["MO-day"].map((c) => c.id)).toEqual([11]);
    const { part, body } = await d.answer();
    expect([part, body.removed]).toEqual(["quarter", []]);
    expect(body.cards.at(-1)).toMatchObject({ id: 10, name: "Monday weekly checks", who: "MO-day", rule: "quarter-last" });
    // Monday's next save doesn't take it for deleted.
    d.patch("MO-day", "11", { name: "Monthly" });
    expect((await d.answer()).body).toMatchObject({ cards: [{ id: 11, name: "Monthly" }], removed: [] });
  });

  it("a save that fails goes back to what the hub has, and what was waiting on it isn't sent", async () => {
    const d = desk();
    d.patch("MO-day", "10", { items: ["A"] });
    await d.waiting();
    d.patch("MO-day", "10", { items: ["A", "B"] });
    d.saver.remove("MO-day", "11");
    d.patch("quarter", "36", { name: "Still wanted" });
    await d.refuse();
    expect(d.failures).toEqual(["No signal"]);
    expect(d.shown()["MO-day"]).toBeUndefined();
    expect(d.saver.cards("MO-day").map((c) => c.items.length)).toEqual([2, 2]);
    // Never an empty day, which would clear it.
    expect((await d.answer()).part).toBe("quarter");
    expect(await d.waiting()).toBeUndefined();
    d.patch("MO-day", "10", { name: "Again" });
    expect((await d.answer()).body).toMatchObject({ cards: [{ id: 10, name: "Again" }, { id: 11 }], removed: [] });
  });

  it("opened again, it starts from the hub, but not while something's still being saved", async () => {
    const d = desk();
    d.patch("quarter", "41", { name: "Mine" });
    await d.waiting();
    d.saver.fresh();
    expect(d.saver.cards("quarter")[0].name).toBe("Mine");
    await d.answer();
    d.elsewhere(41, { name: "Somebody else's" });
    d.refetch();
    expect(d.saver.cards("quarter")[0].name).toBe("Mine");
    d.saver.fresh();
    expect(d.saver.cards("quarter")[0].name).toBe("Somebody else's");
  });

  it("shows what somebody else has done once a save from here is back, each card under the key it had", async () => {
    const d = desk();
    d.saver.change({ quarter: [...d.saver.cards("quarter"), { key: "new-a", name: "Stock", rule: "quarter-last", who: "quarter", cover: null, items: [] }] });
    d.elsewhere(36, { name: "Reference 4, by somebody else" });
    await d.answer();
    expect(d.shown().quarter.map((c) => [c.key, c.id, c.name])).toEqual([
      ["41", 41, "Quarterly report to the SC"], ["36", 36, "Reference 4, by somebody else"], ["15", 15, "Tuesday quarterly checks"], ["new-a", 100, "Stock"],
    ]);
    // A change to that card is made to theirs, not over it.
    d.patch("quarter", "36", { items: ["Line one"] });
    expect((await d.answer()).body.cards[1]).toMatchObject({ name: "Reference 4, by somebody else", items: ["Line one"] });
  });

  it("doesn't take back what's been changed here while a save was on its way", async () => {
    const d = desk();
    d.patch("MO-day", "10", { items: ["A"] });
    await d.waiting();
    // Monday's other card is made quarterly: only that section is sent.
    const monthly = d.saver.cards("MO-day")[1];
    d.saver.change({ "MO-day": [d.saver.cards("MO-day")[0]], quarter: [...d.saver.cards("quarter"), { ...monthly, rule: "quarter-last", who: "MO-day" }] }, ["quarter"]);
    await d.answer();
    expect(d.shown()["MO-day"].map((c) => c.id)).toEqual([10]);
    expect(d.shown().quarter.map((c) => c.id)).toEqual([41, 36, 15, 11]);
    await d.answer();
    expect([d.shown()["MO-day"].map((c) => c.id), d.shown().quarter.map((c) => c.id)]).toEqual([[10], [41, 36, 15, 11]]);
  });
});
