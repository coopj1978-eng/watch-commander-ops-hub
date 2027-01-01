import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { allOrNothing, holdPerson, offTheRota } from "../lib/detach";
import { logActivity } from "../logging/logger";
import { holdBoard } from "./board";
import type { OneShift } from "./entries";

interface Line extends OneShift {
  appliance: string;
  crew_role: string;
  user_id: string | null;
  external_name: string | null;
  to_station: string | null;
}

// DELETE /crewing/:id — take somebody off a shift's board. Off the Detached
// list, that day comes off the detachment rota too: they didn't go. Somebody
// who's been moved since has another line (board.ts), so they're left alone.
export const remove = api<{ id: number }, { ok: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/crewing/:id" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    const find = `SELECT watch, shift_date::text, shift_type, appliance, crew_role, user_id, external_name, to_station
       FROM shift_crewing WHERE id = $1`;
    const on = await db.rawQueryRow<OneShift>(find, req.id);
    if (!on) return { ok: true }; // somebody else has already
    const line = await allOrNothing(async (tx) => {
      await holdBoard(tx, on, auth.userID);
      const now = await tx.rawQueryRow<Line>(find, req.id);
      if (!now) return null; // moved or taken off while this waited its turn
      const gone = now.appliance === "detached" ? now.user_id : null;
      if (gone) await holdPerson(tx, gone);
      await tx.rawExec(`DELETE FROM shift_crewing WHERE id = $1`, req.id);
      if (gone) await offTheRota(tx, gone, now.shift_date);
      return now;
    });

    if (line) {
      await logActivity({
        user_id: auth.userID,
        action: "remove_crewing",
        entity_type: "shift_crewing",
        entity_id: req.id.toString(),
        details: { ...line },
      });
    }
    return { ok: true };
  }
);
