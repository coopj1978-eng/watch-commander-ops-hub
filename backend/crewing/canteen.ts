import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { requireRole } from "../auth/rbac";
import { CANTEEN_MOST } from "../lib/crewChange";
import { canteenTurns, type CanteenTurn } from "../lib/turns";
import { changeBoard } from "./board";
import { canteenFor, DUTY_SQL } from "./entries";
import type { CanteenDuty, ShiftType } from "./types";

// Canteen duty — one or two people per shift, anyone on the watch, picked on
// the crewing board by a WC or CC. They still ride (it's an extra duty), so
// it's kept apart from shift_crewing. The rota orders the watch by how long
// since each person last did canteen, longest first — like detachments.

export interface CanteenShiftRequest {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
}

export interface AddCanteenRequest {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  user_id: string;
}

// GET /canteen — who's on canteen for one shift
export const listCanteen = api<CanteenShiftRequest, { duties: CanteenDuty[] }>(
  { auth: true, expose: true, method: "GET", path: "/canteen" },
  async (req) => ({ duties: await canteenFor(req) }),
);

// POST /canteen — put a firefighter on canteen for a shift (done by a WC/CC, at most two)
export const addCanteen = api<AddCanteenRequest, CanteenDuty>(
  { auth: true, expose: true, method: "POST", path: "/canteen" },
  async (req) => {
    const auth = getAuthData()!;
    requireRole(auth, "WC", "CC");

    const { canteen } = await changeBoard(req, auth.userID, (now) => {
      const here = now.canteen.map((c) => c.id);
      if (here.includes(req.user_id)) throw APIError.alreadyExists("Already on canteen for this shift");
      if (here.length >= CANTEEN_MOST) throw APIError.failedPrecondition(`Canteen already has ${CANTEEN_MOST} people for this shift`);
      return { canteen: { was: here, now: [...here, req.user_id] } };
    });
    return canteen.find((d) => d.user_id === req.user_id)!;
  },
);

// DELETE /canteen/:id — take someone off canteen (WC/CC)
export const removeCanteen = api<{ id: number }, { ok: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/canteen/:id" },
  async (req) => {
    requireRole(getAuthData()!, "WC", "CC");
    const row = await db.rawQueryRow<{ id: number }>(
      `DELETE FROM canteen_duties WHERE id = $1 RETURNING id`, req.id,
    );
    if (!row) throw APIError.notFound("Canteen duty not found");
    return { ok: true };
  },
);

// GET /canteen-rota — the watch's firefighters, longest since canteen first (never = top)
export const canteenRota = api<{ watch: string }, { members: CanteenTurn[] }>(
  { auth: true, expose: true, method: "GET", path: "/canteen-rota" },
  async (req) => ({ members: await canteenTurns(req.watch) }),
);

// GET /canteen-history — recent canteen duties for a watch, newest first
export const canteenHistory = api<{ watch: string; limit?: number }, { duties: CanteenDuty[] }>(
  { auth: true, expose: true, method: "GET", path: "/canteen-history" },
  async (req) => {
    const limit = Math.min(Math.max(Number(req.limit) || 40, 1), 200);
    const duties = await db.rawQueryAll<CanteenDuty>(
      `${DUTY_SQL}
       WHERE LOWER(cd.watch) = LOWER($1)
       ORDER BY cd.shift_date DESC,
                CASE cd.shift_type WHEN '2nd Night' THEN 4 WHEN '1st Night' THEN 3 WHEN '2nd Day' THEN 2 ELSE 1 END DESC,
                cd.created_at
       LIMIT $2`,
      req.watch, limit,
    );
    return { duties };
  },
);
