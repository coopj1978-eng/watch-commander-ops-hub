// Riding strength for one shift (Nov 2026): who on the watch is away, who is
// coming in to cover, and how many that leaves to ride. The same rules as the
// crewing board's picker, so the calendar count and the board agree:
//
//   away   — off sick (open until booked back fit), approved leave, an
//            outbound shift adjustment (Flexi, Training, H4H, TOIL) for that
//            day or night, marked as not in at roll call, or detached on the
//            board;
//   covers — the named cover on an H4H/TOIL, and anyone booked onto this
//            watch from another (Flexi payback, Orange day).
//
// TOIL can be off a shift someone was coming in for with this watch
// (lib/extraShifts). Then they aren't coming, whoever covers that TOIL is, and
// their own watch's count isn't touched.

import { sameWatch, toilOffWith, type ExtraWhy } from "./extraShifts";
import { NO_QUALS, type RiderQuals } from "./ridingSeats";

/** B10P1 rides with 5, B10P2 with 4 (the crewing board's required seats). */
export const RIDE_ONE = 5;
export const RIDE_BOTH = 9;

/** Why somebody isn't in for a shift. "Not in": they didn't turn up, and nothing's booked that says why. */
export type OffWhy = "Sick" | "Leave" | "Flexi" | "Training" | "H4H" | "TOIL" | "Not in";
/** The same, or they're in but at another station. */
export type AwayWhy = OffWhy | "Detached";
export type CoverWhy = ExtraWhy | "Overtime";

export interface StrengthMember { id: string; name: string }

export interface StrengthAbsence {
  person: string;
  type: string;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  /** Date booked back fit (sickness), or null while still open. */
  back: string | null;
}

export interface StrengthAdjustment {
  user_id: string;
  user_name: string;
  type: string;
  start: string;
  end: string;
  day_night: "Day" | "Night" | null;
  watch_unit: string | null;
  covering_watch: string | null;
  covering_user_id: string | null;
  covering_name: string | null;
}

export interface StrengthResult {
  total: number;
  available: number;
  /** `cover` is who's in for them, on an H4H or TOIL that says. */
  away: { id: string; name: string; why: AwayWhy; cover?: string }[];
  /** `inFor` is who they're covering, on an H4H or TOIL. */
  covers: { id?: string; name: string; why: CoverWhy; inFor?: string }[];
  /** From another watch: they were coming in, and TOIL has taken them off it or they didn't turn up. */
  notComing: { id: string; name: string; why: "TOIL" | "Not in"; cover?: string }[];
}

const OUTBOUND: Record<string, AwayWhy> = { flexi: "Flexi", training: "Training", h4h: "H4H", toil: "TOIL" };
const INBOUND: Record<string, CoverWhy> = { flexi_payback: "Flexi payback", orange_day: "Orange day", overtime: "Overtime" };

/** Sickness runs until booked back fit; other leave runs its dates. */
export function absenceCovers(a: StrengthAbsence, date: string): boolean {
  if (a.start > date) return false;
  if (a.type === "sickness") return (a.end >= date || a.back === null) && (a.back === null || a.back > date);
  return a.end >= date;
}

/** Adjustments with no Day/Night (older bookings) count for both. */
function adjustmentCovers(a: StrengthAdjustment, date: string, dayNight: "Day" | "Night"): boolean {
  return a.start <= date && a.end >= date && (!a.day_night || a.day_night === dayNight);
}

export function shiftStrength(input: {
  watch: string;
  date: string;
  dayNight: "Day" | "Night";
  roster: StrengthMember[];
  absences: StrengthAbsence[];
  adjustments: StrengthAdjustment[];
  detachedIds?: Set<string>;
  /** Marked as not in for this shift. */
  notInIds?: Set<string>;
}): StrengthResult {
  const { watch, date, dayNight, roster } = input;
  const onWatch = new Set(roster.map((m) => m.id));
  const why = new Map<string, AwayWhy>();
  const mark = (id: string, w: AwayWhy) => { if (onWatch.has(id) && !why.has(id)) why.set(id, w); };

  const absences = input.absences.filter((a) => absenceCovers(a, date));
  for (const a of absences) if (a.type === "sickness") mark(a.person, "Sick");
  for (const a of absences) if (a.type !== "sickness") mark(a.person, "Leave");

  const adjustments = input.adjustments.filter((a) => adjustmentCovers(a, date, dayNight));
  /** It takes them off this watch's shift: their own watch's, unless it's TOIL off another's. */
  const offHere = (a: StrengthAdjustment) => {
    const other = toilOffWith(a);
    return other ? sameWatch(other, watch) : onWatch.has(a.user_id);
  };
  for (const a of adjustments) if (OUTBOUND[a.type] && offHere(a)) mark(a.user_id, OUTBOUND[a.type]);
  for (const id of input.notInIds ?? []) mark(id, "Not in");
  for (const id of input.detachedIds ?? []) mark(id, "Detached");
  const onToil = new Set(adjustments.filter((a) => a.type === "toil" && offHere(a)).map((a) => a.user_id));

  const covers: StrengthResult["covers"] = [];
  const missing: StrengthResult["notComing"] = [];
  const seen = new Set<string>();
  const addCover = (id: string | null, name: string | null, w: CoverWhy, inFor?: string) => {
    if (id && (onWatch.has(id) || onToil.has(id))) return; // already counted on the watch, or off it as TOIL
    const key = id ?? (name ? `name:${name.toLowerCase()}` : "");
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (id && input.notInIds?.has(id)) missing.push({ id, name: name || "Cover", why: "Not in" });
    else covers.push({ ...(id ? { id } : {}), name: name || "Cover", why: w, ...(inFor ? { inFor } : {}) });
  };
  for (const a of adjustments) {
    if ((a.type === "h4h" || a.type === "toil") && offHere(a)) {
      addCover(a.covering_user_id, a.covering_name, a.type === "h4h" ? "H4H cover" : "TOIL cover", a.user_name);
    }
    if (INBOUND[a.type] && sameWatch(a.covering_watch, watch)) addCover(a.user_id, a.user_name, INBOUND[a.type]);
  }

  const names = new Map(roster.map((m) => [m.id, m.name]));
  const coverFor = (id: string, type: string) =>
    adjustments.find((a) => a.user_id === id && a.type === type && a.covering_name && offHere(a))?.covering_name ?? undefined;
  const away = [...why].map(([id, w]) => {
    const cover = w === "H4H" || w === "TOIL" ? coverFor(id, w.toLowerCase()) : undefined;
    return { id, name: names.get(id) ?? "", why: w, ...(cover ? { cover } : {}) };
  });
  const tookToil = [...onToil].filter((id) => !onWatch.has(id)).map((id) => {
    const cover = coverFor(id, "toil");
    return { id, name: adjustments.find((a) => a.user_id === id)?.user_name ?? "", why: "TOIL" as const, ...(cover ? { cover } : {}) };
  });
  return { total: roster.length, available: roster.length - away.length + covers.length, away, covers, notComing: [...tookToil, ...missing] };
}

/**
 * The skills of who would ride (lib/ridingSeats): the watch less those away,
 * plus covers, less `without` (someone asking to come off). A cover who isn't
 * in the app has no skills on record; they're named in `unknown`.
 */
export function ridersOf(
  r: StrengthResult,
  roster: StrengthMember[],
  quals: Map<string, RiderQuals>,
  without?: string,
): { quals: RiderQuals[]; unknown: string[] } {
  const away = new Set(r.away.map((a) => a.id));
  const ids = [
    ...roster.map((m) => m.id).filter((id) => !away.has(id)),
    ...r.covers.flatMap((c) => (c.id ? [c.id] : [])),
  ].filter((id) => id !== without);
  const unknown = r.covers.filter((c) => !c.id).map((c) => c.name);
  return { quals: [...ids.map((id) => quals.get(id) ?? NO_QUALS), ...unknown.map(() => NO_QUALS)], unknown };
}
