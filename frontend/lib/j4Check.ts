// The J4 check starts with the J4 board (John, Dec 2026): what's already up
// for the appliance comes first, before the walk-round, each with the
// lockers' three answers — OK, Defect, Missing — what the board says now
// reading "Still missing" or "Still defective". OK takes the line off the
// board when the check is completed; the other problem (it's back, but it's
// defective) changes what the line says; left as it was, it stays as before.

import { boardLine, outstanding, type BoardDefect, type Problem } from "./j4Board";

export interface BoardEntry {
  /** "kit:<item id>" or "line:<line id>": stable for React and for a typed-in line's answer. */
  key: string;
  /** The board lines it stands for: one, or more when two lines are about the same kit. */
  lineIds: number[];
  item: string;
  remarks: string;
  problem: Problem;
  /** Where it lives: "Front Cab", "Offside Front · Locker 7 · Shelf 6"; "" when not known. */
  where: string;
  /** Up since (its oldest line's date). */
  since: string;
  /**
   * The kit item it's about on this check's list, which carries the answer;
   * null when the line was typed in, or its kit is no longer on the list.
   */
  kitId: number | null;
}

/**
 * The appliance's lines on the board, as the check's first list: kit in the
 * walk-round's order (the ids given), then lines with no kit on the list,
 * oldest first. Two lines about the same kit are one entry.
 */
export function boardEntries(defects: BoardDefect[], applianceId: number, kitOrder: number[]): BoardEntry[] {
  const position = new Map(kitOrder.map((id, i) => [id, i] as const));
  const lines = defects
    .filter((d) => outstanding(d) && d.appliance_id === applianceId)
    .sort((a, b) => a.reported_at.localeCompare(b.reported_at) || a.id - b.id);

  const byKit = new Map<number, BoardEntry>();
  const loose: BoardEntry[] = [];
  for (const d of lines) {
    const line = boardLine(d);
    const kitId = d.equipment_item_id != null && position.has(d.equipment_item_id) ? d.equipment_item_id : null;
    const had = kitId != null ? byKit.get(kitId) : undefined;
    if (had) {
      had.lineIds.push(d.id);
      if (line.remarks && !had.remarks.includes(line.remarks)) {
        had.remarks = had.remarks ? `${had.remarks} · ${line.remarks}` : line.remarks;
      }
      // Gone is gone: one line saying it's missing makes the item missing.
      if (line.problem === "Missing") had.problem = "Missing";
      continue;
    }
    const entry: BoardEntry = {
      key: kitId != null ? `kit:${kitId}` : `line:${d.id}`,
      lineIds: [d.id],
      item: line.item,
      remarks: line.remarks,
      problem: line.problem,
      where: line.where,
      since: d.reported_at,
      kitId,
    };
    if (kitId != null) byKit.set(kitId, entry);
    else loose.push(entry);
  }

  const kit = [...byKit.values()].sort((a, b) => position.get(a.kitId!)! - position.get(b.kitId!)!);
  return [...kit, ...loose];
}

/** A line's answer at the check: back and OK, or (still, or now) missing or defective. */
export type Answer = "OK" | Problem;

/**
 * The three answers for a line on the board, in the lockers' order and
 * words (OK, Defect, Missing). What the board says now reads "Still …".
 */
export function answersFor(problem: Problem): { value: Answer; label: string }[] {
  return [
    { value: "OK", label: "OK" },
    { value: "Defective", label: problem === "Defective" ? "Still defective" : "Defect" },
    { value: "Missing", label: problem === "Missing" ? "Still missing" : "Missing" },
  ];
}

/**
 * How many are counted once an item's answer changes: all of them, unless
 * it's missing. One already missing goes back to what the last check counted
 * (none, if it doesn't say); a number typed in before "Missing" is kept.
 */
export function countFor(
  item: { status: Answer; expected_quantity: number; quantity_checked: number; boardProblem?: Problem; lastCount?: number },
  to: Answer,
): number {
  const all = item.expected_quantity;
  if (to === "Missing") {
    if (item.boardProblem === "Missing") return item.lastCount ?? 0;
    return item.quantity_checked < all ? item.quantity_checked : 0;
  }
  return to === "Defective" && item.status === "OK" ? item.quantity_checked : all;
}

/**
 * A line's answer: kit carries it on its own row of the check, so the
 * walk-round agrees; a typed-in line has its own. Until it's answered, it's
 * what the board says.
 */
export function answerOf(
  entry: BoardEntry,
  statusOf: (kitId: number) => string | undefined,
  typed: ReadonlyMap<string, Answer>,
): Answer {
  if (entry.kitId == null) return typed.get(entry.key) ?? entry.problem;
  const status = statusOf(entry.kitId);
  return status === "OK" || status === "Missing" || status === "Defective" ? status : entry.problem;
}

/** The answer changes what the line says: still out, but the other problem. */
export const changesProblem = (entry: { problem: Problem }, answer: Answer): boolean =>
  answer !== "OK" && answer !== entry.problem;

/** "2 OK": the lines that come off the board. */
export function foundLabel(entries: unknown[]): string {
  return `${entries.length} OK`;
}

/** "1 now defective", "2 now missing", "3 changed": lines the check changes. */
export function changedLabel(answers: Answer[]): string {
  const defective = answers.filter((a) => a === "Defective").length;
  const missing = answers.length - defective;
  if (defective && missing) return `${answers.length} changed`;
  return defective ? `${defective} now defective` : `${missing} now missing`;
}

/** Whether the crew found it (or it's fixed): answered OK. */
export function isFound(
  entry: BoardEntry,
  statusOf: (kitId: number) => string | undefined,
  typed: ReadonlyMap<string, Answer>,
): boolean {
  return answerOf(entry, statusOf, typed) === "OK";
}

/** The lines that come off the board when the check is completed. */
export function foundLineIds(
  entries: BoardEntry[],
  statusOf: (kitId: number) => string | undefined,
  typed: ReadonlyMap<string, Answer>,
): number[] {
  return entries.filter((e) => isFound(e, statusOf, typed)).flatMap((e) => e.lineIds);
}

/**
 * Typed-in lines (no kit on the check's list) the crew found to be the other
 * problem, for the check to change on the board, with what they wrote about
 * it. Kit says so on its own row.
 */
export function changedDefects(
  entries: BoardEntry[],
  typed: ReadonlyMap<string, Answer>,
  notes: ReadonlyMap<string, string>,
): { id: number; problem: Problem; note?: string }[] {
  return entries.flatMap((entry) => {
    const answer = typed.get(entry.key);
    if (entry.kitId != null || !answer || answer === "OK" || !changesProblem(entry, answer)) return [];
    const note = (notes.get(entry.key) ?? "").trim();
    return entry.lineIds.map((id) => (note ? { id, problem: answer, note } : { id, problem: answer }));
  });
}
