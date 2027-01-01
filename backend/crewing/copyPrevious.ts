import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import { seatsNow } from "../lib/crewChange";
import { seatName } from "../lib/seats";
import { logActivity } from "../logging/logger";
import { changeBoard } from "./board";
import { lastCrew } from "./picks";
import { sheetFor } from "./sheet";
import type { CopyPreviousRequest, ListCrewingResponse } from "./types";

// POST /crewing/copy-previous
// Copies crewing from the most recent previous shift of the same type for this watch.
// It takes the place of whoever is on the pumps for the target date. Anyone already
// detached for it stays detached, and anyone who's off is left out (John, Jan 2027).
// With nobody to copy it gives back nobody, and the board stays as it was.
export const copyPrevious = api<CopyPreviousRequest, ListCrewingResponse>(
  { auth: true, expose: true, method: "POST", path: "/crewing/copy-previous" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    const [last, { why }] = await Promise.all([lastCrew(req), sheetFor(req)]);
    if (!last) return { entries: [] };

    const off = new Set(why.map((w) => w.id));
    let copied = 0;
    const { rows } = await changeBoard(req, auth.userID, (now) => {
      for (const r of now.rows) if (r.appliance === "detached" && r.user_id) off.add(r.user_id);
      const seats = seatsNow(now.rows).map(({ who: was, ...seat }) => {
        const id = last.seats.find((s) => seatName(s) === seatName(seat))?.id;
        return { ...seat, was: req.if_empty ? undefined : was, now: id && !off.has(id) ? { id } : undefined };
      });
      copied = seats.filter((s) => s.now).length;
      return copied ? { seats } : {};
    });
    if (!copied) return { entries: [] };

    await logActivity({
      user_id: auth.userID,
      action: "copy_previous_crewing",
      entity_type: "shift_crewing",
      entity_id: null,
      details: {
        watch: req.watch,
        shift_type: req.shift_type,
        source_date: last.date,
        target_date: req.shift_date,
        copied_count: copied,
      },
    });
    return { entries: rows };
  }
);
