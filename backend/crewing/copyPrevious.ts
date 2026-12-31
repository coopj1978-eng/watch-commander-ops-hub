import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { allOrNothing } from "../lib/detach";
import { onWatchHereSql } from "../lib/station";
import { logActivity } from "../logging/logger";
import { ENTRY_ORDER, ENTRY_SQL } from "./entries";
import type { CopyPreviousRequest, ListCrewingResponse, CrewingEntry } from "./types";

/**
 * Who's worth copying: the watch's own people on the pumps, on one type of
 * shift. Somebody in from another watch was covering that shift only, and a
 * detachment was for that shift too: the rota says whose turn is next.
 */
const OURS = `shift_crewing p
       JOIN users u ON u.id = p.user_id AND u.left_at IS NULL
       LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
       WHERE p.watch = $1 AND p.shift_type = $2 AND p.appliance <> 'detached' AND p.is_change_of_shift = FALSE
         AND (LOWER(u.watch_unit) = LOWER($1) OR LOWER(fp.watch) = LOWER($1)) AND ${onWatchHereSql("fp")}`;

// POST /crewing/copy-previous
// Copies crewing from the most recent previous shift of the same type for this watch.
// It takes the place of whoever is on the pumps for the target date. Anyone already
// detached for it stays detached.
export const copyPrevious = api<CopyPreviousRequest, ListCrewingResponse>(
  { auth: true, expose: true, method: "POST", path: "/crewing/copy-previous" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    // Find the most recent shift_date before req.shift_date for this watch + shift_type
    const latestRow = await db.rawQueryRow<{ shift_date: string }>(
      `SELECT p.shift_date::text AS shift_date
       FROM ${OURS} AND p.shift_date < $3::date
       ORDER BY p.shift_date DESC
       LIMIT 1`,
      req.watch, req.shift_type, req.shift_date
    );

    if (!latestRow) {
      return { entries: [] };
    }

    const copied = await allOrNothing(async (tx) => {
      await tx.rawExec(
        `DELETE FROM shift_crewing
         WHERE watch = $1 AND shift_date = $2::date AND shift_type = $3 AND appliance <> 'detached'`,
        req.watch, req.shift_date, req.shift_type
      );
      return tx.rawQueryAll<{ id: number }>(
        `INSERT INTO shift_crewing
           (watch, shift_date, shift_type, appliance, user_id, crew_role, is_change_of_shift, created_by)
         SELECT p.watch, $3::date, p.shift_type, p.appliance, p.user_id, p.crew_role, FALSE, $5::text
         FROM ${OURS} AND p.shift_date = $4::date
           AND NOT EXISTS (
             SELECT 1 FROM shift_crewing d
             WHERE d.watch = $1 AND d.shift_type = $2 AND d.shift_date = $3::date AND d.user_id = p.user_id
           )
         ORDER BY p.created_at, p.id
         RETURNING id`,
        req.watch, req.shift_type, req.shift_date, latestRow.shift_date, auth.userID
      );
    });

    // Return full crewing for the target date
    const entries = await db.rawQueryAll<CrewingEntry>(
      `${ENTRY_SQL}
       WHERE sc.watch = $1 AND sc.shift_date = $2::date AND sc.shift_type = $3
       ${ENTRY_ORDER}`,
      req.watch, req.shift_date, req.shift_type
    );

    await logActivity({
      user_id: auth.userID,
      action: "copy_previous_crewing",
      entity_type: "shift_crewing",
      entity_id: null,
      details: {
        watch: req.watch,
        shift_type: req.shift_type,
        source_date: latestRow.shift_date,
        target_date: req.shift_date,
        copied_count: copied.length,
      },
    });

    return { entries };
  }
);
