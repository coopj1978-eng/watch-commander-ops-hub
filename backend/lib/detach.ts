// Somebody sent to another station for a shift. They go on the board's Detached
// list once, coming off their seat if they had one, and the detachment rota
// counts them once a day (John, Dec 2026: detaching someone already on a pump
// was saved but said it hadn't been, so every try counted again).

import { APIError } from "encore.dev/api";
import db from "../db";
import type { Appliance, ShiftType } from "../crewing/types";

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
 * Puts somebody on a shift's Detached list: moved there from their seat, or
 * added if they weren't on the board. `was` says where they were.
 */
export async function detachOnBoard(tx: Tx, e: {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  /** Somebody in the hub, or a name typed in. */
  user_id?: string;
  external_name?: string;
  is_change_of_shift?: boolean;
  to_station?: string;
  notes?: string;
  by: string;
}): Promise<{ id: number; was?: Appliance }> {
  const [column, who] = e.user_id ? ["user_id", e.user_id] : ["external_name", e.external_name];
  const on = await tx.rawQueryRow<{ id: number; appliance: Appliance }>(
    `SELECT id, appliance FROM shift_crewing
     WHERE LOWER(watch) = LOWER($1) AND shift_date = $2::date AND shift_type = $3 AND ${column} = $4
     ORDER BY id LIMIT 1 FOR UPDATE`,
    e.watch, e.shift_date, e.shift_type, who ?? null,
  );
  if (on) {
    await tx.rawExec(
      `UPDATE shift_crewing SET appliance = 'detached', crew_role = 'detached', to_station = $2, notes = $3, updated_at = NOW() WHERE id = $1`,
      on.id, e.to_station ?? null, e.notes ?? null,
    );
    return { id: on.id, was: on.appliance };
  }
  const added = await tx.rawQueryRow<{ id: number }>(
    `INSERT INTO shift_crewing
       (watch, shift_date, shift_type, appliance, user_id, external_name, crew_role, is_change_of_shift, to_station, notes, created_by)
     VALUES ($1, $2::date, $3, 'detached', $4, $5, 'detached', $6, $7, $8, $9)
     RETURNING id`,
    e.watch, e.shift_date, e.shift_type, e.user_id ?? null, e.user_id ? null : e.external_name ?? null,
    e.is_change_of_shift ?? false, e.to_station ?? null, e.notes ?? null, e.by,
  );
  return { id: added!.id };
}
