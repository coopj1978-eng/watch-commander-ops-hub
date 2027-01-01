import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import { sendTo, type Who } from "../lib/crewChange";
import { logActivity } from "../logging/logger";
import { changeBoard, lineOf } from "./board";
import type { Appliance, DetachRequest, DetachResponse } from "./types";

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
    const who: Who = req.user_id ? { id: req.user_id } : { name: typedName };

    let was: Appliance | undefined;
    const { rows } = await changeBoard(req, auth.userID, (now) => {
      was = lineOf(now.rows, who)?.appliance as Appliance | undefined;
      // Asked again, it puts the first right: they've gone somewhere else.
      return sendTo(now, who, { to_station: station, reason: req.reason?.trim() || undefined, notes: req.notes?.trim() || undefined });
    });
    const entry = lineOf(rows, who)!;

    await logActivity({
      user_id: auth.userID,
      action: "detach_crewing",
      entity_type: "shift_crewing",
      entity_id: String(entry.id),
      details: {
        watch: req.watch, shift_date: req.shift_date, shift_type: req.shift_type,
        user_id: req.user_id ?? null, external_name: typedName ?? null,
        to_station: station ?? null, came_off: was && was !== "detached" ? was : null,
      },
    });
    return { entry, was };
  },
);
