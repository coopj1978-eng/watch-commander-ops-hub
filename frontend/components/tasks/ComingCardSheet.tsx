import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Circle, Clock, ExternalLink, Link2, X } from "lucide-react";
import { LineLinkText } from "@/components/tasks/LineEditInput";
import { taskLinks } from "@/lib/taskLinks";
import { useIsPhone } from "@/lib/taskUi";
import type { task } from "~backend/client";

// A card still to come, opened from a shift looked at ahead (John, Dec 2026:
// "we should be able to view all the upcoming tasks we require"): what it will
// hold, read-only, and when it comes up on the board to be ticked off.

interface Props {
  item: task.PlanItem | null;
  /** The shift it's for, e.g. "White Watch · Tuesday 22 December · Night". */
  shiftLabel: string;
  /** What kind of card, e.g. "Every shift" or "Weekly routine · White Watch". */
  kindLabel: string;
  onClose: () => void;
}

const KIND: Record<string, string> = { check: "Station check", routine: "Weekly routine", reference: "Reference card" };

const ukTime = (d: string | Date) =>
  new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const ukDay = (d: string | Date) =>
  new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });

/** "16:00 on Tue 22 Dec", the time set in figures. */
function At({ d, strong }: { d: string | Date; strong?: boolean }) {
  return (
    <>
      <span className="cal-mono" style={{ fontWeight: strong ? 600 : undefined }}>{ukTime(d)}</span> on {ukDay(d)}
    </>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function ComingCardSheet({ item, shiftLabel, kindLabel, onClose }: Props) {
  const isPhone = useIsPhone();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const open = !!item?.preview;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onCloseRef.current(); return; }
      // Keep Tab inside the sheet while it's open.
      if (e.key !== "Tab" || !dialogRef.current) return;
      const els = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialogRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); opener?.focus?.({ preventScroll: true }); };
  }, [open]);

  if (!item?.preview) return null;
  const p = item.preview;
  const links = taskLinks(p.links);
  const upAlready = new Date(p.comes_up_at).getTime() <= Date.now();

  return createPortal(
    <div className="cal-ui" style={{ position: "fixed", inset: 0, zIndex: 60, display: "grid", placeItems: isPhone ? "end stretch" : "center", padding: isPhone ? 0 : 20 }}>
      <div onClick={onClose} aria-hidden="true" style={{ position: "absolute", inset: 0, background: "var(--cal-scrim)" }} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          position: "relative", width: isPhone ? "100%" : "min(560px, 100%)", maxHeight: isPhone ? "88dvh" : "calc(100dvh - 40px)",
          display: "flex", flexDirection: "column", background: "var(--cal-surface)", color: "var(--cal-ink)", outline: "none",
          borderRadius: isPhone ? "28px 28px 0 0" : 26, boxShadow: "var(--cal-pop)", overflow: "hidden",
        }}
      >
        {isPhone && (
          <div aria-hidden="true" style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}>
            <span style={{ width: 40, height: 5, borderRadius: 3, background: "var(--cal-line-2)" }} />
          </div>
        )}

        <header style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: isPhone ? "10px 18px 12px" : "22px 24px 14px" }}>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="cal-mono" style={{ fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--cal-muted)" }}>
              Coming up · {KIND[item.kind] ?? "Card"}
            </span>
            <h2 id={titleId} style={{ margin: 0, fontSize: isPhone ? 21 : 24, fontWeight: 600, letterSpacing: "-.01em", lineHeight: 1.2, overflowWrap: "anywhere" }}>
              {item.title}
            </h2>
            <span style={{ fontSize: 13, color: "var(--cal-ink-2)" }}>
              {shiftLabel}{kindLabel ? ` · ${kindLabel}` : ""}
            </span>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="cal-btn" style={{ width: 40, height: 40, padding: 0, flex: "none" }}>
            <X className="h-4 w-4" />
          </button>
        </header>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: isPhone ? "0 18px max(20px, env(safe-area-inset-bottom))" : "0 24px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", borderRadius: 14, background: "var(--cal-surface-2)" }}>
            <Clock aria-hidden="true" className="h-[18px] w-[18px]" style={{ flex: "none", marginTop: 1, color: "var(--cal-muted)" }} />
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>
              {upAlready
                ? <>It's due on the board now. Go back to the board to tick it off.</>
                : <>Comes up on the board at <At d={p.comes_up_at} strong />, ready to tick off from then.</>}
              {item.due_at && (
                <span style={{ display: "block", color: "var(--cal-ink-2)", marginTop: 2 }}>
                  To be done by <At d={item.due_at} />.
                </span>
              )}
            </p>
          </div>

          {p.description && (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{p.description}</p>
          )}

          <section aria-labelledby={`${titleId}-list`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <h3 id={`${titleId}-list`} style={{ margin: 0, fontSize: 14, fontWeight: 700, display: "flex", justifyContent: "space-between" }}>
              Checklist
              <span className="cal-mono" style={{ fontSize: 12, fontWeight: 600, color: "var(--cal-muted)" }}>{p.checklist.length}</span>
            </h3>
            {p.checklist.length === 0 ? (
              <span style={{ fontSize: 13, color: "var(--cal-muted)" }}>Nothing listed on this card.</span>
            ) : (
              <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
                {p.checklist.map((line, i) => (
                  <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 2px", borderTop: i ? "1px solid var(--cal-line)" : undefined, fontSize: 14 }}>
                    <Circle aria-hidden="true" className="h-[18px] w-[18px]" style={{ flex: "none", marginTop: 1, color: "var(--cal-line-2)" }} />
                    {line.url
                      ? <LineLinkText label={line.label} url={line.url} />
                      : <span style={{ flex: 1, minWidth: 0, lineHeight: 1.35, overflowWrap: "anywhere" }}>{line.label}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {links.length > 0 && (
            <section aria-labelledby={`${titleId}-links`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h3 id={`${titleId}-links`} style={{ margin: 0, fontSize: 14, fontWeight: 700, display: "flex", justifyContent: "space-between" }}>
                Links
                <span className="cal-mono" style={{ fontSize: 12, fontWeight: 600, color: "var(--cal-muted)" }}>{links.length}</span>
              </h3>
              {links.map((l) => (
                <a
                  key={l.index}
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cal-focus"
                  style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, padding: "8px 12px", borderRadius: 12, border: "1px solid var(--cal-line)", color: "var(--cal-ink)", textDecoration: "none" }}
                >
                  <Link2 aria-hidden="true" className="h-4 w-4" style={{ flex: "none", color: "var(--cal-muted)" }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{l.label}</span>
                  <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" style={{ flex: "none", color: "var(--cal-muted)" }} />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ))}
            </section>
          )}

          <p style={{ margin: 0, fontSize: 12, color: "var(--cal-muted)" }}>
            View only. The lines can be ticked once the card is on the board.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
