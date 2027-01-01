import { APIError } from "encore.dev/api";
import db, { type SQLPrimitive } from "../db";
import type { Tx } from "../lib/detach";
import { asBooking, extraShift, isWholeShift, sameWatch, toilLeftBehind, toilOffExtra, toilOffWith, toilTakes, type DayNight } from "../lib/extraShifts";
import { bookingsFor } from "../lib/extraShiftsData";
import { hoursTight } from "../lib/hoursMinutes";
import { overtimeHoursProblem } from "../lib/overtime";
import { shiftSlot, watchForSlot } from "../lib/shiftRota";
import { coveredBy } from "../lib/toil";

export { sameWatch };

/** Shape of a shift_adjustments row as far as event/cascade logic needs it. */
export interface AdjustmentRow {
  id: number;
  user_id: string;
  type: string;
  start_date: Date | string;
  end_date: Date | string;
  covering_user_id?: string | null;
  covering_name?: string | null;
  covering_watch?: string | null;
  shift_day_night?: string | null;
  toil_hours?: number | string | null;
  overtime_hours?: number | string | null;
  created_by_user_id: string;
}

/** YYYY-MM-DD for a DATE column value, an ISO string, or a JS Date (UTC day). */
export function toDateOnly(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value);
  return (s.includes("T") ? s.split("T")[0] : s).slice(0, 10);
}

/** The watch on duty for an Orange Day's shift (Day unless it says Night). */
export function orangeDayWatch(day: string, dayNight: string | null | undefined): string | undefined {
  return watchForSlot(shiftSlot(day, dayNight === "Night" ? "night" : "day"))?.watch;
}

/**
 * An Orange Day logged with "Log shift" is the schedule's orange day for that
 * date said yes to: the faint "might be called in" day becomes confirmed, as
 * opening it and tapping "I'm in" would. Moving the booking moves that, and
 * deleting it puts the day back to "might be called in" (the foreign key).
 * Never throws: the booking stands either way.
 */
export async function linkScheduledOrangeDay(adj: {
  id: number; user_id: string; type: string;
  start_date: Date | string; end_date: Date | string; shift_day_night?: string | null;
}): Promise<void> {
  if (adj.type !== "orange_day") return;
  try {
    await db.rawExec(
      `UPDATE roster_days SET shift_adjustment_id = NULL, updated_at = NOW() WHERE shift_adjustment_id = $1`,
      adj.id,
    );
    await db.rawExec(
      `UPDATE roster_days SET shift_adjustment_id = $1, updated_at = NOW()
       WHERE user_id = $2 AND kind = 'orange' AND shift_adjustment_id IS NULL
         AND day BETWEEN $3::date AND $4::date
         AND (day_night IS NULL OR $5::text IS NULL OR day_night = $5::text)`,
      adj.id, adj.user_id, toDateOnly(adj.start_date), toDateOnly(adj.end_date), adj.shift_day_night ?? null,
    );
  } catch (err) {
    console.error("Couldn't mark the scheduled orange day confirmed:", err);
  }
}

/** April-start financial year of a YYYY-MM-DD date (2025 = 2025/26). */
export function financialYearOf(dateOnly: string): number {
  const [y, m] = dateOnly.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}

/**
 * All-day events are anchored at noon UTC: noon is mid-day in every UK
 * offset, so converting to local time can never spill onto a neighbouring
 * calendar day (UTC midnight/end-of-day drew BST events across two days).
 */
function noonUtc(dateOnly: string): Date {
  return new Date(`${dateOnly}T12:00:00.000Z`);
}

/** Drop control chars / line separators that rust-postgres rejects in text params. */
export function sanitiseText(value: string): string {
  return Array.from(value).filter((c) => {
    const code = c.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return false;
    if (code === 0x2028 || code === 0x2029) return false;
    return true;
  }).join("");
}

/** Overtime hours must be half-hours, from half an hour to a whole day. */
export function assertOvertimeHours(hours: number | undefined | null): void {
  const problem = overtimeHoursProblem(hours);
  if (problem) throw APIError.invalidArgument(problem);
}

/** Why TOIL hours were taken, on the person's TOIL record. `withWatch` when it's off another watch's shift. */
export function spentReasonFor(coveringName: string | null | undefined, withWatch?: string | null): string {
  const shift = withWatch ? `TOIL shift with ${withWatch} Watch` : "TOIL shift";
  return coveringName ? `${shift} - covered by ${sanitiseText(coveringName)}` : shift;
}

/**
 * What TOIL for these dates is off, from their watch's rota and their other
 * bookings (lib/extraShifts): the watch to save as covering_watch, or null for
 * their own, and Day or Night if it wasn't said. `said` is the other watch
 * whoever is booking it was shown; if that shift has gone since, no hours are
 * taken for it.
 */
export async function toilShift(i: {
  userId: string; watch: string; start: string; end: string;
  dayNight?: string | null; said?: string | null; except?: number;
}): Promise<{ watch: string | null; dayNight: DayNight | null }> {
  const takes = toilTakes({
    ...i,
    dayNight: i.dayNight as DayNight | null | undefined,
    bookings: await bookingsFor(i.userId, i.start, i.end, i.except),
  });
  if (takes.mixed) {
    throw APIError.invalidArgument("Those dates take in shifts with two different watches. Book the TOIL for each one on its own.");
  }
  if (i.said && !sameWatch(i.said, i.watch) && !sameWatch(i.said, takes.watch)) {
    throw APIError.failedPrecondition(`That shift with ${i.said} Watch isn't booked any more, so there's nothing to take TOIL off. Check the calendar, then try again.`);
  }
  return takes;
}

/** Who an extra shift brings in: the person it belongs to, or whoever is covering them. */
const comesIn = (adj: AdjustmentRow) =>
  adj.type === "orange_day" || adj.type === "flexi_payback" ? adj.user_id : adj.covering_user_id;

/**
 * An extra shift that's been taken as TOIL can't be deleted, or changed to
 * another shift or another person, until the TOIL is: the hours would stay
 * taken for a shift that isn't there, with nobody told.
 */
export async function assertNoToilOnIt(
  adj: AdjustmentRow & { watch_unit: string },
  { next, viewerId }: { next?: AdjustmentRow & { watch_unit: string }; viewerId?: string } = {},
): Promise<void> {
  const who = comesIn(adj);
  if (!who) return;
  const toil = toilLeftBehind(
    await bookingsFor(who, toDateOnly(adj.start_date), toDateOnly(adj.end_date)),
    Number(adj.id),
    next && asBooking(next),
  );
  if (toil) {
    const has = toil.user_id === viewerId ? "You have" : `${toil.user_name ?? "Someone"} has`;
    throw APIError.failedPrecondition(
      `${has} TOIL booked off this shift. Delete the TOIL first, which gives the hours back, then ${next ? "change" : "delete"} this.`,
    );
  }
}

/** Why an extra shift's entries have a line through them. */
const TAKEN = "Taken as TOIL";

/**
 * An extra shift that's been taken as TOIL stays on the calendar with a line
 * through it, so what the TOIL is off can still be seen. The line goes again
 * when the TOIL does, or when it's cut to part of the shift. Never throws: the
 * bookings are what count.
 */
export async function markTakenShifts(userId: string, from: string, to: string): Promise<void> {
  try {
    const bookings = await bookingsFor(userId, from, to);
    for (const b of bookings) {
      const extra = extraShift(b, userId, b.start);
      // An older one over several dates is one entry for all of them.
      if (!extra || b.start !== b.end) continue;
      const toil = toilOffExtra(bookings, userId, extra);
      if (toil && isWholeShift(toil, extra.date, extra.dayNight)) {
        await db.rawExec(
          `UPDATE calendar_events
           SET cancelled_at = NOW(), cancel_reason = $3, updated_at = NOW(),
               cancelled_by = (SELECT created_by_user_id FROM shift_adjustments WHERE id = $4)
           WHERE shift_adjustment_id = $1 AND user_id = $2 AND cancelled_at IS NULL`,
          b.id!, userId, TAKEN, toil.id!,
        );
      } else {
        await db.rawExec(
          `UPDATE calendar_events
           SET cancelled_at = NULL, cancelled_by = NULL, cancel_reason = NULL, updated_at = NOW()
           WHERE shift_adjustment_id = $1 AND user_id = $2 AND cancel_reason = $3`,
          b.id!, userId, TAKEN,
        );
      }
    }
  } catch (err) {
    console.error("Couldn't put the line through a shift taken as TOIL:", err);
  }
}

/**
 * Saves straight away or, with `tx`, as part of a bigger change. Encore won't
 * build the hub if the database is handed about as a value (ENC0034), so each
 * way is written out.
 */
const save = (sql: string, values: SQLPrimitive[], tx?: Tx): Promise<void> =>
  tx ? tx.rawExec(sql, ...values) : db.rawExec(sql, ...values);

async function insertEvent(e: {
  title: string;
  eventType: string;
  visibility: string;
  start: Date;
  end: Date;
  userId: string;
  isWatchEvent: boolean;
  watch: string | null;
  createdBy: string;
  adjId: number;
  tx?: Tx;
}): Promise<void> {
  await save(
    `INSERT INTO calendar_events (
       title, event_type, calendar_visibility, start_time, end_time,
       all_day, user_id, is_watch_event, watch, created_by, shift_adjustment_id
     ) VALUES ($1, $2, $3, $4, $5, true, $6, $7, $8, $9, $10)`,
    [e.title, e.eventType, e.visibility, e.start, e.end, e.userId, e.isWatchEvent, e.watch, e.createdBy, e.adjId],
    e.tx,
  );
}

/**
 * Writes the calendar events for an adjustment, every one linked by
 * shift_adjustment_id so edits and deletes can find them again.
 * `owner` is the absent/working person; `watchUnit` is the adjustment's watch.
 */
export async function insertAdjustmentEvents(
  adj: AdjustmentRow,
  owner: { name: string; watch_unit: string },
  tx?: Tx,
): Promise<void> {
  const startOnly = toDateOnly(adj.start_date);
  // Night shifts collapse to the start day — the "night of the 25th"
  // belongs to one calendar day even though it runs into the 26th.
  const endOnly = adj.shift_day_night === "Night" ? startOnly : toDateOnly(adj.end_date);
  const start = noonUtc(startOnly);
  const end = noonUtc(endOnly);

  // TOIL off a shift with another watch goes on that watch's calendar.
  const otherWatch = toilOffWith({ type: adj.type, watch_unit: owner.watch_unit, covering_watch: adj.covering_watch ?? null });
  const shiftSuffix = adj.shift_day_night ? ` · ${adj.shift_day_night} Shift` : "";
  const withOther = otherWatch ? ` with ${otherWatch} Watch` : "";
  const hours = hoursTight(adj.toil_hours); // "10hrs", "4hrs 30mins"
  const cover = adj.covering_name || "cover";
  const toilCover = coveredBy(adj.covering_name, adj.covering_user_id);
  const base = {
    start,
    end,
    createdBy: adj.created_by_user_id,
    adjId: adj.id,
    tx,
  };

  if (adj.type === "flexi_payback") {
    const shiftLabel = adj.shift_day_night ?? "Day";
    await insertEvent({
      ...base,
      title: `${owner.name} – Flexi Payback (${shiftLabel} Shift)`,
      eventType: "personal",
      visibility: "watch",
      userId: adj.user_id,
      isWatchEvent: true,
      watch: adj.covering_watch ?? null,
    });
    return;
  }

  if (adj.type === "overtime") {
    // On your own calendar, and on the calendar of the watch worked with.
    const shiftLabel = adj.shift_day_night ?? "Day";
    const hrs = adj.overtime_hours != null ? `${Number(adj.overtime_hours)}hrs` : "";
    const withWatch = adj.covering_watch ?? owner.watch_unit;
    await insertEvent({
      ...base,
      title: `Overtime ${hrs} · ${shiftLabel} Shift (${withWatch} Watch)`,
      eventType: "personal",
      visibility: "personal",
      userId: adj.user_id,
      isWatchEvent: false,
      watch: owner.watch_unit,
    });
    await insertEvent({
      ...base,
      title: `${owner.name} – Overtime ${hrs} (${shiftLabel} Shift)`,
      eventType: "personal",
      visibility: "watch",
      userId: adj.user_id,
      isWatchEvent: true,
      watch: withWatch,
    });
    return;
  }

  if (adj.type === "orange_day") {
    // On your own calendar, and on the calendar of the watch you ride with
    // (older bookings without one: your own watch's, as before).
    const shiftLabel = adj.shift_day_night ?? "Day";
    const withWatch = adj.covering_watch ?? owner.watch_unit;
    const withText = adj.covering_watch ? ` with ${adj.covering_watch} Watch` : "";
    await insertEvent({
      ...base,
      title: `Orange Day (${shiftLabel} Shift)${withText}`,
      eventType: "personal",
      visibility: "personal",
      userId: adj.user_id,
      isWatchEvent: false,
      watch: owner.watch_unit,
    });
    await insertEvent({
      ...base,
      title: `${owner.name} – Orange Day (${shiftLabel} Shift)`,
      eventType: "personal",
      visibility: "watch",
      userId: adj.user_id,
      isWatchEvent: true,
      watch: withWatch,
    });
    return;
  }

  // Outbound: the person is away from their own watch, or the one TOIL is off.
  const awayFrom = otherWatch ?? owner.watch_unit;
  const typeLabel =
    adj.type === "flexi"    ? "Flexi Day" :
    adj.type === "training" ? "Training"  :
    adj.type === "toil"     ? `TOIL (${hours})` : "Head for Head";
  const eventType = adj.type === "training" ? "training" : "personal";

  await insertEvent({
    ...base,
    title:
      adj.type === "h4h"  ? `H4H – Off${shiftSuffix} (covered by ${cover})` :
      adj.type === "toil" ? `TOIL – Off ${hours}${shiftSuffix}${withOther}${toilCover}` :
      typeLabel,
    eventType,
    visibility: "personal",
    userId: adj.user_id,
    isWatchEvent: false,
    watch: owner.watch_unit,
  });

  await insertEvent({
    ...base,
    title:
      adj.type === "h4h"  ? `${owner.name} – H4H${shiftSuffix} (covered by ${cover})` :
      adj.type === "toil" ? `${owner.name} – TOIL ${hours}${shiftSuffix}${toilCover}` :
      `${owner.name} – ${typeLabel}`,
    eventType,
    visibility: "watch",
    userId: adj.user_id,
    isWatchEvent: true,
    watch: awayFrom,
  });

  if ((adj.type === "h4h" || adj.type === "toil") && adj.covering_user_id) {
    await insertEvent({
      ...base,
      title:
        otherWatch
          ? `TOIL – Covering for ${owner.name}${shiftSuffix}${withOther} — ${hours}`
          : adj.type === "toil"
          ? `TOIL – Covering for ${owner.name} (${owner.watch_unit} Watch)${shiftSuffix} — ${hours}`
          : `H4H – Covering for ${owner.name} (${owner.watch_unit} Watch)${shiftSuffix}`,
      eventType: "personal",
      visibility: "personal",
      userId: adj.covering_user_id,
      isWatchEvent: false,
      watch: awayFrom,
    });
  }
}

/**
 * Removes every calendar event belonging to an adjustment: linked rows by
 * shift_adjustment_id, plus pre-migration-062 events matched by their old
 * midnight/end-of-day anchors.
 */
export async function deleteAdjustmentEvents(adj: AdjustmentRow, tx?: Tx): Promise<void> {
  await save(`DELETE FROM calendar_events WHERE shift_adjustment_id = $1`, [adj.id], tx);

  const legacyStart = `${toDateOnly(adj.start_date)}T00:00:00.000Z`;
  const legacyEnd = `${toDateOnly(adj.end_date)}T23:59:59.999Z`;

  await save(
    `DELETE FROM calendar_events
     WHERE shift_adjustment_id IS NULL
       AND all_day = true
       AND start_time = $1::timestamptz
       AND end_time = $2::timestamptz
       AND (user_id = $3 OR created_by = $3)`,
    [legacyStart, legacyEnd, adj.user_id], tx,
  );

  if ((adj.type === "h4h" || adj.type === "toil") && adj.covering_user_id) {
    await save(
      `DELETE FROM calendar_events
       WHERE shift_adjustment_id IS NULL
         AND all_day = true
         AND start_time = $1::timestamptz
         AND end_time = $2::timestamptz
         AND user_id = $3`,
      [legacyStart, legacyEnd, adj.covering_user_id], tx,
    );
  }
}

/**
 * Writes a booking's calendar entries again from the booking as it is now, and
 * gives it back. It's held until `tx` is saved, so two people changing it at
 * the same moment can't each leave a set of their own. `was` is the booking
 * before the change, whose dates its oldest entries go by.
 */
export async function rewriteAdjustmentEvents(tx: Tx, id: number, ownerName: string, was?: AdjustmentRow): Promise<AdjustmentRow | null> {
  const now = await tx.rawQueryRow<Booked>(`${BOOKED} FOR UPDATE`, id);
  if (!now) return null;
  await deleteAdjustmentEvents(was ?? now, tx);
  await insertAdjustmentEvents(now, { name: ownerName, watch_unit: now.watch_unit }, tx);
  return now;
}

/**
 * Full delete of an adjustment and everything hanging off it: refunds TOIL
 * (spent ledger row), unwinds H4H debts/settlements, removes calendar
 * events, then the adjustment itself. Refused, with nothing touched, while
 * someone has TOIL off the shift it brings them in for.
 */
export async function cascadeDeleteAdjustment(adj: AdjustmentRow & { watch_unit: string }, viewerId?: string): Promise<void> {
  await assertNoToilOnIt(adj, { viewerId });

  if (adj.type === "toil") {
    await db.exec`
      DELETE FROM toil_ledger
      WHERE shift_adjustment_id = ${adj.id} AND type = 'spent'
    `;
  }

  if (adj.type === "h4h") {
    // Pending debts created by this adjustment go; settled ones keep their
    // record (FK is ON DELETE SET NULL).
    await db.exec`
      DELETE FROM h4h_ledger
      WHERE shift_adjustment_id = ${adj.id} AND status = 'pending'
    `;
    // If this adjustment was the payback for a debt, that debt is owed again.
    await db.exec`
      UPDATE h4h_ledger SET
        status = 'pending',
        settled_at = NULL,
        settled_by_user_id = NULL,
        settled_via = NULL,
        payback_shift_adjustment_id = NULL,
        updated_at = NOW()
      WHERE payback_shift_adjustment_id = ${adj.id} AND status = 'settled'
    `;
  }

  await deleteAdjustmentEvents(adj);
  await db.exec`DELETE FROM shift_adjustments WHERE id = ${adj.id}`;
  // The shift it was off is theirs to work again.
  if (adj.type === "toil") await markTakenShifts(adj.user_id, toDateOnly(adj.start_date), toDateOnly(adj.end_date));
}

/**
 * Who may edit or delete a booking: the person it belongs to, the person
 * covering it (e.g. the other half of a Head for Head), or any WC/CC.
 */
export function canModifyAdjustment(
  adj: { user_id: string; covering_user_id?: string | null },
  caller: { userID: string; role: string }
): boolean {
  return (
    adj.user_id === caller.userID ||
    (!!adj.covering_user_id && adj.covering_user_id === caller.userID) ||
    caller.role === "WC" ||
    caller.role === "CC"
  );
}

type Booked = AdjustmentRow & { watch_unit: string };

const BOOKED = `SELECT id, user_id, type, start_date, end_date, covering_user_id, covering_name,
         covering_watch, shift_day_night, toil_hours, overtime_hours, created_by_user_id, watch_unit
  FROM shift_adjustments WHERE id = $1`;

export async function loadAdjustment(id: number): Promise<Booked | null> {
  return db.rawQueryRow<Booked>(BOOKED, id);
}
