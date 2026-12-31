import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { allOrNothing, holdPerson, recordDetachment } from "../lib/detach";
import type { CreateDetachmentRequest, Detachment } from "./types";

// POST /detachments — record a firefighter detachment event. The crewing board
// saves both at once now (POST /crewing/detach); this is what a phone with the
// page still open from before that asks for first. Asked again for the same
// person and day, it puts the first one right.
export const create = api<CreateDetachmentRequest, Detachment>(
  { auth: true, expose: true, method: "POST", path: "/api/detachments" },
  async (req) => {
    const auth = getAuthData()!;
    // Only WCs and CCs change the crewing board (John, Nov 2026); the UI matches.
    requireRole(auth, "WC", "CC");

    const id = await allOrNothing(async (tx) => {
      await holdPerson(tx, req.firefighter_id);
      return recordDetachment(tx, { ...req, by: auth.userID });
    });

    const det = await db.rawQueryRow<{
      id: number;
      firefighter_id: string;
      firefighter_name: string;
      home_watch: string;
      to_station: string;
      detachment_date: string;
      reason: string | null;
      notes: string | null;
      recorded_by_user_id: string;
      created_at: string;
    }>(
      `SELECT id, firefighter_id, firefighter_name, home_watch, to_station,
              detachment_date::text, reason, notes, recorded_by_user_id, created_at::text
       FROM detachments WHERE id = $1`,
      id,
    );

    return {
      ...det!,
      reason: det!.reason ?? undefined,
      notes:  det!.notes  ?? undefined,
    };
  },
);
