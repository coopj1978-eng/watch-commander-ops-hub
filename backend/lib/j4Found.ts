// The J4 check's OK (John, Dec 2026 — it said "Found it" at first): the check
// starts with what's already on the J4 board for the appliance, and anything
// the crew finds back on it (or fixed) comes off the board when the check is
// completed.

/** More lines than one check can clear: far more than any board holds. */
export const MAX_FOUND = 500;

/** The line ids as sent: whole positive numbers, each once, at most MAX_FOUND. */
export function foundLineIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.size >= MAX_FOUND) break;
    if (typeof id === "number" && Number.isInteger(id) && id > 0) seen.add(id);
  }
  return [...seen];
}

/**
 * Kit the check still says is missing or defective. A line for any of it
 * stays on the board, whatever else was sent.
 */
export function stillOutItems(items: { equipment_item_id: number; status: string }[]): number[] {
  return [...new Set(items.filter((i) => i.status !== "OK").map((i) => i.equipment_item_id))];
}
