// Which shifts someone is due to work on a date, and TOIL off them.
//
// Most come from their own watch's rota. An extra one comes from a booking and
// is worked with another watch: an orange day, a flexi payback, or covering
// someone's Head for Head or TOIL. TOIL can be taken off either kind (John, 26
// Dec 2026: someone on a rest day had an orange day with another watch, then
// got TOIL for it, and the hub only looked at their own watch's rota).
//
// A TOIL booking says which in `covering_watch`: the other watch whose shift
// it's off. Empty means their own watch's, as every TOIL was before. Only one
// watch is on for a date and Day or Night, so those say which shift it is.
//
// Overtime isn't in here: nobody owes a shift of it. If it isn't being worked,
// the overtime itself is changed or deleted, and the month's total with it.
//
// No database, so the pages use it too ("~backend/lib/extraShifts").
import { addDaysIso, shiftLength } from "./shiftHours";
import { shiftSlot, watchForSlot, watchShiftOn } from "./shiftRota";

export type DayNight = "Day" | "Night";

/** What brings someone in for another watch, in the riding count's words. */
export type ExtraWhy = "Orange day" | "Flexi payback" | "H4H cover" | "TOIL cover";

/** The same in a sentence: "their orange day with Red Watch". */
export const EXTRA_NAME: Record<ExtraWhy, string> = {
  "Orange day": "orange day", "Flexi payback": "flexi payback", "H4H cover": "Head for Head cover", "TOIL cover": "TOIL cover",
};

/** A booking with plain dates. The riding count's rows fit; asBooking makes one from the API's. */
export interface ShiftBooking {
  id?: number;
  type: string;
  user_id: string;
  user_name?: string | null;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  /** Null on an older booking, which then counts for both. */
  day_night: DayNight | null;
  watch_unit: string | null;
  covering_watch: string | null;
  covering_user_id: string | null;
  covering_name?: string | null;
  toil_hours?: number | string | null;
}

const dateOnly = (d: string | Date) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);

/** A booking as the API and the table have it. */
export function asBooking(a: {
  id?: number | string; type: string; user_id: string; user_name?: string | null;
  start_date: string | Date; end_date: string | Date; shift_day_night?: string | null;
  watch_unit?: string | null; covering_watch?: string | null;
  covering_user_id?: string | null; covering_name?: string | null; toil_hours?: number | string | null;
}): ShiftBooking {
  return {
    id: a.id == null ? undefined : Number(a.id),
    type: a.type,
    user_id: a.user_id,
    user_name: a.user_name,
    start: dateOnly(a.start_date),
    end: dateOnly(a.end_date),
    day_night: a.shift_day_night === "Day" || a.shift_day_night === "Night" ? a.shift_day_night : null,
    watch_unit: a.watch_unit || null,
    covering_watch: a.covering_watch || null,
    covering_user_id: a.covering_user_id || null,
    covering_name: a.covering_name || null,
    toil_hours: a.toil_hours,
  };
}

/** The same watch, whatever the capitals. */
export function sameWatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

const bookingOn = (b: ShiftBooking, date: string, dn: DayNight) =>
  b.start <= date && b.end >= date && (!b.day_night || b.day_night === dn);

/** Day or Night, when the watch is working that date. */
function dayNightOn(watch: string | null | undefined, date: string): DayNight | null {
  const label = watch ? watchShiftOn(watch, date) : null;
  return !label ? null : label.includes("Night") ? "Night" : label.includes("Day") ? "Day" : null;
}

const watchOn = (date: string, dn: DayNight) => watchForSlot(shiftSlot(date, dn === "Night" ? "night" : "day"))?.watch ?? null;

/** The watch whose shift this TOIL is off, when it isn't their own watch's. */
export function toilOffWith(b: Pick<ShiftBooking, "type" | "watch_unit" | "covering_watch">): string | null {
  return b.type === "toil" && b.covering_watch && !sameWatch(b.covering_watch, b.watch_unit) ? b.covering_watch : null;
}

/** The watch whose shift a booking takes its person off: their own, unless it's TOIL off another's. */
export const offWatch = (b: Pick<ShiftBooking, "type" | "watch_unit" | "covering_watch">) => toilOffWith(b) ?? b.watch_unit;

export interface ExtraShift {
  date: string;
  dayNight: DayNight;
  /** The watch it's worked with. */
  watch: string | null;
  why: ExtraWhy;
}

const THEIR_OWN: Record<string, ExtraWhy> = { orange_day: "Orange day", flexi_payback: "Flexi payback" };
const COVERING: Record<string, ExtraWhy> = { h4h: "H4H cover", toil: "TOIL cover" };

/** The extra shift a booking brings someone in for on a date, if it does. */
export function extraShift(b: ShiftBooking, userId: string, date: string): ExtraShift | null {
  if (b.start > date || b.end < date) return null;
  const theirs = b.user_id === userId;
  const why = theirs ? THEIR_OWN[b.type] : b.covering_user_id === userId ? COVERING[b.type] : undefined;
  if (!why) return null;
  // Older orange days have no watch on them: it's whoever is on.
  const watch = theirs ? b.covering_watch : offWatch(b);
  const dayNight = b.day_night ?? dayNightOn(watch, date);
  return dayNight ? { date, dayNight, watch: watch ?? watchOn(date, dayNight), why } : null;
}

/** The TOIL that takes someone off an extra shift, if they have it. */
export function toilOffExtra<B extends ShiftBooking>(
  bookings: readonly B[],
  userId: string,
  shift: Pick<ExtraShift, "date" | "dayNight" | "watch">,
): B | undefined {
  return bookings.find((b) => {
    const off = b.user_id === userId && bookingOn(b, shift.date, shift.dayNight) ? toilOffWith(b) : null;
    return !!off && (!shift.watch || sameWatch(off, shift.watch));
  });
}

export interface DueShift {
  date: string;
  dayNight: DayNight;
  watch: string;
  /** Why they're in, when it isn't from their own watch's rota. */
  extra?: ExtraWhy;
  /** The booking that already takes them off it. */
  off?: ShiftBooking;
}

const OFF_THEIR_OWN = new Set(["flexi", "h4h", "toil"]);

/** Every shift someone is down for on a date: their own watch's, then any extra. */
export function shiftsDue(i: {
  userId: string;
  watch: string | null | undefined;
  date: string;
  /** Theirs, and the ones they're covering. */
  bookings: readonly ShiftBooking[];
}): DueShift[] {
  const { userId, watch, date, bookings } = i;
  if (!date) return [];
  const due: DueShift[] = [];
  const own = dayNightOn(watch, date);
  if (watch && own) {
    const off = bookings.find((b) => b.user_id === userId && OFF_THEIR_OWN.has(b.type) && bookingOn(b, date, own) && !toilOffWith(b));
    due.push({ date, dayNight: own, watch, ...(off ? { off } : {}) });
  }
  for (const b of bookings) {
    const s = extraShift(b, userId, date);
    if (!s?.watch || due.some((d) => d.dayNight === s.dayNight)) continue;
    const off = toilOffExtra(bookings, userId, s);
    due.push({ date, dayNight: s.dayNight, watch: s.watch, extra: s.why, ...(off ? { off } : {}) });
  }
  return due;
}

/** The shift TOIL would be off: the one asked for, or the only one they're still down for. */
export function pickShift(due: DueShift[], dayNight?: DayNight | null): { shift: DueShift } | { shift?: undefined; why: "none" | "off" | "which" } {
  const asked = dayNight ? due.filter((s) => s.dayNight === dayNight) : due;
  const open = asked.filter((s) => !s.off);
  if (open.length === 1) return { shift: open[0] };
  return { why: open.length ? "which" : asked.length ? "off" : "none" };
}

/**
 * What TOIL booked for these dates is off: another watch's shift, or null for
 * their own (and when there's no shift then at all), and Day or Night if the
 * booking didn't say. `mixed` when the dates take in shifts with two different
 * watches, which one booking can't be off.
 */
export function toilTakes(i: {
  userId: string;
  watch: string | null | undefined;
  start: string;
  end: string;
  dayNight: DayNight | null | undefined;
  bookings: readonly ShiftBooking[];
}): { watch: string | null; dayNight: DayNight | null; mixed: boolean } {
  const shifts: DueShift[] = [];
  // Sixty days is far past any real booking: it only stops a slip of the year.
  for (let d = i.start, n = 0; d <= i.end && n < 60; d = addDaysIso(d, 1), n++) {
    shifts.push(...shiftsDue({ ...i, date: d }).filter((s) => (i.dayNight ? s.dayNight === i.dayNight : !s.off)));
  }
  const dayNight = i.dayNight ?? (shifts.length && shifts.every((s) => s.dayNight === shifts[0].dayNight) ? shifts[0].dayNight : null);
  if (!dayNight) return { watch: null, dayNight: null, mixed: false };
  const others = shifts.map((s) => (sameWatch(s.watch, i.watch) ? null : s.watch));
  const watch = others[0] ?? null;
  return { watch, dayNight, mixed: others.some((w) => w !== watch && !sameWatch(w, watch)) };
}

/** The whole shift, not just some hours of it. */
export const isWholeShift = (toil: Pick<ShiftBooking, "toil_hours">, date: string, dn: DayNight) =>
  Number(toil.toil_hours ?? 0) >= shiftLength(date, dn);

/**
 * TOIL that would be left with no shift to be off if a booking went, or became
 * `next`. An extra shift can't go from under it without anyone noticing: the
 * hours would stay taken for a shift they no longer have.
 */
export function toilLeftBehind(bookings: readonly ShiftBooking[], id: number, next?: ShiftBooking | null): ShiftBooking | undefined {
  const was = bookings.find((b) => b.id === id);
  if (!was) return undefined;
  const rest = bookings.filter((b) => b.id !== id);
  const after = next ? [...rest, next] : rest;
  return rest.find((toil) => {
    if (!toilOffWith(toil)) return false;
    const last = was.end < toil.end ? was.end : toil.end;
    for (let d = was.start > toil.start ? was.start : toil.start; d <= last; d = addDaysIso(d, 1)) {
      const s = extraShift(was, toil.user_id, d);
      if (!s || !toilOffExtra([toil], toil.user_id, s)) continue;
      const still = after.some((b) => {
        const n = extraShift(b, toil.user_id, d);
        return !!n && n.dayNight === s.dayNight && sameWatch(n.watch, s.watch);
      });
      if (!still) return true;
    }
    return false;
  });
}
