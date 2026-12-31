// Ticking a card off, wherever it's shown: the board, a shift opened in full,
// the card's own panel and Home. What's pressed shows at once, and only that is
// sent, so two people on the same list both keep their ticks (John, Dec 2026:
// each tick used to send the whole list as that phone had it, which took off
// whatever somebody else had ticked in the minute before). These are the rules
// for what shows meanwhile; lib/useTicks does the sending.

import type { QueryClient } from "@tanstack/react-query";
import type { task } from "~backend/client";
import { autoStatusFor, linesOf } from "~backend/lib/routine";
import type { ChecklistItem } from "~backend/task/types";
import { patchPlanItems } from "./shiftPlan";

/** What a tick can change on a card. */
export interface CardChange {
  checklist?: ChecklistItem[];
  status?: string;
  completed_by_name?: string;
  completed_at?: string | Date;
}

/** A card, as much as ticking it needs. */
export interface TickedCard extends CardChange {
  id: number;
  title: string;
  status: string;
}

export interface Who { id?: string; name?: string | null }

/** The columns ticking moves a card to and from. Whether they're still on the board is the server's to say. */
const USUAL = ["NotStarted", "Done"];

/** A card moved to another column, by you just now: a line's tick finishing it, or its own box on one with no lines. */
export const boxChange = (status: string, who: Who, now: Date = new Date()): CardChange => ({
  status,
  completed_by_name: status === "Done" ? who.name ?? undefined : undefined,
  completed_at: status === "Done" ? now.toISOString() : undefined,
});

/** One line pressed: ticked by you just now, or by nobody any more. The last one finishes the card. */
export function lineChange(card: Pick<TickedCard, "status" | "checklist">, label: string, done: boolean, who: Who, now: Date = new Date()): CardChange {
  const checklist = linesOf(card.checklist).map((line) => {
    if (line.label !== label) return line;
    const { done_by: _by, done_by_name: _name, done_at: _at, ...plain } = line;
    return done
      ? { ...plain, done, done_by: who.id, done_by_name: who.name ?? undefined, done_at: now.toISOString() }
      : { ...plain, done };
  });
  const status = autoStatusFor(card.status, checklist, USUAL);
  return { checklist, ...(status && boxChange(status, who, now)) };
}

/** Where the card was, put back: it couldn't be saved. */
export const boxBack = (was: TickedCard): CardChange =>
  ({ status: was.status, completed_by_name: was.completed_by_name, completed_at: was.completed_at });

/** The same with the line that was pressed. The other lines stay as they are now. */
export function lineBack(card: Pick<TickedCard, "checklist">, was: TickedCard, label: string): CardChange {
  const before = linesOf(was.checklist).find((line) => line.label === label);
  return { ...boxBack(was), checklist: linesOf(card.checklist).map((line) => (line.label === label && before ? before : line)) };
}

/** Ticks made elsewhere, put on a list that's being changed on this screen: by their wording, leaving the rest alone. */
export function takeTicks(mine: ChecklistItem[], theirs: ChecklistItem[]): ChecklistItem[] {
  const now = new Map(theirs.map((line) => [line.label, line]));
  return mine.map((line) => {
    const saved = now.get(line.label);
    return saved ? { ...line, done: saved.done, done_by: saved.done_by, done_by_name: saved.done_by_name, done_at: saved.done_at } : line;
  });
}

/** A change to one card, made in every list of tasks the pages have. */
export function patchCachedTask(client: QueryClient, id: number, change: (card: TickedCard) => CardChange): void {
  const apply = (t: TickedCard) => (Number(t.id) === Number(id) ? { ...t, ...change(t) } : t);
  client.setQueriesData({ queryKey: ["tasks"] }, (old: unknown) => {
    if (Array.isArray(old)) return old.map(apply);
    const lists = old as { tasks?: TickedCard[]; items?: task.PlanItem[] } | undefined;
    if (Array.isArray(lists?.tasks)) return { ...lists, tasks: lists.tasks.map(apply) };
    if (Array.isArray(lists?.items)) {
      const card = lists.items.find((i) => i.task && Number(i.task.id) === Number(id))?.task;
      return card
        ? { ...lists, items: patchPlanItems(lists.items, id, change(card as unknown as TickedCard) as Partial<task.ShiftTask>) }
        : old;
    }
    return old;
  });
}
