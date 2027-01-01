import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import { seatFor, sendTo, type Who } from "../lib/crewChange";
import type { Pump, SeatRole } from "../lib/seats";
import { logActivity } from "../logging/logger";
import { changeBoard, lineOf } from "./board";
import type { AddCrewingRequest, CrewingEntry } from "./types";

// POST /crewing — put somebody in a seat for a shift, if it's free and they
// aren't on the board already. (The pages send somebody to another station with
// POST /crewing/detach. A phone with the page still open from before that saves
// the detachment first and then asks here, so the station's on that.)
export const add = api<AddCrewingRequest, CrewingEntry>(
  { auth: true, expose: true, method: "POST", path: "/crewing" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    const typed = req.external_name?.trim();
    const who: Who = req.user_id ? { id: req.user_id } : { name: typed };
    if (!who.id && !who.name) {
      // invalidArgument → 400 to client, dropped by Sentry beforeSend (user error, not a bug)
      throw APIError.invalidArgument("Either user_id or external_name is required");
    }

    const { rows } = await changeBoard(req, auth.userID, (now) => {
      if (req.appliance === "detached") {
        const saved = now.records.find((r) => r.id === who.id);
        return sendTo(now, who, { to_station: saved?.to_station ?? undefined, reason: saved?.reason ?? undefined, notes: saved?.notes ?? undefined });
      }
      const pump = req.appliance as Pump;
      const seat = req.seat ? { pump, role: req.crew_role as SeatRole, n: req.seat } : seatFor(now.rows, pump, req.crew_role);
      if (!seat) throw APIError.invalidArgument("Pick a seat for them on the pump.");
      return { seats: [{ ...seat, now: who }] };
    });
    const entry = lineOf(rows, who)!;

    await logActivity({
      user_id: auth.userID,
      action: "add_crewing",
      entity_type: "shift_crewing",
      entity_id: String(entry.id),
      details: {
        watch: req.watch,
        shift_date: req.shift_date,
        shift_type: req.shift_type,
        appliance: req.appliance,
        crew_role: req.crew_role,
        user_id: who.id ?? null,
        external_name: who.name ?? null,
        is_change_of_shift: entry.is_change_of_shift,
      },
    });
    return entry;
  }
);
