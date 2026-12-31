import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { absenceViewer, seesEveryWatch } from "../lib/absenceAccess";
import { sameWatch } from "../lib/extraShifts";
import { rollCall, type RollCall, type SheetReason } from "../lib/rollCall";
import { watchShiftOn } from "../lib/shiftRota";
import { absenceCovers, shiftStrength, type StrengthAbsence } from "../lib/strength";
import { loadStrengthData } from "../lib/strengthData";
import { canteenFor } from "./canteen";
import { boardFor } from "./entries";
import type { ShiftType } from "./types";

interface CrewSheetRequest {
  watch: string;
  /** YYYY-MM-DD, the day the shift starts. */
  shift_date: string;
  shift_type: ShiftType;
}

export interface CrewSheet extends RollCall {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  /** When this was true, as the server's clock has it. */
  at: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SHIFTS: ShiftType[] = ["1st Day", "2nd Day", "1st Night", "2nd Night"];

/**
 * GET /crewing/sheet — one shift's roll call sheet (lib/rollCall): the pumps,
 * canteen, who's detached, who hasn't been placed and who's off, in one answer.
 * WC/CC only, like the riding count, and it says the same about who may know
 * why: sickness and bookings for any watch, leave only for the reader's own.
 */
export const sheet = api<CrewSheetRequest, CrewSheet>(
  { auth: true, expose: true, method: "GET", path: "/crewing/sheet" },
  async (req) => {
    requireRole(getAuthData()!, "WC", "CC");
    const { watch, shift_date: date, shift_type } = req;
    if (!ISO.test(date)) throw APIError.invalidArgument("shift_date must be YYYY-MM-DD");
    if (!SHIFTS.includes(shift_type)) throw APIError.invalidArgument("Unknown shift");
    if (!watchShiftOn(watch, date)) throw APIError.invalidArgument("Unknown watch");

    const at = new Date().toISOString();
    const [viewer, data, board, canteen] = await Promise.all([
      absenceViewer(),
      loadStrengthData(watch, date, date),
      boardFor(watch, date, shift_type),
      canteenFor(watch, date, shift_type),
    ]);
    const ownWatch = seesEveryWatch(viewer) || sameWatch(viewer.watch, watch);
    const strength = shiftStrength({
      watch, date,
      dayNight: shift_type.includes("Night") ? "Night" : "Day",
      roster: data.roster, absences: data.absences, adjustments: data.adjustments,
    });

    // Anyone here from another watch: whose, and are they off sick? (The riding
    // count only knows who's off on the watch itself.)
    const own = new Set(data.roster.map((m) => m.id));
    const visitors = [...new Set([...board.map((e) => e.user_id), ...canteen.map((c) => c.user_id), ...strength.covers.map((c) => c.id)])]
      .filter((id): id is string => !!id && !own.has(id));
    const [theirs, sick] = visitors.length === 0 ? [[], []] : await Promise.all([
      db.rawQueryAll<{ id: string; watch: string | null }>(
        `SELECT u.id, COALESCE(NULLIF(u.watch_unit, ''), NULLIF(p.watch, '')) AS watch
         FROM users u LEFT JOIN firefighter_profiles p ON p.user_id = u.id
         WHERE u.id = ANY($1::text[])`,
        visitors,
      ),
      db.rawQueryAll<StrengthAbsence>(
        `SELECT firefighter_id AS person, type, start_date::date::text AS start, end_date::date::text AS "end",
                returned_to_work_at::date::text AS back
         FROM absences
         WHERE status = 'approved' AND type = 'sickness' AND firefighter_id = ANY($1::text[])
           AND start_date::date <= $2::date
           AND (end_date::date >= $2::date OR returned_to_work_at IS NULL)`,
        visitors, date,
      ),
    ]);

    const away = new Map<string, Omit<SheetReason, "id">>();
    for (const { id, why, cover } of strength.away) {
      if (why === "Detached") continue; // the board says so itself
      away.set(id, why === "Leave" && !ownWatch ? {} : { why, cover });
    }
    for (const { id, cover } of strength.notComing) away.set(id, { why: "TOIL", cover });
    for (const a of sick) if (absenceCovers(a, date)) away.set(a.person, { why: "Sick" });

    return {
      watch, shift_date: date, shift_type, at,
      ...rollCall({
        watch: data.roster,
        board, canteen, away,
        covers: strength.covers,
        fromWatch: new Map(theirs.flatMap((t) => (t.watch ? [[t.id, t.watch] as const] : []))),
      }),
    };
  },
);
