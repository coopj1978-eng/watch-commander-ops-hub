// Somebody sent to another station for a shift. The crewing board says where
// they've gone, and the detachment rota counts them once a day (John, Dec 2026:
// detaching someone already on a pump was saved but said it hadn't been, so
// every try counted again).

import { APIError } from "encore.dev/api";
import db from "../db";

export type Tx = Awaited<ReturnType<typeof db.begin>>;

/** Saves everything `change` does, or none of it. */
export async function allOrNothing<T>(change: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.begin();
  try {
    const out = await change(tx);
    await tx.commit();
    return out;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

/** Holds a person until it's saved, so two presses at the same moment can't both add them. */
export async function holdPerson(tx: Tx, userId: string): Promise<{ name: string }> {
  const person = await tx.rawQueryRow<{ name: string }>(`SELECT name FROM users WHERE id = $1 FOR NO KEY UPDATE`, userId);
  if (!person) throw APIError.notFound("They aren't on the hub any more. Refresh the page and try again.");
  return person;
}

/**
 * Puts a detachment on the record, which is what the rota counts, and gives
 * back its number. There's one for a person a day: a second that day puts the
 * first one right. Hold the person first.
 */
export async function recordDetachment(tx: Tx, d: {
  firefighter_id: string;
  firefighter_name: string;
  home_watch: string;
  to_station: string;
  detachment_date: string;
  reason?: string;
  notes?: string;
  by: string;
}): Promise<number> {
  const had = await tx.rawQueryRow<{ id: number }>(
    `SELECT id FROM detachments WHERE firefighter_id = $1 AND detachment_date = $2::date ORDER BY id DESC LIMIT 1`,
    d.firefighter_id, d.detachment_date,
  );
  if (had) {
    await tx.rawExec(
      `UPDATE detachments SET to_station = $2, reason = $3, notes = $4 WHERE id = $1`,
      had.id, d.to_station, d.reason ?? null, d.notes ?? null,
    );
    return had.id;
  }
  const added = await tx.rawQueryRow<{ id: number }>(
    `INSERT INTO detachments
       (firefighter_id, firefighter_name, home_watch, to_station, detachment_date, reason, notes, recorded_by_user_id)
     VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8)
     RETURNING id`,
    d.firefighter_id, d.firefighter_name, d.home_watch, d.to_station, d.detachment_date, d.reason ?? null, d.notes ?? null, d.by,
  );
  return added!.id;
}

/**
 * Takes that day off the record for somebody who isn't going after all, so the
 * rota doesn't count it (John, Jan 2027). Take them off the board first: it
 * stays if another shift's board that day still has them detached.
 */
export const offTheRota = (tx: Tx, userId: string, date: string) =>
  tx.rawExec(
    `DELETE FROM detachments
     WHERE firefighter_id = $1 AND detachment_date = $2::date
       AND NOT EXISTS (SELECT 1 FROM shift_crewing WHERE user_id = $1 AND shift_date = $2::date AND appliance = 'detached')`,
    userId, date,
  );
