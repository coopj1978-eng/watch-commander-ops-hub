import db from "../db";
import type { Tx } from "../lib/detach";
import type { CanteenDuty, CrewingEntry, ShiftType } from "./types";

/** One shift of a watch's. */
export interface OneShift {
  watch: string;
  /** YYYY-MM-DD, the day it starts. */
  shift_date: string;
  shift_type: ShiftType;
}

/**
 * Asks about one shift: as it's saved or, with `tx`, as it is in the middle of
 * a change. Encore won't build the hub if the database is handed about as a
 * value (ENC0034), so each way of asking is written out.
 */
const ask = <T extends object>(sql: string, { watch, shift_date, shift_type }: OneShift, tx?: Tx): Promise<T[]> =>
  tx ? tx.rawQueryAll<T>(sql, watch, shift_date, shift_type) : db.rawQueryAll<T>(sql, watch, shift_date, shift_type);

/** A person on the crewing board, as every request gives them back: "…FROM shift_crewing sc" with their name and role. */
export const ENTRY_SQL = `SELECT
         sc.id, sc.watch, sc.shift_date::text, sc.shift_type, sc.appliance,
         sc.user_id, u.name AS user_name, u.role AS user_system_role, u.rank AS user_rank,
         sc.external_name, sc.crew_role, sc.seat, sc.is_change_of_shift, sc.to_station, sc.notes, sc.created_at::text
       FROM shift_crewing sc
       LEFT JOIN users u ON sc.user_id = u.id`;

/** One shift's board: the pumps in turn, each from the officer in charge down. */
export const boardFor = (shift: OneShift, tx?: Tx) =>
  ask<CrewingEntry>(
    `${ENTRY_SQL}
     WHERE LOWER(sc.watch) = LOWER($1) AND sc.shift_date = $2::date AND sc.shift_type = $3
     ORDER BY sc.appliance,
         CASE sc.crew_role
           WHEN 'oic'    THEN 1 WHEN 'driver' THEN 2 WHEN 'ba'     THEN 3
           WHEN 'baeco'  THEN 4 WHEN 'ff'     THEN 5 ELSE 6
         END, sc.seat NULLS LAST, sc.created_at, sc.id`,
    shift, tx,
  );

export const DUTY_SQL = `SELECT cd.id, cd.watch, cd.shift_date::text AS shift_date, cd.shift_type, cd.user_id,
         u.name AS user_name, cd.created_at::text AS created_at
  FROM canteen_duties cd
  LEFT JOIN users u ON u.id = cd.user_id`;

/** Who's on canteen for one shift, in the order they were picked. */
export const canteenFor = (shift: OneShift, tx?: Tx) =>
  ask<CanteenDuty>(
    `${DUTY_SQL}
     WHERE LOWER(cd.watch) = LOWER($1) AND cd.shift_date = $2::date AND cd.shift_type = $3
     ORDER BY cd.created_at, cd.id`,
    shift, tx,
  );

/** Who's been marked as not in for one shift. */
export const notInFor = async (shift: OneShift, tx?: Tx): Promise<string[]> =>
  (await ask<{ user_id: string }>(
    `SELECT user_id FROM shift_not_in
     WHERE LOWER(watch) = LOWER($1) AND shift_date = $2::date AND shift_type = $3
     ORDER BY id`,
    shift, tx,
  )).map((r) => r.user_id);
