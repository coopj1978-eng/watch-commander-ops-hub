import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { requireRole } from "../auth/rbac";
import type { CrewChange, CrewPlan, Detached, Who } from "../lib/crewChange";
import { logActivity } from "../logging/logger";
import { changeBoard } from "./board";
import { checkShift, sheetFor, type CrewSheet } from "./sheet";
import type { ShiftType } from "./types";

interface ChangeCrewRequest extends CrewChange {
  watch: string;
  /** YYYY-MM-DD, the day the shift starts. */
  shift_date: string;
  shift_type: ShiftType;
}

interface ChangeCrewResponse {
  sheet: CrewSheet;
  /** Sent back, it puts everything as it was. Empty when it was like this already. */
  undo: CrewChange;
}

const text = (s: string | undefined) => s?.trim() || undefined;
const person = (w: Who): Who => {
  if (w.id) return { id: w.id };
  const name = text(w.name);
  if (!name) throw APIError.invalidArgument("Say who.");
  return { name };
};
const gone = (d: Detached): Detached => ({ to_station: text(d.to_station), reason: text(d.reason), notes: text(d.notes) });

/** What to keep in the activity log: ids, never names, unless a name's all there is. */
function forTheLog({ moved, canteen, not_in }: CrewPlan) {
  const one = moved.length === 1 ? moved[0] : null;
  return {
    ...(one ? { user_id: one.id, external_name: one.name, from: one.from, to: one.to }
      : { moves: moved.map(({ id, name, from, to }) => ({ who: id ?? name, from, to })) }),
    on_canteen: canteen.on, off_canteen: canteen.off,
    not_in: not_in.on, in_after_all: not_in.off,
  };
}

/**
 * POST /crewing/change — anything a WC or CC does to one shift from the roll
 * call sheet, or moves on the crewing board: fills seats, swaps them, sends
 * somebody to another station or brings them back, picks canteen, or marks
 * somebody as not in. It's saved together or not at all. If somebody's in the
 * way who wasn't on the page, it says who and nothing changes (John, Jan 2027:
 * two commanders could each put somebody in the same seat).
 */
export const change = api<ChangeCrewRequest, ChangeCrewResponse>(
  { auth: true, expose: true, method: "POST", path: "/crewing/change" },
  async (req) => {
    const auth = getAuthData()!;
    requireRole(auth, "WC", "CC");
    checkShift(req);
    const shift = { watch: req.watch, shift_date: req.shift_date, shift_type: req.shift_type };

    const { plan } = await changeBoard(shift, auth.userID, () => ({
      seats: req.seats?.map((s) => ({ ...s, was: s.was && person(s.was), now: s.now && person(s.now) })),
      detached: req.detached?.map((d) => {
        const who = person(d.who), now = d.now && gone(d.now);
        if (who.id && now && !now.to_station) throw APIError.invalidArgument("Say which station they're going to.");
        return { who, was: d.was && gone(d.was), now, rota: d.rota && gone(d.rota) };
      }),
      canteen: req.canteen,
      not_in: req.not_in,
    }));

    if (Object.keys(plan.undo).length > 0) {
      await logActivity({
        user_id: auth.userID,
        action: "change_crewing",
        entity_type: "shift_crewing",
        entity_id: null,
        details: { ...shift, ...forTheLog(plan) },
      });
    }
    return { sheet: await sheetFor(shift), undo: plan.undo };
  },
);
