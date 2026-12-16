import { ReferenceHeader, RoutineHeader } from "@/components/tasks/RoutineHeader";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowRightLeft, CalendarDays, Check, ChevronRight, ClipboardCheck, ExternalLink, History, Link2, MoreHorizontal, Repeat } from "lucide-react";
import { LineLinkText } from "@/components/tasks/LineEditInput";
import { taskLinks } from "@/lib/taskLinks";
import type { Task, TaskColumn, TaskPriority } from "~backend/task/types";
import { getCoverStyle, getLabelById, isPictureCover } from "@/lib/taskLabels";
import { ChecklistBar, DueChip, Initials, LabelTag, PriorityChip, initialsOf, personTint, priorityKey, priorityLabel, tickTime, useIsPhone } from "@/lib/taskUi";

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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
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
        role="dialog"
        aria-modal="true"
        aria-label={`Actions for ${task.title}`}
        style={{
          position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "88vh", overflowY: "auto", background: "var(--cal-surface)",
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
                style={{ ...item, ...(on ? { background: "var(--cal-surface)", fontWeight: 600, boxShadow: "var(--cal-shadow)" } : {}) }}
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
    marginLeft: "auto", width: isPhone ? 36 : 28, height: isPhone ? 36 : 28, borderRadius: isPhone ? 10 : 8, border: "none",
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

const tagStyle = (bg: string, fg: string): React.CSSProperties => ({
  display: "inline-flex", alignItems: "center", gap: 5, height: 22, padding: "0 8px", borderRadius: 7,
  fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", background: bg, color: fg,
});

/** What the card is on the shift board: a station check, carried over, or from the calendar. */
function ShiftTag({ task, shiftStart }: { task: Task & { kind?: string; check_freq?: string; handover_from?: string; reference_no?: number }; shiftStart?: string }) {
  const due = task.due_at ? new Date(task.due_at) : null;
  const short = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  if (task.kind === "handover") {
    const waiting = task.status !== "Done" && due && shiftStart && due < new Date(shiftStart);
    return (
      <>
        <span style={tagStyle("var(--cal-insp-bg)", "var(--cal-insp-fg)")} title="Handed over by an earlier shift — stays until someone does it">
          <ArrowRightLeft className="h-3 w-3" /> Handover{task.handover_from ? ` · ${task.handover_from}` : ""}
        </span>
        {waiting && <span className="cal-mono" style={tagStyle("var(--cal-surface-2)", "var(--cal-ink-2)")}>Waiting since {short(due!)}</span>}
      </>
    );
  }
  if (task.kind === "check") {
    const long = ["weekly", "fortnightly", "monthly", "quarterly", "annual"].includes(task.check_freq ?? "");
    // A reference card is due when its tour's 2nd Night ends (08:00 the day
    // after), so it's dated by that night; one not done stays until it is.
    const carried = task.reference_no != null && task.status !== "Done" && due && shiftStart && due < new Date(shiftStart);
    return (
      <>
        <span style={tagStyle("var(--cal-brand-soft)", "var(--cal-brand-text)")}>
          <ClipboardCheck className="h-3 w-3" /> Station check · {FREQ_LABEL[task.check_freq ?? ""] ?? "Repeating"}
        </span>
        {carried ? (
          <span style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")} title="Not done on its tour — it stays on the board until it is">
            <Repeat className="h-3 w-3" /> Carried from {short(new Date(task.created_at))}
          </span>
        ) : long && due && task.status !== "Done" && (
          <span className="cal-mono" style={tagStyle("var(--cal-surface-2)", "var(--cal-ink-2)")}>
            Due by {short(new Date(due.getTime() - (task.reference_no != null ? 14 * 3_600_000 : 60_000)))}
          </span>
        )}
      </>
    );
  }
  if (task.status !== "Done" && due && shiftStart && due < new Date(shiftStart)) {
    return (
      <span style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")} title="Not finished on an earlier shift">
        <History className="h-3 w-3" /> Carried from {short(due)}
      </span>
    );
  }
  if (task.kind === "calendar") {
    const time = due && (due.getHours() || due.getMinutes()) ? ` · ${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}` : "";
    return (
      <span style={tagStyle("var(--cal-watch-bg)", "var(--cal-watch-fg)")}>
        <CalendarDays className="h-3 w-3" /> Calendar{time}
      </span>
    );
  }
  return null;
}

const CHECKLIST_SHOWN = 5;

/** The card's checklist, tickable in place; ticked items show who and when. */
function CardChecklist({ task, onToggle }: { task: Task; onToggle: (label: string, done: boolean) => void }) {
  const [all, setAll] = useState(false);
  const isPhone = useIsPhone();
  const items = task.checklist ?? [];
  const shown = all ? items : items.slice(0, CHECKLIST_SHOWN);
  return (
    // Ticking mustn't open the card (click) or trigger its Enter-to-open (keydown).
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", margin: "-2px -6px 0" }}>
      <ul aria-label="Checklist" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" }}>
        {shown.map((item, i) => (
          <li key={`${i}-${item.label}`}>
            {item.url ? (
              // A line with a link: the box ticks, the wording opens the page.
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.done}
                  aria-label={item.label}
                  onClick={() => onToggle(item.label, !item.done)}
                  className="cal-focus tc-check"
                  style={{
                    width: isPhone ? 40 : 30, minHeight: isPhone ? 40 : 32, flex: "none", display: "grid", placeItems: "center", padding: 0,
                    border: "none", borderRadius: 9, background: "transparent", cursor: "pointer",
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 18, height: 18, borderRadius: 6, display: "grid", placeItems: "center", transition: "background-color .12s",
                      ...(item.done ? { background: "var(--cal-brand)" } : { boxShadow: "inset 0 0 0 1.5px var(--cal-line-2)", background: "var(--cal-surface)" }),
                    }}
                  >
                    {item.done && <Check className="h-3 w-3" strokeWidth={3.4} color="var(--cal-on-brand)" />}
                  </span>
                </button>
                <LineLinkText label={item.label} url={item.url} done={item.done} style={{ fontSize: 13, lineHeight: 1.3, padding: "6px 6px 6px 0" }} />
              </div>
            ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              onClick={() => onToggle(item.label, !item.done)}
              className="cal-focus tc-check"
              style={{
                width: "100%", minHeight: isPhone ? 40 : 32, display: "flex", alignItems: "center", gap: 9, padding: "4px 6px",
                border: "none", borderRadius: 9, background: "transparent", font: "inherit", textAlign: "left", cursor: "pointer", color: "var(--cal-ink)",
              }}
            >
              <span
                aria-hidden
                style={{
                  width: 18, height: 18, borderRadius: 6, flex: "none", display: "grid", placeItems: "center", transition: "background-color .12s",
                  ...(item.done ? { background: "var(--cal-brand)" } : { boxShadow: "inset 0 0 0 1.5px var(--cal-line-2)", background: "var(--cal-surface)" }),
                }}
              >
                {item.done && <Check className="h-3 w-3" strokeWidth={3.4} color="var(--cal-on-brand)" />}
              </span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.3, overflowWrap: "anywhere", ...(item.done ? { color: "var(--cal-muted)", textDecoration: "line-through" } : {}) }}>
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
      {items.length > CHECKLIST_SHOWN && (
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

  const handleTitleDoubleClick = (e: React.MouseEvent) => {
    if (!onTitleEdit) return;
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

  const isCheck = (task as Task & { kind?: string }).kind === "check";
  // A station check's tag already says it's routine work.
  const labelIds = (task.tags ?? []).filter((id) => getLabelById(id) && !(isCheck && id === "routine"));
  const cover = (task as any).cover_colour as string | undefined;
  const routineSlot = (task as Task & { routine_slot?: string }).routine_slot;
  const referenceNo = (task as Task & { reference_no?: number }).reference_no;
  // A routine or reference card keeps its header words over its own cover.
  const routineHeader = isCheck && routineSlot
    ? <RoutineHeader slot={routineSlot} rule={(task as Task & { routine_rule?: string }).routine_rule} name={task.title} cover={cover} />
    : isCheck && referenceNo != null
    ? <ReferenceHeader refNo={referenceNo} cadence={(task as Task & { reference_cadence?: string }).reference_cadence} period={(task as Task & { reference_period?: string }).reference_period} cover={cover} />
    : null;
  const ownCover = routineHeader ? undefined : getCoverStyle(cover);
  // A picture keeps its full cover. A colour on its own is a thin band along
  // the top edge (Dec 2026, John's UI review): it still marks the card without
  // taking a block of the column. Drawn as a background layer so it follows
  // the card's rounded corners.
  const coverStyle = ownCover && isPictureCover(cover) ? ownCover : undefined;
  const coverBand = ownCover && !coverStyle
    ? (ownCover.background.includes("gradient(") ? ownCover.background : `linear-gradient(${ownCover.background}, ${ownCover.background})`)
    : null;
  const linkUrl = (task as Task & { link_url?: string }).link_url;
  const link = isCheck && linkUrl && /^https:\/\//i.test(linkUrl) ? linkUrl : null;
  // Links someone put on the card: the first two open straight from the board.
  const ownLinks = taskLinks(task.attachments);
  const assignee = task.assigned_to_user_id
    ? { id: task.assigned_to_user_id, initials: userMap?.[task.assigned_to_user_id]?.initials ?? task.assigned_to_user_id.slice(0, 2).toUpperCase() }
    : null;
  const done = task.status === "Done";
  const shiftTask = task as Task & { kind?: string; check_freq?: string; completed_by_name?: string };
  // A routine card's header already says it's a station check and how often.
  // A routine card stays with its watch while it isn't done; say since when.
  const routineRule = (task as Task & { routine_rule?: string }).routine_rule;
  const carriedSince = routineSlot && routineSlot !== "every" && !done && shiftStart && new Date(task.created_at) < new Date(shiftStart)
    ? new Date(task.created_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    : null;
  const tag = shiftTask.kind && !routineSlot ? <ShiftTag task={shiftTask} shiftStart={shiftStart} />
    : carriedSince ? <span style={tagStyle("var(--cal-day-bg)", "var(--cal-day-fg)")} title={routineRule === "weekly" ? "Not done yet — it stays on this watch's board until it is, or until their 2nd Night ends" : "Not done yet — it stays on this watch's board until it is"}><Repeat className="h-3 w-3" /> Carried from {carriedSince}</span>
    : null;
  // On the shift board the tag says when it's for, so the due chip is only kept for plain watch tasks.
  const showDue = !!task.due_at && (!shiftTask.kind || (shiftTask.kind === "watch" && !(shiftStart && new Date(task.due_at) < new Date(shiftStart))));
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

      {(labelIds.length > 0 || tag) && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {tag}
          {labelIds.map((id) => <LabelTag key={id} id={id} />)}
          {menu}
        </div>
      )}

      {/* As before: clicks on the title don't open the task, so a
          double-click can edit the title in place. */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }} onClick={(e) => (onTitleEdit || editingTitle) && e.stopPropagation()}>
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
            title={onTitleEdit ? "Double-click to edit" : task.title}
            style={{
              margin: 0, flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.35,
              display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
              ...(done ? { textDecoration: "line-through", color: "var(--cal-ink-2)" } : {}),
            }}
          >
            {task.title}
          </h4>
        )}
        {labelIds.length === 0 && !tag && menu && <span style={{ marginTop: -4, display: "flex" }}>{menu}</span>}
      </div>

      <ChecklistBar task={task} />
      {onChecklistToggle && !done && (task.checklist?.length ?? 0) > 0 && (
        <CardChecklist task={task} onToggle={(label, next) => onChecklistToggle(task.id, label, next)} />
      )}
      {/* A reference / all-watches card can link to what it's about, e.g. the shared targets spreadsheet. */}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{
            alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 9,
            fontSize: 12.5, fontWeight: 600, color: "var(--cal-brand-text)", background: "var(--cal-brand-soft)", textDecoration: "none",
          }}
        >
          <ExternalLink className="h-3.5 w-3.5" /> {/\.xlsx?\b|:x:|excel|spreadsheets/i.test(link) ? "Open spreadsheet" : "Open link"}
        </a>
      )}

      {ownLinks.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
          {ownLinks.slice(0, 2).map((l) => (
            <a
              key={l.index}
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={l.url}
              style={{
                display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", minHeight: 32, padding: "5px 10px", borderRadius: 9,
                fontSize: 12.5, fontWeight: 600, color: "var(--cal-brand-text)", background: "var(--cal-brand-soft)", textDecoration: "none",
              }}
            >
              <Link2 className="h-3.5 w-3.5" style={{ flex: "none" }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.label}</span>
            </a>
          ))}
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
