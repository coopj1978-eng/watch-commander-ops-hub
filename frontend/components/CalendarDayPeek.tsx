import { useRef } from "react";
import { ChevronRight, X } from "lucide-react";
import type { CalendarEvent } from "~backend/calendar/types";
import { cn } from "@/lib/utils";
import { usePanelKeys } from "@/lib/usePanelKeys";
import { calKey, myDayText, type CalendarDayOpen, type CalendarItem } from "./CalendarWidget";
import { newItemsFor, type NewKind } from "./CalendarNewMenu";

// Click a day on the calendar and this card shows the day first (John, Nov
// 2026: "bring up all the events on that day and the option to add") —
// everything on it, each opening its own card, then the same choices as the
// "New" button, already set to that day.

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** When it is on this day: "All day", "09:00–11:00", "18:00 →", "until 08:00". */
function whenOn(item: CalendarItem, day: Date): string {
  if (item.allDay) return "All day";
  const starts = sameDay(item.startTime, day), ends = sameDay(item.endTime, day);
  if (starts && ends) return `${hhmm(item.startTime)}–${hhmm(item.endTime)}`;
  if (starts) return `${hhmm(item.startTime)} →`;
  if (ends) return `until ${hhmm(item.endTime)}`;
  return "All day";
}

/** All-day first, then by the clock. */
const dayOrder = (a: CalendarItem, b: CalendarItem) =>
  Number(b.allDay) - Number(a.allDay) || a.startTime.getTime() - b.startTime.getTime() || a.title.localeCompare(b.title);

export default function CalendarDayPeek({
  day, isManager, style, loading, failed, onClose, onOpenItem, onOpenBooking, onAdd,
}: {
  day: CalendarDayOpen;
  isManager: boolean;
  style: React.CSSProperties;
  /** Whether what's on has come yet, so an empty day isn't called empty too soon. */
  loading: boolean;
  failed: boolean;
  onClose: () => void;
  onOpenItem: (item: CalendarItem) => void;
  /** Your own booking behind the "You're in / You're off" line, if it has one. */
  onOpenBooking?: () => void;
  onAdd: (kind: NewKind) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelKeys(panel, true, onClose);
  const { date, shift, note } = day;
  const items = [...day.items].sort(dayOrder);
  const title = date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const shiftText = !shift
    ? null
    : shift.isLeave
    ? "Leave"
    : `${shift.shiftType}${shift.startTime ? `, ${shift.startTime}–${shift.endTime}` : ""}`;
  const label: React.CSSProperties = {
    margin: 0, fontSize: 11.5, fontWeight: 600, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--cal-muted)",
  };
  // One column that can't grow past the card, so a long title wraps instead of
  // pushing the card sideways (John, Dec 2026: nine inspections on one day).
  const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 2 };
  const rowBtn: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 44, padding: "6px 8px", border: "none",
    borderRadius: 12, background: "transparent", font: "inherit", color: "var(--cal-ink)", textAlign: "left", cursor: "pointer",
  };

  return (
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} style={{ ...style, display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={label}>{date.toLocaleDateString("en-GB", { weekday: "long" })}</p>
          <h2 style={{ margin: "4px 0 0", fontSize: 19, lineHeight: 1.25, fontWeight: 650, letterSpacing: "-.01em" }}>{title}</h2>
          {shiftText && (
            <p
              className="cal-mono"
              style={{
                margin: "6px 0 0", fontSize: 12.5, color: "var(--cal-ink-2)",
                // Your watch is on, but you're not.
                ...(note?.state === "off" ? { textDecoration: "line-through", opacity: 0.6 } : {}),
              }}
            >
              {shiftText}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="cal-btn tap"
          style={{ width: 36, height: 36, padding: 0, borderRadius: 10, flex: "none", border: "none", background: "var(--cal-surface-2)" }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* ── What's on ── */}
      <div>
        <p style={{ ...label, marginBottom: 4 }}>On this day</p>
        {!note && items.length === 0 && (
          <p style={{ margin: 0, padding: "6px 8px", fontSize: 13.5, color: "var(--cal-muted)" }}>{loading ? "Still loading…" : failed ? "What's on didn't load." : "Nothing on this day yet."}</p>
        )}
        <ul style={list}>
          {note && (
            <li>
              {onOpenBooking && (note.bookingId != null || note.rosterId != null) ? (
                <button type="button" onClick={onOpenBooking} className="cal-focus tc-check" style={rowBtn} title={note.state === "maybe" ? "Open to confirm or change it" : "Open the booking to change or delete it"}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, flex: "none", boxSizing: "border-box", ...(note.tone === "maybe" ? { background: "var(--cal-maybe-bg)", border: "1px dashed var(--cal-orange-dot)" } : { background: note.tone ? `var(--cal-${note.tone}-dot)` : "var(--cal-personal-dot)" }) }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600 }}>{myDayText(note, date)}</span>
                  <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "var(--cal-muted)" }} />
                </button>
              ) : (
                <p style={{ ...rowBtn, margin: 0, cursor: "default" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, flex: "none", background: "var(--cal-personal-dot)" }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600 }}>{myDayText(note, date)}</span>
                </p>
              )}
            </li>
          )}
          {items.map((it) => {
            const cancelled = !!(it.type === "event" || it.type === "training" ? (it.data as CalendarEvent).cancelled_at : null);
            return (
              <li key={`${it.type}-${it.id}`}>
                <button type="button" onClick={() => onOpenItem(it)} className="cal-focus tc-check" style={{ ...rowBtn, alignItems: "flex-start", padding: "8px 8px" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, flex: "none", marginTop: 4, background: `var(--cal-${calKey(it)}-dot)` }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span
                      style={{
                        display: "block", fontSize: 13.5, fontWeight: 600, lineHeight: 1.35, overflowWrap: "anywhere",
                        ...(cancelled ? { textDecoration: "line-through", color: "var(--cal-muted)" } : {}),
                      }}
                    >
                      {it.type === "task" ? it.title.replace(/^Task: /, "") : it.title}
                    </span>
                    <span className="cal-mono" style={{ display: "block", marginTop: 2, fontSize: 11.5, color: "var(--cal-muted)" }}>
                      {whenOn(it, date)}{cancelled ? ", cancelled" : ""}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0" style={{ alignSelf: "center", color: "var(--cal-muted)" }} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* ── Add: the same choices as "New", on this day ── */}
      <div style={{ borderTop: "1px solid var(--cal-line)", paddingTop: 12 }}>
        <p style={{ ...label, marginBottom: 4 }}>Add to this day</p>
        <ul style={list}>
          {newItemsFor(isManager).map(({ kind, label: name, hint, Icon, tint }) => (
            <li key={kind}>
              <button type="button" onClick={() => onAdd(kind)} className="cal-focus tc-check" style={rowBtn}>
                <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", tint)}>
                  <Icon className="h-4 w-4" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13.5, fontWeight: 600 }}>{name}</span>
                  <span style={{ display: "block", fontSize: 12, color: "var(--cal-muted)" }}>{hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
