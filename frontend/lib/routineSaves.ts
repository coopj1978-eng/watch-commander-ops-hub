// Routines saves as you go. A change shows at once, and changes are sent one
// after another in the order they were made, each with its cards as they are by
// then. A card that's been changed goes whole; the rest go only for their place
// in the order, so a page that's out of date doesn't undo what somebody else has
// done since, and shows it once its own change is back.

import type { task } from "~backend/client";
import type { TaskTemplate } from "~backend/task/types";
import { byQuarterlyOrder, isQuarterly, QUARTER, type CardRound } from "~backend/lib/quarterly";
import { linksForSave, linksFromChecklist, type LineLinks } from "./lineLinks";

export interface PlanCard {
  /** The template id as a string, or a made-up key for one added here. It stays the same while Routines is open. */
  key: string;
  id?: number;
  name: string;
  rule: string;
  /** A quarterly card: who does it, as its slot is kept ('quarter', 'quarter-blue', 'TU-day'). Not on the two below, which have theirs. */
  who?: string;
  /** 0 = the quarterly report to the SC, every watch's; 1–5 = that reference's card, for the watch holding it. */
  refNo?: number | null;
  /** On the office's list (the Watch and Crew Commanders do it), not the crew's. */
  office?: boolean;
  cover: string | null;
  items: string[];
  /** The web address a line's wording opens, for the lines that have one (lib/lineLinks.ts). */
  links?: LineLinks;
  /** The card's own links, kept as a task card keeps them ("Name\nhttps://…" or the address). */
  cardLinks?: string[];
}

/** Cards by the part of Routines they're in: 'every', a day and shift such as 'MO-day', or 'quarter' for the quarterly ones. */
export type PlanParts = Record<string, PlanCard[]>;

/** How a card in a part comes round, as its template keeps it. */
export const roundOf = (part: string, card: PlanCard): CardRound => ({
  routine_slot: part === QUARTER ? card.who ?? null : part, routine_rule: card.rule,
  reference_no: card.refNo, reference_cadence: card.refNo == null ? null : "quarterly",
});

/** The part of Routines a card is in, or null for one that isn't in it. */
export const partOf = (t: CardRound): string | null => (isQuarterly(t) ? QUARTER : t.routine_slot ?? null);

/** What's on the server, as Routines shows it. */
export function cardsByPart(templates: TaskTemplate[]): Map<string, PlanCard[]> {
  const parts = new Map<string, PlanCard[]>();
  for (const t of [...templates].sort(byQuarterlyOrder)) {
    const part = partOf(t);
    if (!part) continue;
    parts.set(part, [...(parts.get(part) ?? []), {
      key: String(t.id), id: t.id, name: t.name, rule: t.routine_rule ?? "weekly",
      ...(part === QUARTER ? { who: t.routine_slot ?? undefined, refNo: t.reference_no } : {}),
      office: t.for_office, cover: t.cover ?? null, items: (t.checklist ?? []).map((i) => i.label), links: linksFromChecklist(t.checklist), cardLinks: t.card_links ?? [],
    }]);
  }
  return parts;
}

/** The templates once a part has been saved: what came back takes the place of what was there. */
export function withSaved(old: TaskTemplate[], part: string, saved: TaskTemplate[]): TaskTemplate[] {
  const ids = new Set(saved.map((t) => t.id));
  const there = (t: TaskTemplate) => (part === QUARTER ? isQuarterly(t) : t.routine_slot === part);
  return [...old.filter((t) => !there(t) && !ids.has(t.id)), ...saved];
}

type Body = { cards: task.RoutineCardInput[]; removed: number[] };
type Answer = { cards: task.TaskTemplate[]; keys: { key: string; id: number }[] };

export interface RoutineSaver {
  /** A part's cards as they are now, with what hasn't been saved yet. */
  cards(part: string): PlanCard[];
  /** Cards changed, added or moved from one part to another. `send`: the parts to save, in order (all of them, unless said). */
  change(parts: PlanParts, send?: string[]): void;
  remove(part: string, key: string): void;
  /** Puts a deleted card back where it was. */
  restore(part: string, card: PlanCard, at: number): void;
  /** Routines was opened again: it starts from what's on the server, unless something is still being saved. */
  fresh(): void;
}

export function routineSaver(o: {
  /** A part's cards on the server, as last seen: the same ones each time until they change there (that's how a changed one is told). */
  onServer: (part: string) => PlanCard[];
  put: (part: string, body: Body) => Promise<Answer>;
  /** What's been changed since Routines was opened, to show. */
  show: (changed: PlanParts) => void;
  saved: (part: string, cards: Answer["cards"]) => void;
  /** A save didn't go through: what it was about is back as the server has it. */
  failed: (error: Error) => void;
}): RoutineSaver {
  let drafts: PlanParts = {};
  let queue = Promise.resolve();
  let waiting = 0;
  /** Ids given to cards added here, by key. */
  const ids = new Map<string, number>();
  /** Cards changed since they were last sent, by key. */
  const changed = new Set<string>();
  /** Parts with something to send. */
  const unsent = new Set<string>();
  /** Cards deleted, and not yet from the server. */
  const removed = new Map<string, { part: string; card: PlanCard }>();

  const idOf = (c: PlanCard) => ids.get(c.key) ?? c.id;
  const cards = (part: string) => drafts[part] ?? o.onServer(part);
  const set = (next: PlanParts) => { drafts = next; o.show(next); };

  const whole = (c: PlanCard, part: string): task.RoutineCardInput => ({
    key: c.key, id: idOf(c), name: c.name, rule: c.rule, cover: c.cover, items: c.items, links: linksForSave(c.links, c.items), card_links: c.cardLinks ?? [],
    for_office: c.office ?? false,
    ...(part === QUARTER && c.who ? { who: c.who } : {}),
  });

  const send = async (part: string) => {
    const now = drafts[part];
    // Nothing new, or a save before this one failed and took it back.
    if (!now || !unsent.delete(part)) return;
    const body: Body = {
      cards: now.map((c) => (idOf(c) && !changed.has(c.key) ? { key: c.key, id: idOf(c) } : whole(c, part))),
      removed: [...removed.values()].flatMap((r) => (r.part === part ? idOf(r.card) ?? [] : [])),
    };
    for (const c of now) changed.delete(c.key);
    for (const [key, r] of removed) if (r.part === part) removed.delete(key);
    const answer = await o.put(part, body);
    for (const k of answer.keys) ids.set(k.key, k.id);
    o.saved(part, answer.cards);
    // Somebody else may have changed a card too, so what shows from here is what
    // came back, each card under the key it has here. Not if there's been another
    // change here since this was sent: the next answer has both.
    if (drafts[part] !== now) return;
    const keys = new Map(now.map((c) => [idOf(c), c.key]));
    const back = cardsByPart(answer.cards as unknown as TaskTemplate[]).get(part) ?? [];
    set({ ...drafts, [part]: back.map((c) => ({ ...c, key: keys.get(c.id) ?? c.key })) });
  };

  const giveUp = (parts: string[]) => {
    const rest = { ...drafts };
    for (const part of parts) {
      for (const c of rest[part] ?? []) changed.delete(c.key);
      for (const [key, r] of removed) if (r.part === part) removed.delete(key);
      unsent.delete(part);
      delete rest[part];
    }
    set(rest);
  };

  const change = (parts: PlanParts, toSend = Object.keys(parts)) => {
    for (const [part, next] of Object.entries(parts)) {
      const before = new Set(cards(part));
      for (const c of next) if (!before.has(c)) changed.add(c.key);
    }
    for (const part of toSend) unsent.add(part);
    set({ ...drafts, ...parts });
    waiting++;
    queue = queue.then(async () => {
      try {
        for (const part of toSend) await send(part);
      } catch (e) {
        giveUp(Object.keys(parts));
        o.failed(e as Error);
      } finally {
        waiting--;
      }
    });
  };

  return {
    cards, change,
    remove(part, key) {
      const card = cards(part).find((c) => c.key === key);
      if (!card) return;
      removed.set(key, { part, card });
      change({ [part]: cards(part).filter((c) => c.key !== key) });
    },
    restore(part, card, at) {
      const now = cards(part);
      if (now.some((c) => c.key === card.key)) return;
      removed.delete(card.key);
      change({ [part]: [...now.slice(0, at), { ...card }, ...now.slice(at)] });
    },
    fresh() {
      if (waiting > 0) return;
      changed.clear(); unsent.clear(); removed.clear();
      set({});
    },
  };
}
