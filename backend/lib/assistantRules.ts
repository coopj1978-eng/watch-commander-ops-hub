/**
 * Station Assistant (John, Dec 2026): "a chat section only available to
 * CC/WC where they can ask a question such as the process for a person
 * returning to work", which can also read screenshots and emails, add H4H,
 * flexi, calendar entries and training from them, keep short versions of long
 * emails in a knowledge base, and report from the hub ("what BA sets we have
 * and the missing equipment on the J4 and when it went missing plus what
 * watch was on").
 *
 * The rules here have no Encore imports, so they can be unit-tested directly:
 * who may use it, how SOP pages are cut up for searching, and how a
 * suggestion from the assistant is checked before it's shown as a card the
 * person must Confirm.
 */
import { cleanReminder } from "./calendarReminders";
import { fromMinutes, hoursWords, toMinutes } from "./hoursMinutes";
import type { DayNight } from "./shiftRequests";
import { shiftLength } from "./shiftHours";
import { TOIL_MIN_HOURS } from "./toil";

// ─── Who ─────────────────────────────────────────────────────────────────────

/** Watch and Crew Commanders, and admins. */
export function canUseAssistant(u: { role?: string | null; isAdmin?: boolean | null } | null | undefined): boolean {
  return !!u && (u.role === "WC" || u.role === "CC" || u.isAdmin === true);
}

// ─── SOP text ────────────────────────────────────────────────────────────────

/** A page of PDF text, tidied: no stray control characters, no runs of blank lines. */
export function cleanPageText(raw: string): string {
  return (raw ?? "")
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/-\n(?=[a-z])/g, "") // words split over a line
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Longest piece of a page kept as one search result. */
export const CHUNK_CHARS = 2400;

/** A long page cut at paragraph, then sentence, breaks into pieces of at most `max` characters. */
export function splitForIndex(text: string, max: number = CHUNK_CHARS): string[] {
  const t = text.trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  const out: string[] = [];
  let rest = t;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = window.lastIndexOf("\n\n");
    if (cut < max * 0.5) cut = window.lastIndexOf("\n");
    if (cut < max * 0.5) cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("; "));
    if (cut < max * 0.5) cut = window.lastIndexOf(" ");
    if (cut < max * 0.3) cut = max;
    out.push(rest.slice(0, cut + (rest[cut] === "." ? 1 : 0)).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

export interface IndexChunk { page: number | null; part: number; text: string }

/** What a document's parts are called: a PDF has pages, a Word file sections (a few paragraphs each), an Excel file sheets. */
export function partName(fileName: string | null | undefined): "page" | "section" | "sheet" {
  if (/\.(docx|docm)$/i.test(fileName ?? "")) return "section";
  if (/\.(xlsx|xlsm)$/i.test(fileName ?? "")) return "sheet";
  return "page";
}

/** Every page of a document as searchable pieces (empty pages left out). */
export function pagesToChunks(pages: string[]): IndexChunk[] {
  const out: IndexChunk[] = [];
  pages.forEach((raw, i) => {
    splitForIndex(cleanPageText(raw)).forEach((text, j) => out.push({ page: i + 1, part: j + 1, text }));
  });
  return out;
}

/** A note as searchable pieces (it has no pages). */
export function noteToChunks(body: string): IndexChunk[] {
  return splitForIndex(cleanPageText(body)).map((text, j) => ({ page: null, part: j + 1, text }));
}

/** Too little text to be anything but a scan. */
export function looksScanned(pages: string[]): boolean {
  const chars = pages.reduce((n, p) => n + cleanPageText(p).replace(/\s/g, "").length, 0);
  return chars < Math.max(80, pages.length * 20);
}

const STOP = new Set(
  "the and for with that this from what when where which who whom how are was were been being have has had into onto upon about over under than then them they their there these those your you our out off not but can could should would will shall may might must does did doing done just also any all each per via its it's is be to of in on at by or as an a i we us me my".split(" ")
);

/** The words worth searching on, for a looser "any of these words" search. */
export function searchWords(q: string): string[] {
  const words = (q ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP.has(w)))].slice(0, 12);
}

/** A Postgres to_tsquery string matching any of the words (safe: letters and digits only). */
export function anyWordQuery(q: string): string | null {
  const w = searchWords(q);
  return w.length ? w.map((x) => `${x}:*`).join(" | ") : null;
}

// ─── Dates and times (UK) ────────────────────────────────────────────────────

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function londonOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** A UK wall-clock date and time ("2026-11-27", "09:00") as the instant it is. */
export function ukLocal(date: string, time: string = "00:00"): Date {
  if (!ISO_DATE.test(date)) throw new Error(`"${date}" isn't a date like 2026-11-27.`);
  const m = HHMM.exec(time);
  if (!m) throw new Error(`"${time}" isn't a time like 09:00.`);
  const [y, mo, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
  if (mo < 1 || mo > 12 || new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) throw new Error(`"${date}" isn't a real date.`);
  let at = guess - londonOffsetMinutes(new Date(guess)) * 60_000;
  at = guess - londonOffsetMinutes(new Date(at)) * 60_000;
  return new Date(at);
}

/** "Fri 27 Nov 2026" */
export function ukDayLabel(d: Date | string): string {
  return new Date(d).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric" }).replace(",", "");
}

/** "Fri 27 Nov 2026, 09:00" */
export function ukDateTimeLabel(d: Date | string): string {
  const x = new Date(d);
  return `${ukDayLabel(x)}, ${x.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

/** Today in the UK, as 2026-12-03. */
export function ukToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function within(date: string, now: Date, years = 2) {
  const t = ukLocal(date).getTime();
  if (Math.abs(t - now.getTime()) > years * 366 * 86_400_000) throw new Error(`${date} is more than ${years} years away — check the year.`);
}

// ─── Suggestions ("proposals") ───────────────────────────────────────────────
// What the assistant wants to add is checked here and kept as a card. Nothing
// is added until the person presses Confirm; then the card's request goes to
// the same endpoint the normal form uses, with their own login, so every rule
// there still applies.

export type ProposalKind = "calendar" | "h4h" | "flexi" | "toil" | "toil_record" | "training" | "note" | "form";

export interface CheckedProposal {
  kind: ProposalKind;
  /** One line, as shown on the card. */
  summary: string;
  /** The body sent on Confirm (calendar.create, shift_adjustments.createRequest, or .create for TOIL, training.create). A note, a form and a TOIL record are carried out by the assistant's own server. */
  payload: Record<string, unknown>;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const longText = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const CALENDARS = ["personal", "watch", "station"] as const;
/** Kinds of entry on the watch and station calendars. */
export const SHARED_EVENT_TYPES = ["watch", "training", "meeting", "inspection", "maintenance"] as const;

export function checkCalendarProposal(
  input: Record<string, unknown>,
  ctx: { userId: string; watch?: string | null; now?: Date },
): CheckedProposal {
  const now = ctx.now ?? new Date();
  const title = str(input.title, 200);
  if (!title) throw new Error("A title is needed.");
  const date = str(input.date, 10);
  within(date, now);
  const endDate = str(input.end_date, 10) || date;
  within(endDate, now);
  const allDay = input.all_day === true || !str(input.start_time, 5);
  const calendar = (CALENDARS as readonly string[]).includes(String(input.calendar)) ? String(input.calendar) : "personal";
  let start: Date, end: Date;
  if (allDay) {
    start = ukLocal(date, "00:00");
    end = ukLocal(endDate, "23:59");
  } else {
    start = ukLocal(date, str(input.start_time, 5));
    end = str(input.end_time, 5) ? ukLocal(endDate, str(input.end_time, 5)) : new Date(start.getTime() + 60 * 60_000);
  }
  if (end < start) throw new Error("The end is before the start.");
  if (end.getTime() - start.getTime() > 31 * 86_400_000) throw new Error("An entry can't be longer than a month.");
  const reminderIn = input.reminder === "none" || input.reminder == null ? null : input.reminder;
  const reminder = cleanReminder(reminderIn) ?? null;
  const watch = calendar === "watch" ? (str(input.watch, 20) || ctx.watch || "") : "";
  if (calendar === "watch" && !watch) throw new Error("Say which watch's calendar it goes on.");
  const location = str(input.location, 200);
  const description = longText(input.notes, 2000);
  const when = allDay
    ? (endDate !== date ? `${ukDayLabel(start)} – ${ukDayLabel(end)} (all day)` : `${ukDayLabel(start)} (all day)`)
    : `${ukDateTimeLabel(start)}–${end.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
  const where = calendar === "personal" ? "your calendar" : calendar === "watch" ? `the ${watch} Watch calendar` : "the station calendar";
  return {
    kind: "calendar",
    summary: `"${title}" — ${when}, in ${where}${reminder ? `, reminder ${reminder === "day" ? "on the day" : reminder === "day_before" ? "the day before" : "an hour before"}` : ""}`,
    payload: {
      title,
      description: description || undefined,
      event_type: calendar === "personal"
        ? "personal"
        : (SHARED_EVENT_TYPES as readonly string[]).includes(String(input.event_type)) ? String(input.event_type) : calendar === "watch" ? "watch" : "meeting",
      calendar_visibility: calendar,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      all_day: allDay,
      user_id: calendar === "personal" ? ctx.userId : undefined,
      is_watch_event: calendar === "watch",
      location: location || undefined,
      watch: calendar === "watch" ? watch : undefined,
      created_by: ctx.userId,
      reminder: reminder ?? undefined,
    },
  };
}

export interface PersonRef { id: string; name: string }

export function checkBookingProposal(
  kind: "h4h" | "flexi",
  input: Record<string, unknown>,
  ctx: { userId: string; person: PersonRef; cover?: PersonRef | null; coverName?: string | null; now?: Date },
): CheckedProposal {
  const now = ctx.now ?? new Date();
  const date = str(input.date, 10);
  within(date, now, 1);
  const notes = longText(input.notes, 500);
  const forSomeoneElse = ctx.person.id !== ctx.userId;
  if (kind === "flexi") {
    return {
      kind,
      summary: `Flexi day for ${ctx.person.name} on ${ukDayLabel(ukLocal(date, "12:00"))}`,
      payload: { type: "flexi", shift_date: date, for_user_id: forSomeoneElse ? ctx.person.id : undefined, notes: notes || undefined },
    };
  }
  const coverName = ctx.cover?.name ?? str(ctx.coverName, 80);
  if (!coverName) throw new Error("Say who's covering the shift (the person working it).");
  if (ctx.cover && ctx.cover.id === ctx.person.id) throw new Error("Someone can't cover their own shift.");
  const payback = str(input.payback_date, 10);
  if (payback) within(payback, now, 1);
  return {
    kind,
    summary: `Head for Head: ${coverName} works ${ctx.person.name}'s shift on ${ukDayLabel(ukLocal(date, "12:00"))}${payback ? `, paid back ${ukDayLabel(ukLocal(payback, "12:00"))}` : ""}`,
    payload: {
      type: "h4h",
      shift_date: date,
      for_user_id: forSomeoneElse ? ctx.person.id : undefined,
      cover_user_id: ctx.cover?.id,
      cover_name: ctx.cover ? undefined : coverName,
      payback_date: payback || undefined,
      notes: notes || undefined,
    },
  };
}

/** TOIL: a shift, or part of one, off with a cover or without. Booked as the "Log shift" form does it. */
export function checkToilProposal(
  input: Record<string, unknown>,
  ctx: {
    userId: string; person: PersonRef; dayNight: DayNight;
    /** Off an extra shift with another watch, not their own watch's: "Red", and why they were in ("orange day"). */
    otherWatch?: { watch: string; why: string } | null;
    cover?: PersonRef | null; coverName?: string | null; now?: Date;
  },
): CheckedProposal {
  const now = ctx.now ?? new Date();
  const date = str(input.date, 10);
  within(date, now, 1);
  const whole = shiftLength(date, ctx.dayNight);
  const shift = `${ctx.dayNight.toLowerCase()} shift`;
  const withOther = ctx.otherWatch ? ` with ${ctx.otherWatch.watch} Watch (${ctx.otherWatch.why})` : "";
  const hours = input.hours == null || input.hours === "" ? whole : fromMinutes(toMinutes(input.hours as number | string));
  if (!(hours >= TOIL_MIN_HOURS)) throw new Error(`TOIL has to be ${TOIL_MIN_HOURS} hours or more.`);
  if (hours > whole) throw new Error(`The ${shift} on ${ukDayLabel(ukLocal(date, "12:00"))} is ${whole} hours, so TOIL for it can't be ${hoursWords(hours)}. Make one card for each shift.`);
  if (ctx.cover && ctx.cover.id === ctx.person.id) throw new Error("Someone can't cover their own shift.");
  const coverName = ctx.cover?.name ?? str(ctx.coverName, 80);
  const notes = longText(input.notes, 500);
  return {
    kind: "toil",
    summary: `TOIL for ${ctx.person.name}: ${hours === whole ? `the whole ${shift}` : `part of the ${shift}`}${withOther} on ${ukDayLabel(ukLocal(date, "12:00"))}, ${hoursWords(hours)}, ${coverName ? `covered by ${coverName}` : "no cover"}`,
    payload: {
      type: "toil",
      start_date: `${date}T00:00:00.000Z`,
      end_date: `${date}T00:00:00.000Z`,
      for_user_id: ctx.person.id !== ctx.userId ? ctx.person.id : undefined,
      covering_user_id: ctx.cover?.id,
      covering_name: coverName || undefined,
      covering_watch: ctx.otherWatch?.watch,
      shift_day_night: ctx.dayNight,
      toil_hours: hours,
      notes: notes || undefined,
    },
  };
}

// A calendar entry never takes anyone off the crewing board; only a booking
// does. Approved TOIL once went on a watch calendar as a note, and left the
// person showing as available (John, Dec 2026).
const TIME_OFF: [RegExp, string | null][] = [
  [/\btoil\b|\btime off in lieu\b/i, "propose_toil"],
  [/\bh4h\b|\bhead[ -]for[ -]head\b/i, "propose_head_for_head"],
  [/\bflexi\b/i, "propose_flexi_day"],
  [/\b(annual|special|parental|maternity|paternity|compassionate|unpaid|sick|carer'?s) leave\b|\bon leave\b|\boff sick\b|\b(day|night|shift) off\b/i, null],
];
/** A payback is an extra shift, and a request that's been turned down or is still waiting takes no one off. */
const NOT_OFF = /\bpay ?back\b|\bdeclined\b|\brefused\b|\brejected\b|\bcancell?ed\b|\bwithdrawn\b|\bnot approved\b|\bpending\b|\bawaiting\b|\brequest(ed)?\b/i;

/**
 * Whether a calendar title says someone at the station is off, who, and the
 * tool that books it (null: the hub has none, for leave and sickness).
 */
export function timeOffIn(title: string, names: string[]): { who: string; tool: string | null } | null {
  if (NOT_OFF.test(title)) return null;
  const hit = TIME_OFF.find(([re]) => re.test(title));
  if (!hit) return null;
  const plain = (t: string) => t.toLowerCase().replace(/’/g, "'").trim();
  const words = plain(title).replace(/'s?(?!\p{L})/gu, "").split(/[^\p{L}'-]+/u);
  const colours = WATCH_NAMES.map((w) => w.toLowerCase());
  const named = names
    .map((name) => {
      const parts = plain(name).split(/\s+/);
      const last = parts[parts.length - 1];
      return { name, first: parts[0], last, at: words.indexOf(last) };
    })
    // A surname that's also a watch's name needs the first name with it.
    .filter((n) => n.at >= 0 && (!colours.includes(n.last) || words.includes(n.first)));
  if (!named.length) return null;
  // The first person mentioned; the other is usually the cover.
  const at = Math.min(...named.map((n) => n.at));
  const those = named.filter((n) => n.at === at);
  const one = those.find((n) => words[at - 1] === n.first) ?? (those.length === 1 ? those[0] : null);
  return { who: one?.name ?? those[0].name.trim().split(/\s+/).pop()!, tool: hit[1] };
}

/** Kinds of training, worded as on the Training page (frontend/lib/trainingTypes.ts). */
export const TRAINING_TYPES: Record<string, string> = {
  ba_drill: "BA drill",
  rtc: "RTC and extrication",
  ladder: "Ladder drill",
  water: "Water rescue",
  hazmat: "HAZMAT",
  first_aid: "First aid",
  driver: "Driver training",
  debrief: "Debrief",
  physical: "Physical training",
  station_drill: "Station drill",
  lecture: "Lecture or theory",
  assessment: "Assessment",
  other: "Other",
};
/** What a session is called on the calendar and on Home: "Ladder drill: pitching the 135". */
export const trainingTitle = (type: string, topic: string) =>
  type !== "other" && TRAINING_TYPES[type] ? `${TRAINING_TYPES[type]}: ${topic}` : topic;
export const SHIFTS = ["1st Day", "2nd Day", "1st Night", "2nd Night"] as const;
export const WATCH_NAMES = ["Red", "White", "Blue", "Amber", "Green"] as const;

export function checkTrainingProposal(input: Record<string, unknown>, ctx: { watch?: string | null; now?: Date }): CheckedProposal {
  const now = ctx.now ?? new Date();
  const date = str(input.date, 10);
  within(date, now, 1);
  const watchIn = str(input.watch, 20);
  const watch = WATCH_NAMES.find((w) => w.toLowerCase() === watchIn.toLowerCase()) ?? (watchIn ? null : ctx.watch ?? null);
  if (!watch) throw new Error(`Say which watch: ${WATCH_NAMES.join(", ")}.`);
  const type = str(input.training_type, 30);
  if (!TRAINING_TYPES[type]) throw new Error(`training_type must be one of: ${Object.keys(TRAINING_TYPES).join(", ")}.`);
  const topic = str(input.topic, 200);
  if (!topic) throw new Error("Give the training a topic, e.g. \"Pump to open water\".");
  const shiftIn = str(input.shift, 12);
  const shift = SHIFTS.find((s) => s.toLowerCase() === shiftIn.toLowerCase());
  if (shiftIn && !shift) throw new Error(`shift must be one of: ${SHIFTS.join(", ")}.`);
  return {
    kind: "training",
    summary: `${TRAINING_TYPES[type]}: ${topic} — ${watch} Watch, ${ukDayLabel(ukLocal(date, "12:00"))}${shift ? ` (${shift})` : ""}`,
    payload: { watch, training_date: date, shift_type: shift, training_type: type, topic },
  };
}

export function checkNoteProposal(input: Record<string, unknown>): CheckedProposal {
  const title = str(input.title, 160);
  if (!title) throw new Error("Give the note a title.");
  const body = longText(input.summary, 8000);
  if (body.length < 10) throw new Error("The note needs its summary.");
  const source = str(input.source, 200);
  const tags = Array.isArray(input.tags) ? [...new Set(input.tags.map((t) => str(t, 40).toLowerCase()).filter(Boolean))].slice(0, 8) : [];
  return {
    kind: "note",
    summary: `Save the note "${title}" in Documents`,
    payload: { title, body, source: source || undefined, tags },
  };
}

/** What happened to earlier suggestions, told to the assistant with the next message. */
export function outcomeNote(rows: { id: number; summary: string; status: string; result?: string | null }[]): string | null {
  const done = rows.filter((r) => r.status !== "pending");
  if (!done.length) return null;
  const word: Record<string, string> = { done: "Confirmed and done", skipped: "Skipped by the user", failed: "Confirmed but it failed" };
  return "[What happened to your earlier suggestions]\n" + done
    .map((r) => `- #${r.id} ${r.summary}: ${word[r.status] ?? r.status}${r.result ? ` — ${r.result}` : ""}`)
    .join("\n");
}

/** A chat's title from its first message. */
export function chatTitle(text: string, hasImages = false): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return hasImages ? "Screenshot" : "New chat";
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
}

// ─── J4 ──────────────────────────────────────────────────────────────────────

export interface CheckSighting { at: Date | string; status: "OK" | "Defective" | "Missing"; watch: string | null; by: string | null }

/**
 * When a J4 line's item went missing (or became defective), as near as the
 * checks show: the last check that found it OK before the line went up, and
 * the first check that found it wrong. `sightings` are that item's check
 * results, any order.
 */
export function missingWindow(sightings: CheckSighting[], reportedAt: Date | string): {
  last_ok: CheckSighting | null;
  first_found: CheckSighting | null;
} {
  const rep = new Date(reportedAt).getTime() + 60_000; // the check that raised it is saved a moment before
  const sorted = [...sightings].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  let lastOk: CheckSighting | null = null;
  for (const s of sorted) {
    if (new Date(s.at).getTime() > rep) break;
    if (s.status === "OK") lastOk = s;
  }
  const after = lastOk ? new Date(lastOk.at).getTime() : -Infinity;
  const firstFound = sorted.find((s) => s.status !== "OK" && new Date(s.at).getTime() > after) ?? null;
  return { last_ok: lastOk, first_found: firstFound };
}

// ─── Files attached in a chat ────────────────────────────────────────────────
// A PDF, Word or Excel file added to a message (John, Dec 2026: "I wanted to
// add a Word doc … have it store it and bring it up for people to use"). Its
// text goes in the message as citable search results, after a note saying
// what it is and whether it's now kept in Documents.

export const ATTACHED_PREFIX = "[Attached file]";
/** Most text from attached files put in one message (about 30k tokens). */
export const ATTACHED_TEXT_CHARS = 120_000;
/** Most of one page, section or sheet put in a message. */
const ATTACHED_PART_CHARS = 20_000;

/** A file name safe to keep and show: no folders, quotes or control characters, at most 120 characters. */
export function cleanFileName(name: string): string {
  const t = String(name ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[/\\]/g, "_")
    .replace(/["“”]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= 120) return t || "document";
  const ext = /\.[a-z0-9]{2,5}$/i.exec(t)?.[0] ?? "";
  return `${t.slice(0, 120 - ext.length).trimEnd()}${ext}`;
}

/** The title a file gets in Documents: its name without the extension, tidied. */
export function titleFromFileName(name: string): string {
  const t = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  return t || "Document";
}

export interface AttachedText {
  /** The file name, e.g. "Overtime claim.docx". */
  name: string;
  /** One string per page (PDF), section (Word) or sheet (Excel). */
  parts: string[];
  /** Where it's kept in Documents, if it is. */
  document: { id: number; title: string; alreadyThere: boolean } | null;
}

type Block = Record<string, any>;

const kindLabel = (name: string) => (/\.(docx|docm)$/i.test(name) ? "Word file" : /\.(xlsx|xlsm)$/i.test(name) ? "Excel file" : "PDF");

/**
 * An attached file as message blocks: the note, then each page, section or
 * sheet as a search result (citable, and linked to Documents when it's kept
 * there), using at most `budget` characters of its text.
 */
export function attachedFileBlocks(f: AttachedText, budget: number): { blocks: Block[]; used: number } {
  const part = partName(f.name);
  const doc = f.document;
  const results: Block[] = [];
  let used = 0;
  let shown = 0;
  let nonEmpty = 0;
  f.parts.forEach((raw, i) => {
    let text = cleanPageText(raw);
    if (!text) return;
    nonEmpty++;
    if (used >= budget) return;
    const keep = Math.min(text.length, ATTACHED_PART_CHARS, budget - used);
    if (keep < text.length) text = `${text.slice(0, keep)}…`;
    used += keep;
    shown++;
    results.push({
      type: "search_result",
      // Only a PDF can be opened at a page.
      source: doc ? `hub:document/${doc.id}${part === "page" ? `#page=${i + 1}` : ""}` : `chat:file/${encodeURIComponent(f.name)}`,
      title: doc ? `${doc.title} — ${part} ${i + 1} (document ${doc.id})` : `${f.name} — ${part} ${i + 1}`,
      content: [{ type: "text", text }],
      citations: { enabled: true },
    });
  });

  const plural = (n: number) => `${n} ${part}${n === 1 ? "" : "s"}`;
  let note = `${ATTACHED_PREFIX} "${f.name}"${doc ? ` (document ${doc.id})` : ""} — a ${kindLabel(f.name)}, ${plural(f.parts.length)}. `;
  if (doc && doc.alreadyThere) {
    note += `It was already in Documents as document ${doc.id} ("${doc.title}"), so it wasn't saved again; search_knowledge, read_document and read_form find it.`;
  } else if (doc) {
    note += `The person saved it to Documents as document ${doc.id} ("${doc.title}"): everyone on the hub can open it there, and search_knowledge, read_document and read_form find it.`;
  } else {
    note += "It's only in this chat (not saved to Documents), so all you have is its text below; read_document and read_form can't open it.";
  }
  if (shown < nonEmpty) {
    note += ` It's long: only the first ${plural(shown)} with text are below${doc ? " — read_document has the rest" : ", so say what you couldn't see"}.`;
  }
  if (!results.length) note += " No text could be read from it.";
  note += " Its text follows as search results; cite them.";
  return { blocks: [{ type: "text", text: note }, ...results], used };
}

/** The file named in an attached-file note, and its Documents id if it's kept there. */
export function parseAttachedNote(text: string): { name: string; document: number | null } | null {
  const m = /^\[Attached file\] "([^"]+)"(?: \(document (\d+)\))?/.exec(text ?? "");
  return m ? { name: m[1], document: m[2] ? Number(m[2]) : null } : null;
}
