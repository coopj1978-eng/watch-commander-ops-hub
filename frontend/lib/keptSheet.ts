// The crew sheet kept on the phone, so roll call can still be read out in a
// bay with no signal (31 Dec 2026). It keeps this shift's and the next one's,
// for whoever is signed in, and says what time it's from. Names and seats
// only: why somebody's off and what people are qualified for are never kept,
// and it goes when they sign out.

import type { crewing } from "@/client";

const KEPT = "crew-sheet";
const MOST = 2;

interface KeptSheet {
  /** "2026-12-31-day" and the watch, as an extra shift can be with another one. */
  key: string;
  start: string;
  end: string;
  sheet: crewing.CrewSheet;
}
interface Kept { who: string; sheets: KeptSheet[] }

/** The shift a kept sheet is for: only what's needed to find it again and know when it's over. */
export interface KeptFor { key: string; watch: string; start: Date; end: Date }

const keyOf = (s: Pick<KeptFor, "key" | "watch">) => `${s.key}-${s.watch.toLowerCase()}`;

function read(): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Kept | null;
    return kept && typeof kept.who === "string" && Array.isArray(kept.sheets) ? kept : null;
  } catch {
    return null; // storage turned off, or not something this wrote
  }
}

const running = (sheets: KeptSheet[], now: Date) => sheets.filter((s) => new Date(s.end) > now);

export function keepSheet(who: string, shift: KeptFor, sheet: crewing.CrewSheet, now: Date): void {
  const kept = read();
  const key = keyOf(shift);
  const others = kept?.who === who ? running(kept.sheets, now).filter((s) => s.key !== key) : [];
  const { picks: _left, ...names } = sheet;
  const sheets = [...others, { key, start: shift.start.toISOString(), end: shift.end.toISOString(), sheet: { ...names, why: [] } }]
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, MOST);
  try {
    localStorage.setItem(KEPT, JSON.stringify({ who, sheets }));
  } catch {
    // No room, or storage turned off: it's only there for a bad signal.
  }
}

/** The one kept for a shift, or nothing if it's another person's. */
export function keptSheet(who: string, shift: Pick<KeptFor, "key" | "watch">, now: Date): crewing.CrewSheet | null {
  const kept = read();
  if (!kept || kept.who !== who) return null;
  return running(kept.sheets, now).find((s) => s.key === keyOf(shift))?.sheet ?? null;
}

/** The shift that's on, or the next: for when the hub can't even say who's signed in. */
export function firstKept(now: Date): crewing.CrewSheet | null {
  return running(read()?.sheets ?? [], now)[0]?.sheet ?? null;
}

/** On signing out, or when somebody else signs in on the same phone. */
export function forgetSheets(unlessTheyAre?: string): void {
  try {
    if (unlessTheyAre && read()?.who === unlessTheyAre) return;
    localStorage.removeItem(KEPT);
  } catch {
    // Storage turned off: there's nothing kept.
  }
}
