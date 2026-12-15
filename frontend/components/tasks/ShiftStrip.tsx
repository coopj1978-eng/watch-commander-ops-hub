import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { chipDay, type StripShift } from "@/lib/shiftStrip";

// A row of every shift to scroll through (John, Dec 2026: "I need a way to
// scroll through each shift to see what we have that day"). Your own watch's
// shifts stand out; the one that's on now is marked; the board's own shift
// opens the live board, any other opens its plan.

interface Props {
  shifts: StripShift[];
  /** The chip shown as picked. */
  selectedKey: string | null;
  /** The shift running now. */
  nowKey: string;
  myWatch?: string | null;
  onSelect: (s: StripShift) => void;
  compact?: boolean;
}

export default function ShiftStrip({ shifts, selectedKey, nowKey, myWatch, onSelect, compact }: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const now = new Date();

  // Keep the picked shift in view (and start there).
  useEffect(() => {
    const row = rowRef.current;
    const chip = row?.querySelector<HTMLElement>(`[data-key="${selectedKey ?? nowKey}"]`);
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [selectedKey, nowKey]);

  const scrollBy = (dir: 1 | -1) => rowRef.current?.scrollBy({ left: dir * (rowRef.current.clientWidth * 0.7), behavior: "smooth" });
  const mine = (s: StripShift) => !!myWatch && (s.watch ?? "").toLowerCase() === myWatch.toLowerCase();

  const arrow = (dir: 1 | -1) => (
    <button
      type="button"
      aria-label={dir < 0 ? "Earlier shifts" : "Later shifts"}
      onClick={() => scrollBy(dir)}
      className="cal-btn"
      style={{ width: 36, height: 36, padding: 0, flex: "none", borderRadius: 12, justifyContent: "center" }}
    >
      {dir < 0 ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
    </button>
  );

  return (
    <nav aria-label="Shifts" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
      {!compact && arrow(-1)}
      <div
        ref={rowRef}
        role="group"
        aria-label="Pick a shift"
        style={{
          display: "flex", gap: 6, overflowX: "auto", scrollSnapType: "x proximity", flex: 1, minWidth: 0,
          padding: "2px 2px 6px", scrollbarWidth: "thin", WebkitOverflowScrolling: "touch",
        }}
      >
        {shifts.map((s) => {
          const picked = s.key === (selectedKey ?? nowKey);
          const isNow = s.key === nowKey;
          const own = mine(s);
          const past = now >= s.end;
          const Icon = s.type === "night" ? Moon : Sun;
          const tone = s.type === "night" ? "night" : "day";
          return (
            <button
              key={s.key}
              data-key={s.key}
              type="button"
              aria-pressed={picked}
              aria-label={`${chipDay(s.date, now)} ${s.type === "night" ? "night" : "day"} shift, ${s.watch ?? "no"} Watch${isNow ? ", on now" : ""}`}
              onClick={() => onSelect(s)}
              className="cal-focus"
              style={{
                flex: "none", scrollSnapAlign: "center", minWidth: compact ? 84 : 92, minHeight: 58, padding: "7px 8px",
                borderRadius: 14, font: "inherit", cursor: "pointer", textAlign: "left",
                display: "flex", flexDirection: "column", gap: 3,
                opacity: past && !picked ? 0.62 : 1,
                ...(picked
                  ? { background: "var(--cal-brand)", color: "var(--cal-on-brand)", border: "1px solid var(--cal-brand)", boxShadow: "0 6px 16px rgba(67,56,202,.28)" }
                  : own
                    ? { background: "var(--cal-brand-soft)", color: "var(--cal-ink)", border: "1px solid var(--cal-brand)" }
                    : { background: "var(--cal-surface)", color: "var(--cal-ink)", border: "1px solid var(--cal-line-2)" }),
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
                <span
                  aria-hidden
                  style={{
                    width: 18, height: 18, borderRadius: 6, display: "grid", placeItems: "center", flex: "none",
                    background: picked ? "var(--cal-on-brand-soft)" : `var(--cal-${tone}-bg)`, color: picked ? "inherit" : `var(--cal-${tone}-fg)`,
                  }}
                >
                  <Icon className="h-3 w-3" strokeWidth={2.4} />
                </span>
                {chipDay(s.date, now)}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: own || picked ? 700 : 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {s.watch ?? "—"}
                </span>
                {isNow && (
                  <span
                    className="cal-mono"
                    style={{
                      flex: "none", fontSize: 9, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
                      padding: "1px 5px", borderRadius: 6,
                      background: picked ? "var(--cal-on-brand)" : "var(--cal-brand)", color: picked ? "var(--cal-brand)" : "var(--cal-on-brand)",
                    }}
                  >
                    Now
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {!compact && arrow(1)}
    </nav>
  );
}
