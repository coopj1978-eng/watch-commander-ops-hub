// What goes where when a shift is opened in full (John, Dec 2026: "click on the
// tomorrow button or next shift and it should bring everything up in full,
// tick box, calendar entries, training etc."). The server says which cards the
// shift has (backend/task/shift.ts shiftPlan); these sort them, add the
// calendar's entries and say when each one is.

import type { calendar, task } from "~backend/client";
import { addDaysIso, eventOnShift, isWholeDay, ukInstant, ukParts, type StripShift } from "./shiftStrip";

type PlanItem = task.PlanItem;
type ShiftTask = task.ShiftTask;

/**
 * Whether a due date is over by a moment. A date picked without a time is kept
 * as midnight at its start (UK, or UTC from a date box) and lasts all day.
 */
function overBy(due: string | Date, at: number): boolean {
  const d = new Date(due);
  return isWholeDay(d) ? ukInstant(addDaysIso(ukParts(d).date, 1), 0).getTime() <= at : d.getTime() < at;
}

/**
 * Left over from an earlier shift: its due date was over before this one
 * started, and is over now. Looking ahead, a job due between now and that
 * shift isn't left over yet, so its card says when it's due instead.
 */
export function carriedOver(due: string | Date | null | undefined, shiftStart: string | Date | null | undefined, now = new Date()): boolean {
  return !!due && !!shiftStart && overBy(due, Math.min(new Date(shiftStart).getTime(), now.getTime()));
}

/** Where one of the watch's jobs goes on a shift: due on it, due before it, or with no date. */
export function jobPlace(due: string | Date | null | undefined, shift: Pick<StripShift, "start">): "on" | "before" | "undated" {
  if (!due) return "undated";
  return overBy(due, shift.start.getTime()) ? "before" : "on";
}

export interface PlanParts {
  /** The watch's jobs due on the shift. */
  jobs: PlanItem[];
  /** Jobs with no due date: on every shift's board until they're done. */
  undated: PlanItem[];
  /** The shift's own station checks, routine and reference cards. */
  checks: PlanItem[];
  /** Still to do from before it: jobs, checks and handover lines that carry on if they aren't done first. */
  before: PlanItem[];
}

const dueAt = (i: PlanItem) => (i.due_at ? new Date(i.due_at).getTime() : Infinity);
const RANK: Record<string, number> = { routine: 0, reference: 1, check: 2 };

/**
 * A shift's cards in the order the page shows them. `onEvents` are the tasks
 * shown with their calendar entry, so they aren't listed twice.
 */
export function planParts(items: PlanItem[], shift: Pick<StripShift, "start">, onEvents: ReadonlySet<number> = new Set()): PlanParts {
  const parts: PlanParts = { jobs: [], undated: [], checks: [], before: [] };
  for (const i of items) {
    if (i.task && onEvents.has(Number(i.task.id))) continue;
    if (i.kind === "watch") {
      const place = jobPlace(i.due_at, shift);
      parts[place === "on" ? "jobs" : place].push(i);
    } else if (i.carried || i.kind === "handover") {
      parts.before.push(i);
    } else {
      parts.checks.push(i);
    }
  }
  parts.jobs.sort((a, b) => dueAt(a) - dueAt(b));
  parts.before.sort((a, b) => dueAt(a) - dueAt(b));
  // The day's own card first, then the ones every shift has.
  parts.checks.sort((a, b) => (RANK[a.kind] ?? 3) - (RANK[b.kind] ?? 3));
  return parts;
}

/**
 * A card ticked off while a shift is open stays on it, shown as done. The
 * server drops one that's done and wasn't due that day (something left from
 * last week, say), and a card that vanishes when it's ticked can't be unticked.
 */
export function keepFinished(before: PlanItem[] | undefined, fresh: PlanItem[]): PlanItem[] {
  const still = new Set(fresh.flatMap((i) => (i.task ? [Number(i.task.id)] : [])));
  const gone = (before ?? []).filter((i) => i.status === "Done" && i.task && !still.has(Number(i.task.id)));
  return gone.length > 0 ? [...fresh, ...gone] : fresh;
}

/** A change to one card, made to the list as it's shown while it's being saved. */
export function patchPlanItems(items: PlanItem[], id: number, patch: Partial<ShiftTask>): PlanItem[] {
  return items.map((i) =>
    i.task && Number(i.task.id) === Number(id)
      ? { ...i, title: patch.title ?? i.title, status: patch.status ?? i.status, task: { ...i.task, ...patch } }
      : i);
}

/**
 * A card still to come, as the task it will be: the page draws it with the
 * same card as one that's up. It has no id, so nothing can be saved to it.
 */
export function comingCard(item: PlanItem): ShiftTask {
  const p = item.preview!;
  return {
    id: 0, title: item.title, description: p.description ?? undefined, category: "Other",
    status: "NotStarted", priority: (p.priority as task.TaskPriority | undefined) ?? "Med",
    due_at: item.due_at ?? undefined, watch_unit: item.watch ?? undefined,
    checklist: p.checklist.map((l) => ({ ...l, done: false })),
    attachments: p.links, cover_colour: p.cover ?? undefined, source_type: "template",
    kind: "check", check_freq: item.check_freq,
    routine_slot: p.routine_slot ?? undefined,
    routine_rule: p.routine_slot ? p.routine_rule ?? "weekly" : undefined,
    reference_no: p.reference_no ?? undefined,
    reference_cadence: p.reference_cadence ?? undefined,
    reference_period: p.reference_period ?? undefined,
    link_url: p.link_url ?? undefined,
    available_at: p.comes_up_at, created_at: p.comes_up_at, updated_at: p.comes_up_at,
  };
}

// ── The calendar's side ─────────────────────────────────────────────────────

type CalendarEvent = calendar.CalendarEvent;

/**
 * The calendar entries to show on a shift: the station's, its watch's (your
 * own, or any for a WC/CC), and on your own watch's shifts your personal ones.
 * An entry you made on somebody else's calendar — their half of a head for
 * head, say — isn't yours. A booking of your own is on your calendar and the
 * watch's: it shows once, as yours. Cancelled ones are left out.
 */
export function shiftEvents(
  events: CalendarEvent[],
  shift: Pick<StripShift, "date" | "start" | "end">,
  who: { me?: string; ownWatch: boolean; watchCalendar: boolean },
): CalendarEvent[] {
  const seen = new Set<number>();
  const list = events
    .filter((e) => {
      if (e.cancelled_at || seen.has(e.id) || !eventOnShift(e, shift)) return false;
      const visible =
        e.calendar_visibility === "station" ? true
        : e.calendar_visibility === "watch" ? who.watchCalendar
        : who.ownWatch && !!who.me && (e.user_id ? e.user_id === who.me : e.created_by === who.me);
      if (visible) seen.add(e.id);
      return visible;
    });
  const mine = new Set(list.filter((e) => e.calendar_visibility === "personal" && e.shift_adjustment_id).map((e) => e.shift_adjustment_id));
  return list
    .filter((e) => !(e.calendar_visibility === "watch" && e.shift_adjustment_id && mine.has(e.shift_adjustment_id)))
    .sort((a, b) => Number(!a.all_day) - Number(!b.all_day) || a.start_time.localeCompare(b.start_time) || a.id - b.id);
}

const UK = "Europe/London";
const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: UK });
const day = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: UK });

/**
 * When an entry is, seen from its shift: "10:30–12:00", "All day", with the
 * day only when it isn't the one the shift starts on.
 */
export function entryWhen(e: { start_time: string; end_time: string; all_day?: boolean | null }, shift: Pick<StripShift, "date">): string {
  const s = new Date(e.start_time);
  const end = new Date(e.end_time);
  if (e.all_day) {
    const last = new Date(Math.max(s.getTime(), end.getTime() - 1));
    return ukParts(s).date === ukParts(last).date ? "All day" : `${day(s)} – ${day(last)}`;
  }
  const from = ukParts(s).date;
  const to = ukParts(end).date;
  const times = end > s ? `${hhmm(s)}–${hhmm(end)}` : hhmm(s);
  if (from === to) return from === shift.date ? times : `${day(s)}, ${times}`;
  // Runs past midnight: a night shift's own hours need no dates.
  if (from === shift.date && to === addDaysIso(from, 1)) return times;
  return `${day(s)} ${hhmm(s)} – ${day(end)} ${hhmm(end)}`;
}

/** Whose calendar an entry is on, worded as the calendar page does. */
export function calendarName(e: Pick<CalendarEvent, "calendar_visibility" | "event_type" | "watch">, watch?: string | null): string {
  if (e.event_type === "reminder") return "Private reminder, only you see it";
  if (e.calendar_visibility === "station") return "Springburn Station, everyone";
  if (e.calendar_visibility === "watch") return `${e.watch || watch || "Your"} Watch`;
  return "Personal, only you see it";
}
