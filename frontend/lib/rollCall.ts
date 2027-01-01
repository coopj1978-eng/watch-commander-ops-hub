// Roll call on a phone (John, 31 Dec 2026: "ideally a full list of the
// crewing, canteen, detached, and list of tasks with any calendar items").
// The sheet is read out, then the lists under it are worked through and ticked.
// These say which shift it's for, what's still to sort on it, and what goes in
// which list. The server puts the crew together (backend/lib/rollCall.ts).

import type { crewing, handover, schedule, task } from "@/client";
import { isQuarterly, tourCard } from "~backend/lib/quarterly";
import { carriedOver } from "./shiftPlan";
import { scheduledOn } from "./shiftToday";
import { addDaysIso, sameWatch, shiftWhen, stripShift, stripShifts, ukParts, type StripShift } from "./shiftStrip";

type Sheet = crewing.CrewSheet;
type ShiftTask = task.ShiftTask;

// ── Which shift ─────────────────────────────────────────────────────────────

/** A shift the crewing board can open: it has a watch, and a place in its tour. */
export interface SheetShift extends StripShift {
  watch: string;
  label: crewing.ShiftType;
}

const BOARD_SHIFTS: string[] = ["1st Day", "2nd Day", "1st Night", "2nd Night"];
const hasBoard = (s: StripShift): s is SheetShift => !!s.watch && BOARD_SHIFTS.includes(s.label ?? "");
const slotOf = (label: string) => (label.endsWith("Night") ? "night" : "day");

/** One the crewing board named: "2026-12-31", "2nd Day". */
export function sheetShift(date: string, label: string): SheetShift | null {
  const s = stripShift(date, slotOf(label));
  return hasBoard(s) ? s : null;
}

/** Your own watch's shifts and any extra one with another watch, soonest first. The first is the one that's on, or your next. */
export function sheetShifts(now: Date, myWatch: string | null | undefined, mine: crewing.MyShift[] = []): SheetShift[] {
  const extra = new Map(
    mine.filter((s) => s.state === "extra" && BOARD_SHIFTS.includes(s.shift_type)).map((s) => [`${s.date}-${slotOf(s.shift_type)}`, s.watch]),
  );
  // Four weeks takes in a watch's 18 days' leave and the rest days either side.
  return stripShifts(now, 1, 28)
    .filter(hasBoard)
    .filter((s) => s.end > now && (sameWatch(s.watch, myWatch) || sameWatch(s.watch, extra.get(s.key))));
}

const dayOf = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });

/** "Thu 31 Dec" for the shift that's on. One to come is "Tonight", "Today", "Tomorrow", "Tomorrow night" or its date. */
export function dayWords(s: Pick<StripShift, "date" | "type" | "start" | "end">, now: Date): string {
  const today = ukParts(now).date;
  const night = s.type === "night";
  if (shiftWhen(s, now) === "ahead") {
    if (s.date === today) return night ? "Tonight" : "Today";
    if (s.date === addDaysIso(today, 1)) return night ? "Tomorrow night" : "Tomorrow";
  }
  return dayOf(s.start);
}

export const boardLink = (s: SheetShift) =>
  `/handover?tab=crewing&date=${s.date}&shift=${encodeURIComponent(s.label)}&watch=${encodeURIComponent(s.watch)}`;

// ── What's on the sheet ─────────────────────────────────────────────────────

export const emptyBoard = (s: Sheet) => s.pumps.every((p) => p.extra.length === 0 && p.seats.every((x) => !x.who));

/** The words at the top of the sheet: what's left to sort, or that it's ready. */
export function sheetState(s: Sheet, ahead: boolean): { words: string; gap: boolean } {
  if (emptyBoard(s)) return { words: "Not set", gap: true };
  // Canteen's picked the night before. Once the shift's on, only the pumps can be short.
  const noCanteen = ahead && s.canteen.every((c) => c.out);
  const toFill = s.short + (noCanteen ? 1 : 0);
  if (toFill) return { words: ahead ? `${toFill} to fill` : `${toFill} short`, gap: true };
  const twice = s.pumps.reduce((n, p) => n + p.extra.length, 0);
  if (twice) return { words: `${twice} to sort`, gap: true };
  return { words: ahead ? "Ready" : `${s.riding} riding`, gap: false };
}

export interface OutOnBoard extends crewing.SheetPerson {
  /** "Driver" */
  label: string;
  pump: "b10p1" | "b10p2";
}

/** Anyone down for a seat on a pump who isn't in. */
export function outOnBoard(s: Sheet): OutOnBoard[] {
  return s.pumps.flatMap((p) =>
    [...p.seats.flatMap((x) => (x.who ? [{ ...x.who, label: x.label }] : [])), ...p.extra]
      .filter((x) => x.out)
      .map((x) => ({ ...x, pump: p.pump })));
}

/** Everyone who's off, once each: anyone still down for a seat or a detachment, then the rest. */
export function offList(s: Sheet): crewing.SheetPerson[] {
  const all: crewing.SheetPerson[] = [...outOnBoard(s), ...s.detached.filter((p) => p.out), ...s.off];
  return all.filter((p, i) => all.findIndex((x) => (x.id ?? x.name) === (p.id ?? p.name)) === i);
}

/** The watch's own people who can't ride: off sick, off for anything else, and detached. */
export function awayCounts(s: Sheet): { sick: number; off: number; detached: number } {
  const why = new Map(s.why.map((w) => [w.id, w.why]));
  const own = offList(s).filter((p) => p.id && !p.from);
  const sick = own.filter((p) => why.get(p.id!) === "Sick").length;
  return { sick, off: own.length - sick, detached: Math.max(0, s.total - s.available - own.length) };
}

const WHY: Record<string, string> = {
  Sick: "Off sick", Leave: "On leave", TOIL: "TOIL", Flexi: "Flexi day", H4H: "Head for head", Training: "Training", "Not in": "Not in",
};
/** Why they're off, in a word or two. */
export const awayWord = (r?: crewing.SheetReason) => WHY[r?.why ?? ""] ?? "Off";

/** "TOIL, covered by Tom Weir". Only for a WC or CC who asks: the sheet itself is read out. */
export const whyWords = (r?: crewing.SheetReason) => `${awayWord(r)}${r?.cover ? `, covered by ${r.cover}` : ""}`;

// ── The lists under it ──────────────────────────────────────────────────────

/** Something in the calendar, with its card when it has one to tick. */
export interface Timed {
  key: string;
  /** "10:30", or nothing for a whole-day one. */
  time?: string;
  what: string;
  to: string;
  card?: ShiftTask;
}

export interface DayLists {
  timed: Timed[];
  jobs: ShiftTask[];
  /** This shift's jobs that are done. */
  done: ShiftTask[];
  /** Nobody else sees these, so they stay off what's read out. */
  mine: { events: Timed[]; tasks: ShiftTask[] };
  oneToOnes: { key: string; name: string; to: string }[];
  crew: ShiftTask[];
  office: ShiftTask[];
}

/** Where each card and calendar entry of a shift goes. Each thing is in one list only. */
export function dayLists(shift: SheetShift, cards: ShiftTask[], events: schedule.ScheduleEvent[]): DayLists {
  const up = cards.filter((t) => t.status !== "Missed");
  const work = up.filter((t) => t.kind !== "check");
  const lists: DayLists = {
    timed: [], jobs: [], done: [], mine: { events: [], tasks: [] }, oneToOnes: [],
    crew: up.filter((t) => t.kind === "check" && !t.for_office),
    office: up.filter((t) => t.kind === "check" && !!t.for_office),
  };
  const shown = new Set<number>();
  for (const { e, time } of scheduledOn(events, shift)) {
    // Who's off is on the sheet, and another watch's calendar isn't this one's work.
    if (e.booking || (e.watch && !sameWatch(e.watch, shift.watch))) continue;
    const calId = e.id.startsWith("cal-") ? Number(e.id.slice(4)) : NaN;
    const card = work.find((t) => Number(t.calendar_event_id) === calId);
    const to = !e.link || e.link === "/calendar" ? `/calendar?date=${ukParts(new Date(e.when)).date}` : e.link;
    const line: Timed = { key: e.id, time, what: e.what, to, card };
    if (e.personal) lists.mine.events.push(line);
    // By name only: its title can say they've reached the absence triggers.
    else if (e.id.startsWith("oto-")) lists.oneToOnes.push({ key: e.id, name: e.crew[0]?.name ?? "somebody", to: e.link });
    else if (card?.status === "Done") continue; // with the other finished jobs
    else lists.timed.push(line);
    if (card) shown.add(card.id);
  }
  for (const t of work) {
    if (shown.has(t.id)) continue;
    if (t.only_me) lists.mine.tasks.push(t);
    else (t.status === "Done" ? lists.done : lists.jobs).push(t);
  }
  return lists;
}

// ── The check lists ─────────────────────────────────────────────────────────

const OFTEN: Record<string, string> = {
  shift: "Daily", daily: "Daily", weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly", quarterly: "Quarterly", annual: "Yearly",
};
const ORDER = ["Daily", "Weekly", "Fortnightly", "Monthly", "Quarterly", "Yearly", "Repeats"];

/** "Daily", "Weekly", "Monthly"… for a station check. */
export function howOften(t: ShiftTask): string {
  const tour = tourCard(t);
  if (tour) return OFTEN[tour.cadence] ?? "Repeats";
  if (isQuarterly(t)) return "Quarterly";
  if (t.routine_slot) {
    if (t.routine_slot === "every") return "Daily";
    return t.routine_rule === "first" || t.routine_rule === "last" ? "Monthly" : "Weekly";
  }
  return OFTEN[t.check_freq ?? ""] ?? "Repeats";
}

const CADENCE = "daily|weekly|fortnightly|monthly|quarterly|annual|yearly";

/**
 * A check's name without what its place on the page already says, how often it
 * comes and whose list it's on: "Thursday weekly checks" is "Thursday" beside
 * the word Weekly, and "Start of shift – Crew" is "Start of shift".
 */
export function checkName(title: string): string {
  const name = title.trim()
    .replace(/\s+[–—-]\s+crew$/i, "")
    .replace(/^start of shift\s+[–—-]\s+(?=office)/i, "")
    .replace(new RegExp(`\\s*(?:[·–—-]\\s*)?\\b(?:${CADENCE})(?:\\s+checks?)?$`, "i"), "")
    .replace(/\s*[–—-]\s*(?:first|last) of the month$/i, "")
    .replace(new RegExp(`^(?:${CADENCE})\\s+`, "i"), "")
    .trim();
  return name ? name[0].toUpperCase() + name.slice(1) : title.trim();
}

/** Lines still to tick. A card with no list is one thing to do. */
export const leftOn = (t: Pick<ShiftTask, "status" | "checklist">) =>
  t.status === "Done" ? 0 : t.checklist?.length ? t.checklist.filter((l) => !l.done).length : 1;

const HOUR = 3_600_000;

/** When a check has to be done by, "By Sat 2 Jan", or the shift it was left over from. Worded as on its card on Tasks. */
export function checkDue(t: ShiftTask, shiftStart: string | Date, now: Date): string | undefined {
  if (t.status === "Done") return undefined;
  const cameUp = new Date(t.available_at ?? t.created_at);
  const carried = `Carried from ${dayOf(cameUp)}`;
  if (tourCard(t)) {
    if (carriedOver(t.due_at, shiftStart, now)) return carried;
    // Due when its tour's 2nd Night ends, so it's dated by that night.
    return t.due_at ? `By ${dayOf(new Date(new Date(t.due_at).getTime() - 14 * HOUR))}` : undefined;
  }
  if (t.routine_slot) {
    const before = cameUp.getTime() < Math.min(new Date(shiftStart).getTime() - 2 * HOUR, now.getTime());
    return t.routine_slot !== "every" && before ? carried : undefined;
  }
  const long = ["weekly", "fortnightly", "monthly", "quarterly", "annual"].includes(t.check_freq ?? "");
  return long && t.due_at ? `By ${dayOf(new Date(new Date(t.due_at).getTime() - 60_000))}` : undefined;
}

export interface CheckRow {
  card: ShiftTask;
  often: string;
  name: string;
  due?: string;
  left: number;
}

/** A list's cards as lines, the daily ones first. Two that would read the same keep their full names. */
export function checkRows(cards: ShiftTask[], shiftStart: string | Date, now: Date): CheckRow[] {
  const rows = cards.map((card) => ({ card, often: howOften(card), name: checkName(card.title), due: checkDue(card, shiftStart, now), left: leftOn(card) }));
  const same = (a: CheckRow, b: CheckRow) => a.often === b.often && a.name === b.name;
  return rows
    .map((r) => (rows.filter((x) => same(x, r)).length > 1 ? { ...r, name: r.card.title } : r))
    .sort((a, b) => ORDER.indexOf(a.often) - ORDER.indexOf(b.often));
}

// ── The handover ────────────────────────────────────────────────────────────

/** The notes for a shift: from the shift straight before it, and any the watch hasn't read yet. */
export function notesForShift<N extends Pick<handover.Handover, "id" | "shift_date" | "shift_type">>(
  shift: Pick<StripShift, "date" | "type">, notes: N[], unread: number[],
): N[] {
  const from = shift.type === "day" ? { date: addDaysIso(shift.date, -1), type: "Night" } : { date: shift.date, type: "Day" };
  return notes.filter((n) => unread.includes(n.id) || (n.shift_date.slice(0, 10) === from.date && n.shift_type === from.type));
}
