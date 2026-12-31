import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { allOrNothing, detachOnBoard, holdPerson } from "../lib/detach";
import { logActivity } from "../logging/logger";
import { ENTRY_SQL } from "./entries";
import type { AddCrewingRequest, CrewingEntry } from "./types";

/** Puts somebody on a seat, if they aren't on this board already. */
async function onASeat(req: AddCrewingRequest, by: string): Promise<number> {
  // Prevent same person appearing on two slots in the same shift.
  if (req.user_id) {
    const existing = await db.rawQueryRow<{ name: string; appliance: string }>(
      `SELECT u.name, sc.appliance FROM shift_crewing sc
       JOIN users u ON u.id = sc.user_id
       WHERE sc.user_id = $1 AND sc.watch = $2 AND sc.shift_date = $3::date AND sc.shift_type = $4`,
      req.user_id, req.watch, req.shift_date, req.shift_type
    );
    if (existing) {
      const where = existing.appliance === "detached" ? "detached" : `on ${existing.appliance.toUpperCase()}`;
      throw APIError.alreadyExists(`${existing.name} is already ${where} for this shift.`);
    }
  }

  const inserted = await db.rawQueryRow<{ id: number }>(
    `INSERT INTO shift_crewing
       (watch, shift_date, shift_type, appliance, user_id, external_name,
        crew_role, is_change_of_shift, notes, created_by)
     VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    req.watch,
    req.shift_date,
    req.shift_type,
    req.appliance,
    req.user_id   ?? null,
    req.external_name ?? null,
    req.crew_role,
    req.is_change_of_shift ?? false,
    req.notes     ?? null,
    by
  );
  return inserted!.id;
}

/**
 * Puts somebody on the Detached list. The page asks POST /crewing/detach for
 * this now. A phone with the page still open from before that saves the
 * detachment first and then asks here, so the station is on that.
 */
async function onTheDetachedList(req: AddCrewingRequest, by: string): Promise<number> {
  const { id } = await allOrNothing(async (tx) => {
    let station: string | undefined;
    if (req.user_id) {
      await holdPerson(tx, req.user_id);
      const saved = await tx.rawQueryRow<{ to_station: string }>(
        `SELECT to_station FROM detachments WHERE firefighter_id = $1 AND detachment_date = $2::date ORDER BY id DESC LIMIT 1`,
        req.user_id, req.shift_date
      );
      station = saved?.to_station;
    }
    return detachOnBoard(tx, { ...req, to_station: station, by });
  });
  return id;
}

// POST /crewing — add a crew member to an appliance for a shift
export const add = api<AddCrewingRequest, CrewingEntry>(
  { auth: true, expose: true, method: "POST", path: "/crewing" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    if (!req.user_id && !req.external_name) {
      // invalidArgument → 400 to client, dropped by Sentry beforeSend (user error, not a bug)
      throw APIError.invalidArgument("Either user_id or external_name is required");
    }

    const id = req.appliance === "detached" ? await onTheDetachedList(req, auth.userID) : await onASeat(req, auth.userID);

    await logActivity({
      user_id: auth.userID,
      action: "add_crewing",
      entity_type: "shift_crewing",
      entity_id: String(id),
      details: {
        watch: req.watch,
        shift_date: req.shift_date,
        shift_type: req.shift_type,
        appliance: req.appliance,
        crew_role: req.crew_role,
        user_id: req.user_id ?? null,
        external_name: req.external_name ?? null,
        is_change_of_shift: req.is_change_of_shift ?? false,
      },
    });

    // Return with user details joined
    const entry = await db.rawQueryRow<CrewingEntry>(`${ENTRY_SQL} WHERE sc.id = $1`, id);
    return entry!;
  }
);
