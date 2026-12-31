import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { allOrNothing, detachOnBoard, holdPerson, recordDetachment } from "../lib/detach";
import { logActivity } from "../logging/logger";
import { ENTRY_SQL } from "./entries";
import type { CrewingEntry, DetachRequest, DetachResponse } from "./types";

// POST /crewing/detach — send somebody to another station for a shift: onto the
// Detached list (off their seat, if they had one) and onto the detachment rota,
// both or neither. A name typed in only goes on the list: the rota counts the
// watch.
export const detach = api<DetachRequest, DetachResponse>(
  { auth: true, expose: true, method: "POST", path: "/crewing/detach" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    const typedName = req.user_id ? undefined : req.external_name?.trim();
    const station = req.to_station?.trim();
    if (!req.user_id && !typedName) throw APIError.invalidArgument("Say who's going.");
    if (req.user_id && !station) throw APIError.invalidArgument("Say which station they're going to.");
    const reason = req.reason?.trim() || undefined;
    const notes = req.notes?.trim() || undefined;

    const { id, was } = await allOrNothing(async (tx) => {
      const person = req.user_id ? await holdPerson(tx, req.user_id) : null;
      const entry = await detachOnBoard(tx, {
        watch: req.watch, shift_date: req.shift_date, shift_type: req.shift_type,
        user_id: req.user_id, external_name: typedName, is_change_of_shift: !person,
        to_station: station, notes, by: auth.userID,
      });
      if (person) {
        await recordDetachment(tx, {
          firefighter_id: req.user_id!, firefighter_name: person.name, home_watch: req.watch,
          to_station: station!, detachment_date: req.shift_date, reason, notes, by: auth.userID,
        });
      }
      return entry;
    });

    await logActivity({
      user_id: auth.userID,
      action: "detach_crewing",
      entity_type: "shift_crewing",
      entity_id: String(id),
      details: {
        watch: req.watch, shift_date: req.shift_date, shift_type: req.shift_type,
        user_id: req.user_id ?? null, external_name: typedName ?? null,
        to_station: station ?? null, came_off: was && was !== "detached" ? was : null,
      },
    });

    const entry = await db.rawQueryRow<CrewingEntry>(`${ENTRY_SQL} WHERE sc.id = $1`, id);
    return { entry: entry!, was };
  },
);
