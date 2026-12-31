import db from "../db";
import type { CrewingEntry, ShiftType } from "./types";

/** A person on the crewing board, as every request gives them back: "…FROM shift_crewing sc" with their name and role. */
export const ENTRY_SQL = `SELECT
         sc.id, sc.watch, sc.shift_date::text, sc.shift_type, sc.appliance,
         sc.user_id, u.name AS user_name, u.role AS user_system_role, u.rank AS user_rank,
         sc.external_name, sc.crew_role, sc.is_change_of_shift, sc.to_station, sc.notes, sc.created_at::text
       FROM shift_crewing sc
       LEFT JOIN users u ON sc.user_id = u.id`;

/** The pumps in turn, each from the officer in charge down. A copied crew all have the one time, so it goes on to the order they were put in. */
export const ENTRY_ORDER = `ORDER BY sc.appliance,
         CASE sc.crew_role
           WHEN 'oic'    THEN 1 WHEN 'driver' THEN 2 WHEN 'ba'     THEN 3
           WHEN 'baeco'  THEN 4 WHEN 'ff'     THEN 5 ELSE 6
         END, sc.created_at, sc.id`;

/** One shift's board. */
export const boardFor = (watch: string, date: string, shift: ShiftType) =>
  db.rawQueryAll<CrewingEntry>(
    `${ENTRY_SQL}
     WHERE LOWER(sc.watch) = LOWER($1) AND sc.shift_date = $2::date AND sc.shift_type = $3
     ${ENTRY_ORDER}`,
    watch, date, shift,
  );
