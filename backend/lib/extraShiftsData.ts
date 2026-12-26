import db from "../db";
import type { ShiftBooking } from "./extraShifts";

/**
 * Someone's own bookings over some dates, and the ones they're covering, for
 * lib/extraShifts. `except` leaves one out, for when it's being changed.
 */
export function bookingsFor(userId: string, from: string, to: string, except?: number): Promise<ShiftBooking[]> {
  // A night belongs to the day it starts, whatever an older booking's end date says.
  return db.rawQueryAll<ShiftBooking>(
    `SELECT sa.id::int AS id, sa.type, sa.user_id, u.name AS user_name, sa.start_date::date::text AS start,
            (CASE WHEN sa.shift_day_night = 'Night' THEN sa.start_date ELSE sa.end_date END)::date::text AS "end",
            sa.shift_day_night AS day_night, sa.watch_unit, sa.covering_watch, sa.covering_user_id,
            COALESCE(cu.name, sa.covering_name) AS covering_name, sa.toil_hours::text AS toil_hours
     FROM shift_adjustments sa
     JOIN users u ON u.id = sa.user_id
     LEFT JOIN users cu ON cu.id = sa.covering_user_id
     WHERE (sa.user_id = $1 OR sa.covering_user_id = $1)
       AND sa.start_date::date <= $3::date
       AND (CASE WHEN sa.shift_day_night = 'Night' THEN sa.start_date ELSE sa.end_date END)::date >= $2::date
       AND sa.id <> $4
     ORDER BY sa.id`,
    userId, from, to, except ?? -1
  );
}
