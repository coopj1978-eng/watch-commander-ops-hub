import { describe, expect, it } from "vitest";
import {
  NO_BOARD_FILTERS, NO_LIST_FILTERS, boardFiltersFromUrl, showsInList, showsOnBoard, tidyBoardFilters, tidyListFilters, tidyShiftRow,
  type ListFilters,
} from "./taskFilters";

const day = (n: number, from = new Date()) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + n, 12);
const card = (over: Record<string, unknown> = {}) => ({ title: "Check the ladders", status: "NotStarted", priority: "Med", due_at: day(0), tags: ["routine"], assigned_to_user_id: "u_amy", ...over }) as never;

describe("the board's filters", () => {
  it("come back as they were left", () => {
    const left = { person: "u_amy", labels: ["training", "routine"], overdue: true };
    expect(tidyBoardFilters(JSON.parse(JSON.stringify(left)))).toEqual(left);
  });
  it("lose what's odd, and a label there isn't any more", () => {
    expect(tidyBoardFilters({ person: 3, labels: ["routine", "gone", 7], overdue: "yes" })).toEqual({ person: "", labels: ["routine"], overdue: false });
    expect(tidyBoardFilters({ labels: "routine" })).toEqual(NO_BOARD_FILTERS);
    for (const odd of [null, undefined, "routine", 3, ["routine"]]) expect(tidyBoardFilters(odd)).toBeNull();
  });
  it("can be asked for by a link, which leaves everything else off", () => {
    expect(boardFiltersFromUrl(new URLSearchParams("overdue=1"))).toEqual({ person: "", labels: [], overdue: true });
    for (const other of ["", "task=12", "new=1", "shift=2026-12-23-day", "view=list"]) expect(boardFiltersFromUrl(new URLSearchParams(other))).toBeNull();
  });
  it("show every card when nothing's on", () => {
    for (const t of [card(), card({ tags: undefined, assigned_to_user_id: undefined, due_at: undefined }), card({ status: "Done" })]) expect(showsOnBoard(t, NO_BOARD_FILTERS, "")).toBe(true);
  });
  it("go by person, by any of the labels, and by the search", () => {
    expect(showsOnBoard(card(), { ...NO_BOARD_FILTERS, person: "u_amy" }, "")).toBe(true);
    expect(showsOnBoard(card({ assigned_to_user_id: undefined }), { ...NO_BOARD_FILTERS, person: "u_amy" }, "")).toBe(false);
    expect(showsOnBoard(card(), { ...NO_BOARD_FILTERS, labels: ["admin", "routine"] }, "")).toBe(true);
    expect(showsOnBoard(card({ tags: undefined }), { ...NO_BOARD_FILTERS, labels: ["admin"] }, "")).toBe(false);
    expect(showsOnBoard(card(), NO_BOARD_FILTERS, " LADDER ")).toBe(true);
    expect(showsOnBoard(card(), NO_BOARD_FILTERS, "hose")).toBe(false);
  });
  it("late means overdue or carried over, and never something that's done", () => {
    const late = { ...NO_BOARD_FILTERS, overdue: true };
    expect(showsOnBoard(card({ due_at: day(-3) }), late, "")).toBe(true);
    expect(showsOnBoard(card({ due_at: day(-3), status: "Done" }), late, "")).toBe(false);
    expect(showsOnBoard(card({ due_at: day(3) }), late, "", day(3).toISOString())).toBe(false);
    expect(showsOnBoard(card({ due_at: undefined }), late, "", day(0).toISOString())).toBe(false);
  });
});

describe("the All tasks list's filters", () => {
  it("come back as they were left, without anything odd", () => {
    expect(tidyListFilters({ status: "InProgress", priority: "High", due: "week" })).toEqual({ status: "InProgress", priority: "High", due: "week" });
    expect(tidyListFilters({ status: "Gone", priority: 3 })).toEqual(NO_LIST_FILTERS);
    for (const odd of [null, "all", ["Done"]]) expect(tidyListFilters(odd)).toBeNull();
  });
  const due = (which: ListFilters["due"], over: Record<string, unknown>, now = new Date(2026, 11, 24, 12)) =>
    showsInList(card(over), { ...NO_LIST_FILTERS, due: which }, "", now);
  const on = (n: number) => day(n, new Date(2026, 11, 24, 12));
  it("overdue is what's late and not done", () => {
    expect(due("overdue", { due_at: on(-1) })).toBe(true);
    expect(due("overdue", { due_at: on(-1), status: "Done" })).toBe(false);
    expect(due("overdue", { due_at: on(0) })).toBe(false);
    // Before 08:00 last night's shift is still running.
    expect(due("overdue", { due_at: on(-1) }, new Date(2026, 11, 24, 7))).toBe(false);
  });
  it("due today, this week and this month start from today", () => {
    expect([-1, 0, 1].map((n) => due("today", { due_at: on(n) }))).toEqual([false, true, false]);
    expect([-1, 0, 7, 8].map((n) => due("week", { due_at: on(n) }))).toEqual([false, true, true, false]);
    expect([-1, 0, 30, 31].map((n) => due("month", { due_at: on(n) }))).toEqual([false, true, true, false]);
    expect(due("today", { due_at: on(0), status: "Done" })).toBe(true);
  });
  it("something with no date only shows when no date's asked for", () => {
    expect(due("all", { due_at: undefined })).toBe(true);
    for (const which of ["overdue", "today", "week", "month"] as const) expect(due(which, { due_at: undefined })).toBe(false);
  });
  it("go by status, priority and the search too", () => {
    expect(showsInList(card(), { ...NO_LIST_FILTERS, status: "NotStarted", priority: "Med" }, "ladd")).toBe(true);
    expect(showsInList(card(), { ...NO_LIST_FILTERS, status: "Done" }, "")).toBe(false);
    expect(showsInList(card(), { ...NO_LIST_FILTERS, priority: "High" }, "")).toBe(false);
    expect(showsInList(card(), NO_LIST_FILTERS, "hose")).toBe(false);
  });
});

it("the row of shifts keeps to your own watch only when that was asked for", () => {
  expect(tidyShiftRow({ onlyMine: true })).toEqual({ onlyMine: true });
  expect(tidyShiftRow({})).toEqual({ onlyMine: false });
  expect(tidyShiftRow("yes")).toBeNull();
});
