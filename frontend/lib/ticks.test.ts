import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { boxBack, boxChange, lineBack, lineChange, patchCachedTask, takeTicks, type TickedCard } from "./ticks";

const joe = { id: "joe", name: "Joe Barr" };
const at = new Date("2026-12-31T08:20:00Z");
const evansTick = { label: "Boards", done: true, done_by: "evan", done_by_name: "Evan Shaw", done_at: "2026-12-31T08:05:00.000Z" };
const card = (over: Partial<TickedCard> = {}): TickedCard => ({
  id: 5, title: "Start of shift", status: "NotStarted",
  checklist: [evansTick, { label: "Flags", done: false }, { label: "Keys", done: false }], ...over,
});

describe("a line that's pressed", () => {
  it("shows who and when at once, and leaves everyone else's alone", () => {
    const now = lineChange(card(), "Keys", true, joe, at);
    expect(now.checklist).toEqual([
      evansTick, { label: "Flags", done: false },
      { label: "Keys", done: true, done_by: "joe", done_by_name: "Joe Barr", done_at: at.toISOString() },
    ]);
    expect(now).not.toHaveProperty("status");
  });
  it("finishes the card when it's the last one", () => {
    const now = lineChange(card({ checklist: [evansTick, { label: "Keys", done: false }] }), "Keys", true, joe, at);
    expect(now).toMatchObject({ status: "Done", completed_by_name: "Joe Barr", completed_at: at.toISOString() });
  });
  it("is nobody's once it's unticked, and a finished card is back in To Do", () => {
    const now = lineChange(card({ status: "Done", checklist: [evansTick], completed_by_name: "Evan Shaw" }), "Boards", false, joe, at);
    expect(now).toEqual({ checklist: [{ label: "Boards", done: false }], status: "NotStarted", completed_by_name: undefined, completed_at: undefined });
  });
});

describe("one that couldn't be saved", () => {
  it("goes back as it was, with ticks made since left on", () => {
    const was = card();
    const pressed = { ...was, ...lineChange(was, "Keys", true, joe, at) };
    const since = { ...pressed, ...lineChange(pressed, "Flags", true, joe, at) };
    const back = lineBack(since, was, "Keys");
    expect(back.checklist!.map((l) => l.done)).toEqual([true, true, false]);
    expect(back.status).toBe("NotStarted");
  });
  it("puts a finished card back as finished, by whoever finished it", () => {
    const was = card({ status: "Done", checklist: [evansTick], completed_by_name: "Evan Shaw", completed_at: evansTick.done_at });
    const pressed = { ...was, ...lineChange(was, "Boards", false, joe, at) };
    expect(lineBack(pressed, was, "Boards")).toEqual({ checklist: [evansTick], status: "Done", completed_by_name: "Evan Shaw", completed_at: evansTick.done_at });
  });
  it("does the same for a card with only its own box", () => {
    expect(boxChange("Done", joe, at)).toEqual({ status: "Done", completed_by_name: "Joe Barr", completed_at: at.toISOString() });
    expect(boxChange("InProgress", joe, at)).toEqual({ status: "InProgress", completed_by_name: undefined, completed_at: undefined });
    expect(boxBack(card({ checklist: undefined }))).toEqual({ status: "NotStarted", completed_by_name: undefined, completed_at: undefined });
  });
});

describe("takeTicks", () => {
  it("puts other people's ticks on a list that's being changed, by their wording", () => {
    const mine = [{ label: "Boards", done: false }, { label: "Flags up", done: false }, { label: "New line", done: false }];
    expect(takeTicks(mine, [evansTick, { label: "Flags", done: true }])).toEqual([evansTick, mine[1], mine[2]]);
  });
});

describe("patchCachedTask", () => {
  it("changes that card in every list it's in, and nothing else", () => {
    const client = new QueryClient();
    const other = card({ id: 6 });
    const plan = (c: TickedCard) => ({ shift: {}, items: [{ title: c.title, status: c.status, task: c }, { title: "To come", status: "Coming" }] });
    client.setQueryData(["tasks", "Blue"], [card(), other]);
    client.setQueryData(["tasks", "shift", "mine", "Blue"], { shift: { watch: "Blue" }, tasks: [card(), other] });
    client.setQueryData(["tasks", "plan", "a"], plan(card()));
    client.setQueryData(["tasks", "plan", "b"], plan(other));
    client.setQueryData(["schedule"], [card()]);

    patchCachedTask(client, 5, (c) => lineChange(c, "Keys", true, joe, at));

    const ticked = (c: TickedCard) => c.checklist!.filter((l) => l.done).map((l) => l.label);
    expect(client.getQueryData<TickedCard[]>(["tasks", "Blue"])!.map(ticked)).toEqual([["Boards", "Keys"], ["Boards"]]);
    const board = client.getQueryData<{ shift: object; tasks: TickedCard[] }>(["tasks", "shift", "mine", "Blue"])!;
    expect(board.tasks.map(ticked)).toEqual([["Boards", "Keys"], ["Boards"]]);
    expect(board.shift).toEqual({ watch: "Blue" });
    expect(ticked(client.getQueryData<{ items: { task: TickedCard }[] }>(["tasks", "plan", "a"])!.items[0].task)).toEqual(["Boards", "Keys"]);
    expect(client.getQueryData(["tasks", "plan", "b"])).toEqual(plan(other));
    expect(client.getQueryData(["schedule"])).toEqual([card()]);
  });
});
