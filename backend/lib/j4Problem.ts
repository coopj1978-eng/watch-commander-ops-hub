// Missing or Defective on the J4 board, and a line changing from one to the
// other at a check (John, Dec 2026: "we still need a defect button" — kit
// that was missing is back, but it's defective).

import { MAX_FOUND } from "./j4Found";

export type Problem = "Missing" | "Defective";

// The board's own rule (frontend/lib/j4Board.ts, problemOf): keep the two in step.
// Words that mean the kit isn't there. "Lost pressure" is a fault, not missing kit.
const MISSING_WORDS =
  /\b(missing|lost(?! (pressure|power|air|charge))|left (at|behind)|not on (the )?(appliance|pump|machine|truck|unit|run)|not returned|never returned)\b/i;
// Words that mean it's there but no good — only to tell which comes first.
const FAULT_WORDS =
  /\b(defective|broken|damaged|faulty|fault|repairs?|expired|out of test|failed|fails|leak(s|ing)?|cracked|torn|u\/s|unserviceable|not working)\b/i;

/**
 * Missing or Defective. A J4 check writes one of the two as the title; a line
 * typed in by hand is Missing when it says so (whichever word comes first
 * wins, so "Defective – strap missing" is Defective) and Defective otherwise.
 */
export function problemOf(title: string | null, detail: string | null): Problem {
  const t = (title ?? "").trim();
  if (/^missing$/i.test(t)) return "Missing";
  if (/^defective$/i.test(t)) return "Defective";
  const text = `${t}. ${(detail ?? "").trim()}`;
  const missing = text.search(MISSING_WORDS);
  if (missing < 0) return "Defective";
  const fault = text.search(FAULT_WORDS);
  return fault >= 0 && fault < missing ? "Defective" : "Missing";
}

interface Wording {
  title: string | null;
  description: string | null;
}

/**
 * The lines to change when a check finds the kit to be `to`. The board says
 * missing when any of its lines does (gone is gone), as the check shows it;
 * when that's already `to`, nothing changes. Otherwise each line that says
 * the other problem changes.
 */
export function linesToSwitch<T extends Wording>(lines: T[], to: Problem): T[] {
  if (lines.length === 0) return [];
  const says = (l: T) => problemOf(l.title, l.description);
  const board: Problem = lines.some((l) => says(l) === "Missing") ? "Missing" : "Defective";
  return board === to ? [] : lines.filter((l) => says(l) !== to);
}

// The word a line had in front of its remarks ("Missing – ", "Defective: ").
const LEAD_WORD = /^(missing|defective)\b[\s.,:;–—-]*/i;

/**
 * A line's wording once it's changed to `to`. It stays the same line, so
 * its date, order and J7 stay with it. A line a check wrote ("Missing" or
 * "Defective" as its title) takes the new word as its title; a line typed in
 * keeps its wording, with the new word in front of its remarks. What the
 * crew wrote at the check, when they wrote something, becomes the remarks.
 */
export function switchedLine(line: Wording, to: Problem, note?: string | null): { title: string; description: string } {
  const title = (line.title ?? "").trim();
  const remarks = ((note ?? "").trim() || (line.description ?? "").trim()).replace(LEAD_WORD, "").trim();
  if (!title || /^(missing|defective)$/i.test(title)) return { title: to, description: remarks };
  return { title, description: remarks ? `${to} – ${remarks}` : to };
}

/** The longest note kept from a check. */
export const MAX_NOTE = 500;

export interface ChangedLine {
  id: number;
  problem: Problem;
  note: string;
}

/**
 * Lines with no kit on the check's list that the crew found to be the other
 * problem, as sent: whole positive ids, Missing or Defective, each line once,
 * at most MAX_FOUND.
 */
export function changedLines(list: unknown): ChangedLine[] {
  if (!Array.isArray(list)) return [];
  const out = new Map<number, ChangedLine>();
  for (const raw of list) {
    if (out.size >= MAX_FOUND) break;
    if (!raw || typeof raw !== "object") continue;
    const { id, problem, note } = raw as { id?: unknown; problem?: unknown; note?: unknown };
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0 || out.has(id)) continue;
    if (problem !== "Missing" && problem !== "Defective") continue;
    out.set(id, { id, problem, note: typeof note === "string" ? note.trim().slice(0, MAX_NOTE) : "" });
  }
  return [...out.values()];
}
