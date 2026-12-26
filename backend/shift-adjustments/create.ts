import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { createNotification } from "../notification/helpers";
import { hoursTight } from "../lib/hoursMinutes";
import { toilProblem } from "../lib/toil";
import { toilAvailable } from "../lib/toilData";
import type { ShiftAdjustment, ShiftAdjustmentType } from "./types";
import {
  assertOvertimeHours, insertAdjustmentEvents, linkScheduledOrangeDay, markTakenShifts, orangeDayWatch, sameWatch, spentReasonFor, toDateOnly, toilShift,
} from "./events";

export interface CreateShiftAdjustmentRequest {
  type: ShiftAdjustmentType;
  start_date: Date;
  end_date: Date;
  covering_user_id?: string;
  covering_name?: string;
  covering_watch?: string;        // for flexi_payback / orange_day; for toil, the other watch whose shift it's off (worked out here)
  shift_day_night?: "Day" | "Night"; // for flexi_payback / orange_day
  toil_hours?: number;            // for toil: how many hours being used (min 4)
  overtime_hours?: number;        // for overtime: hours worked (with covering_watch + shift_day_night)
  notes?: string;
  for_user_id?: string;           // WC/CC can log on behalf of another user
}

export const create = api<CreateShiftAdjustmentRequest, ShiftAdjustment>(
  { auth: true, expose: true, method: "POST", path: "/shift-adjustments" },
  async (req) => {
    const auth = getAuthData()!;

    // These need the WC's review first; see requests.ts.
    if (req.type === "flexi" || req.type === "h4h") {
      throw APIError.failedPrecondition("Flexi Days and Head for Heads are sent as a request now, so the WC can review them.");
    }

    // WC/CC can log on behalf of another user
    let targetUserId = auth.userID;
    if (req.for_user_id) {
      const callerRole = await db.queryRow<{ role: string }>`
        SELECT role FROM users WHERE id = ${auth.userID}
      `;
      if (!callerRole || !["WC", "CC"].includes(callerRole.role)) {
        throw APIError.permissionDenied("Only WC/CC can log shift adjustments for other users.");
      }
      targetUserId = req.for_user_id;
    }

    const userInfo = await db.queryRow<{ name: string; watch_unit: string | null }>`
      SELECT name, watch_unit FROM users WHERE id = ${targetUserId}
    `;

    if (!userInfo?.watch_unit) {
      throw APIError.failedPrecondition("The user must have a watch unit assigned before logging a shift adjustment.");
    }

    // A flexi payback is worked on another watch. Its own watch here means the
    // wrong watch was picked, and it would reach nobody's board.
    if (req.type === "flexi_payback" && sameWatch(req.covering_watch, userInfo.watch_unit)) {
      throw APIError.invalidArgument(
        `${userInfo.name} is on ${userInfo.watch_unit} Watch. Pick the watch they're covering, not their own.`,
      );
    }

    // A WC/CC can log TOIL with no cover and ahead of the hours being on the
    // hub; anyone else needs both (lib/toil.ts).
    const hasCover = !!(req.covering_user_id || req.covering_name);
    if (req.type === "toil") {
      const manager = auth.role === "WC" || auth.role === "CC";
      const problem = toilProblem({
        hours: req.toil_hours,
        hasCover,
        available: manager ? 0 : await toilAvailable(targetUserId),
        manager,
      });
      if (problem) throw APIError.failedPrecondition(problem);
    }

    // Overtime is one shift (or part of one) with a watch; its hours are what
    // gets added up each month.
    const isOvertime = req.type === "overtime";
    if (isOvertime) {
      assertOvertimeHours(req.overtime_hours);
      if (!req.covering_watch) throw APIError.invalidArgument("Say which watch the overtime is with.");
      if (!req.shift_day_night) throw APIError.invalidArgument("Say whether the overtime is on a day or a night shift.");
      req.end_date = req.start_date;
    }

    // An Orange Day is worked with the watch on duty that shift: it goes on
    // that watch's crewing board, riding numbers and calendar, and their
    // WC/CC are told.
    if (req.type === "orange_day" && !req.covering_watch) {
      req.covering_watch = orangeDayWatch(toDateOnly(req.start_date), req.shift_day_night);
    }

    if (new Date(req.end_date) < new Date(req.start_date)) {
      throw APIError.invalidArgument("End date must be on or after start date.");
    }

    // TOIL is off whichever shift they're down for then: their own watch's, or
    // one they were working for another watch (John, 26 Dec 2026).
    if (req.type === "toil") {
      const takes = await toilShift({
        userId: targetUserId, watch: userInfo.watch_unit,
        start: toDateOnly(req.start_date), end: toDateOnly(req.end_date),
        dayNight: req.shift_day_night, said: req.covering_watch,
      });
      req.covering_watch = takes.watch ?? undefined;
      req.shift_day_night = takes.dayNight ?? undefined;
    }

    let adjustment: ShiftAdjustment | null = null;
    try {
      adjustment = await db.queryRow<ShiftAdjustment>`
        INSERT INTO shift_adjustments (
          user_id, type, start_date, end_date,
          covering_user_id, covering_name,
          covering_watch, shift_day_night,
          toil_hours, overtime_hours,
          watch_unit, notes, created_by_user_id
        ) VALUES (
          ${targetUserId},
          ${req.type},
          ${new Date(req.start_date as unknown as string)},
          ${new Date(req.end_date as unknown as string)},
          ${req.covering_user_id || null},
          ${req.covering_name || null},
          ${req.covering_watch || null},
          ${req.shift_day_night || null},
          ${req.toil_hours || null},
          ${isOvertime ? req.overtime_hours! : null},
          ${userInfo.watch_unit},
          ${req.notes || null},
          ${auth.userID}
        )
        RETURNING *
      `;
    } catch (err: any) {
      console.error("shift_adjustments INSERT failed:", err);
      throw APIError.internal(`Failed to save shift adjustment: ${err?.message ?? String(err)}`);
    }

    if (!adjustment) throw APIError.internal("Failed to create shift adjustment.");

    // ── Create calendar events ────────────────────────────────────────────────
    // Every event is linked by shift_adjustment_id so edits/deletes can find
    // them; all-day anchors are noon UTC (see events.ts).
    try {
      await insertAdjustmentEvents(adjustment, {
        name: userInfo.name,
        watch_unit: userInfo.watch_unit,
      });
    } catch (err) {
      console.error("Failed to create shift adjustment calendar events:", err);
    }
    // An orange day on their schedule that date is now confirmed by this.
    await linkScheduledOrangeDay(adjustment);

    // ── TOIL Ledger — deduct hours ──────────────────────────────────────────────
    // Manual two-row transaction: the shift_adjustment row is already
    // committed at this point. If the spent ledger INSERT fails for any
    // reason, we MUST clean up the adjustment too — otherwise they end up
    // with a phantom shift_adjustment that never debited their balance,
    // which is exactly the broken state we've been chasing all evening.
    if (req.type === "toil" && req.toil_hours) {
      const fy = new Date(req.start_date).getMonth() >= 3
        ? new Date(req.start_date).getFullYear()
        : new Date(req.start_date).getFullYear() - 1;

      // toil_ledger.incident_date is a DATE column. We need a YYYY-MM-DD
      // string. Encore decodes req.start_date to a JS Date object based
      // on the request type's declared `Date` field — String(date) returns
      // the locale string ("Sat Apr 25 2026 00:00:00 GMT+0100 (British
      // Summer Time)"), which after split("T")[0].slice(0,10) becomes
      // "Sat Apr 25" — total nonsense for a DATE column. Use the ISO
      // formatter to guarantee YYYY-MM-DD regardless of input shape.
      const incidentDateObj =
        req.start_date instanceof Date
          ? req.start_date
          : new Date(req.start_date as unknown as string);
      const dateOnly = incidentDateObj.toISOString().slice(0, 10);

      // Plain-ASCII reason; control chars stripped (rust-postgres rejects them).
      const spentReason = spentReasonFor(req.covering_name, req.covering_watch);

      try {
        // db.rawExec is the correct verb for INSERT without RETURNING
        // (rawQuery is lazy — never runs the statement).
        await db.rawExec(
          `INSERT INTO toil_ledger (user_id, type, hours, status, reason, shift_adjustment_id, incident_date, financial_year, watch_unit, created_by)
           VALUES ($1, 'spent', $2, 'approved', $3, $4, $5::date, $6, $7, $8)`,
          targetUserId,
          req.toil_hours,
          spentReason,
          adjustment.id,
          dateOnly,
          fy,
          userInfo.watch_unit,
          auth.userID
        );
      } catch (err) {
        console.error("toil_ledger spent INSERT failed — rolling back shift_adjustment", { adjustmentId: adjustment.id, err });
        try {
          // Events first — their FK is ON DELETE SET NULL, so deleting the
          // adjustment alone would leave orphan "TOIL off" events behind.
          await db.exec`DELETE FROM calendar_events WHERE shift_adjustment_id = ${adjustment.id}`;
          await db.exec`DELETE FROM shift_adjustments WHERE id = ${adjustment.id}`;
        } catch (rollbackErr) {
          console.error("Rollback of orphan shift_adjustment also failed:", rollbackErr);
        }
        throw APIError.unavailable(
          `Couldn't debit TOIL hours: ${err instanceof Error ? err.message : "DB error"}. The adjustment was rolled back so you can try again.`
        );
      }
    }
    // The extra shift it's off gets a line through it on the calendar.
    if (req.type === "toil" && req.covering_watch) {
      await markTakenShifts(targetUserId, toDateOnly(req.start_date), toDateOnly(req.end_date));
    }

    // Tell the watch's WC/CC — own watch for outbound/orange, covered watch
    // for flexi_payback — but only those who've switched "bookings logged" on
    // in Settings (lib/bellRules.ts, 25 Nov 2026): a booking is on the
    // calendar and in the riding count either way.
    try {
      const isFlexiPayback = req.type === "flexi_payback";
      const isOrangeDay = req.type === "orange_day";
      const notifyWatch = isFlexiPayback ? (req.covering_watch ?? userInfo.watch_unit) : userInfo.watch_unit;
      // An Orange Day: the watch they're riding with, and their own. The same
      // for TOIL off a shift with another watch.
      const otherToil = req.type === "toil" ? req.covering_watch : undefined;
      const notifyWatches = [...new Set(
        (isOrangeDay || otherToil) && req.covering_watch ? [req.covering_watch, userInfo.watch_unit] : [notifyWatch],
      )];

      const wcUsers: { id: string }[] = [];
      for (const w of notifyWatches) {
        wcUsers.push(...await db.queryAll<{ id: string }>`
          SELECT u.id FROM users u
          JOIN user_alert_prefs p ON p.user_id = u.id AND p.bookings
          WHERE u.role IN ('WC', 'CC') AND u.left_at IS NULL AND u.watch_unit = ${w}
            AND u.id != ${auth.userID}
        `);
      }

      const typeLabel =
        req.type === "training"      ? "Training"      :
        req.type === "toil"          ? "TOIL"          :
        req.type === "overtime"      ? "Overtime"      :
        req.type === "flexi_payback" ? "Flexi Payback" : "Orange Day";

      const startStr = new Date(req.start_date).toLocaleDateString("en-GB");
      const endStr   = new Date(req.end_date).toLocaleDateString("en-GB");
      // For Night-shift adjustments the dates straddle two calendar days;
      // collapse the displayed range to the start date so the notification
      // reads cleanly ("25/04/2026 · Night Shift" rather than
      // "25/04/2026 – 26/04/2026").
      const dateRange =
        req.shift_day_night === "Night" || startStr === endStr
          ? startStr
          : `${startStr} – ${endStr}`;
      const shiftLabel = (req.shift_day_night ? ` · ${req.shift_day_night} Shift` : "") + (otherToil ? ` with ${otherToil} Watch` : "");

      // Cover person's watch — useful context in the notification so the
      // recipient knows where the cover is coming from. Only resolved if
      // the cover is an in-system user.
      let coveringWatch: string | null = null;
      if (req.type === "toil" && req.covering_user_id) {
        const coverRow = await db.queryRow<{ watch_unit: string | null }>`
          SELECT watch_unit FROM users WHERE id = ${req.covering_user_id}
        `;
        coveringWatch = coverRow?.watch_unit ?? null;
      }
      const coverLabel = req.covering_name
        ? coveringWatch
          ? `${req.covering_name} (${coveringWatch} Watch)`
          : req.covering_name
        : "an unknown cover";

      // Notification reads:
      //   "Amy Reid (White Watch) has logged a TOIL for 25/04/2026 · Night
      //    Shift. 16hrs TOIL used. Covered by Tom Weir (Amber Watch)."
      let message = `${userInfo.name} (${userInfo.watch_unit} Watch) has logged a ${typeLabel} for ${dateRange}${shiftLabel}.`;
      if (req.type === "toil") {
        message += ` ${hoursTight(req.toil_hours)} TOIL used. ${hasCover ? `Covered by ${coverLabel}` : "No cover"}.`;
      } else if (isFlexiPayback) {
        message += ` They will cover ${notifyWatch} Watch.`;
      } else if (isOrangeDay && req.covering_watch) {
        message += ` They'll be riding with ${req.covering_watch} Watch.`;
      } else if (isOvertime) {
        message += ` ${req.overtime_hours}hrs with ${req.covering_watch} Watch.`;
      }

      for (const wc of wcUsers) {
        await createNotification({
          user_id: wc.id,
          type: "general",
          title: `📅 ${typeLabel} Logged`,
          message,
          entity_type: "shift_adjustment",
          entity_id: adjustment.id.toString(),
          link: "/handover",
        });
      }
    } catch (err) {
      console.error("Failed to send shift adjustment notifications:", err);
    }

    return adjustment;
  }
);
