/**
 * Routines, day by day (Nov 2026): a station's routine changes every day but
 * repeats each week, and some checks are done every shift. The Routines
 * planner keeps the cards for each slot — 'every' or a weekday + shift such as
 * 'MO-day' / 'MO-night' — and the quarterly ones together (lib/quarterly). A
 * slot can hold several cards (John's Trello board has "Monday weekly" and
 * "Monday monthly"), each a template with a rule for which weeks it comes
 * round.
 * No Encore imports, so it can be unit-tested directly.
 */

import type { ChecklistItem, ChecklistTick } from "../task/types";

export const ROUTINE_DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
const DAY_NAMES: Record<string, string> = {
  MO: "Monday", TU: "Tuesday", WE: "Wednesday", TH: "Thursday", FR: "Friday", SA: "Saturday", SU: "Sunday",
};

export interface RoutineSlotSpec {
  name: string;
  title: string;
  rrule: string;
  per_shift: true;
  shift_only: "day" | "night" | null;
}

/** What a routine slot's template looks like, or null for an unknown slot. */
export function routineSlotSpec(slot: string): RoutineSlotSpec | null {
  if (slot === "every") {
    return { name: "Every shift checks", title: "Every shift checks", rrule: "FREQ=DAILY;INTERVAL=1", per_shift: true, shift_only: null };
  }
  const m = slot.match(/^(MO|TU|WE|TH|FR|SA|SU)-(day|night)$/);
  if (!m) return null;
  const day = DAY_NAMES[m[1]];
  const shift = m[2] as "day" | "night";
  const title = shift === "day" ? `${day} routine` : `${day} night routine`;
  return { name: title, title, rrule: `FREQ=WEEKLY;BYDAY=${m[1]};INTERVAL=1`, per_shift: true, shift_only: shift };
}

/** Which weeks a routine card comes round, on its slot's weekday. */
export const ROUTINE_RULES = ["weekly", "first", "last", "quarter-last"] as const;
export type RoutineRule = (typeof ROUTINE_RULES)[number];

/**
 * Whether a card with this rule is due on a date (its slot's weekday):
 * weekly — every week; first — the first of that weekday in the month;
 * last — the last of it in the month; quarter-last — the last of it in
 * January, April, July and October (e.g. SWAH: last Tuesday of the quarter).
 */
export function routineRuleFires(rule: string | null | undefined, dateIso: string): boolean {
  const [y, m, d] = dateIso.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isLast = d + 7 > daysInMonth;
  switch (rule ?? "weekly") {
    case "first": return d <= 7;
    case "last": return isLast;
    case "quarter-last": return isLast && [1, 4, 7, 10].includes(m);
    default: return true;
  }
}

/**
 * A line's link made safe to keep: a web address (http/https, no spaces, not
 * absurdly long), or nothing. The wording opens it; the tick box still ticks.
 */
export function cleanLineUrl(url: unknown): string | undefined {
  const u = typeof url === "string" ? url.trim() : "";
  return u.length <= 2000 && /^https?:\/\/[^\s]+$/i.test(u) ? u : undefined;
}

/** A checklist with each line's link checked — a bad one is dropped, the line stays. */
export function cleanChecklistLinks(list: ChecklistItem[]): ChecklistItem[] {
  return (Array.isArray(list) ? list : []).map((item) => {
    const { url, ...rest } = item;
    const safe = cleanLineUrl(url);
    return safe ? { ...rest, url: safe } : rest;
  });
}

/**
 * Item labels from the planner: trimmed, no blanks, no repeats, at most 40.
 * `links` gives the web address for any line that has one, by its wording.
 */
export function cleanRoutineItems(labels: string[], links: { label: string; url: string }[] = []): ChecklistItem[] {
  const urlOf = new Map<string, string>();
  for (const l of Array.isArray(links) ? links : []) {
    const safe = cleanLineUrl(l?.url);
    if (safe) urlOf.set(String(l.label ?? "").trim().toLowerCase(), safe);
  }
  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const raw of labels) {
    const label = String(raw ?? "").trim().slice(0, 120);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    const url = urlOf.get(key);
    items.push(url ? { label, done: false, url } : { label, done: false });
    if (items.length >= 40) break;
  }
  return items;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * A line reworded in place: the list is the same length, the old wording at
 * that position is gone and the new wording wasn't there before. Its tick
 * (and who ticked it) belongs to the new wording.
 */
function rewordedFrom(before: ChecklistItem[], afterLabels: string[], idx: number): ChecklistItem | undefined {
  const old = before[idx];
  if (!old || before.length !== afterLabels.length) return undefined;
  if (afterLabels.some((l) => norm(l) === norm(old.label))) return undefined;
  if (before.some((b) => norm(b.label) === norm(afterLabels[idx]))) return undefined;
  return old;
}

/** The line this was before its list was changed: the same words, the same but for their capitals, or reworded where it stood. */
const lineBefore = (before: ChecklistItem[], afterLabels: string[], idx: number): ChecklistItem | undefined =>
  before.find((b) => b.label === afterLabels[idx])
  ?? before.find((b) => norm(b.label) === norm(afterLabels[idx]))
  ?? rewordedFrom(before, afterLabels, idx);

/**
 * A template's new checklist applied to a card that's already on the board:
 * items keep their ticks (and who ticked them) by label, a reworded item
 * keeps its tick, new items arrive unticked, and items taken off the
 * template go — unless already ticked, so nobody's work disappears.
 */
export function mergeChecklist(card: ChecklistItem[], template: ChecklistItem[]): ChecklistItem[] {
  const byLabel = new Map(card.map((i) => [norm(i.label), i]));
  const labels = template.map((t) => t.label);
  const used = new Set<ChecklistItem>();
  const merged: ChecklistItem[] = template.map((t, idx) => {
    const had = byLabel.get(norm(t.label)) ?? rewordedFrom(card, labels, idx);
    if (had) used.add(had);
    // The link is the template's: adding, changing or removing it there
    // reaches the card, whatever the card had.
    const { url: _was, ...kept } = had ?? { label: t.label, done: false };
    return t.url ? { ...kept, label: t.label, url: t.url } : { ...kept, label: t.label };
  });
  const kept = new Set(template.map((t) => norm(t.label)));
  for (const i of card) if (i.done && !used.has(i) && !kept.has(norm(i.label))) merged.push(i);
  return merged;
}

/**
 * The card's own lines with only these ticks put on them: the lines somebody
 * pressed, or the whole list from someone who may tick a card but not change
 * it. Lines they added, removed or reworded are ignored, so an out-of-date
 * screen can't undo someone else's edit.
 */
export function ticksOnly(before: ChecklistItem[], ticks: (ChecklistTick | ChecklistItem)[]): ChecklistItem[] {
  const want = new Map(ticks.map((i) => [i.label, !!i.done]));
  return before.map((i) => (want.has(i.label) ? { ...i, done: want.get(i.label)! } : i));
}

/**
 * A list whose wording was changed on one screen: that screen's lines, each
 * with the tick the server has for it. Somebody else's tick since the screen
 * was opened isn't lost with the edit.
 */
export function keepTicks(before: ChecklistItem[], after: ChecklistItem[]): ChecklistItem[] {
  const labels = after.map((i) => i.label);
  return after.map((item, idx) => ({ ...item, done: !!lineBefore(before, labels, idx)?.done }));
}

/**
 * What ticking does to a card's column. Ticking never starts a card for you
 * (John, 18 Nov 2026: a card stays where it is until someone moves it — In
 * Progress is set by hand). Only finishing counts: the last tick takes a To
 * Do or In Progress card to Done, and unticking a Done card puts it back in
 * To Do. Cards in custom columns stay where they are.
 * Returns the new column, or null to leave it.
 */
export function autoStatusFor(status: string, checklist: { done: boolean }[], columnKeys: string[]): string | null {
  if (checklist.length === 0) return null;
  const has = (k: string) => columnKeys.includes(k);
  const all = checklist.every((i) => i.done);
  if (all && (status === "NotStarted" || status === "InProgress") && has("Done")) return "Done";
  if (!all && status === "Done" && has("NotStarted")) return "NotStarted";
  return null;
}

/** A card's list as it comes from the database, whichever way that gives it. */
export function linesOf(stored: unknown): ChecklistItem[] {
  const list = typeof stored === "string" ? JSON.parse(stored) : stored;
  return Array.isArray(list) ? list : [];
}

/**
 * Who ticked what: items newly ticked get the person and time, items that
 * stay ticked keep what the server already had (never the client's copy),
 * and unticked items lose them. Matched by label; a line reworded in place
 * keeps the tick it had.
 */
export function stampChecklist(
  before: ChecklistItem[],
  after: ChecklistItem[],
  who: { id: string; name: string | null },
  now: Date = new Date(),
): ChecklistItem[] {
  const labels = after.map((i) => i.label);
  return after.map((item, idx) => {
    const { done_by, done_by_name, done_at, ...plain } = item;
    if (!item.done) return { ...plain, done: false };
    const old = lineBefore(before, labels, idx);
    if (old?.done && old.done_by) {
      return { ...plain, done: true, done_by: old.done_by, done_by_name: old.done_by_name, done_at: old.done_at };
    }
    if (old?.done) return { ...plain, done: true };
    return { ...plain, done: true, done_by: who.id, done_by_name: who.name ?? undefined, done_at: now.toISOString() };
  });
}

const linkUrlOf = (stored: string) => (stored.split("\n").pop() ?? "").trim();

/**
 * A routine card's own links (John, Nov 2026: a link that's "permanently
 * there", like a task card's), kept as a task card keeps them: the address,
 * or a name and the address on two lines. Web addresses only, no repeats,
 * at most 10.
 */
export function cleanCardLinks(links: unknown): string[] {
  if (!Array.isArray(links)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of links) {
    const lines = String(raw ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    const url = cleanLineUrl(lines.pop());
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const name = lines.join(" ").replace(/\s+/g, " ").slice(0, 80);
    out.push(name ? `${name}\n${url}` : url);
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * A card on the board after its routine card's links change: the routine's
 * links first, then any the card was given of its own that day.
 */
export function mergeCardLinks(card: string[] | null | undefined, oldTemplate: string[], newTemplate: string[]): string[] {
  const fromTemplate = new Set([...oldTemplate, ...newTemplate].map(linkUrlOf));
  const own = (card ?? []).filter((a) => !fromTemplate.has(linkUrlOf(a)));
  return [...newTemplate, ...own];
}
