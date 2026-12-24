// What Tasks is filtered to. It opens as this person last left it, on any
// computer or phone, as People does (John, Dec 2026; lib/usePageSettings). The
// board, the "All tasks" list and the row of shifts are each kept on their
// own, so a link about the board leaves the other two alone.

import type { Task } from "~backend/task/types";
import { carriedOver } from "./shiftPlan";
import { dueDayDiff, isTaskOverdue } from "./taskDue";
import { TASK_LABELS } from "./taskLabels";

const inside = (kept: unknown) => (kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Record<string, unknown>) : null);

// ── The board ───────────────────────────────────────────────────────────────

export interface BoardFilters {
  /** Whose cards (their id), or "" for everyone's. */
  person: string;
  labels: string[];
  /** Only what's overdue or carried over. */
  overdue: boolean;
}

export const NO_BOARD_FILTERS: BoardFilters = { person: "", labels: [], overdue: false };

/** What was kept, tidied: a label that's gone isn't filtered on. */
export function tidyBoardFilters(kept: unknown): BoardFilters | null {
  const o = inside(kept);
  if (!o) return null;
  const labels = Array.isArray(o.labels) ? o.labels : [];
  return {
    person: typeof o.person === "string" ? o.person : "",
    labels: TASK_LABELS.map((l) => l.id as string).filter((id) => labels.includes(id)),
    overdue: o.overdue === true,
  };
}

/** What a link asks the board to show: Home's "Overdue tasks" is /tasks?overdue=1. */
export const boardFiltersFromUrl = (params: URLSearchParams): BoardFilters | null =>
  params.get("overdue") === "1" ? { ...NO_BOARD_FILTERS, overdue: true } : null;

type Card = Pick<Task, "title" | "status" | "due_at" | "tags" | "assigned_to_user_id">;

const named = (t: Pick<Task, "title">, search: string) => t.title.toLowerCase().includes(search.trim().toLowerCase());

/** Whether a card shows on the board. `shiftStart` is the shift the board is for: a card from before it was carried over. */
export function showsOnBoard(t: Card, filters: BoardFilters, search: string, shiftStart?: string): boolean {
  if (!named(t, search)) return false;
  if (filters.labels.length > 0 && !filters.labels.some((l) => (t.tags ?? []).includes(l))) return false;
  if (filters.overdue && (t.status === "Done" || !(isTaskOverdue(t.due_at) || carriedOver(t.due_at, shiftStart)))) return false;
  return !filters.person || t.assigned_to_user_id === filters.person;
}

// ── "All tasks" ─────────────────────────────────────────────────────────────

export const LIST_CHOICES = {
  status: ["NotStarted", "InProgress", "Blocked", "Done"],
  priority: ["High", "Med", "Low"],
  due: ["overdue", "today", "week", "month"],
} as const;

export interface ListFilters {
  status: (typeof LIST_CHOICES)["status"][number] | "all";
  priority: (typeof LIST_CHOICES)["priority"][number] | "all";
  due: (typeof LIST_CHOICES)["due"][number] | "all";
}

export const NO_LIST_FILTERS: ListFilters = { status: "all", priority: "all", due: "all" };

export function tidyListFilters(kept: unknown): ListFilters | null {
  const o = inside(kept);
  if (!o) return null;
  const one = <T extends string>(choices: readonly T[], v: unknown): T | "all" => choices.find((c) => c === v) ?? "all";
  return { status: one(LIST_CHOICES.status, o.status), priority: one(LIST_CHOICES.priority, o.priority), due: one(LIST_CHOICES.due, o.due) };
}

/** Whether a task shows in the list. What's done isn't overdue, and what has no date isn't due by any. */
export function showsInList(t: Pick<Task, "title" | "status" | "priority" | "due_at">, filters: ListFilters, search: string, now = new Date()): boolean {
  if (!named(t, search)) return false;
  if (filters.status !== "all" && t.status !== filters.status) return false;
  if (filters.priority !== "all" && t.priority !== filters.priority) return false;
  if (filters.due === "all") return true;
  if (!t.due_at) return false;
  const days = dueDayDiff(new Date(t.due_at), now);
  if (filters.due === "overdue") return days < 0 && t.status !== "Done";
  return days >= 0 && days <= { today: 0, week: 7, month: 30 }[filters.due];
}

// ── The row of shifts ───────────────────────────────────────────────────────

/** "Blue only": the row holds your own watch's shifts. */
export interface ShiftRow { onlyMine: boolean }

export const tidyShiftRow = (kept: unknown): ShiftRow | null => {
  const o = inside(kept);
  return o && { onlyMine: o.onlyMine === true };
};
