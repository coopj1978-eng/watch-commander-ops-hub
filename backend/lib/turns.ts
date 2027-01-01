// Whose turn it is. Canteen and detachments each go round a watch's
// firefighters, whoever's waited longest first, and somebody who's never been
// is at the top. Firefighters only (John, 17 Nov 2026): Watch and Crew
// Commanders never do canteen, and arrange their own detached duty.

import db from "../db";
import type { RotaMember } from "../detachments/types";
import { onWatchHereSql } from "./station";

export interface CanteenTurn {
  user_id: string;
  name: string;
  system_role: string;
  rank: string | null;
  /** Date of their last canteen (YYYY-MM-DD), null if never. */
  last_date: string | null;
  last_shift_type: string | null;
  /** Canteen shifts in the last 90 days. */
  recent_count: number;
}

export const canteenTurns = (watch: string) =>
  db.rawQueryAll<CanteenTurn>(
    `SELECT u.id AS user_id, u.name, u.role AS system_role, u.rank,
            last.shift_date::text AS last_date, last.shift_type AS last_shift_type,
            COALESCE(recent.n, 0)::int AS recent_count
     FROM users u
     LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
     LEFT JOIN LATERAL (
       SELECT shift_date, shift_type FROM canteen_duties
       WHERE user_id = u.id ORDER BY shift_date DESC, created_at DESC LIMIT 1
     ) last ON true
     LEFT JOIN LATERAL (
       SELECT COUNT(*) AS n FROM canteen_duties
       WHERE user_id = u.id AND shift_date >= CURRENT_DATE - 90
     ) recent ON true
     WHERE LOWER(COALESCE(u.watch_unit, fp.watch)) = LOWER($1)
       AND u.left_at IS NULL
       AND ${onWatchHereSql("fp")}
       AND u.role = 'FF'
     ORDER BY last.shift_date ASC NULLS FIRST, recent.n ASC, u.name ASC`,
    watch,
  );

export const detachmentTurns = (watch: string) =>
  db.rawQueryAll<RotaMember>(
    `SELECT
       u.id   AS firefighter_id,
       u.name AS firefighter_name,
       u.watch_unit,
       d.last_detachment_date,
       d.last_to_station,
       d.last_reason,
       COALESCE(d.total_detachments, 0)::int AS total_detachments
     FROM users u
     LEFT JOIN firefighter_profiles hp ON hp.user_id = u.id
     LEFT JOIN LATERAL (
       SELECT
         detachment_date::text AS last_detachment_date,
         to_station            AS last_to_station,
         reason                AS last_reason,
         (SELECT COUNT(*)::int FROM detachments WHERE firefighter_id = u.id) AS total_detachments
       FROM detachments
       WHERE firefighter_id = u.id
       ORDER BY detachment_date DESC
       LIMIT 1
     ) d ON true
     WHERE LOWER(u.watch_unit) = LOWER($1)
       AND u.left_at IS NULL
       AND ${onWatchHereSql("hp")}
       AND u.role = 'FF'
     ORDER BY d.last_detachment_date ASC NULLS FIRST, u.name ASC`,
    watch,
  );
