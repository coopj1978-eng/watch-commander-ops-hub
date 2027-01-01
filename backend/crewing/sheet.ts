import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import db from "../db";
import { absenceViewer, seesEveryWatch } from "../lib/absenceAccess";
import { sameWatch } from "../lib/extraShifts";
import { rollCall, type RollCall, type SheetReason } from "../lib/rollCall";
import { watchShiftOn } from "../lib/shiftRota";
import { absenceCovers, shiftStrength, type StrengthAbsence } from "../lib/strength";
import { idsOn, loadStrengthData } from "../lib/strengthData";
import { boardFor, canteenFor, type OneShift } from "./entries";
import { sheetPicks, type SheetPicks } from "./picks";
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
  /** To fill it in from. Left off the copy a phone keeps. */
  picks?: SheetPicks;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SHIFTS: ShiftType[] = ["1st Day", "2nd Day", "1st Night", "2nd Night"];

/** A shift some watch could be on. */
export function checkShift({ watch, shift_date, shift_type }: OneShift): void {
  if (!ISO.test(shift_date)) throw APIError.invalidArgument("shift_date must be YYYY-MM-DD");
  if (!SHIFTS.includes(shift_type)) throw APIError.invalidArgument("Unknown shift");
  if (!watchShiftOn(watch, shift_date)) throw APIError.invalidArgument("Unknown watch");
}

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
    checkShift(req);
    return sheetFor(req);
  },
);

/** That sheet, as it is now. Whoever's asking has to be a WC or CC. */
export async function sheetFor({ watch, shift_date: date, shift_type }: OneShift): Promise<CrewSheet> {
  const shift = { watch, shift_date: date, shift_type };
  const at = new Date().toISOString();
  const [viewer, data, board, canteen] = await Promise.all([
    absenceViewer(),
    loadStrengthData(watch, date, date),
    boardFor(shift),
    canteenFor(shift),
  ]);
  const ownWatch = seesEveryWatch(viewer) || sameWatch(viewer.watch, watch);
  const notIn = idsOn(data.notIn, date, shift_type);
  const strength = shiftStrength({
    watch, date,
    dayNight: shift_type.includes("Night") ? "Night" : "Day",
    roster: data.roster, absences: data.absences, adjustments: data.adjustments, notInIds: notIn,
  });

  // Anyone here from another watch: whose, and are they off sick? (The riding
  // count only knows who's off on the watch itself.) Somebody who was coming in
  // and didn't turn up is off this shift like anyone else, so they're on it too.
  const coming = [...strength.covers, ...strength.notComing.filter((c) => c.why === "Not in")];
  const own = new Set(data.roster.map((m) => m.id));
  const visitors = [...new Set([...board.map((e) => e.user_id), ...canteen.map((c) => c.user_id), ...coming.map((c) => c.id)])]
    .filter((id): id is string => !!id && !own.has(id));
  const [theirs, sick, picks] = await Promise.all([
    visitors.length === 0 ? [] : db.rawQueryAll<{ id: string; watch: string | null }>(
      `SELECT u.id, COALESCE(NULLIF(u.watch_unit, ''), NULLIF(p.watch, '')) AS watch
       FROM users u LEFT JOIN firefighter_profiles p ON p.user_id = u.id
       WHERE u.id = ANY($1::text[])`,
      visitors,
    ),
    visitors.length === 0 ? [] : db.rawQueryAll<StrengthAbsence>(
      `SELECT firefighter_id AS person, type, start_date::date::text AS start, end_date::date::text AS "end",
              returned_to_work_at::date::text AS back
       FROM absences
       WHERE status = 'approved' AND type = 'sickness' AND firefighter_id = ANY($1::text[])
         AND start_date::date <= $2::date
         AND (end_date::date >= $2::date OR returned_to_work_at IS NULL)`,
      visitors, date,
    ),
    sheetPicks(shift, [...own, ...visitors]),
  ]);

  const away = new Map<string, Omit<SheetReason, "id">>();
  for (const { id, why, cover } of strength.away) {
    if (why === "Detached") continue; // the board says so itself
    away.set(id, why === "Leave" && !ownWatch ? {} : { why, cover });
  }
  for (const { id, why, cover } of strength.notComing) away.set(id, { why, cover });
  for (const id of visitors) if (notIn.has(id) && !away.has(id)) away.set(id, { why: "Not in" });
  for (const a of sick) if (absenceCovers(a, date)) away.set(a.person, { why: "Sick" });

  return {
    ...shift, at, picks,
    ...rollCall({
      watch: data.roster,
      board, canteen, away,
      covers: coming,
      fromWatch: new Map(theirs.flatMap((t) => (t.watch ? [[t.id, t.watch] as const] : []))),
    }),
  };
}
