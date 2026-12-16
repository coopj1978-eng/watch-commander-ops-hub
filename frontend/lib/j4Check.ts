// The J4 check starts with the J4 board (John, Dec 2026): what's already up
// for the appliance comes first, each with Found it / Still missing (Fixed /
// Still defective for a defect), before the walk-round. Found it takes the
// line off the board when the check is completed; anything left as it was
// stays on the board, as before.

import { boardLine, outstanding, type BoardDefect, type Problem } from "./j4Board";

export interface BoardEntry {
  /** "kit:<item id>" or "line:<line id>": stable for React and for the found ticks. */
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

/** The two answers for a line on the board. */
export function answersFor(problem: Problem): { found: string; still: string } {
  return problem === "Missing" ? { found: "Found it", still: "Still missing" } : { found: "Fixed", still: "Still defective" };
}

/** "2 found", "1 fixed", "3 found or fixed": what comes off the board. */
export function foundLabel(entries: { problem: Problem }[]): string {
  const found = entries.filter((e) => e.problem === "Missing").length;
  const fixed = entries.length - found;
  if (found && fixed) return `${entries.length} found or fixed`;
  return found ? `${found} found` : `${fixed} fixed`;
}

/**
 * Whether the crew found it (or it's fixed): kit marked OK on the check, or
 * a typed-in line ticked Found it.
 */
export function isFound(
  entry: BoardEntry,
  statusOf: (kitId: number) => string | undefined,
  foundLines: ReadonlySet<number>,
): boolean {
  return entry.kitId != null ? statusOf(entry.kitId) === "OK" : entry.lineIds.every((id) => foundLines.has(id));
}

/** The lines that come off the board when the check is completed. */
export function foundLineIds(
  entries: BoardEntry[],
  statusOf: (kitId: number) => string | undefined,
  foundLines: ReadonlySet<number>,
): number[] {
  return entries.filter((e) => isFound(e, statusOf, foundLines)).flatMap((e) => e.lineIds);
}
