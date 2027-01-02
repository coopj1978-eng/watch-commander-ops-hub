import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db, { type SQLPrimitive } from "../db";
import { allOrNothing } from "../lib/detach";
import { toilOffWith } from "../lib/extraShifts";
import { toMinutes } from "../lib/hoursMinutes";
import { TOIL_MIN_HOURS, toilProblem } from "../lib/toil";
import { toilAvailable } from "../lib/toilData";
import { logActivity } from "../logging/logger";
import type { ShiftAdjustment } from "./types";
import {
  assertNoToilOnIt,
  assertOvertimeHours,
  canModifyAdjustment,
  financialYearOf,
  linkScheduledOrangeDay,
  loadAdjustment,
  markTakenShifts,
  orangeDayWatch,
  rewriteAdjustmentEvents,
  sameWatch,
  spentReasonFor,
  toDateOnly,
  toilShift,
} from "./events";

export interface UpdateShiftAdjustmentRequest {
  id: number;
  start_date?: Date;
  end_date?: Date;
  /** "" in both of these takes the cover off. */
  covering_user_id?: string;
  covering_name?: string;
  covering_watch?: string;
  shift_day_night?: "Day" | "Night";
  /** TOIL only: hours used for this shift (min 4). */
  toil_hours?: number;
  /** Overtime only: hours worked. */
  overtime_hours?: number;
  notes?: string;
}

export const update = api<UpdateShiftAdjustmentRequest, ShiftAdjustment>(
  { auth: true, expose: true, method: "PATCH", path: "/shift-adjustments/:id" },
  async (req) => {
    const auth = getAuthData()!;

    const existing = await loadAdjustment(req.id);
    if (!existing) throw APIError.notFound("Shift adjustment not found.");

    if (!canModifyAdjustment(existing, auth)) {
      throw APIError.permissionDenied(
        "Only the person it belongs to, the person covering it, or a WC/CC can edit this."
      );
    }

    // Overtime is a single shift with its hours: the last day follows the first.
    const isOvertime = existing.type === "overtime";
    if (req.overtime_hours !== undefined) {
      if (!isOvertime) throw APIError.invalidArgument("Hours worked can only be changed on overtime.");
      assertOvertimeHours(req.overtime_hours);
    }
    if (existing.type === "flexi_payback" && req.covering_watch !== undefined && sameWatch(req.covering_watch, existing.watch_unit)) {
      throw APIError.invalidArgument(`That's their own watch (${existing.watch_unit}). Pick the watch they're covering.`);
    }
    if (isOvertime && req.covering_watch !== undefined && !req.covering_watch) {
      throw APIError.invalidArgument("Say which watch the overtime is with.");
    }
    if (isOvertime && req.start_date !== undefined) req.end_date = req.start_date;

    const newStart = req.start_date !== undefined ? toDateOnly(req.start_date) : toDateOnly(existing.start_date);
    const newEnd = req.end_date !== undefined ? toDateOnly(req.end_date) : toDateOnly(existing.end_date);
    if (newEnd < newStart) {
      throw APIError.invalidArgument("End date must be on or after start date.");
    }

    // An Orange Day rides with the watch on duty that shift: it follows the
    // date and Day/Night (and fills in on older bookings that never had one).
    if (existing.type === "orange_day" && req.covering_watch === undefined) {
      const riding = orangeDayWatch(newStart, req.shift_day_night ?? existing.shift_day_night);
      if (riding && riding !== existing.covering_watch) req.covering_watch = riding;
    }

    // ── TOIL: hours and cover ────────────────────────────────────────────────
    const isToil = existing.type === "toil";
    if (req.toil_hours !== undefined && !isToil) {
      throw APIError.invalidArgument("Hours can only be changed on a TOIL adjustment.");
    }
    const newHours = isToil
      ? Number(req.toil_hours ?? existing.toil_hours ?? 0)
      : null;
    const newFy = financialYearOf(newStart);
    if (isToil) {
      // Only what's being changed is checked: the person can always add a note
      // to TOIL a WC/CC logged with no cover, or ahead of the hours.
      const had = !!(existing.covering_user_id || existing.covering_name);
      const has = !!((req.covering_user_id ?? existing.covering_user_id) || (req.covering_name ?? existing.covering_name));
      const more = req.toil_hours !== undefined && toMinutes(req.toil_hours) > toMinutes(existing.toil_hours);
      const manager = auth.role === "WC" || auth.role === "CC";
      const problem = toilProblem({
        hours: req.toil_hours ?? TOIL_MIN_HOURS,
        hasCover: has || !had,
        available: more && !manager ? await toilAvailable(existing.user_id, req.id) : Infinity,
        manager,
      });
      if (problem) throw APIError.failedPrecondition(problem);
    }

    // TOIL moved to another date or shift is off whatever they're down for then.
    if (isToil) {
      const moved = req.start_date !== undefined || req.end_date !== undefined || req.shift_day_night !== undefined;
      const takes = moved
        ? await toilShift({
            userId: existing.user_id, watch: existing.watch_unit, start: newStart, end: newEnd,
            dayNight: req.shift_day_night ?? existing.shift_day_night, said: req.covering_watch, except: req.id,
          })
        : null;
      req.covering_watch = takes ? takes.watch ?? "" : undefined;
      req.shift_day_night = takes?.dayNight ?? undefined;
    }

    // An extra shift that's been taken as TOIL stays as it is until the TOIL goes.
    await assertNoToilOnIt(existing, {
      viewerId: auth.userID,
      next: {
        ...existing,
        start_date: newStart,
        end_date: newEnd,
        covering_user_id: req.covering_user_id === undefined ? existing.covering_user_id : req.covering_user_id || null,
        covering_watch: req.covering_watch === undefined ? existing.covering_watch : req.covering_watch || null,
        shift_day_night: req.shift_day_night ?? existing.shift_day_night,
      },
    });

    // ── Update the adjustment row ────────────────────────────────────────────
    const setClauses: string[] = [];
    const params: SQLPrimitive[] = [];
    let idx = 1;

    if (req.start_date !== undefined) {
      setClauses.push(`start_date = $${idx++}::date`);
      params.push(newStart);
    }
    if (req.end_date !== undefined) {
      setClauses.push(`end_date = $${idx++}::date`);
      params.push(newEnd);
    }
    if (req.covering_user_id !== undefined) {
      setClauses.push(`covering_user_id = $${idx++}`);
      params.push(req.covering_user_id || null);
    }
    if (req.covering_name !== undefined) {
      setClauses.push(`covering_name = $${idx++}`);
      params.push(req.covering_name || null);
    }
    if (req.covering_watch !== undefined) {
      setClauses.push(`covering_watch = $${idx++}`);
      params.push(req.covering_watch || null);
    }
    if (req.shift_day_night !== undefined) {
      setClauses.push(`shift_day_night = $${idx++}`);
      params.push(req.shift_day_night);
    }
    if (req.toil_hours !== undefined) {
      setClauses.push(`toil_hours = $${idx++}`);
      params.push(req.toil_hours);
    }
    if (req.overtime_hours !== undefined) {
      setClauses.push(`overtime_hours = $${idx++}`);
      params.push(req.overtime_hours);
    }
    if (req.notes !== undefined) {
      setClauses.push(`notes = $${idx++}`);
      params.push(req.notes || null);
    }

    if (setClauses.length === 0) {
      throw APIError.invalidArgument("No fields to update.");
    }

    setClauses.push(`updated_at = NOW()`);
    params.push(req.id);

    const query = `UPDATE shift_adjustments SET ${setClauses.join(", ")} WHERE id = $${idx} RETURNING *`;
    const updated = await db.rawQueryRow<ShiftAdjustment>(query, ...params);
    if (!updated) throw APIError.internal("Failed to update shift adjustment.");

    // ── Rebuild calendar events ──────────────────────────────────────────────
    // Dates, cover person, shift or hours all feed into event dates/titles
    // (and who gets the cover event), so the simplest correct move is to
    // replace the linked events with freshly generated ones, all in one go.
    const affectsEvents =
      req.start_date !== undefined ||
      req.end_date !== undefined ||
      req.covering_user_id !== undefined ||
      req.covering_name !== undefined ||
      req.covering_watch !== undefined ||
      req.shift_day_night !== undefined ||
      req.toil_hours !== undefined ||
      req.overtime_hours !== undefined;

    if (affectsEvents) {
      const owner = await db.queryRow<{ name: string }>`
        SELECT name FROM users WHERE id = ${existing.user_id}
      `;
      try {
        await allOrNothing((tx) => rewriteAdjustmentEvents(tx, existing.id, owner?.name ?? "Unknown", existing));
      } catch (err) {
        console.error("Failed to rebuild shift adjustment calendar events:", err);
        throw APIError.unavailable(
          "The adjustment was saved but its calendar entries couldn't be updated. Please try again."
        );
      }
    }

    // A moved Orange Day confirms the schedule's orange day on its new date.
    if (affectsEvents) await linkScheduledOrangeDay(updated);

    // The line through a shift taken as TOIL follows the TOIL, and goes back on
    // entries that have just been written again.
    if (affectsEvents) {
      if (isToil) await markTakenShifts(existing.user_id, toDateOnly(existing.start_date), toDateOnly(existing.end_date));
      for (const who of new Set([existing.user_id, updated.covering_user_id])) {
        if (who) await markTakenShifts(who, newStart, newEnd);
      }
    }

    // ── Keep the TOIL spent ledger row in step ───────────────────────────────
    // Its hours are the booking's as it is now: they may have been changed again
    // while this was being saved (assistant/toilRecord.ts).
    if (isToil && newHours) {
      const coverName = req.covering_name !== undefined ? req.covering_name : existing.covering_name;
      await db.rawExec(
        `WITH booking AS (SELECT id, toil_hours FROM shift_adjustments WHERE id = $4 FOR UPDATE)
         UPDATE toil_ledger SET
           hours          = booking.toil_hours,
           incident_date  = $1::date,
           financial_year = $2,
           reason         = $3,
           updated_at     = NOW()
         FROM booking
         WHERE shift_adjustment_id = booking.id AND type = 'spent'`,
        newStart,
        newFy,
        spentReasonFor(coverName, toilOffWith({ type: existing.type, watch_unit: existing.watch_unit, covering_watch: updated.covering_watch ?? null })),
        req.id
      );
    }

    await logActivity({
      user_id: auth.userID,
      action: "update_shift_adjustment",
      entity_type: "shift_adjustment",
      entity_id: req.id.toString(),
      details: { type: existing.type },
    });

    return updated;
  }
);
