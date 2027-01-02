/**
 * Putting someone's TOIL record right from the Station Assistant (John, 1 Jan
 * 2027: he showed it the paper TOIL sheet, and it could say what was different
 * on the hub but not change it).
 *
 * It makes one card for one person with every change on it: lines to add, to
 * put right, to approve and to delete, and the hours of a TOIL shift that's
 * booked. The card says what they have to take before and after, and anything
 * that looks odd. Nothing changes until a WC or CC confirms it, and then all of
 * it does or none of it (assistant/toilRecord.ts).
 *
 * The sums are for the record as it was when the card was made. If anything on
 * it has changed by the time it's confirmed, the card is refused.
 *
 * Hours are counted here in whole minutes. No database, so it can be tested.
 */
import { createHash } from "node:crypto";
import { ukDayLabel, ukLocal, ukToday, type CheckedProposal, type PersonRef } from "./assistantRules";
import { sameWatch, shiftsDue, type DayNight, type ShiftBooking } from "./extraShifts";
import { hoursWords, toMinutes } from "./hoursMinutes";
import { addDaysIso, shiftLength } from "./shiftHours";
import { rotaFor } from "./shiftRequests";
import { TOIL_ENTRY, TOIL_MIN_HOURS, counts, toilStatement } from "./toil";

type Input = Record<string, unknown>;

/** The booked TOIL shift a line is for. */
export interface ToilShift {
  id: number;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  day_night: DayNight | null;
  /** The watch whose shift it's off. */
  watch: string;
  cover: string | null;
  /** The booking's own hours, which its line repeats. */
  hours: number | string | null;
}

/** A line of someone's TOIL record. */
export interface ToilLine {
  id: number;
  type: "earned" | "spent";
  status: "pending" | "approved" | "rejected";
  /** As it's kept: "7.50". */
  hours: number | string;
  /** The day the hours are for (YYYY-MM-DD). Some older lines have none. */
  incident_date: string | null;
  created_at: string | Date;
  /** The day it goes by: that one, or the day it was logged. */
  day: string;
  reason: string | null;
  job_number: string | null;
  /** The watch it was logged under. */
  watch_unit: string;
  created_by: string;
  approved_by: string | null;
  booking: ToilShift | null;
}

/** A line as the card shows it. */
export interface CardLine {
  type: "earned" | "spent";
  date: string;
  minutes: number;
  reason: string;
  job_number: string | null;
  /** Only when it doesn't count: still waiting for approval, or rejected. */
  status?: "pending" | "rejected";
}

/** What a "toil_record" card holds. The page draws it and the server carries it out. */
export interface ToilRecordCard {
  user_id: string;
  name: string;
  /** Minutes they have to take: as the record is, and once this is confirmed. */
  before: number;
  after: number;
  /** What the paper sheet says they should have, when there was one. */
  sheet: number | null;
  add: CardLine[];
  /** `booking` when it's a booked TOIL shift, whose calendar entries follow its hours. */
  change: { id: number; booking: number | null; was: CardLine; now: CardLine }[];
  approve: (CardLine & { id: number })[];
  remove: (CardLine & { id: number })[];
  warnings: string[];
  /** The record as it was, to tell if it's changed since (recordMark). */
  mark: string;
}

/** Whoever's putting it right. */
export interface Commander { id: string; role: string; watch: string | null }

/** The most changes on one card. */
const MOST = 40;
/** What the line is for when they go by the sheet's balance although the lines don't come to it. */
const ADJUSTMENT = "Adjustment to match the paper sheet";
/** A date further back than this is a slip of the year. */
const YEARS_BACK = 5;

const words = (minutes: number) => hoursWords(minutes / 60);
const label = ukDayLabel;
const said = (type: CardLine["type"]) => (type === "earned" ? "earned" : "taken");
const sum = (lines: readonly { type: string; status: string; minutes: number }[]) =>
  lines.reduce((n, l) => (counts(l) ? n + (l.type === "spent" ? -l.minutes : l.minutes) : n), 0);

const text = (v: unknown, max: number) =>
  Array.from(String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim()).slice(0, max).join("").trim();

/** What a line was for, in the record's own words when it has none. */
const whatFor = (l: Pick<ToilLine, "reason" | "type">) => l.reason || (l.type === "earned" ? "Hours earned" : "Shift off");

const asCard = (l: ToilLine): CardLine => ({
  type: l.type, date: l.day, minutes: toMinutes(l.hours), reason: whatFor(l), job_number: l.job_number,
  ...(!counts(l) && l.status !== "approved" && { status: l.status }),
});

/** As it will be once it's approved. */
const approved = ({ status: _, ...l }: CardLine): CardLine => l;

/** What someone has to take, in minutes. */
export const toTake = (lines: readonly ToilLine[]): number => sum(lines.map((l) => ({ ...l, minutes: toMinutes(l.hours) })));

/** A short mark of everything on a record. The same mark: nothing's been added, changed or deleted. */
export function recordMark(lines: readonly ToilLine[]): string {
  const all = [...lines].sort((a, b) => a.id - b.id).map((l) => [
    l.id, l.type, toMinutes(l.hours), l.status, l.day, l.reason, l.job_number,
    l.booking && [
      l.booking.id, l.booking.start, l.booking.end, l.booking.day_night, l.booking.watch, l.booking.cover,
      l.booking.hours === null ? null : toMinutes(l.booking.hours),
    ],
  ]);
  return createHash("sha256").update(JSON.stringify(all)).digest("hex");
}

/**
 * Why somebody can't put this record right, or null when they can: a WC
 * anyone's, a CC the people on their own watch. `lines` are the ones it would
 * change or delete, and a CC can't do that by hand to one logged under
 * another watch either (toil/update.ts), unless it's for a booked shift.
 */
export function whyNotTheirs(by: Commander, person: { name: string; watch: string | null }, lines: readonly Pick<ToilLine, "watch_unit" | "created_by" | "booking">[] = []): string | null {
  if (by.role === "WC") return null;
  if (by.role !== "CC") return "Only a Watch or Crew Commander can change a TOIL record.";
  if (!sameWatch(by.watch, person.watch)) return `${person.name} isn't on your watch, so a Watch Commander or one of their own Crew Commanders has to do this.`;
  const other = lines.find((l) => !l.booking && l.created_by !== by.id && !sameWatch(l.watch_unit, by.watch));
  return other ? `Some of those hours were logged under ${other.watch_unit} Watch, so a Watch Commander has to change them.` : null;
}

/** The hours in the whole of a booked shift. An older booking that doesn't say Day or Night goes by the rota. */
function wholeShift(b: ToilShift): { hours: number; shift: string } {
  const dayNight = b.day_night ?? rotaFor(b.watch, b.start).dayNight;
  return dayNight ? { hours: shiftLength(b.start, dayNight), shift: `${dayNight.toLowerCase()} shift` } : { hours: 16, shift: "shift" };
}

/** Someone's record for the assistant to read, oldest line first. */
export function describeToilRecord(person: { name: string; watch: string | null }, lines: readonly ToilLine[]) {
  const waiting = lines.filter((l) => l.type === "earned" && l.status === "pending").reduce((n, l) => n + toMinutes(l.hours), 0);
  return {
    person: person.name,
    watch: person.watch ?? undefined,
    to_take: words(toTake(lines)),
    waiting_for_approval: waiting ? words(waiting) : undefined,
    lines: toilStatement(lines).reverse().map(({ entry: l, after }) => ({
      line: l.id,
      date: label(l.day),
      [said(l.type)]: hoursWords(l.hours),
      for: whatFor(l),
      job_number: l.job_number ?? undefined,
      status: l.status === "pending" ? "waiting for approval" : l.status === "rejected" ? "rejected, so it doesn't count" : undefined,
      approved_by: (l.status === "approved" && l.approved_by) || undefined,
      booked_shift: l.booking
        ? { shift: wholeShift(l.booking).shift, whole_shift: hoursWords(wholeShift(l.booking).hours), covered_by: l.booking.cover ?? "nobody" }
        : undefined,
      left_after: counts(l) ? hoursWords(after) : undefined,
    })),
  };
}

// ─── What was asked for ──────────────────────────────────────────────────────

function rows(input: Input, key: string): Input[] {
  const v = input[key] ?? [];
  if (!Array.isArray(v) || v.some((x) => !x || typeof x !== "object" || Array.isArray(x))) throw new Error(`${key} has to be a list of lines.`);
  return v as Input[];
}

function numbers(input: Input, key: string): unknown[] {
  const v = input[key] ?? [];
  if (!Array.isArray(v)) throw new Error(`${key} has to be a list of line numbers.`);
  return v;
}

const WHOLE = "Give hours and minutes as whole numbers: 13.30 on a sheet is hours 13, minutes 30.";

/** Hours and minutes as they're counted, never a decimal: 13.30 on a sheet is 13 hours 30 minutes, and 13.3 hours is 13 hours 18. */
function minutesIn(v: Input, which: string): number {
  const h = Number(v.hours ?? NaN), m = Number(v.minutes ?? 0);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) throw new Error(`${WHOLE} (${which})`);
  const all = h * 60 + m;
  if (all < toMinutes(TOIL_ENTRY.min) || all > toMinutes(TOIL_ENTRY.max)) {
    throw new Error(`${which}: a line can be from ${hoursWords(TOIL_ENTRY.min)} to ${hoursWords(TOIL_ENTRY.max)}.`);
  }
  return all;
}

/** What the sheet says is left. It can be below zero: −4 hours 30. */
function sheetBalance(v: unknown): number | null {
  if (v === undefined || v === null) return null;
  const { hours, minutes } = v as Input;
  const h = Number(hours ?? NaN), m = Number(minutes ?? 0);
  if (!Number.isInteger(h) || !Number.isInteger(m) || Math.abs(m) > 59) throw new Error(`${WHOLE} (the sheet's balance)`);
  const all = Math.abs(h) * 60 + Math.abs(m);
  return all && (h < 0 || m < 0) ? -all : all;
}

/**
 * They've said the sheet's balance is the right one although the lines don't
 * come to it (John, 2 Jan 2027: one shift was on the paper twice, and he goes
 * by the sheet). One more line for the difference, called what it is. It isn't
 * a shift off, so nothing about the day it's put on matters.
 */
function adjustment(sheet: number | null, comesTo: number, today: string): CardLine | null {
  if (sheet === null) throw new Error("Give sheet_balance as well: it's the balance to go by.");
  const minutes = Math.abs(sheet - comesTo);
  if (!minutes) return null;
  if (minutes < toMinutes(TOIL_ENTRY.min) || minutes > toMinutes(TOIL_ENTRY.max)) {
    throw new Error(`The lines come to ${words(comesTo)} and the sheet says ${words(sheet)}. That's ${words(minutes)} apart, and one line can be from ${hoursWords(TOIL_ENTRY.min)} to ${hoursWords(TOIL_ENTRY.max)}. Check the figures with them.`);
  }
  return { type: sheet > comesTo ? "earned" : "spent", date: today, minutes, reason: ADJUSTMENT, job_number: null };
}

// ─── What looks odd ──────────────────────────────────────────────────────────

/** A line that stands for everything before it: "Carried over", "Balance b/f". */
const CARRIED = /\b(carr(y|ied)|brought)\s+(over|forward|from)\b|\b[bc]\/f\b|\bopening balance\b/i;

const OFF_AS: Record<string, string> = { flexi: "a flexi day", h4h: "a Head for Head", toil: "TOIL" };

function oddThings(i: {
  person: { id: string; name: string; watch: string | null };
  /** The lines that stay on the record, as they will be. */
  kept: readonly (Omit<CardLine, "status"> & { status: ToilLine["status"] })[];
  add: readonly CardLine[];
  /** Dates of time off that's being added, or moved to another day. */
  taken: readonly string[];
  bookings: readonly ShiftBooking[];
  after: number;
}): string[] {
  const { person, kept, add, bookings } = i;
  const odd: string[] = [];

  for (const date of new Set(i.taken)) {
    const due = shiftsDue({ userId: person.id, watch: person.watch, date, bookings });
    if (!due.length && person.watch) {
      odd.push(`The hub has no shift for ${person.name} on ${label(date)} (${person.watch} Watch on ${rotaFor(person.watch, date).leave ? "annual leave" : "a rest day"}). Check the date, and that it isn't time off already on the record under another one.`);
    } else if (due.length && due.every((s) => s.off)) {
      odd.push(`${person.name} is booked off on ${label(date)} already, for ${OFF_AS[due[0].off!.type] ?? "something else"}.`);
    }
  }

  add.forEach((a, n) => {
    const like = kept.find((l) => l.type === a.type && l.date === a.date && (a.type === "spent" || l.minutes === a.minutes));
    if (like) {
      const how = like.status === "pending" ? ", waiting for approval" : like.status === "rejected" ? ", rejected" : "";
      odd.push(`${words(like.minutes)} ${said(a.type)} on ${label(a.date)} ${like.minutes === 60 ? "is" : "are"} on the record already (${like.reason}${how}).`);
    }
    if (add.findIndex((b) => b.type === a.type && b.date === a.date && b.minutes === a.minutes) < n) {
      odd.push(`${words(a.minutes)} ${said(a.type)} on ${label(a.date)} ${a.minutes === 60 ? "is" : "are"} on this card twice.`);
    }
  });

  const carried = kept.filter((l) => l.type === "earned" && l.status === "approved" && CARRIED.test(l.reason)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const before = carried ? add.filter((a) => a.date < carried.date).length : 0;
  if (carried && before) {
    odd.push(`${before === 1 ? "One of the lines to add is" : `${before} of the lines to add are`} from before ${label(carried.date)}, when “${carried.reason}” went on. Check that line doesn't already count ${before === 1 ? "it" : "them"}.`);
  }

  if (i.after < 0) odd.push(`This leaves ${person.name} below zero, with more taken than earned.`);
  return odd;
}

// ─── The card ────────────────────────────────────────────────────────────────

/** "add 4 lines, change 1, delete 2": reads the same before it's confirmed and after. */
function inShort(parts: [string, number][]): string {
  return parts.filter(([, n]) => n).map(([what, n], i) => `${what} ${n}${i ? "" : n === 1 ? " line" : " lines"}`).join(", ");
}

/**
 * Checks what the assistant asked for and makes the card, with what else to
 * tell it. Throws in words it can act on when something doesn't add up.
 */
export function checkToilRecord(input: Input, ctx: {
  person: PersonRef & { watch: string | null };
  by: Commander;
  lines: readonly ToilLine[];
  /** Theirs and the ones they're covering, up to today (lib/extraShiftsData). */
  bookings: readonly ShiftBooking[];
  today?: string;
}): CheckedProposal & { notes: string[] } {
  const { person, by, lines, bookings } = ctx;
  const today = ctx.today ?? ukToday();
  // Before anything else, because what else it says tells them what's on the record.
  const notTheirs = whyNotTheirs(by, person);
  if (notTheirs) throw new Error(notTheirs);

  const used = new Map<number, "change" | "approve" | "remove">();
  const line = (n: unknown, to: "change" | "approve" | "remove"): ToilLine => {
    const l = lines.find((x) => x.id === Number(n));
    if (!l) throw new Error(`There's no line ${n} on ${person.name}'s TOIL record. Take the line numbers from toil_record.`);
    // One that's waiting can be put right and approved together.
    if (used.has(l.id) && !(to === "approve" && used.get(l.id) === "change")) throw new Error(`Line ${l.id} is in there twice.`);
    used.set(l.id, to);
    return l;
  };

  const dateOf = (v: unknown, type: CardLine["type"]): string => {
    const date = text(v, 20);
    ukLocal(date); // says so when it isn't a real one, such as the 31st of November
    const day = label(date);
    if (date < `${Number(today.slice(0, 4)) - YEARS_BACK}${today.slice(4)}`) throw new Error(`${day} is more than ${YEARS_BACK} years ago. Check the year.`);
    if (type === "earned") {
      if (date > today) throw new Error(`${day} hasn't come yet, so hours can't have been earned on it. Check the date.`);
      return date;
    }
    if (date >= today) throw new Error(`Time off from today on has to be booked, so they come off the crewing board: use propose_toil for ${day}, not this.`);
    const booked = bookings.find((b) => b.type === "toil" && b.user_id === person.id && b.start <= date && b.end >= date);
    if (booked) {
      const on = lines.find((l) => l.booking?.id === booked.id);
      throw new Error(`${person.name} already has TOIL booked for ${day}${on ? ` (line ${on.id}, ${hoursWords(on.hours)})` : ""}. If its hours are wrong, change that line; don't add it again.`);
    }
    return date;
  };

  const asked = rows(input, "add").map((v): CardLine => {
    const type = v.kind === "earned" ? "earned" : v.kind === "taken" ? "spent" : null;
    if (!type) throw new Error(`kind has to be "earned" or "taken" for every line to add.`);
    const date = dateOf(v.date, type);
    const reason = text(v.reason, 200);
    if (!reason) throw new Error(`Say what the hours on ${label(date)} were for, e.g. "Public holiday" or "Held on at an incident".`);
    return { type, date, minutes: minutesIn(v, label(date)), reason, job_number: text(v.job_number, 60) || null };
  }).sort((a, b) => a.date.localeCompare(b.date));

  const change = rows(input, "change").map((v) => {
    const l = line(v.line, "change");
    const was = asCard(l);
    const which = `line ${l.id}, ${label(l.day)}`;
    const minutes = v.hours == null && v.minutes == null ? was.minutes : minutesIn(v, which);
    if (l.status === "rejected") throw new Error(`Line ${l.id} was rejected, so it doesn't count. If it should, add it as a new line.`);
    let now: CardLine;
    if (l.booking) {
      const { hours, shift } = wholeShift(l.booking);
      if (v.date != null || v.reason != null || v.job_number != null) throw new Error(`Line ${l.id} is a booked TOIL shift, so only its hours can be changed here. For its date, shift or cover they open the booking on the calendar.`);
      if (l.booking.start !== l.booking.end) throw new Error(`Line ${l.id} is TOIL booked over more than one day, so its hours are changed on the booking: they open it on the calendar.`);
      if (minutes < TOIL_MIN_HOURS * 60) throw new Error(`TOIL off a shift has to be ${TOIL_MIN_HOURS} hours or more (${which}).`);
      if (minutes > hours * 60) throw new Error(`The ${shift} on ${label(l.booking.start)} is ${hours} hours, so TOIL for it can't be ${words(minutes)}.`);
      now = { ...was, minutes };
    } else {
      now = {
        ...was, minutes,
        ...(v.date != null && { date: dateOf(v.date, l.type) }),
        ...(text(v.reason, 200) && { reason: text(v.reason, 200) }),
        ...(v.job_number != null && { job_number: text(v.job_number, 60) || null }),
      };
    }
    if (JSON.stringify(now) === JSON.stringify(was)) throw new Error(`Line ${l.id} says that already, so leave it out.`);
    return { id: l.id, booking: l.booking?.id ?? null, was, now };
  });

  const approve = numbers(input, "approve").map((n) => {
    const l = line(n, "approve");
    if (l.type !== "earned" || l.status !== "pending") throw new Error(`Line ${l.id} isn't waiting for approval.`);
    const changed = change.find((c) => c.id === l.id);
    const now = approved(changed?.now ?? asCard(l));
    if (changed) changed.now = now;
    return { id: l.id, ...now };
  });
  const remove = numbers(input, "remove").map((n) => {
    const l = line(n, "remove");
    if (l.booking) throw new Error(`Line ${l.id} is a booked TOIL shift. To take it off, they open the booking on the calendar and delete it, which gives the hours back.`);
    return { id: l.id, ...asCard(l) };
  });

  const gone = new Set(remove.map((l) => l.id));
  const ok = new Set(approve.map((l) => l.id));
  const kept = lines.filter((l) => !gone.has(l.id)).map((l) => ({
    ...(change.find((c) => c.id === l.id)?.now ?? asCard(l)),
    status: ok.has(l.id) ? "approved" : l.status,
  }));
  const comesTo = (more: readonly CardLine[]) => sum([...kept, ...more.map((a) => ({ ...a, status: "approved" }))]);
  const sheet = sheetBalance(input.sheet_balance);
  const adjust = input.go_by_sheet === true ? adjustment(sheet, comesTo(asked), today) : null;
  const add = adjust ? [...asked, adjust] : asked;

  const all = add.length + change.length + approve.length + remove.length;
  if (!all) throw new Error(`There's nothing on this to change. If ${person.name}'s record already matches, say so and don't make a card.`);
  if (all > MOST) throw new Error(`That's ${all} changes and a card holds ${MOST}. Do the oldest first, and the rest once they've confirmed it.`);
  const no = whyNotTheirs(by, person, lines.filter((l) => [...change, ...remove].some((x) => x.id === l.id)));
  if (no) throw new Error(no);
  if (add.length && !person.watch) throw new Error(`${person.name} isn't on a watch in the hub, so hours can't be added for them yet.`);

  const before = toTake(lines);
  const after = comesTo(add);

  const moved = change.filter((c) => c.now.type === "spent" && c.now.date !== c.was.date).map((c) => c.now.date);
  const taken = [...asked.filter((a) => a.type === "spent").map((a) => a.date), ...moved];
  const warnings = oddThings({ person, kept, add: asked, taken, bookings, after });
  if (adjust) warnings.unshift(`The lines come to ${words(comesTo(asked))}. The adjustment ${adjust.type === "spent" ? `takes ${words(adjust.minutes)} off` : `adds ${words(adjust.minutes)}`} to match the sheet.`);

  // Fine if they were called in or sent on a course, so it's for the assistant to weigh up and not on the card.
  const due = (date: string) => shiftsDue({ userId: person.id, watch: person.watch, date, bookings });
  const atWork = (date: string) => due(date).length > 0 || due(addDaysIso(date, -1)).some((s) => s.dayNight === "Night");
  const waiting = change.filter((c) => c.now.status === "pending").map((c) => `${label(c.now.date)} (${words(c.now.minutes)})`);
  const notIn = person.watch ? [...new Set(asked.filter((a) => a.type === "earned" && !atWork(a.date)).map((a) => label(a.date)))] : [];

  const card: ToilRecordCard = {
    user_id: person.id, name: person.name, before, after, sheet, add, change, approve, remove, warnings, mark: recordMark(lines),
  };
  const notes = [
    `${person.name} has ${words(before)} to take now, and ${words(after)} once it's confirmed.`,
    ...(sheet === null ? [] : sheet === after
      ? ["That's what the sheet says too."]
      : [`The sheet says ${words(sheet)}, which is ${words(Math.abs(sheet - after))} ${sheet > after ? "more" : "less"}. The card shows that: say so, and which lines make the difference.`]),
    ...warnings.map((w) => `The card warns: ${w}`),
    ...(waiting.length ? [`Still waiting for approval after this, so not counted: ${waiting.join(", ")}. If they should count, make the card again with those lines under approve as well.`] : []),
    ...(notIn.length ? [`By the rota they weren't at work on ${notIn.join(", ")}, where hours are being added as earned. That can be right (called in, on a course, a public holiday), so only ask if nothing says why.`] : []),
  ];
  return {
    kind: "toil_record",
    summary: `${person.name}'s TOIL record: ${inShort([["add", add.length], ["change", change.length], ["approve", approve.length], ["delete", remove.length]])}`,
    payload: card as unknown as Record<string, unknown>,
    notes,
  };
}
