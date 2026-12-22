import { ReferenceHeader, RoutineHeader } from "@/components/tasks/RoutineHeader";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowRightLeft, CalendarDays, Check, ChevronRight, ClipboardCheck, ExternalLink, History, Link2, MoreHorizontal, Repeat, type LucideIcon } from "lucide-react";
import { LineLinkText } from "@/components/tasks/LineEditInput";
import { carriedOver } from "@/lib/shiftPlan";
import { ukParts } from "@/lib/shiftStrip";
import { taskLinks } from "@/lib/taskLinks";
import { usePanelKeys } from "@/lib/usePanelKeys";
import type { Task, TaskColumn, TaskPriority } from "~backend/task/types";
import { getCoverStyle, getLabelById, isPictureCover } from "@/lib/taskLabels";
import { ChecklistBar, DueChip, Initials, LabelTag, OnlyYouTag, PriorityChip, initialsOf, personTint, priorityKey, priorityLabel, tickTime, useIsPhone } from "@/lib/taskUi";

// Board card in the Claude Design Tasks layout: label tags + ⋯ menu on top,
// priority dot and title, checklist bar, then due / priority / initials.
// Open cards show their checklist so it can be ticked straight from the
// board (Nov 2026), with who ticked each item.

interface TaskCardProps {
  task: Task;
  onChecklistToggle?: (taskId: number, itemId: string, completed: boolean) => void;
  onTitleEdit?: (taskId: number, newTitle: string) => void;
  onClick?: () => void;
  compact?: boolean;
  isDark?: boolean;
  userMap?: Record<string, { initials: string; colour: string }>;
  /** ⋯ menu actions — the menu only shows when onMove is given. */
  columns?: TaskColumn[];
  /** Card count per column ("4" or "4/3" with a WIP limit) for the phone "Move to…" list. */
  columnCounts?: Record<string, string>;
  onMove?: (statusKey: string) => void;
  onSetPriority?: (priority: TaskPriority) => void;
  onDelete?: () => void;
  /** Start of the shift being shown — earlier unfinished tasks show "Carried from …". */
  shiftStart?: string;
}

const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "High", label: "High" },
  { value: "Med", label: "Medium" },
  { value: "Low", label: "Low" },
];

type MenuProps = {
  task: Task;
  columns: TaskColumn[];
  columnCounts?: Record<string, string>;
  onOpen?: () => void;
  onMove: (statusKey: string) => void;
  onSetPriority?: (priority: TaskPriority) => void;
  onDelete?: () => void;
};

/** Phone: the ⋯ actions as a bottom sheet (Open, Move to…, Set priority, Delete, Cancel). */
function CardActionSheet({ task, columns, columnCounts, onOpen, onMove, onSetPriority, onDelete, onClose }: MenuProps & { onClose: () => void }) {
  const [priorityOpen, setPriorityOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  usePanelKeys(panel, true, onClose);
  const item: React.CSSProperties = {
    height: 52, border: "none", background: "transparent", borderRadius: 12, textAlign: "left", padding: "0 12px",
    font: "inherit", fontSize: 16, color: "var(--cal-ink)", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", width: "100%",
  };
  const act = (fn?: () => void) => () => { onClose(); fn?.(); };

  return createPortal(
    // Portal content still bubbles React events to the card — stop them here.
    <div className="cal-ui" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ position: "fixed", inset: 0, zIndex: 50 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "var(--cal-scrim)" }} />
      <section
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Actions for ${task.title}`}
        // web-design-ok: the sheet itself takes the keyboard as it opens; a ring round all of it says nothing
        className="outline-none [&>*]:shrink-0"
        style={{
          position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "88dvh", overflowY: "auto", background: "var(--cal-surface)",
          borderRadius: "28px 28px 0 0", padding: "10px 16px calc(20px + env(safe-area-inset-bottom))",
          display: "flex", flexDirection: "column", gap: 4, boxShadow: "var(--cal-pop)",
        }}
      >
        <span aria-hidden style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, background: "var(--cal-line-2)", marginBottom: 10 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 8px 12px", borderBottom: "1px solid var(--cal-line)" }}>
          <span style={{ width: 9, height: 9, borderRadius: "50%", flex: "none", background: `var(--cal-${priorityKey(task.priority)}-dot)` }} />
          <span style={{ fontSize: 16, fontWeight: 600, flex: 1, minWidth: 0 }}>{task.title}</span>
          {task.due_at && <DueChip task={task} />}
        </div>
        {onOpen && <button type="button" className="cal-focus" style={item} onClick={act(onOpen)}>Open</button>}
        <div role="radiogroup" aria-label="Move to" style={{ display: "flex", flexDirection: "column", padding: 6, borderRadius: 16, background: "var(--cal-surface-2)" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--cal-muted)", letterSpacing: ".06em", textTransform: "uppercase", padding: "8px 10px 4px" }}>Move to…</span>
          {columns.map((c) => {
            const on = c.status_key === task.status;
            const count = columnCounts?.[c.status_key];
            const [n, limit] = (count ?? "").split("/").map(Number);
            const over = !!limit && n > limit;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                className="cal-focus"
                onClick={act(on ? undefined : () => onMove(c.status_key))}
                style={{ ...item, ...(on ? { background: "var(--raised)", fontWeight: 600, boxShadow: "var(--raised-shadow)" } : {}) }}
              >
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: c.color, flex: "none" }} />
                {c.name}
                {count && (
                  <span className="cal-mono" style={{ marginLeft: "auto", fontSize: 12, padding: "2px 7px", borderRadius: 7, ...(over ? { background: "var(--cal-danger-bg)", color: "var(--cal-danger-fg)" } : { background: "var(--cal-surface-2)", color: "var(--cal-ink-2)" }) }}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {onSetPriority && (
          <>
            <button type="button" className="cal-focus" style={item} aria-expanded={priorityOpen} onClick={() => setPriorityOpen(!priorityOpen)}>
              Set priority<span style={{ marginLeft: "auto", fontSize: 13, color: "var(--cal-muted)" }}>{priorityLabel(task.priority)}</span>
            </button>
            {priorityOpen && (
              <div role="radiogroup" aria-label="Priority" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6, padding: "0 6px 6px" }}>
                {PRIORITIES.map((p) => {
                  const on = p.value === task.priority;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className="cal-focus"
                      onClick={act(on ? undefined : () => onSetPriority(p.value))}
                      style={{
                        height: 44, borderRadius: 12, font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        border: on ? "2px solid var(--cal-ink)" : "1px solid var(--cal-line-2)",
                        background: `var(--cal-${priorityKey(p.value)}-bg)`, color: `var(--cal-${priorityKey(p.value)}-fg)`,
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
        {onDelete && (
          <button type="button" className="cal-focus" style={{ ...item, fontWeight: 600, color: "var(--cal-danger-fg)" }} onClick={act(onDelete)}>Delete</button>
        )}
        <button
          type="button"
          className="cal-focus"
          onClick={onClose}
          style={{ height: 52, borderRadius: 14, border: "1px solid var(--cal-line-2)", background: "var(--cal-surface)", color: "var(--cal-ink)", font: "inherit", fontSize: 16, fontWeight: 500, marginTop: 4, cursor: "pointer" }}
        >
          Cancel
        </button>
      </section>
    </div>,
    document.body
  );
}

/** How big the card's "…" button is. */
const menuSizeFor = (isPhone: boolean) => (isPhone ? 36 : 28);

function CardMenu(props: MenuProps) {
  const { task, columns, onOpen, onMove, onSetPriority, onDelete } = props;
  const isPhone = useIsPhone();
  const [sheetOpen, setSheetOpen] = useState(false);
  // "Move to column…" and "Set priority" open in place (easier on a phone than fly-outs).
  const [section, setSection] = useState<"move" | "priority" | null>(null);
  const toggle = (e: Event, s: "move" | "priority") => { e.preventDefault(); setSection(section === s ? null : s); };
  const chevron = (open: boolean) => (
    <ChevronRight className="h-3.5 w-3.5" style={{ marginLeft: "auto", transform: open ? "rotate(90deg)" : undefined, transition: "transform .15s" }} />
  );

  const triggerStyle: React.CSSProperties = {
    marginLeft: "auto", width: menuSizeFor(isPhone), height: menuSizeFor(isPhone), borderRadius: isPhone ? 10 : 8, border: "none",
    background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", flex: "none", padding: 0,
  };

  // Phones get a bottom sheet, opened on a full tap (Radix opens on pointer-down,
  // which would let the same tap land on the sheet's backdrop and close it).
  if (isPhone) {
    return (
      <>
        <button
          type="button"
          aria-label="Card actions"
          aria-haspopup="dialog"
          className="cal-focus"
          onClick={(e) => { e.stopPropagation(); setSheetOpen(true); }}
          onKeyDown={(e) => e.stopPropagation()}
          style={triggerStyle}
        >
          <MoreHorizontal className="h-[18px] w-[18px]" />
        </button>
        {sheetOpen && <CardActionSheet {...props} onClose={() => setSheetOpen(false)} />}
      </>
    );
  }

  return (
    <Menu.Root onOpenChange={(open) => { if (!open) setSection(null); }}>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label="Card actions"
          className="cal-focus"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          style={triggerStyle}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        {/* Portal content still bubbles React events to the card — stop them. */}
        <Menu.Content
          align="end"
          sideOffset={4}
          collisionPadding={12}
          className="cal-menu"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {onOpen && <Menu.Item className="cal-menu-item" onSelect={onOpen}>Open</Menu.Item>}

          <Menu.Item className="cal-menu-item" aria-expanded={section === "move"} onSelect={(e) => toggle(e, "move")}>
            Move to column…{chevron(section === "move")}
          </Menu.Item>
          {section === "move" && (
            <Menu.RadioGroup value={task.status} onValueChange={onMove}>
              {columns.map((c) => (
                <Menu.RadioItem key={c.id} value={c.status_key} className="cal-menu-item cal-menu-sub">
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color, flex: "none" }} />
                  {c.name}
                  <Menu.ItemIndicator style={{ marginLeft: "auto", display: "flex" }}>
                    <Check className="h-3.5 w-3.5" style={{ color: "var(--cal-brand-text)" }} />
                  </Menu.ItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          )}

          {onSetPriority && (
            <>
              <Menu.Item className="cal-menu-item" aria-expanded={section === "priority"} onSelect={(e) => toggle(e, "priority")}>
                Set priority{chevron(section === "priority")}
              </Menu.Item>
              {section === "priority" && (
                <Menu.RadioGroup value={task.priority} onValueChange={(v) => onSetPriority(v as TaskPriority)}>
                  {PRIORITIES.map((p) => (
                    <Menu.RadioItem key={p.value} value={p.value} className="cal-menu-item cal-menu-sub">
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: `var(--cal-${priorityKey(p.value)}-dot)`, flex: "none" }} />
                      {p.label}
                      <Menu.ItemIndicator style={{ marginLeft: "auto", display: "flex" }}>
                        <Check className="h-3.5 w-3.5" style={{ color: "var(--cal-brand-text)" }} />
                      </Menu.ItemIndicator>
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              )}
            </>
          )}

          {onDelete && (
            <>
              <Menu.Separator className="cal-menu-sep" />
              <Menu.Item className="cal-menu-item cal-menu-danger" onSelect={onDelete}>Delete</Menu.Item>
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

const FREQ_LABEL: Record<string, string> = {
  shift: "Every shift", routine: "Weekly routine", daily: "Daily", weekly: "Weekly", fortnightly: "Fortnightly",
  monthly: "Monthly", quarterly: "Quarterly", annual: "Annual", repeat: "Repeating",
};

export const tagStyle = (bg: string, fg: string): React.CSSProperties => ({
  display: "inline-flex", alignItems: "center", gap: 5, height: 22, padding: "0 8px", borderRadius: 7,
  fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", background: bg, color: fg,
});

/** When a station check came up on the board: its shift's start, though it's made a little before. */
const cameUp = (task: Task & { available_at?: string | Date | null }) => new Date(task.available_at ?? task.created_at);

/** What the card is on the shift board: a station check, carried over, or from the calendar. */
export function ShiftTag({ task, shiftStart }: { task: Task & { kind?: string; check_freq?: string; handover_from?: string; reference_no?: number }; shiftStart?: string }) {
  const due = task.due_at ? new Date(task.due_at) : null;
  // Left over from an earlier shift. Not said of a job due between now and a
  // shift looked at ahead: that one's just due.
  const late = task.status !== "Done" && carriedOver(task.due_at, shiftStart);
  const short = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  if (task.kind === "handover") {
    return (
      <>
        <span style={tagStyle("var(--cal-insp-bg)", "var(--cal-insp-fg)")} title="Handed over by an earlier shift — stays until someone does it">
          <ArrowRightLeft className="h-3 w-3" /> Handover{task.handover_from ? ` · ${task.handover_from}` : ""}
        </span>
        {late && <span className="cal-mono" style={tagStyle("var(--cal-surface-2)", "var(--cal-ink-2)")}>Waiting since {short(due!)}</span>}
      </>
    );
  }
  if (task.kind === "check") {
    const long = ["weekly", "fortnightly", "monthly", "quarterly", "annual"].includes(task.check_freq ?? "");
    // A reference card is due when its tour's 2nd Night ends (08:00 the day
    // after), so it's dated by that night; one not done stays until it is.
    const carried = task.reference_no != null && late;
    return (
      <>
        <span style={tagStyle("var(--cal-brand-soft)", "var(--cal-brand-text)")}>
          <ClipboardCheck className="h-3 w-3" /> Station check · {FREQ_LABEL[task.check_freq ?? ""] ?? "Repeating"}
        </span>
        {carried ? (
          <span style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")} title="Not done on its tour — it stays on the board until it is">
            <Repeat className="h-3 w-3" /> Carried from {short(cameUp(task))}
          </span>
        ) : long && due && task.status !== "Done" && (
          <span className="cal-mono" style={tagStyle("var(--cal-surface-2)", "var(--cal-ink-2)")}>
            Due by {short(new Date(due.getTime() - (task.reference_no != null ? 14 * 3_600_000 : 60_000)))}
          </span>
        )}
      </>
    );
  }
  if (late) {
    return (
      <span style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")} title="Not finished on an earlier shift">
        <History className="h-3 w-3" /> Carried from {short(due!)}
      </span>
    );
  }
  if (task.kind === "calendar") {
    // With its day when it isn't the one this shift starts on.
    const day = due && shiftStart && ukParts(due).date !== ukParts(new Date(shiftStart)).date ? ` · ${short(due)}` : "";
    const time = due && (due.getHours() || due.getMinutes()) ? ` · ${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}` : "";
    return (
      <span style={tagStyle("var(--cal-watch-bg)", "var(--cal-watch-fg)")}>
        <CalendarDays className="h-3 w-3" /> Calendar{day}{time}
      </span>
    );
  }
  return null;
}

/** A routine card stays with its watch while it isn't done; this says since when. */
export function routineCarriedTag(task: Task & { routine_slot?: string; routine_rule?: string; available_at?: string | Date | null }, shiftStart?: string): React.ReactNode {
  if (!task.routine_slot || task.routine_slot === "every" || task.status === "Done" || !shiftStart) return null;
  const up = cameUp(task);
  if (up.getTime() >= Math.min(new Date(shiftStart).getTime(), Date.now())) return null;
  return (
    <span
      style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")}
      title={`Not done yet — it stays on this watch's board until it is${task.routine_rule === "weekly" ? ", or until their 2nd Night ends" : ""}`}
    >
      <Repeat className="h-3 w-3" /> Carried from {up.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
    </span>
  );
}

/** What's across the top of a card: its day or reference header, its own picture, or a thin band of its colour. */
export function cardTop(task: Task): { header: React.ReactNode; picture?: React.CSSProperties; band: string | null } {
  const t = task as Task & {
    kind?: string; cover_colour?: string; routine_slot?: string; routine_rule?: string;
    reference_no?: number; reference_cadence?: string; reference_period?: string;
  };
  const isCheck = t.kind === "check";
  // A routine or reference card keeps its header words over its own cover.
  const header = isCheck && t.routine_slot
    ? <RoutineHeader slot={t.routine_slot} rule={t.routine_rule} name={t.title} cover={t.cover_colour} />
    : isCheck && t.reference_no != null
    ? <ReferenceHeader refNo={t.reference_no} cadence={t.reference_cadence} period={t.reference_period} cover={t.cover_colour} />
    : null;
  const own = header ? undefined : getCoverStyle(t.cover_colour);
  // A picture keeps its full cover. A colour on its own is a thin band along
  // the top edge (Dec 2026, John's UI review): it still marks the card without
  // taking a block of the column. Drawn as a background layer so it follows
  // the card's rounded corners.
  const picture = own && isPictureCover(t.cover_colour) ? own : undefined;
  const band = own && !picture
    ? (own.background.includes("gradient(") ? own.background : `linear-gradient(${own.background}, ${own.background})`)
    : null;
  return { header, picture, band };
}

/** The page a reference / all-watches card is about, e.g. the shared targets spreadsheet. */
export function cardPage(task: Task): { href: string; label: string } | null {
  const { kind, link_url: href } = task as Task & { kind?: string; link_url?: string };
  if (kind !== "check" || !href || !/^https:\/\//i.test(href)) return null;
  return { href, label: /\.xlsx?\b|:x:|excel|spreadsheets/i.test(href) ? "Open spreadsheet" : "Open link" };
}

/** A link on a card: opens in a new tab, without opening the card. */
export function CardLink({ href, icon: Icon, full, children }: { href: string; icon: LucideIcon; /** On a full-size card: a full-size button on a touch screen. */ full?: boolean; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={href}
      className={`cal-focus min-h-8 ${full ? "pointer-coarse:min-h-11" : ""}`}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", padding: "5px 10px", borderRadius: 9,
        fontSize: full ? 13 : 12.5, fontWeight: 600, color: "var(--cal-brand-text)", background: "var(--cal-brand-soft)", textDecoration: "none",
      }}
    >
      <Icon className="h-3.5 w-3.5" style={{ flex: "none" }} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{children}</span>
    </a>
  );
}

const CHECKLIST_SHOWN = 5;

/** A tick box. Shut: there to be seen, but not open for ticking yet. */
export function TickBox({ done, shut, size = 18 }: { done?: boolean; shut?: boolean; size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size, height: size, borderRadius: size / 3, flex: "none", display: "grid", placeItems: "center", transition: "background-color .12s",
        ...(done ? { background: "var(--cal-brand)" }
          : { boxShadow: "inset 0 0 0 1.5px var(--cal-line-2)", background: shut ? "var(--cal-surface-3)" : "var(--cal-surface)" }),
      }}
    >
      {done && <Check style={{ width: size * 0.66, height: size * 0.66 }} strokeWidth={3.4} color="var(--cal-on-brand)" />}
    </span>
  );
}

/** The card's checklist, tickable in place; ticked items show who and when. */
export function CardChecklist({ task, onToggle, full, shut }: {
  task: Pick<Task, "checklist">;
  onToggle: (label: string, done: boolean) => void;
  /** Every line, in type to read (a shift opened in full). */
  full?: boolean;
  /** Not up yet: its boxes show but can't be ticked. Pressing one still calls onToggle, to say when they can. */
  shut?: boolean;
}) {
  const [all, setAll] = useState(false);
  const isPhone = useIsPhone();
  const items = task.checklist ?? [];
  const shown = all || full ? items : items.slice(0, CHECKLIST_SHOWN);
  const fontSize = full ? 14 : 13;
  return (
    // Ticking mustn't open the card (click) or trigger its Enter-to-open (keydown).
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", margin: "-2px -6px 0" }}>
      <ul aria-label="Checklist" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
        {shown.map((item, i) => (
          <li key={`${i}-${item.label}`}>
            {item.url ? (
              // A line with a link: the box ticks, the wording opens the page.
              // The box keeps the other lines' place; a bigger tap area grows round it.
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.done}
                  aria-disabled={shut || undefined}
                  aria-label={item.label}
                  onClick={() => onToggle(item.label, !item.done)}
                  className={`cal-focus tc-check grid w-[30px] flex-none items-center py-0 pl-1.5 pr-0 pointer-coarse:-ml-2 pointer-coarse:-mr-1.5 pointer-coarse:w-11 pointer-coarse:pl-3.5 ${full ? "min-h-8 pointer-coarse:min-h-11" : ""}`}
                  style={{ ...(full ? {} : { minHeight: isPhone ? 40 : 32 }), border: "none", borderRadius: 9, background: "transparent", cursor: "pointer" }}
                >
                  <TickBox done={item.done} shut={shut} />
                </button>
                <LineLinkText label={item.label} url={item.url} done={item.done} className={`py-1.5 pr-1.5 ${full ? "pointer-coarse:py-[13px]" : ""}`} style={{ fontSize, lineHeight: 1.3 }} />
              </div>
            ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-disabled={shut || undefined}
              onClick={() => onToggle(item.label, !item.done)}
              className={`cal-focus tc-check ${full ? "min-h-8 pointer-coarse:min-h-11" : ""}`}
              style={{
                width: "100%", ...(full ? {} : { minHeight: isPhone ? 40 : 32 }), display: "flex", alignItems: "center", gap: 9, padding: "4px 6px",
                border: "none", borderRadius: 9, background: "transparent", font: "inherit", textAlign: "left", cursor: "pointer", color: "var(--cal-ink)",
              }}
            >
              <TickBox done={item.done} shut={shut} />
              <span style={{ flex: 1, minWidth: 0, fontSize, lineHeight: 1.3, overflowWrap: "anywhere", ...(item.done ? { color: "var(--cal-muted)", textDecoration: "line-through" } : {}) }}>
                {item.label}
              </span>
              {item.done && item.done_by_name && (
                <span
                  title={`${item.done_by_name}${item.done_at ? ` · ${tickTime(item.done_at)}` : ""}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 4, flex: "none" }}
                >
                  <span className="cal-mono" style={{ fontSize: 11, color: "var(--cal-muted)" }}>{tickTime(item.done_at)}</span>
                  <span
                    className="cal-mono"
                    style={{
                      height: 18, minWidth: 22, padding: "0 4px", borderRadius: 6, fontSize: 11, fontWeight: 600, display: "grid", placeItems: "center",
                      background: `var(--pp-${personTint(item.done_by ?? item.done_by_name)}-bg)`, color: `var(--pp-${personTint(item.done_by ?? item.done_by_name)}-fg)`,
                    }}
                  >
                    {initialsOf(item.done_by_name)}
                  </span>
                </span>
              )}
            </button>
            )}
          </li>
        ))}
      </ul>
      {!full && items.length > CHECKLIST_SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="cal-focus tap-chip h-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          style={{ alignSelf: "flex-start", padding: "0 6px", border: "none", background: "transparent", borderRadius: 8, font: "inherit", fontSize: 12, fontWeight: 600, color: "var(--cal-brand-text)", cursor: "pointer" }}
        >
          {all ? "Show fewer" : `${items.length - CHECKLIST_SHOWN} more…`}
        </button>
      )}
    </div>
  );
}

export default function TaskCard({ task, onTitleEdit, onClick, onChecklistToggle, userMap, columns, columnCounts, onMove, onSetPriority, onDelete, shiftStart }: TaskCardProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(task.title);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const isPhone = useIsPhone();
  const opening = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(opening.current), []);

  /** A tap on the title opens the card, like the rest of it. With a mouse a
      double-click still rewords it in place, so a single one waits a moment to
      see which it is. */
  const handleTitleClick = (e: React.MouseEvent) => {
    if (editingTitle) { e.stopPropagation(); return; }
    if (!onTitleEdit || isPhone) return;
    e.stopPropagation();
    window.clearTimeout(opening.current);
    if (e.detail <= 1) opening.current = window.setTimeout(() => onClick?.(), 220);
  };

  const handleTitleDoubleClick = (e: React.MouseEvent) => {
    if (!onTitleEdit || isPhone) return;
    e.stopPropagation();
    setTitleValue(task.title);
    setEditingTitle(true);
    setTimeout(() => titleInputRef.current?.select(), 10);
  };

  const handleTitleSave = () => {
    const trimmed = titleValue.trim();
    if (trimmed && trimmed !== task.title) onTitleEdit?.(task.id, trimmed);
    else setTitleValue(task.title);
    setEditingTitle(false);
  };

  const menuSize = menuSizeFor(isPhone);
  const isCheck = (task as Task & { kind?: string }).kind === "check";
  // A station check's tag already says it's routine work.
  const labelIds = (task.tags ?? []).filter((id) => getLabelById(id) && !(isCheck && id === "routine"));
  const routineSlot = (task as Task & { routine_slot?: string }).routine_slot;
  const { header: routineHeader, picture: coverStyle, band: coverBand } = cardTop(task);
  const page = cardPage(task);
  // Links someone put on the card: the first two open straight from the board.
  const ownLinks = taskLinks(task.attachments);
  const assignee = task.assigned_to_user_id
    ? { id: task.assigned_to_user_id, initials: userMap?.[task.assigned_to_user_id]?.initials ?? task.assigned_to_user_id.slice(0, 2).toUpperCase() }
    : null;
  const done = task.status === "Done";
  const shiftTask = task as Task & { kind?: string; check_freq?: string; completed_by_name?: string };
  // A routine card's header already says it's a station check and how often,
  // so it's only tagged when it has carried on from an earlier shift.
  const tag = shiftTask.kind && !routineSlot ? <ShiftTag task={shiftTask} shiftStart={shiftStart} /> : routineCarriedTag(task, shiftStart);
  // On the shift board the tag says when it's for, so the due chip is only kept for plain watch tasks.
  const showDue = !!task.due_at && (!shiftTask.kind || (shiftTask.kind === "watch" && !carriedOver(task.due_at, shiftStart)));
  const tagRow = labelIds.length > 0 || !!tag || !!task.only_me;
  const footer = (done && !!shiftTask.completed_by_name) || showDue || task.priority !== "Med" || !!assignee;
  const menu = onMove && columns && columns.length > 0
    ? <CardMenu task={task} columns={columns} columnCounts={columnCounts} onOpen={onClick} onMove={onMove} onSetPriority={onSetPriority} onDelete={onDelete} />
    : null;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={task.title}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" && !editingTitle) onClick?.(); }}
      className="cal-focus"
      style={{
        background: coverBand ? `${coverBand} top / 100% 6px no-repeat, var(--cal-surface)` : "var(--cal-surface)",
        borderRadius: 16, boxShadow: "var(--cal-card-shadow)",
        padding: coverStyle || routineHeader ? "8px 12px 12px" : coverBand ? "15px 12px 12px 14px" : "12px 12px 12px 14px",
        display: "flex", flexDirection: "column", gap: 9, cursor: "pointer", color: "var(--cal-ink)",
        ...(done ? { opacity: 0.85 } : {}),
      }}
    >
      {coverStyle && <div style={{ ...coverStyle, height: 92, borderRadius: 11, margin: "0 -4px" }} />}
      {routineHeader && <div style={{ margin: "0 -4px" }}>{routineHeader}</div>}

      {/* The menu stays beside the first row of tags; more tags wrap under it. */}
      {tagRow && (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", alignContent: "flex-start", gap: 6, flexWrap: "wrap", flex: 1, minWidth: 0, ...(menu ? { minHeight: menuSize, paddingTop: (menuSize - 22) / 2 } : {}) }}>
            {tag}
            {task.only_me && <OnlyYouTag />}
            {labelIds.map((id) => <LabelTag key={id} id={id} />)}
          </div>
          {menu}
        </div>
      )}

      {/* web-design-ok: the card round it is the button, and answers the keyboard */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }} onClick={handleTitleClick}>
        <span
          aria-hidden
          title={`${task.priority === "Med" ? "Medium" : task.priority} priority`}
          style={{ width: 8, height: 8, borderRadius: "50%", marginTop: 6, flex: "none", background: `var(--cal-${priorityKey(task.priority)}-dot)` }}
        />
        {editingTitle ? (
          <input
            ref={titleInputRef}
            aria-label="Task title"
            value={titleValue}
            onChange={(e) => setTitleValue(e.target.value)}
            onBlur={handleTitleSave}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") handleTitleSave();
              if (e.key === "Escape") { setTitleValue(task.title); setEditingTitle(false); }
            }}
            autoFocus
            style={{ flex: 1, minWidth: 0, font: "inherit", fontSize: 14, fontWeight: 600, background: "transparent", border: "none", borderBottom: "2px solid var(--cal-brand)", outline: "none", color: "var(--cal-ink)" }}
          />
        ) : (
          <h4
            onDoubleClick={handleTitleDoubleClick}
            title={onTitleEdit && !isPhone ? "Double-click to reword" : task.title}
            style={{
              margin: 0, flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.35,
              display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
              ...(done ? { textDecoration: "line-through", color: "var(--cal-ink-2)" } : {}),
            }}
          >
            {task.title}
          </h4>
        )}
        {!tagRow && menu && <span style={{ marginTop: -4, display: "flex" }}>{menu}</span>}
      </div>

      <ChecklistBar task={task} />
      {onChecklistToggle && !done && (task.checklist?.length ?? 0) > 0 && (
        <CardChecklist task={task} onToggle={(label, next) => onChecklistToggle(task.id, label, next)} />
      )}
      {page && <div style={{ display: "flex" }}><CardLink href={page.href} icon={ExternalLink}>{page.label}</CardLink></div>}

      {ownLinks.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
          {ownLinks.slice(0, 2).map((l) => <CardLink key={l.index} href={l.url} icon={Link2}>{l.label}</CardLink>)}
          {ownLinks.length > 2 && (
            <span style={{ alignSelf: "center", fontSize: 12, fontWeight: 600, color: "var(--cal-ink-2)" }}>+{ownLinks.length - 2} more</span>
          )}
        </div>
      )}

      {footer && <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {done && shiftTask.completed_by_name ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 600, color: "var(--cal-leave-fg)" }}>
            <Check className="h-3 w-3" strokeWidth={3} /> {shiftTask.completed_by_name}
          </span>
        ) : showDue ? (
          <DueChip task={task} />
        ) : null}
        {/* Medium is the default, so only High and Low get a chip (the dot shows it anyway). */}
        {task.priority !== "Med" && <PriorityChip priority={task.priority} />}
        {assignee && (
          <span style={{ marginLeft: "auto", display: "flex" }}>
            <Initials userId={assignee.id} initials={assignee.initials} />
          </span>
        )}
      </div>}
    </div>
  );
}
