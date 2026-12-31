import db from "../db";
import type { ChecklistItem } from "../task/types";
import { linesOf } from "./routine";

type Tx = Awaited<ReturnType<typeof db.begin>>;

/**
 * One card, held while it's changed. Anyone else ticking it at that moment
 * waits their turn and gets the list as it then is, so nobody's tick is lost
 * (John, Dec 2026: two people on one list were wiping each other's).
 *
 * `change` gets the card as it is now and saves through `tx`. It should ask
 * the database for nothing else: that's looked up before.
 */
export async function withCardList<T>(
  taskId: number,
  change: (card: { status: string; lines: ChecklistItem[] }, tx: Tx) => Promise<T>,
): Promise<T | null> {
  const tx = await db.begin();
  try {
    const card = await tx.rawQueryRow<{ status: string; checklist: unknown }>(
      `SELECT status, checklist FROM tasks WHERE id = $1 FOR UPDATE`, taskId,
    );
    const out = card ? await change({ status: card.status, lines: linesOf(card.checklist) }, tx) : null;
    await tx.commit();
    return out;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}
