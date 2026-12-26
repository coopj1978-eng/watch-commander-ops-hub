import { createContext, useContext, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, Lock, FileText, ArrowRight, Users } from "lucide-react";
import type { CalendarEvent } from "~backend/calendar/types";
import type { Task } from "~backend/task/types";
import type { Inspection } from "~backend/inspection/types";
import type { ShiftDay } from "@/lib/shiftRota";
import { getShiftForDate } from "@/lib/shiftRota";
import { Skeleton } from "@/components/ui/skeleton";
import type { crewing } from "@/client";
import type { MyDay } from "@/lib/myShifts";
import { dayStartsAt, shiftTimesShort } from "~backend/lib/shiftHours";

// Calendar views — redesigned from the Claude Design week view (Oct 2026).
// Colours come from the .cal-ui tokens in index.css (light + dark).

export type CalendarViewType = "day" | "week" | "month" | "year" | "agenda";

/** How many days the List view shows from its start day. */
export const AGENDA_DAYS = 42;

export interface CalendarItem {
  id: number;
  title: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  type: "event" | "task" | "inspection" | "training";
  calendarType: "station" | "watch" | "personal" | "other";
  data: CalendarEvent | Task | Inspection;
}

/** Where the user clicked — the event form opens beside it on desktop. */
export interface CalendarAnchor {
  x: number;
  y: number;
}

/** A day clicked in the month or the list: what's on it, for the day card. */
export interface CalendarDayOpen {
  date: Date;
  items: CalendarItem[];
  shift?: ShiftDay;
  note?: MyDay;
  anchor?: CalendarAnchor;
}

interface CalendarWidgetProps {
  /** The events are still on their way: an empty day isn't "nothing planned" yet. */
  loading?: boolean;
  /** They didn't come: an empty day says nothing about itself. */
  failed?: boolean;
  events?: CalendarEvent[];
  tasks?: Task[];
  inspections?: Inspection[];
  shiftSchedule?: ShiftDay[];
  /** When provided, shifts are computed per-day directly from the rota engine
   *  (more robust than filtering a pre-built schedule array that can go out of
   *  sync with the displayed range). */
  userWatch?: string;
  currentDate: Date;
  onDateChange: (date: Date) => void;
  view: CalendarViewType;
  onViewChange: (view: CalendarViewType) => void;
  onSlotClick?: (date: Date, anchor?: CalendarAnchor) => void;
  /** A day clicked in the month or the list (shows the day first; without
   *  it, the click starts a new event as a time slot does). */
  onDayOpen?: (day: CalendarDayOpen) => void;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
  /** A new event being added — shown as a dashed placeholder in Day/Week. */
  pendingSlot?: Date | null;
  /** The "Calendars" menu — beside the view switch on desktop, under the month on phones. */
  filters?: React.ReactNode;
  /** The "New" menu at the end of the desktop toolbar (phones use a "+"). */
  newButton?: React.ReactNode;
  /** WC/CC: how many each shift can ride. */
  riding?: RidingInfo;
  /** Your own calendar: days your bookings take you off, or put you in (YYYY-MM-DD). */
  myDays?: Map<string, MyDay>;
  /** Clicking a "You're in / You're off" label that has a booking behind it. */
  onMyDayClick?: (note: MyDay) => void;
}

// ─── Colours ──────────────────────────────────────────────────────────────────
export type CalKey = "station" | "watch" | "personal" | "tasks" | "insp" | "training";

export function calKey(item: CalendarItem): CalKey {
  if (item.type === "task") return "tasks";
  if (item.type === "inspection") return "insp";
  if (item.type === "training") return "training";
  if (item.calendarType === "station") return "station";
  if (item.calendarType === "watch") return "watch";
  return "personal";
}
const tok = (k: string, part: "bg" | "fg" | "dot" | "shade") => `var(--cal-${k}-${part})`;

function eventData(item: CalendarItem): CalendarEvent | null {
  return item.type === "event" || item.type === "training" ? (item.data as CalendarEvent) : null;
}
/** Tasks and inspections show on the calendar but are changed elsewhere. */
const isReadOnly = (item: CalendarItem) => item.type === "task" || item.type === "inspection";
/** Private reminders from Notes (only the writer sees them). */
const isPrivate = (item: CalendarItem) => eventData(item)?.event_type === "reminder";

/** Hover text: what it is, plus why it was cancelled or moved. */
function itemTooltip(item: CalendarItem): string {
  const ev = eventData(item);
  const parts = [item.title];
  if (ev?.cancelled_at) parts.push(`Cancelled${ev.cancelled_by_name ? ` by ${ev.cancelled_by_name}` : ""}${ev.cancel_reason ? `: ${ev.cancel_reason}` : ""}`);
  if (ev?.rescheduled_from) parts.push(`Moved${ev.change_note ? `: ${ev.change_note}` : ""}`);
  if (isReadOnly(item)) parts.push("Read-only here");
  if (isPrivate(item)) parts.push("Private reminder from Notes");
  return parts.join("\n");
}

// ─── Shifts ───────────────────────────────────────────────────────────────────
type ShiftKind = "day" | "night" | "leave";

function getShiftsForDay(shiftSchedule: ShiftDay[], date: Date, userWatch?: string): ShiftDay[] {
  // With a watch, compute straight from the rota — a pre-built array can drift
  // out of the displayed range.
  if (userWatch) {
    const shift = getShiftForDate(userWatch, date);
    if (shift && shift.shiftType !== "Rest") return [shift];
    return [];
  }
  const dateStr = isoDate(date);
  return shiftSchedule.filter((s) => s.date === dateStr);
}

function shiftKind(s?: ShiftDay): ShiftKind | null {
  if (!s) return null;
  if (s.isLeave) return "leave";
  if (s.shiftType.includes("Night")) return "night";
  if (s.shiftType.includes("Day")) return "day";
  return null;
}
const shiftLabel = (s?: ShiftDay) => (!s ? "Rest" : s.isLeave ? "Leave" : s.shiftType);

function ShiftChip({ shift, onBrand }: { shift?: ShiftDay; onBrand?: boolean }) {
  const k = shiftKind(shift);
  return (
    <span
      className="whitespace-nowrap"
      style={{
        fontSize: 11,
        fontWeight: 600,
        padding: "3px 8px",
        borderRadius: 999,
        minHeight: 14,
        ...(onBrand
          ? { background: "var(--cal-on-brand-soft)", color: "var(--cal-on-brand)" }
          : k
          ? { background: tok(k, "bg"), color: tok(k, "fg") }
          : { background: "transparent", color: "var(--cal-muted)" }),
      }}
    >
      {shiftLabel(shift)}
    </span>
  );
}

// ─── Riding count (WC/CC) ─────────────────────────────────────────────────────
// How many each of the watch's shifts can ride, from sickness, leave and
// bookings (Nov 2026), so a short shift stands out weeks ahead. The colour
// also checks skills (the server's lib/ridingSeats): neutral when those
// available can fill both pumps' OIC, driver and BA seats; amber when only
// B10P1's; red when not even that.
export interface RidingInfo {
  byDate: Map<string, crewing.ShiftStrength>;
  onOpen: (shift: crewing.ShiftStrength, anchor?: CalendarAnchor) => void;
}
const RidingContext = createContext<RidingInfo | null>(null);

export type RidingLevel = "ok" | "short" | "crit";
export function ridingLevel(s: crewing.ShiftStrength): RidingLevel {
  return s.pumps >= 2 ? "ok" : s.pumps === 1 ? "short" : "crit";
}
/** "short of 1 driver to ride both pumps", or why not even B10P1 can ride. */
export function ridingShortText(s: crewing.ShiftStrength): string {
  const level = ridingLevel(s);
  if (level === "crit") return `can't ride a pump: B10P1 is short of ${s.short}`;
  if (level === "short") return `short of ${s.short} to ride both pumps`;
  return "enough to ride both pumps";
}
/** Covers who aren't in the app, whose skills the count can't see. */
export function skillsUnknownText(s: crewing.ShiftStrength): string {
  const names = s.skills_unknown ?? [];
  if (!names.length) return "";
  return `${names.join(", ")} ${names.length === 1 ? "isn't" : "aren't"} in the app, so their skills aren't counted`;
}
export function ridingSummary(s: crewing.ShiftStrength): string {
  return `${s.available} of ${s.total} available, ${ridingShortText(s)}`;
}
function ridingTooltip(s: crewing.ShiftStrength): string {
  const lines = [ridingSummary(s)];
  if (s.away.length) lines.push(`Away: ${s.away.map((a) => (a.name ? `${a.name} (${a.why})` : a.why)).join(", ")}`);
  if (s.covers.length) lines.push(`Covering: ${s.covers.map((c) => `${c.name} (${c.why})`).join(", ")}`);
  const unknown = skillsUnknownText(s);
  if (unknown) lines.push(`${unknown}.`);
  return lines.join("\n");
}

function ridingFor(ctx: RidingInfo | null, day: Date) {
  const shift = ctx?.byDate.get(isoDate(day));
  if (!ctx || !shift) return null;
  return { ctx, shift, level: ridingLevel(shift) };
}
const useRiding = (day: Date) => ridingFor(useContext(RidingContext), day);

const RIDING_STYLE: Record<RidingLevel, React.CSSProperties> = {
  ok: { background: "transparent", color: "var(--cal-ink-2)", boxShadow: "inset 0 0 0 1px var(--cal-line-2)" },
  short: { background: "var(--cal-short-bg)", color: "var(--cal-short-fg)" },
  crit: { background: "var(--cal-crit-bg)", color: "var(--cal-crit-fg)" },
};

/** "9/10" with a people icon. A button that opens the shift's card, or a plain label inside another button. */
function RidingCount({ day, onBrand, label, className = "cal-focus" }: { day: Date; onBrand?: boolean; label?: boolean; className?: string }) {
  const r = useRiding(day);
  if (!r) return null;
  const { ctx, shift, level } = r;
  const style: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 4, height: 22, padding: "0 7px", borderRadius: 999,
    fontSize: 11.5, fontWeight: 650, whiteSpace: "nowrap", border: "none", font: "inherit", lineHeight: 1,
    ...RIDING_STYLE[level],
    ...(onBrand && level === "ok" ? { background: "var(--cal-on-brand-soft)", color: "var(--cal-on-brand)", boxShadow: "none" } : {}),
  };
  const body = (
    <>
      <Users className="h-3 w-3" aria-hidden />
      <span className="cal-mono" style={{ fontSize: 11.5, fontWeight: 650 }}>{shift.available}/{shift.total}</span>
    </>
  );
  const tip = ridingTooltip(shift);
  if (label) return <span title={tip} aria-label={ridingSummary(shift)} style={style}>{body}</span>;
  return (
    <button
      type="button"
      data-event
      title={tip}
      aria-label={`Riding: ${ridingSummary(shift)}`}
      onClick={(e) => { e.stopPropagation(); ctx.onOpen(shift, anchorOf(e)); }}
      className={className}
      style={{ ...style, cursor: "pointer" }}
    >
      {body}
    </button>
  );
}

/** Words beside the count when there's room (List, phone day). */
function RidingNote({ day }: { day: Date }) {
  const r = useRiding(day);
  if (!r || r.level === "ok") return null;
  const { shift, level } = r;
  const text = ridingShortText(shift);
  return (
    <span style={{ fontSize: 12, fontWeight: 600, color: level === "crit" ? "var(--cal-danger-fg)" : "var(--cal-ink-2)" }}>
      {text[0].toUpperCase() + text.slice(1)}
    </span>
  );
}

/** A small corner mark on a short shift, for the tight grids (phone month, year). */
function ShortMark({ day }: { day: Date }) {
  const r = useRiding(day);
  if (!r || r.level === "ok") return null;
  return (
    <span
      aria-hidden
      style={{
        position: "absolute", top: 2, right: 2, width: 7, height: 7, borderRadius: "50%",
        background: r.level === "crit" ? "var(--cal-crit-bg)" : "var(--cal-short-bg)", boxShadow: "0 0 0 1.5px var(--cal-surface)",
      }}
    />
  );
}
const shortWord = (r: ReturnType<typeof ridingFor>) =>
  !r || r.level === "ok" ? "" : r.level === "crit" ? ", can't ride a pump" : ", short of crew";

// ─── Your own day (Nov 2026) ──────────────────────────────────────────────────
// The calendar is yours first (John: "the FF default calendar should be
// theirs, with the watch's next"): the watch's shift, plus what your own
// bookings make of it — off on a flexi day, in for an orange day.
const MyDaysContext = createContext<Map<string, MyDay> | null>(null);
const useMyDays = () => useContext(MyDaysContext);
/** Opens the booking behind a "You're in / You're off" label. */
const MyDayOpenContext = createContext<((note: MyDay) => void) | null>(null);

/** The shift colours an extra shift of yours takes (day/night), if known. */
const myKind = (m?: MyDay): ShiftKind | null => (m?.state !== "in" ? null : m.shift === "Night" ? "night" : m.shift === "Day" ? "day" : null);

export function myDayText(m: MyDay, day: Date): string {
  if (m.state === "off") return `You're off: ${m.label}`;
  if (m.state === "asked") return `${m.label} asked for, waiting`;
  const when = m.shift ? `, ${m.shift} ${shiftTimesShort(isoDate(day), m.shift)}` : "";
  // An orange day nobody has confirmed yet, and things to know about a shift
  // you're on anyway (a purple shift, a course).
  if (m.state === "maybe") return `${m.label}, might be called in${when}`;
  if (m.state === "note") return m.tone === "purple" ? `${m.label}, may be sent elsewhere` : m.label;
  return `You're in: ${m.label}${when}`;
}

/** A day of yours that takes its own colour over the whole box: an orange day, confirmed or not. */
const orangeTone = (m?: MyDay): "orange" | "maybe" | null => (m?.tone === "orange" || m?.tone === "maybe" ? m.tone : null);

function MyDayPill({ note, day, small }: { note?: MyDay; day: Date; small?: boolean }) {
  const open = useContext(MyDayOpenContext);
  if (!note) return null;
  const words = myDayText(note, day);
  const mine = small ? /^You're (in|off)(: .+)$/.exec(words) : null;
  const text = !mine ? words : (
    <>
      <span className="@max-[7.5rem]/day:hidden">You're {mine[1]}</span>
      <span className="hidden @max-[7.5rem]/day:inline">{mine[1] === "in" ? "In" : "Off"}</span>
      {mine[2]}
    </>
  );
  const k = myKind(note) ?? "personal";
  // A request still waiting: dashed and quiet until it's decided.
  // An orange day not confirmed yet: faint and dashed, darker once it is
  // (John, 25 Nov 2026).
  const colours: React.CSSProperties = note.state === "asked"
    ? { background: "var(--cal-surface)", color: "var(--cal-ink-2)", border: "1px dashed var(--cal-muted)" }
    : note.tone === "maybe"
    ? { background: tok("maybe", "bg"), color: tok("maybe", "fg"), border: "1px dashed var(--cal-orange-dot)" }
    : note.tone
    ? { background: tok(note.tone, "bg"), color: tok(note.tone, "fg") }
    : note.state === "note"
    ? { background: "var(--cal-surface-2)", color: "var(--cal-ink-2)" }
    : { background: tok(k, "bg"), color: tok(k, "fg") };
  const style: React.CSSProperties = {
    alignSelf: "flex-start", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
    fontSize: small ? 10.5 : 12, fontWeight: 600, padding: small ? "2px 6px" : "3px 9px", borderRadius: 999,
    ...colours,
  };
  // A booking of yours opens so you can change or delete it — an extra shift
  // on another watch has no entry of its own on this calendar to click.
  if (open && (note.bookingId != null || note.rosterId != null)) {
    const pill: React.CSSProperties = { ...style, border: colours.border ?? "none" };
    const button: React.CSSProperties = { cursor: "pointer", fontFamily: "inherit", textAlign: "left" };
    // In the list it has a finger-sized area round it; a month's day has no room for one.
    return (
      <button
        type="button"
        data-event
        title={`${words}. Open to ${note.state === "maybe" ? "confirm or change" : "change or delete"}`}
        onClick={(e) => { e.stopPropagation(); open(note); }}
        className={small ? "cal-focus" : "cal-focus tap"}
        style={small ? { ...pill, ...button } : { ...button, display: "inline-flex", maxWidth: "100%", border: "none", background: "none", padding: 0, borderRadius: 999 }}
      >
        {small ? text : <span style={pill}>{text}</span>}
      </button>
    );
  }
  return <span title={words} style={style}>{text}</span>;
}

// Yours first, then the watch's, then the station's.
const RANK: Record<CalKey, number> = { personal: 0, tasks: 1, watch: 2, training: 2, station: 3, insp: 4 };
const rank = (it: CalendarItem) => RANK[calKey(it)];
/** A day's list: all-day entries first (yours first), then by time. */
function listOrder(a: CalendarItem, b: CalendarItem): number {
  return Number(b.allDay) - Number(a.allDay)
    || (a.allDay && b.allDay ? rank(a) - rank(b) : 0)
    || a.startTime.getTime() - b.startTime.getTime()
    || rank(a) - rank(b);
}
/** A month cell only has room for a few: all-day first, then yours first. */
function cellOrder(a: CalendarItem, b: CalendarItem): number {
  return Number(b.allDay) - Number(a.allDay) || rank(a) - rank(b) || a.startTime.getTime() - b.startTime.getTime();
}

// ─── Constants & dates ────────────────────────────────────────────────────────
const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const TIME_COL = 56;
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function isoDate(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
/** True if an event (single or multi-day) covers the given calendar day. */
function spansDay(item: CalendarItem, day: Date): boolean {
  const start = startOfDay(item.startTime);
  const end = new Date(item.endTime);
  end.setHours(23, 59, 59, 999);
  const d = new Date(day);
  d.setHours(12, 0, 0, 0);
  return d >= start && d <= end;
}
// Monday-first week
function getWeekDays(date: Date): Date[] {
  const day = date.getDay();
  const monday = addDays(startOfDay(date), day === 0 ? -6 : 1 - day);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
/** Whole Monday-first weeks covering a month — the days either side included. */
function getMonthGridDays(date: Date): Date[] {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const gridStart = addDays(first, -((first.getDay() + 6) % 7));
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const gridEnd = addDays(last, 6 - ((last.getDay() + 6) % 7));
  const n = Math.round((startOfDay(gridEnd).getTime() - gridStart.getTime()) / 86400000) + 1;
  return Array.from({ length: n }, (_, i) => addDays(gridStart, i));
}

/** The dates a view shows (and so loads): midnight to the last moment of the last day. */
export function viewRange(view: CalendarViewType, date: Date): { start: Date; end: Date } {
  let start: Date, last: Date;
  if (view === "month") {
    const days = getMonthGridDays(date);
    start = days[0]; last = days[days.length - 1];
  } else if (view === "year") {
    start = new Date(date.getFullYear(), 0, 1); last = new Date(date.getFullYear(), 11, 31);
  } else if (view === "week") {
    const days = getWeekDays(date);
    start = days[0]; last = days[6];
  } else if (view === "agenda") {
    start = startOfDay(date); last = addDays(start, AGENDA_DAYS - 1);
  } else {
    start = startOfDay(date); last = start;
  }
  const end = new Date(last);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function getDaysInMonthGrid(date: Date): (Date | null)[] {
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = (new Date(year, month, 1).getDay() + 6) % 7;
  const n = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= n; d++) cells.push(new Date(year, month, d));
  return cells;
}

// ─── Map data → CalendarItem ─────────────────────────────────────────────────
function buildItems(events: CalendarEvent[], tasks: Task[], inspections: Inspection[]): CalendarItem[] {
  const items: CalendarItem[] = [];
  events.forEach((e) => {
    const calType = e.calendar_visibility ?? (e.is_watch_event ? "station" : "personal");
    items.push({
      id: e.id,
      title: e.title,
      startTime: new Date(e.start_time),
      endTime: new Date(e.end_time),
      allDay: e.all_day,
      type: e.event_type === "training" ? "training" : "event",
      calendarType: calType as CalendarItem["calendarType"],
      data: e,
    });
  });
  tasks.forEach((t) => {
    if (!t.due_at) return;
    const due = new Date(t.due_at);
    items.push({
      id: t.id, title: `Task: ${t.title}`, startTime: due, endTime: new Date(due.getTime() + 3600000),
      allDay: false, type: "task", calendarType: "other", data: t,
    });
  });
  inspections.forEach((ins) => {
    const start = new Date(ins.scheduled_for);
    items.push({
      id: ins.id, title: `${ins.type}: ${ins.address}`, startTime: start, endTime: new Date(start.getTime() + 7200000),
      allDay: false, type: "inspection", calendarType: "other", data: ins,
    });
  });
  return items;
}

const anchorOf = (e: React.MouseEvent): CalendarAnchor => ({ x: e.clientX, y: e.clientY });

// ─── Small pieces ─────────────────────────────────────────────────────────────
function Dot({ k, size = 7 }: { k: string; size?: number }) {
  return <span style={{ width: size, height: size, borderRadius: "50%", background: tok(k, "dot"), flex: "none" }} />;
}

function ItemIcons({ item }: { item: CalendarItem }) {
  if (isReadOnly(item)) return <Lock className="h-3 w-3 shrink-0 ml-auto" aria-label="Read-only" />;
  if (isPrivate(item)) return <FileText className="h-3 w-3 shrink-0 ml-auto" aria-label="Private reminder from Notes" />;
  return null;
}

/** "Cancelled" / "Moved" badges — the reason shows on hover or when opened. */
function StateBadges({ item }: { item: CalendarItem }) {
  const ev = eventData(item);
  if (!ev?.cancelled_at && !ev?.rescheduled_from) return null;
  const badge: React.CSSProperties = {
    alignSelf: "flex-start", marginTop: 2, fontSize: 11, fontWeight: 600, padding: "2px 7px",
    borderRadius: 999, background: "var(--cal-surface)", color: "var(--cal-ink-2)",
    display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none",
  };
  return ev.cancelled_at ? (
    <span style={badge}>Cancelled</span>
  ) : (
    <span style={badge}><ArrowRight className="h-2.5 w-2.5" />Moved</span>
  );
}

function titleStyle(item: CalendarItem): React.CSSProperties {
  return {
    fontSize: 12.5, fontWeight: 600, lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden",
    textOverflow: "ellipsis", minWidth: 0,
    ...(eventData(item)?.cancelled_at ? { textDecoration: "line-through" } : {}),
  };
}

function blockBg(item: CalendarItem): string {
  const k = calKey(item);
  return eventData(item)?.cancelled_at
    ? `repeating-linear-gradient(135deg, ${tok(k, "bg")} 0 7px, var(--cal-surface-2) 7px 11px)`
    : tok(k, "bg");
}

/** A pill used in all-day lanes and month cells. In a narrow month cell (a
 *  tablet) the time steps aside, so the title still shows. */
function EventPill({
  item, onClick, showTime, extra, style,
}: {
  item: CalendarItem;
  onClick?: (e: React.MouseEvent) => void;
  showTime?: boolean;
  extra?: string;
  style?: React.CSSProperties;
}) {
  const k = calKey(item);
  return (
    <button
      type="button"
      data-event
      title={itemTooltip(item)}
      onClick={(e) => { e.stopPropagation(); onClick?.(e); }}
      className="cal-focus"
      style={{
        height: 26, borderRadius: 8, border: "none", background: blockBg(item), color: tok(k, "fg"),
        font: "inherit", fontSize: 12, fontWeight: 600, textAlign: "left", padding: "0 8px",
        display: "flex", alignItems: "center", gap: 6, cursor: isReadOnly(item) ? "default" : "pointer",
        minWidth: 0, width: "100%", ...style,
      }}
    >
      <Dot k={k} />
      {showTime && !item.allDay && (
        <span className="cal-mono @max-[7.5rem]/day:hidden" style={{ fontWeight: 400, fontSize: 11, opacity: 0.85 }}>{hhmm(item.startTime)}</span>
      )}
      <span style={{ ...titleStyle(item), fontSize: 12 }}>{item.title}</span>
      {extra && <span className="cal-mono" style={{ fontWeight: 400, opacity: 0.8, marginLeft: "auto", fontSize: 11 }}>{extra}</span>}
      {!extra && <ItemIcons item={item} />}
    </button>
  );
}

// ─── Time grid (Day + Week) ───────────────────────────────────────────────────
interface Placed { item: CalendarItem; top: number; height: number; lane: number; lanes: number; }

/** All-day entries, and anything lasting a day or more (a two-day course, a
 *  week's detachment), sit in the lane above the hours — as one bar across
 *  the days — instead of a column-high block whose title scrolls away. */
const inTopLane = (it: CalendarItem) => it.allDay || it.endTime.getTime() - it.startTime.getTime() >= 86400000;

/** Timed events on a day, clipped to the day and laid side by side when they overlap. */
function layoutDay(items: CalendarItem[], day: Date): Placed[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + 86400000;
  const timed = items
    .filter((it) => !inTopLane(it) && it.startTime.getTime() < dayEnd && Math.max(it.endTime.getTime(), it.startTime.getTime() + 1) > dayStart)
    .map((it) => {
      const s = Math.max(it.startTime.getTime(), dayStart);
      const e = Math.min(Math.max(it.endTime.getTime(), it.startTime.getTime() + 30 * 60000), dayEnd);
      return { item: it, s, e };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);

  const placed: Placed[] = [];
  let group: { p: Placed; e: number }[] = [];
  let groupEnd = -Infinity;
  const colEnds: number[] = [];
  const flush = () => {
    const lanes = Math.max(1, colEnds.length);
    group.forEach((g) => (g.p.lanes = lanes));
    group = [];
    colEnds.length = 0;
  };
  for (const t of timed) {
    if (t.s >= groupEnd) { flush(); groupEnd = -Infinity; }
    let lane = colEnds.findIndex((end) => end <= t.s);
    if (lane === -1) { lane = colEnds.length; colEnds.push(t.e); } else colEnds[lane] = t.e;
    const p: Placed = {
      item: t.item,
      top: ((t.s - dayStart) / 3600000) * HOUR_PX,
      height: Math.max(((t.e - t.s) / 3600000) * HOUR_PX, 22),
      lane,
      lanes: 1,
    };
    group.push({ p, e: t.e });
    placed.push(p);
    groupEnd = Math.max(groupEnd, t.e);
  }
  flush();
  return placed;
}

function EventBlock({ placed, onClick }: { placed: Placed; onClick: (e: React.MouseEvent) => void }) {
  const { item, top, height, lane, lanes } = placed;
  const k = calKey(item);
  const compact = height < 40;
  const ev = eventData(item);
  return (
    <button
      type="button"
      data-event
      title={itemTooltip(item)}
      aria-label={`${item.title}, ${hhmm(item.startTime)} to ${hhmm(item.endTime)}${ev?.cancelled_at ? ", cancelled" : ""}${ev?.rescheduled_from ? ", moved" : ""}`}
      onClick={(e) => { e.stopPropagation(); onClick(e); }}
      className="cal-focus @container/event"
      style={{
        position: "absolute",
        top: top + 1,
        height: height - 2,
        left: `calc(${(lane / lanes) * 100}% + 3px)`,
        width: `calc(${100 / lanes}% - 6px)`,
        borderRadius: 10, border: "none", background: blockBg(item), color: tok(k, "fg"),
        font: "inherit", textAlign: "left", padding: compact ? "3px 8px" : "7px 9px",
        display: "flex", flexDirection: compact ? "row" : "column", alignItems: compact ? "center" : "stretch",
        gap: compact ? 8 : 2, overflow: "hidden", cursor: isReadOnly(item) ? "default" : "pointer",
        boxSizing: "border-box", zIndex: 1,
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, width: compact ? "auto" : "100%", flex: compact ? "1 1 auto" : undefined }}>
        <Dot k={k} />
        <span style={titleStyle(item)}>{item.title}</span>
        {!compact && <ItemIcons item={item} />}
      </span>
      <span className="cal-mono" style={{ fontSize: 11, opacity: 0.85, whiteSpace: "nowrap" }}>
        {hhmm(item.startTime)}{!compact && <span className="@max-[4.6rem]/event:hidden">–{hhmm(item.endTime)}</span>}
      </span>
      {!compact && height >= 64 && <StateBadges item={item} />}
    </button>
  );
}

function HourLabels() {
  return (
    <div style={{ position: "relative", height: DAY_PX }}>
      {Array.from({ length: 24 }, (_, h) =>
        h === 0 ? null : (
          <span
            key={h}
            className="cal-mono"
            style={{ position: "absolute", right: 8, top: h * HOUR_PX - 7, fontSize: 11, color: "var(--cal-muted)" }}
          >
            {pad(h)}:00
          </span>
        )
      )}
    </div>
  );
}

/** One day's column: hour lines, shift shading, events, now line, pending slot. */
function DayColumn({
  day, items, shiftSchedule, userWatch, pendingSlot, onSlotClick, onEventClick,
}: {
  day: Date;
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  pendingSlot?: Date | null;
  onSlotClick?: (date: Date, anchor?: CalendarAnchor) => void;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
}) {
  const today = new Date();
  const isToday = sameDay(day, today);
  const kind = shiftKind(getShiftsForDay(shiftSchedule, day, userWatch)[0]);
  const prevNight = shiftKind(getShiftsForDay(shiftSchedule, addDays(day, -1), userWatch)[0]) === "night";
  const shades: { k: ShiftKind; from: number; to: number }[] = [];
  const morning = dayStartsAt(isoDate(day));
  if (prevNight) shades.push({ k: "night", from: 0, to: morning });
  if (kind === "day") shades.push({ k: "day", from: morning, to: 18 });
  if (kind === "night") shades.push({ k: "night", from: 18, to: 24 });
  if (kind === "leave") shades.push({ k: "leave", from: 0, to: 24 });

  const placed = layoutDay(items, day);
  const nowTop = (today.getHours() + today.getMinutes() / 60) * HOUR_PX;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-event]")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.round((((e.clientY - rect.top) / HOUR_PX) * 60) / 30) * 30;
    const at = new Date(day);
    at.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    onSlotClick?.(at, anchorOf(e));
  };

  return (
    // web-design-ok: a mouse/touch shortcut to start an event at the time tapped; the toolbar's New button is the keyboard route
    <div
      onClick={handleClick}
      style={{
        position: "relative", height: DAY_PX, borderRadius: 12, cursor: "pointer",
        backgroundImage: "repeating-linear-gradient(to bottom, var(--cal-line) 0 1px, transparent 1px 48px)",
      }}
    >
      {shades.map((s, i) => (
        <div
          key={i}
          aria-hidden
          style={{
            position: "absolute", left: 0, right: 0, top: s.from * HOUR_PX, height: (s.to - s.from) * HOUR_PX,
            background: tok(s.k, "shade"), borderRadius: 8,
          }}
        />
      ))}
      {placed.map((p) => (
        <EventBlock key={`${p.item.type}-${p.item.id}`} placed={p} onClick={(e) => onEventClick?.(p.item, anchorOf(e))} />
      ))}
      {isToday && (
        <div aria-hidden style={{ position: "absolute", left: -4, right: 0, top: nowTop, height: 2, background: "var(--cal-now)", zIndex: 3 }}>
          <span style={{ position: "absolute", left: -4, top: -4, width: 10, height: 10, borderRadius: "50%", background: "var(--cal-now)" }} />
        </div>
      )}
      {pendingSlot && sameDay(pendingSlot, day) && (
        <div
          style={{
            position: "absolute", left: 4, right: 4,
            top: (pendingSlot.getHours() + pendingSlot.getMinutes() / 60) * HOUR_PX, height: HOUR_PX - 2,
            borderRadius: 10, border: "2px dashed var(--cal-brand)", background: "var(--cal-brand-soft)",
            color: "var(--cal-brand-text)", boxSizing: "border-box", padding: "6px 8px", zIndex: 2,
            display: "flex", flexDirection: "column", gap: 2, pointerEvents: "none",
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600 }}>New event</span>
          <span className="cal-mono" style={{ fontSize: 11 }}>{hhmm(pendingSlot)}–{hhmm(new Date(pendingSlot.getTime() + 3600000))}</span>
        </div>
      )}
    </div>
  );
}

/** Week strip tile (and the Day view's single tile). */
function DayTile({ day, shift, showShift, onClick }: { day: Date; shift?: ShiftDay; showShift: boolean; onClick?: () => void }) {
  const today = sameDay(day, new Date());
  const name = DOW[(day.getDay() + 6) % 7];
  return (
    <button
      type="button"
      onClick={onClick}
      className="cal-focus"
      aria-label={`${name} ${day.getDate()} ${MONTH_NAMES[day.getMonth()]}${showShift ? `, ${shift ? shiftLabel(shift) : "rest day"}` : ""}${today ? ", today" : ""}`}
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "12px 6px 10px",
        borderRadius: 16, border: "none", font: "inherit", cursor: "pointer", minWidth: 0,
        ...(today
          ? { background: "var(--cal-brand)", color: "var(--cal-on-brand)" }
          : { background: "var(--cal-surface-2)", color: "var(--cal-ink)" }),
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 500, opacity: 0.85 }}>{name}</span>
      <span className="cal-mono" style={{ fontSize: 26, fontWeight: 600, lineHeight: 1 }}>{day.getDate()}</span>
      {showShift ? <ShiftChip shift={shift} onBrand={today} /> : <span style={{ height: 20 }} />}
      <RidingCount day={day} onBrand={today} label />
    </button>
  );
}

/** Under a day's date: the shift, its times, a booking of your own, and how many can ride. */
function ShiftLine({ day, shift, note, sayRest }: { day: Date; shift?: ShiftDay; note?: MyDay; sayRest?: boolean }) {
  const offShift: React.CSSProperties | undefined = note?.state === "off" ? { textDecoration: "line-through", opacity: 0.6 } : undefined;
  // "Rest" says nothing when you're in on an extra shift.
  const chip = !!shift || (!!sayRest && note?.state !== "in");
  if (!chip && !note) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
      {chip && <span style={offShift}><ShiftChip shift={shift} /></span>}
      {shift?.startTime && !shift.isLeave && (
        <span className="cal-mono" style={{ color: "var(--cal-muted)", ...offShift }}>{shift.startTime}–{shift.endTime}</span>
      )}
      <MyDayPill note={note} day={day} />
      <RidingCount day={day} className="cal-focus tap" />
      <RidingNote day={day} />
    </span>
  );
}

/** An event in a phone's list. There's room there: a long title ("… – H4H · Day
    Shift (covering …)") runs to a second line rather than being cut. */
function PhoneEvent({ item, onClick }: { item: CalendarItem; onClick: (e: React.MouseEvent) => void }) {
  const k = calKey(item);
  return (
    <button
      type="button"
      title={itemTooltip(item)}
      onClick={onClick}
      className="cal-focus"
      style={{
        display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left", font: "inherit", border: "none",
        borderRadius: 12, padding: "10px 12px", background: blockBg(item), color: tok(k, "fg"), cursor: isReadOnly(item) ? "default" : "pointer",
      }}
    >
      <span className="cal-mono" style={{ fontSize: 12, minWidth: 44, flex: "none", paddingTop: 1, whiteSpace: "nowrap" }}>
        {item.allDay ? "All day" : hhmm(item.startTime)}
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
        <span style={{ display: "flex", alignItems: "flex-start", gap: 6, minWidth: 0 }}>
          <span style={{ display: "flex", flex: "none", paddingTop: 5 }}><Dot k={k} /></span>
          <span style={{ ...titleStyle(item), fontSize: 14, whiteSpace: "normal", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{item.title}</span>
          <ItemIcons item={item} />
        </span>
        {!item.allDay && (
          <span className="cal-mono" style={{ fontSize: 11.5, opacity: 0.85 }}>{hhmm(item.startTime)}–{hhmm(item.endTime)}</span>
        )}
        <StateBadges item={item} />
      </span>
    </button>
  );
}

/** All-day events across the visible days, stacked in lanes. */
function AllDayLane({
  days, items, onEventClick,
}: {
  days: Date[];
  items: CalendarItem[];
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
}) {
  const first = startOfDay(days[0]).getTime();
  const last = startOfDay(days[days.length - 1]).getTime();
  const idx = (d: Date) => Math.round((startOfDay(d).getTime() - first) / 86400000);
  const rows: number[][] = []; // per lane: occupied column indexes
  const placed = items
    .filter((it) => inTopLane(it) && startOfDay(it.startTime).getTime() <= last && startOfDay(it.endTime).getTime() >= first)
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
    .map((it) => {
      const c0 = Math.max(0, idx(it.startTime));
      const c1 = Math.min(days.length - 1, idx(it.endTime));
      let lane = rows.findIndex((cols) => cols.every((c) => c < c0 || c > c1));
      if (lane === -1) { lane = rows.length; rows.push([]); }
      for (let c = c0; c <= c1; c++) rows[lane].push(c);
      const span = c1 - c0 + 1;
      const dow = (d: Date) => DOW[(d.getDay() + 6) % 7];
      const extra = !it.allDay
        ? `${dow(it.startTime)} ${hhmm(it.startTime)} – ${dow(it.endTime)} ${hhmm(it.endTime)}`
        : span > 1 ? `${dow(days[c0])}–${dow(days[c1])}` : undefined;
      return { it, c0, span, lane, extra };
    });
  if (placed.length === 0) return null;
  return (
    <div
      style={{
        display: "grid", gridTemplateColumns: `${TIME_COL}px repeat(${days.length}, minmax(0, 1fr))`,
        columnGap: 8, rowGap: 4, marginTop: days.length > 1 ? 12 : 0, padding: "8px 0", borderTop: days.length > 1 ? "1px solid var(--cal-line)" : undefined,
        borderBottom: "1px solid var(--cal-line)", alignItems: "center",
      }}
    >
      <span style={{ gridColumn: 1, gridRow: `1 / span ${rows.length}`, fontSize: 11, color: "var(--cal-muted)", textAlign: "right", paddingRight: 4 }}>
        All-day
      </span>
      {placed.map(({ it, c0, span, lane, extra }) => (
        <EventPill
          key={`${it.type}-${it.id}`}
          item={it}
          extra={extra}
          onClick={(e) => onEventClick?.(it, anchorOf(e))}
          style={{ gridColumn: `${c0 + 2} / span ${span}`, gridRow: lane + 1, height: 28 }}
        />
      ))}
    </div>
  );
}

function TimeGridCard({
  days, items, shiftSchedule, userWatch, scrollRef, pendingSlot, onSlotClick, onEventClick, onDayClick,
}: {
  days: Date[];
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  pendingSlot?: Date | null;
  onSlotClick?: (date: Date, anchor?: CalendarAnchor) => void;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
  onDayClick?: (date: Date) => void;
}) {
  const showShift = !!userWatch || shiftSchedule.length > 0;
  const mine = useMyDays();
  const cols = `${TIME_COL}px repeat(${days.length}, minmax(0, 1fr))`;
  return (
    <section className="cal-card" style={{ borderRadius: 24, overflowX: "auto" }}>
      <div style={{ minWidth: days.length > 1 ? 600 : 0, padding: "12px 12px 16px 0" }}>
        {days.length === 1 ? showShift && (
          // One day: the heading above says which, so this is only the shift.
          <div style={{ padding: "4px 8px 12px 20px", borderBottom: "1px solid var(--cal-line)" }}>
            <ShiftLine day={days[0]} shift={getShiftsForDay(shiftSchedule, days[0], userWatch)[0]} note={mine?.get(isoDate(days[0]))} sayRest />
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: cols, gap: "0 8px" }}>
            <span />
            {days.map((d) => (
              <DayTile
                key={d.toISOString()}
                day={d}
                shift={getShiftsForDay(shiftSchedule, d, userWatch)[0]}
                showShift={showShift}
                onClick={() => onDayClick?.(d)}
              />
            ))}
          </div>
        )}
        <AllDayLane days={days} items={items} onEventClick={onEventClick} />
        <div
          ref={scrollRef}
          style={{ marginTop: 4, overflowY: "auto", height: `clamp(440px, calc(100dvh - ${days.length > 1 ? 360 : 270}px), 900px)` }}
        >
          <div style={{ display: "grid", gridTemplateColumns: cols, columnGap: 8 }}>
            <HourLabels />
            {days.map((d) => (
              <DayColumn
                key={d.toISOString()}
                day={d}
                items={items}
                shiftSchedule={shiftSchedule}
                userWatch={userWatch}
                pendingSlot={pendingSlot}
                onSlotClick={onSlotClick}
                onEventClick={onEventClick}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Month ────────────────────────────────────────────────────────────────────
function MonthView({
  date, items, shiftSchedule, userWatch, onSlotClick, onDayOpen, onEventClick, onDayNavigate,
}: {
  date: Date;
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  onSlotClick?: (date: Date, anchor?: CalendarAnchor) => void;
  onDayOpen?: (day: CalendarDayOpen) => void;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
  onDayNavigate?: (date: Date) => void;
}) {
  const today = new Date();
  const mine = useMyDays();
  // Whole weeks: the days either side of the month show too, faded, so the
  // rota and anything booked carry on across the month's edges.
  const cells = getMonthGridDays(date);
  return (
    <section className="cal-card" style={{ borderRadius: 24, padding: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, marginBottom: 6 }}>
        {DOW.map((d) => (
          <span key={d} style={{ fontSize: 12, fontWeight: 600, color: "var(--cal-muted)", padding: "2px 8px" }}>{d}</span>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
        {cells.map((day) => {
          const isToday = sameDay(day, today);
          const outside = day.getMonth() !== date.getMonth();
          const shift = getShiftsForDay(shiftSchedule, day, userWatch)[0];
          const note = mine?.get(isoDate(day));
          // An extra shift of yours on a rest day takes that shift's colours.
          const k = shiftKind(shift) ?? myKind(note);
          // An orange day washes the box orange — faint until it's confirmed.
          const wash = orangeTone(note) ?? k;
          const dayItems = items.filter((it) => spansDay(it, day)).sort(cellOrder);
          const room = note ? 3 : 4;
          const visible = dayItems.slice(0, dayItems.length > room ? room - 1 : room);
          const more = dayItems.length - visible.length;
          // The day first — what's on it, and adding to it.
          const openDay = (anchor?: CalendarAnchor) =>
            onDayOpen ? onDayOpen({ date: day, items: dayItems, shift, note, anchor }) : onSlotClick?.(day, anchor);
          return (
            <div
              key={day.toISOString()}
              role="button"
              tabIndex={0}
              onClick={(e) => openDay(anchorOf(e))}
              onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) openDay(); }}
              className="cal-focus @container/day"
              style={{
                minHeight: 120, borderRadius: 14, padding: 8, cursor: "pointer", display: "flex", flexDirection: "column", gap: 4,
                // Shift days get a faint wash and a coloured top edge (day
                // amber, night indigo, leave green) so the rota reads at a
                // glance without drowning the events; rest days stay plain.
                background: wash ? `linear-gradient(var(--cal-${wash}-shade), var(--cal-${wash}-shade)), var(--cal-surface)` : "var(--cal-surface)",
                boxShadow: [
                  wash ? `inset 0 3px 0 var(--cal-${wash}-dot)` : "",
                  isToday ? "inset 0 0 0 2px var(--cal-brand)" : "inset 0 0 0 1px var(--cal-line)",
                ].filter(Boolean).join(", "),
                minWidth: 0,
                opacity: outside ? 0.5 : 1,
              }}
              aria-label={outside ? `${day.getDate()} ${MONTH_NAMES[day.getMonth()]}` : undefined}
            >
              {/* The shift goes under the date where there isn't room beside it. */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "2px 4px" }}>
                <span
                  className="cal-mono"
                  style={{
                    fontSize: 13, fontWeight: isToday ? 700 : 500, width: outside && day.getDate() === 1 ? "auto" : 26, height: 26, borderRadius: 8,
                    padding: outside && day.getDate() === 1 ? "0 4px" : 0,
                    display: "grid", placeItems: "center", flex: "none", whiteSpace: "nowrap",
                    ...(isToday ? { background: "var(--cal-brand)", color: "var(--cal-on-brand)" } : { color: "var(--cal-ink)" }),
                  }}
                >
                  {day.getDate()}{day.getDate() === 1 && (outside || date.getMonth() !== day.getMonth()) ? ` ${MONTH_NAMES[day.getMonth()].slice(0, 3)}` : ""}
                </span>
                {k && shift && (
                  <span
                    style={{
                      fontSize: 11, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: tok(k, "bg"), color: tok(k, "fg"), whiteSpace: "nowrap",
                      // Your watch is on, but you're not.
                      ...(note?.state === "off" ? { textDecoration: "line-through", opacity: 0.6 } : {}),
                    }}
                  >
                    {k === "leave" ? "Leave" : shift.shiftType}
                  </span>
                )}
              </div>
              <MyDayPill note={note} day={day} small />
              {visible.map((it) => (
                <EventPill key={`${it.type}-${it.id}`} item={it} showTime onClick={(e) => onEventClick?.(it, anchorOf(e))} style={{ height: 22, fontSize: 11.5 }} />
              ))}
              {more > 0 && (
                <button
                  type="button"
                  data-event
                  onClick={(e) => { e.stopPropagation(); onDayNavigate?.(day); }}
                  className="cal-mono"
                  style={{ border: "none", background: "transparent", color: "var(--cal-muted)", fontSize: 11, textAlign: "left", padding: "0 4px", cursor: "pointer" }}
                >
                  +{more} more
                </button>
              )}
              <div style={{ marginTop: "auto", display: "flex" }}>
                <RidingCount day={day} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ─── Year: the rota planner ───────────────────────────────────────────────────
// Every day coloured by the watch's shift — day, night, leave — so a year of
// rota (and where the leave blocks fall) reads at a glance. A dot marks a day
// with something on. Tap a day to open it, a month name for the month.
function YearView({
  year, items, userWatch, onMonthClick, onDayClick,
}: {
  year: number;
  items: CalendarItem[];
  userWatch?: string;
  onMonthClick: (d: Date) => void;
  onDayClick: (d: Date) => void;
}) {
  const today = new Date();
  const busy = new Set(items.map((it) => isoDate(it.startTime)));
  const riding = useContext(RidingContext);
  const mine = useMyDays();
  // Your own orange and purple days, when this year has any.
  const tones = new Set<string>();
  mine?.forEach((m, d) => { if (m.tone && d.startsWith(`${year}-`)) tones.add(m.tone); });
  const toneKey = (tone: "orange" | "maybe" | "purple", label: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 500, color: "var(--cal-ink-2)" }}>
      <span
        style={{
          width: 14, height: 14, borderRadius: 4, boxSizing: "border-box",
          ...(tone === "purple"
            ? { boxShadow: "inset 0 0 0 2px var(--cal-purple-dot)" }
            : { background: tok(tone, "bg"), border: tone === "maybe" ? "1px dashed var(--cal-orange-dot)" : "none" }),
        }}
      />
      {label}
    </span>
  );
  const chip = (k: ShiftKind | "rest", label: string) => (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 500, color: "var(--cal-ink-2)",
      }}
    >
      <span
        style={{
          width: 14, height: 14, borderRadius: 4,
          ...(k === "rest" ? { boxShadow: "inset 0 0 0 1px var(--cal-line-2)" } : { background: tok(k, "bg") }),
        }}
      />
      {label}
    </span>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {userWatch && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, padding: "0 4px" }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{userWatch} Watch rota</span>
          {chip("day", "Day")}
          {chip("night", "Night")}
          {chip("leave", "Leave")}
          {chip("rest", "Rest")}
          {tones.has("maybe") && toneKey("maybe", "Orange, might be called in")}
          {tones.has("orange") && toneKey("orange", "Orange, confirmed")}
          {tones.has("purple") && toneKey("purple", "Purple shift")}
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--cal-ink-2)" }}>
            <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--cal-ink)" }} /> Something on
          </span>
          {riding && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--cal-ink-2)" }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--cal-short-bg)" }} /> Short for both pumps
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--cal-crit-bg)", marginLeft: 6 }} /> Can't ride a pump
            </span>
          )}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(232px, 1fr))", gap: 14 }}>
        {Array.from({ length: 12 }, (_, mi) => {
          const monthDate = new Date(year, mi, 1);
          const cells = getDaysInMonthGrid(monthDate);
          while (cells.length < 42) cells.push(null); // six rows, so the cards line up
          const leaveDays = userWatch
            ? cells.filter((d) => d && shiftKind(getShiftForDate(userWatch, d) ?? undefined) === "leave").length
            : 0;
          const isThisMonth = today.getFullYear() === year && today.getMonth() === mi;
          const shortShifts = cells.filter((d) => d && (ridingFor(riding, d)?.level ?? "ok") !== "ok").length;
          return (
            <section
              key={mi}
              className="cal-card"
              style={{ padding: 14, ...(isThisMonth ? { boxShadow: "inset 0 0 0 2px var(--cal-brand), var(--cal-shadow)" } : {}) }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
                <button
                  type="button"
                  onClick={() => onMonthClick(monthDate)}
                  className="cal-focus"
                  style={{ border: "none", background: "transparent", padding: 0, font: "inherit", fontSize: 15, fontWeight: 600, color: "var(--cal-ink)", cursor: "pointer" }}
                >
                  {MONTH_NAMES[mi]}
                </button>
                <span style={{ display: "inline-flex", gap: 4 }}>
                  {shortShifts > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 650, padding: "2px 8px", borderRadius: 999, background: "var(--cal-short-bg)", color: "var(--cal-short-fg)" }}>
                      {shortShifts} short
                    </span>
                  )}
                  {leaveDays > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: tok("leave", "bg"), color: tok("leave", "fg") }}>
                      Leave, {leaveDays}d
                    </span>
                  )}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 2, textAlign: "center" }}>
                {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                  <span key={i} style={{ fontSize: 11, fontWeight: 600, color: "var(--cal-muted)", paddingBottom: 2 }}>{d}</span>
                ))}
                {cells.map((day, i) => {
                  if (!day) return <span key={i} style={{ height: 26 }} />;
                  const k = userWatch ? shiftKind(getShiftForDate(userWatch, day) ?? undefined) : null;
                  const isToday = sameDay(day, today);
                  const hasItems = busy.has(isoDate(day));
                  const note = mine?.get(isoDate(day));
                  const orange = orangeTone(note);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onDayClick(day)}
                      className="cal-focus cal-mono"
                      aria-label={`${day.getDate()} ${MONTH_NAMES[mi]}${k ? `, ${k === "leave" ? "leave" : `${k} shift`}` : ""}${note?.tone ? `, ${myDayText(note, day)}` : ""}${shortWord(ridingFor(riding, day))}${hasItems ? ", something on" : ""}`}
                      title={note?.tone ? myDayText(note, day) : undefined}
                      style={{
                        position: "relative", height: 26, padding: 0, borderRadius: 6, cursor: "pointer",
                        border: orange === "maybe" && !isToday ? "1px dashed var(--cal-orange-dot)" : "none",
                        boxShadow: note?.tone === "purple" && !isToday ? "inset 0 0 0 2px var(--cal-purple-dot)" : undefined,
                        font: "inherit", fontSize: 11, fontWeight: isToday ? 700 : 500,
                        ...(isToday
                          ? { background: "var(--cal-brand)", color: "var(--cal-on-brand)" }
                          : orange
                          ? { background: tok(orange, "bg"), color: tok(orange, "fg") }
                          : k
                          ? { background: tok(k, "bg"), color: tok(k, "fg") }
                          : { background: "transparent", color: "var(--cal-ink-2)" }),
                      }}
                    >
                      {day.getDate()}
                      <ShortMark day={day} />
                      {hasItems && (
                        <span
                          style={{
                            position: "absolute", left: "50%", bottom: 2, width: 4, height: 4, marginLeft: -2, borderRadius: "50%",
                            background: isToday ? "var(--cal-on-brand)" : "currentColor",
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ─── List: the next six weeks, day by day ─────────────────────────────────────
// A running order you can scroll: each day with its shift and what's on.
// Quiet rest days fold into one line so the working days stand out.
const CAL_LABEL: Record<CalKey, string> = {
  station: "Station", watch: "Watch", personal: "Personal", tasks: "Task", insp: "Inspection", training: "Training",
};

function AgendaView({
  start, items, shiftSchedule, userWatch, onEventClick, onDayClick, onDayOpen, phone, loading, failed,
}: {
  phone?: boolean;
  loading?: boolean;
  failed?: boolean;
  start: Date;
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
  onDayClick?: (d: Date, anchor?: CalendarAnchor) => void;
  onDayOpen?: (day: CalendarDayOpen) => void;
}) {
  const today = new Date();
  const mine = useMyDays();
  const days = Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(startOfDay(start), i));

  type Row =
    | { kind: "month"; date: Date }
    | { kind: "day"; date: Date; shift?: ShiftDay; note?: MyDay; items: CalendarItem[] }
    | { kind: "quiet"; from: Date; to: Date; count: number };
  const rows: Row[] = [];
  let lastMonth = -1;
  for (const d of days) {
    if (d.getMonth() !== lastMonth) {
      rows.push({ kind: "month", date: d });
      lastMonth = d.getMonth();
    }
    const shift = getShiftsForDay(shiftSchedule, d, userWatch)[0];
    const note = mine?.get(isoDate(d));
    const dayItems = items.filter((it) => spansDay(it, d)).sort(listOrder);
    const quiet = !shift && !note && dayItems.length === 0 && !sameDay(d, today);
    const prev = rows[rows.length - 1];
    if (quiet && prev?.kind === "quiet") {
      prev.to = d;
      prev.count++;
    } else if (quiet) {
      rows.push({ kind: "quiet", from: d, to: d, count: 1 });
    } else {
      rows.push({ kind: "day", date: d, shift, note, items: dayItems });
    }
  }

  const short = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });

  if (loading) {
    return (
      <section className="cal-card flex flex-col gap-4 p-5" aria-label="Loading the calendar" aria-busy="true">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="flex gap-4">
            <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
            <Skeleton className="h-10 flex-1 rounded-lg" />
          </div>
        ))}
      </section>
    );
  }

  return (
    <section className="cal-card" style={{ padding: "6px 0", overflow: "hidden" }}>
      {rows.map((r, i) => {
        if (r.kind === "month") {
          return (
            <h2
              key={`m${i}`}
              style={{
                margin: 0, padding: "14px 20px 6px", fontSize: 13, fontWeight: 600, letterSpacing: ".04em",
                textTransform: "uppercase", color: "var(--cal-muted)",
              }}
            >
              {MONTH_NAMES[r.date.getMonth()]} {r.date.getFullYear()}
            </h2>
          );
        }
        if (r.kind === "quiet") {
          return (
            <div key={`q${i}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "6px 20px", color: "var(--cal-muted)", fontSize: 12 }}>
              <span style={{ flex: 1, height: 1, background: "var(--cal-line)" }} />
              <span>
                {r.count === 1 ? short(r.from) : `${short(r.from)} – ${short(r.to)}`}, rest{r.count > 1 ? ` (${r.count} days)` : ""}
              </span>
              <span style={{ flex: 1, height: 1, background: "var(--cal-line)" }} />
            </div>
          );
        }
        const isToday = sameDay(r.date, today);
        return (
          <div
            key={`d${i}`}
            style={{
              display: "grid", gridTemplateColumns: `${phone ? 46 : 64}px minmax(0, 1fr)`, gap: phone ? 10 : 14, padding: phone ? "12px 14px" : "10px 20px",
              borderTop: "1px solid var(--cal-line)",
              background: isToday ? "var(--cal-brand-soft)" : undefined,
            }}
          >
            <button
              type="button"
              onClick={(e) =>
                onDayOpen
                  ? onDayOpen({ date: r.date, items: r.items, shift: r.shift, note: r.note, anchor: anchorOf(e) })
                  : onDayClick?.(r.date, anchorOf(e))
              }
              className="cal-focus"
              title={onDayOpen ? "See this day and add to it" : "Go to this day"}
              style={{
                display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0, border: "none", background: "transparent",
                padding: 0, font: "inherit", cursor: "pointer", color: isToday ? "var(--cal-brand-text)" : "var(--cal-ink)",
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", color: isToday ? "var(--cal-brand-text)" : "var(--cal-muted)" }}>
                {isToday ? "Today" : r.date.toLocaleDateString("en-GB", { weekday: "short" })}
              </span>
              <span className="cal-mono" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.15 }}>{r.date.getDate()}</span>
            </button>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, paddingTop: 2 }}>
              <ShiftLine day={r.date} shift={r.shift} note={r.note} />
              {r.items.length === 0 ? (
                <span style={{ fontSize: 13, color: "var(--cal-muted)" }}>{failed ? "Didn't load" : r.shift || r.note ? "Nothing planned" : "Rest day, nothing on"}</span>
              ) : (
                r.items.map((it) => {
                  const ck = calKey(it);
                  if (phone) return <PhoneEvent key={`${it.type}-${it.id}`} item={it} onClick={(e) => onEventClick?.(it, anchorOf(e))} />;
                  return (
                    <button
                      key={`${it.type}-${it.id}`}
                      type="button"
                      data-event
                      title={itemTooltip(it)}
                      onClick={(e) => onEventClick?.(it, anchorOf(e))}
                      className="cal-focus"
                      style={{
                        display: "flex", alignItems: "center", gap: 10, minWidth: 0, textAlign: "left", font: "inherit",
                        border: "none", borderRadius: 10, padding: "7px 10px", cursor: "pointer",
                        background: blockBg(it), color: tok(ck, "fg"),
                      }}
                    >
                      <span className="cal-mono" style={{ fontSize: 12, width: 86, flex: "none", opacity: 0.9 }}>
                        {it.allDay ? "All day" : `${hhmm(it.startTime)}–${hhmm(it.endTime)}`}
                      </span>
                      <Dot k={ck} />
                      <span style={{ ...titleStyle(it), fontSize: 13.5, flex: 1 }}>{it.title}</span>
                      <span className="hidden sm:inline" style={{ fontSize: 11, fontWeight: 600, opacity: 0.75, flex: "none" }}>{CAL_LABEL[ck]}</span>
                      <ItemIcons item={it} />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

// ─── Phone: month grid + day agenda ───────────────────────────────────────────
function MobileMonth({
  date, items, shiftSchedule, userWatch, selectedDay, onDaySelect,
}: {
  date: Date;
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  selectedDay: Date;
  onDaySelect: (d: Date) => void;
}) {
  const today = new Date();
  const riding = useContext(RidingContext);
  const mine = useMyDays();
  return (
    <section className="cal-card" style={{ padding: "10px 10px 12px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", textAlign: "center", rowGap: 4, columnGap: 3 }}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} style={{ fontSize: 11, fontWeight: 600, color: "var(--cal-muted)", padding: "2px 0" }}>{d}</span>
        ))}
        {getMonthGridDays(date).map((day, i) => {
          const isToday = sameDay(day, today);
          const selected = sameDay(day, selectedDay);
          const outside = day.getMonth() !== date.getMonth();
          const note = mine?.get(isoDate(day));
          const watchK = shiftKind(getShiftsForDay(shiftSchedule, day, userWatch)[0]);
          const k = watchK ?? myKind(note);
          // The whole box takes the shift's colour (John, 25 Nov 2026: "fully
          // colour the box of the shifts") — a soft tint, so the pattern of
          // days, nights and leave reads across the month and the date stays
          // easy to read. Rest days stay plain. Your watch on, you off: the
          // tint drops to an outline.
          const barOff = note?.state === "off";
          const tinted = !!k && !selected;
          // Your own orange day: the whole box, faint with a dashed edge
          // until it's confirmed, then solid and darker. A purple shift
          // keeps its day or night colour and gets a purple ring.
          const orange = selected ? null : orangeTone(note);
          const purple = !selected && note?.tone === "purple";
          const dots = Array.from(new Set(items.filter((it) => spansDay(it, day)).sort(cellOrder).map((it) => calKey(it)))).slice(0, 3);
          return (
            <button
              key={i}
              type="button"
              onClick={() => onDaySelect(day)}
              className="cal-focus"
              aria-label={`${day.getDate()} ${MONTH_NAMES[day.getMonth()]}${watchK ? `, ${watchK} shift` : ""}${note ? `, ${myDayText(note, day)}` : ""}${shortWord(ridingFor(riding, day))}${dots.length ? `, ${dots.length} calendar${dots.length > 1 ? "s" : ""} with events` : ""}`}
              style={{
                position: "relative", height: 50, borderRadius: 12, padding: 0, cursor: "pointer", font: "inherit",
                border: orange === "maybe" ? "1.5px dashed var(--cal-orange-dot)" : "none",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3,
                background: selected ? "var(--cal-brand)" : orange ? `var(--cal-${orange}-cell)` : tinted && !barOff ? `var(--cal-${k}-cell)` : "transparent",
                color: selected ? "var(--cal-on-brand)" : orange ? tok(orange, "fg") : tinted && !barOff ? tok(k!, "fg") : isToday ? "var(--cal-brand)" : "var(--cal-ink)",
                boxShadow: isToday && !selected
                  ? "inset 0 0 0 2px var(--cal-brand)"
                  : purple ? "inset 0 0 0 2px var(--cal-purple-dot)"
                  : tinted && barOff ? `inset 0 0 0 1.5px var(--cal-${k}-cell)` : undefined,
                opacity: outside && !selected ? 0.4 : 1,
              }}
            >
              <ShortMark day={day} />
              <span className="cal-mono" style={{ fontSize: 14, fontWeight: isToday || selected ? 700 : 500 }}>{day.getDate()}</span>
              {/* The picked day is solid brand, so it keeps a small bar to say which shift it is. */}
              <span style={{ width: 14, height: 3, borderRadius: 2, background: (k || note?.tone) && selected ? "var(--cal-on-brand)" : "transparent" }} />
              <span style={{ display: "flex", gap: 3, height: 5 }}>
                {dots.map((c) => (
                  <span key={c} style={{ width: 5, height: 5, borderRadius: "50%", background: selected ? "var(--cal-on-brand)" : tok(c, "dot") }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function MobileAgenda({
  date, items, shiftSchedule, userWatch, onEventClick, loading, failed,
}: {
  loading?: boolean;
  failed?: boolean;
  date: Date;
  items: CalendarItem[];
  shiftSchedule: ShiftDay[];
  userWatch?: string;
  onEventClick?: (item: CalendarItem, anchor?: CalendarAnchor) => void;
}) {
  const shift = getShiftsForDay(shiftSchedule, date, userWatch)[0];
  const note = useMyDays()?.get(isoDate(date));
  const dayItems = items.filter((it) => spansDay(it, date)).sort(listOrder);
  return (
    <section className="cal-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>
            {date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
          </span>
          <ShiftLine day={date} shift={shift} note={note} sayRest={!!userWatch || shiftSchedule.length > 0} />
        </div>
      </div>
      {loading ? <Skeleton className="h-12 w-full rounded-xl" /> : dayItems.length === 0 ? (
        <p style={{ margin: 0, padding: "18px 0", textAlign: "center", fontSize: 13, color: "var(--cal-muted)" }}>{failed ? "What's on didn't load." : "Nothing on. Tap + to add something."}</p>
      ) : (
        dayItems.map((it) => <PhoneEvent key={`${it.type}-${it.id}`} item={it} onClick={(e) => onEventClick?.(it, anchorOf(e))} />)
      )}
    </section>
  );
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────
function rangeLabel(view: CalendarViewType, d: Date): string {
  if (view === "day") return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  if (view === "week") {
    const days = getWeekDays(d);
    const a = days[0], b = days[6];
    return a.getMonth() === b.getMonth()
      ? `${a.getDate()} – ${b.getDate()} ${MONTH_NAMES[b.getMonth()]}`
      : `${a.getDate()} ${MONTH_NAMES[a.getMonth()].slice(0, 3)} – ${b.getDate()} ${MONTH_NAMES[b.getMonth()].slice(0, 3)}`;
  }
  if (view === "month") return MONTH_NAMES[d.getMonth()];
  if (view === "agenda") {
    const { start, end } = viewRange("agenda", d);
    const f = (x: Date) => `${x.getDate()} ${MONTH_NAMES[x.getMonth()].slice(0, 3)}`;
    return `${f(start)} – ${f(end)}`;
  }
  return String(d.getFullYear());
}

const VIEW_LABEL: Record<CalendarViewType, string> = { day: "Day", week: "Week", month: "Month", year: "Year", agenda: "List" };

/** One header for the page (Nov 2026): where you are on the left, how to
 *  look at it and what to add on the right. */
function Toolbar({
  view, currentDate, onViewChange, onPrev, onNext, onToday, filters, newButton,
}: {
  view: CalendarViewType;
  currentDate: Date;
  onViewChange: (v: CalendarViewType) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  filters?: React.ReactNode;
  newButton?: React.ReactNode;
}) {
  const unit = view === "day" ? "day" : view === "week" || view === "agenda" ? "week" : view === "month" ? "month" : "year";
  const showYear = (view !== "year" && currentDate.getFullYear() !== new Date().getFullYear()) || view === "month";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <button type="button" onClick={onToday} className="cal-btn" style={{ height: 40, padding: "0 14px", fontWeight: 600, fontSize: 14 }} title="Today">Today</button>
        <div style={{ display: "inline-flex" }}>
          <button type="button" aria-label={`Previous ${unit}`} title={`Previous ${unit}  ←`} onClick={onPrev} className="cal-btn" style={{ width: 40, height: 40, padding: 0, borderRadius: "12px 0 0 12px" }}>
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>
          <button type="button" aria-label={`Next ${unit}`} title={`Next ${unit}  →`} onClick={onNext} className="cal-btn" style={{ width: 40, height: 40, padding: 0, borderRadius: "0 12px 12px 0", marginLeft: -1 }}>
            <ChevronRight className="h-[18px] w-[18px]" />
          </button>
        </div>
        <h1 style={{ margin: "0 0 0 8px", fontSize: 28, lineHeight: 1.1, fontWeight: 650, letterSpacing: "-.02em", whiteSpace: "nowrap" }}>
          {rangeLabel(view, currentDate)}
          {showYear && <span style={{ color: "var(--cal-muted)", fontWeight: 500 }}> {currentDate.getFullYear()}</span>}
        </h1>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {filters}
        <div role="group" aria-label="View" style={{ display: "inline-flex", padding: 3, borderRadius: 12, background: "var(--track)", gap: 2 }}>
          {(["day", "week", "month", "year", "agenda"] as CalendarViewType[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => onViewChange(v)}
              className="cal-focus"
              style={{
                height: 34, padding: "0 14px", borderRadius: 9, border: "none", font: "inherit", fontSize: 14, cursor: "pointer",
                ...(view === v
                  ? { background: "var(--raised)", color: "var(--cal-ink)", fontWeight: 600, boxShadow: "var(--raised-shadow)" }
                  : { background: "transparent", color: "var(--cal-ink-2)", fontWeight: 500 }),
              }}
            >
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        {newButton}
      </div>
    </div>
  );
}

/** Phones: the month and its arrows, then Today and the calendars menu. */
function PhoneHeader({ date, onPrev, onNext, onToday, filters, list, onListChange }: {
  date: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  filters?: React.ReactNode;
  list: boolean;
  onListChange: (list: boolean) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.1, fontWeight: 650, letterSpacing: "-.02em" }}>
          {MONTH_NAMES[date.getMonth()]}
          <span style={{ color: "var(--cal-muted)", fontWeight: 500 }}> {date.getFullYear()}</span>
        </h1>
        <div style={{ display: "inline-flex" }}>
          <button type="button" aria-label="Previous month" onClick={onPrev} className="cal-btn" style={{ width: 44, height: 40, padding: 0, borderRadius: "12px 0 0 12px" }}>
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>
          <button type="button" aria-label="Next month" onClick={onNext} className="cal-btn" style={{ width: 44, height: 40, padding: 0, borderRadius: "0 12px 12px 0", marginLeft: -1 }}>
            <ChevronRight className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
      {/* Wraps on the narrowest phones (320px), where the four don't fit on a line. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <button type="button" onClick={onToday} className="cal-btn" style={{ height: 40, padding: "0 14px", fontWeight: 600, fontSize: 14 }}>Today</button>
        {filters}
        <div role="group" aria-label="View" style={{ marginLeft: "auto", display: "inline-flex", padding: 3, borderRadius: 12, background: "var(--track)" }}>
          {[false, true].map((l) => (
            <button
              key={String(l)}
              type="button"
              aria-pressed={list === l}
              onClick={() => onListChange(l)}
              className="cal-focus"
              style={{
                height: 40, padding: "0 14px", borderRadius: 9, border: "none", font: "inherit", fontSize: 13, cursor: "pointer",
                ...(list === l
                  ? { background: "var(--raised)", color: "var(--cal-ink)", fontWeight: 600, boxShadow: "var(--raised-shadow)" }
                  : { background: "transparent", color: "var(--cal-ink-2)", fontWeight: 500 }),
              }}
            >
              {l ? "List" : "Month"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Root ─────────────────────────────────────────────────────────────────────
export default function CalendarWidget({
  loading,
  failed,
  events = [],
  tasks = [],
  inspections = [],
  shiftSchedule = [],
  userWatch,
  currentDate,
  onDateChange,
  view,
  onViewChange,
  onSlotClick,
  onDayOpen,
  onEventClick,
  pendingSlot,
  filters,
  newButton,
  riding,
  myDays,
  onMyDayClick,
}: CalendarWidgetProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const items = buildItems(events, tasks, inspections);

  // Open Day/Week at 07:00, or around now later in the day.
  useEffect(() => {
    if ((view === "day" || view === "week") && scrollRef.current) {
      const h = new Date().getHours();
      scrollRef.current.scrollTop = (h > 14 ? h - 6 : 7) * HOUR_PX;
    }
  }, [view]);

  const navigate = (dir: -1 | 1) => {
    const d = new Date(currentDate);
    if (view === "day") d.setDate(d.getDate() + dir);
    else if (view === "week") d.setDate(d.getDate() + 7 * dir);
    else if (view === "agenda") d.setDate(d.getDate() + AGENDA_DAYS * dir);
    else if (view === "month") d.setMonth(d.getMonth() + dir, 1);
    else d.setFullYear(d.getFullYear() + dir);
    onDateChange(d);
  };
  const toDay = (d: Date) => { onDateChange(d); onViewChange("day"); };
  const phoneList = view === "agenda";
  // Phones: arrows step a month, or six weeks in the list.
  const shiftMonth = (dir: -1 | 1) => {
    if (phoneList) return navigate(dir);
    const d = new Date(currentDate); d.setMonth(d.getMonth() + dir, 1); onDateChange(d);
  };

  // ← / → step through days, weeks, months or years — not while typing or
  // with a form or menu open.
  const navRef = useRef(navigate);
  navRef.current = navigate;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      navRef.current(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <RidingContext.Provider value={riding ?? null}>
    <MyDaysContext.Provider value={myDays ?? null}>
    <MyDayOpenContext.Provider value={onMyDayClick ?? null}>
    <div className="cal-ui" style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      {/* ── Phone: the month, then the picked day ── */}
      <div className="flex flex-col gap-3 md:hidden">
        <PhoneHeader
          date={currentDate}
          onPrev={() => shiftMonth(-1)}
          onNext={() => shiftMonth(1)}
          onToday={() => onDateChange(new Date())}
          filters={filters}
          list={phoneList}
          onListChange={(l) => onViewChange(l ? "agenda" : "month")}
        />
        {phoneList ? (
          <AgendaView
            phone
            loading={loading}
            failed={failed}
            start={currentDate}
            items={items}
            shiftSchedule={shiftSchedule}
            userWatch={userWatch}
            onEventClick={onEventClick}
            onDayClick={(d) => { onDateChange(d); onViewChange("month"); }}
          />
        ) : (
          <>
            <MobileMonth
              date={currentDate}
              items={items}
              shiftSchedule={shiftSchedule}
              userWatch={userWatch}
              selectedDay={currentDate}
              onDaySelect={onDateChange}
            />
            <MobileAgenda
              loading={loading}
              failed={failed}
              date={currentDate}
              items={items}
              shiftSchedule={shiftSchedule}
              userWatch={userWatch}
              onEventClick={onEventClick}
            />
          </>
        )}
      </div>

      {/* ── Desktop ── */}
      <div className="hidden md:flex md:flex-col gap-4 min-w-0">
        <Toolbar
          view={view}
          currentDate={currentDate}
          onViewChange={onViewChange}
          onPrev={() => navigate(-1)}
          onNext={() => navigate(1)}
          onToday={() => onDateChange(new Date())}
          filters={filters}
          newButton={newButton}
        />
        {(view === "week" || view === "day") && (
          <TimeGridCard
            days={view === "week" ? getWeekDays(currentDate) : [startOfDay(currentDate)]}
            items={items}
            shiftSchedule={shiftSchedule}
            userWatch={userWatch}
            scrollRef={scrollRef}
            pendingSlot={pendingSlot}
            onSlotClick={onSlotClick}
            onEventClick={onEventClick}
            onDayClick={toDay}
          />
        )}
        {view === "month" && (
          <MonthView
            date={currentDate}
            items={items}
            shiftSchedule={shiftSchedule}
            userWatch={userWatch}
            onSlotClick={onSlotClick}
            onDayOpen={onDayOpen}
            onEventClick={onEventClick}
            onDayNavigate={toDay}
          />
        )}
        {view === "year" && (
          <YearView
            year={currentDate.getFullYear()}
            items={items}
            userWatch={userWatch}
            onMonthClick={(d) => { onDateChange(d); onViewChange("month"); }}
            onDayClick={toDay}
          />
        )}
        {view === "agenda" && (
          <AgendaView
            loading={loading}
            failed={failed}
            start={currentDate}
            items={items}
            shiftSchedule={shiftSchedule}
            userWatch={userWatch}
            onEventClick={onEventClick}
            onDayClick={onSlotClick}
            onDayOpen={onDayOpen}
          />
        )}
      </div>
    </div>
    </MyDayOpenContext.Provider>
    </MyDaysContext.Provider>
    </RidingContext.Provider>
  );
}
