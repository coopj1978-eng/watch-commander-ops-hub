// web-design-drag-alternative: each check has Move up / Move down (its own buttons, or in its ⋯ in the week grid and on a touch screen); dragging is mouse-only
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowDown, ArrowRight, Check, ChevronDown, ChevronRight, ChevronUp, Copy, ExternalLink, GripVertical, ImagePlus, Link2, Moon, MoreHorizontal, Palette, Pencil, Plus, Repeat, Sun, Trash2, X } from "lucide-react";
import backend from "@/lib/backend";
import { DidntLoad } from "@/components/DidntLoad";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { glide } from "@/lib/glide";
import { didntLoad } from "@/lib/loads";
import { rewordLine, useFingers, useIsNarrowForWeek, useIsPhone } from "@/lib/taskUi";
import { CARD_COVERS } from "@/lib/taskLabels";
import { formatTaskLink, taskLinks, tidyUrl } from "@/lib/taskLinks";
import { usePanelKeys } from "@/lib/usePanelKeys";
import { DAY_NAMES, RULE_OPTIONS, ruleLabel } from "@/lib/routineRules";
import { nameForDay, quarterlyWords } from "@/lib/quarterlyCards";
import { cardsByPart, roundOf, routineSaver, withSaved, type PlanCard, type PlanParts } from "@/lib/routineSaves";
import { ReferenceHeader, RoutineHeader } from "@/components/tasks/RoutineHeader";
import { shiftOnNow } from "@/lib/shiftRota";
import { ukParts } from "@/lib/shiftStrip";
import { QUARTER, quarterSlotFor, tourCard, WATCH_NAMES } from "~backend/lib/quarterly";
import { addDaysIso, shiftTimes, shiftTimesShort } from "~backend/lib/shiftHours";
import type { TaskTemplate } from "~backend/task/types";
import LineEditInput, { LINK_MAX, LINK_PLACEHOLDER, LineLinkButton } from "./LineEditInput";
import { LineMenu } from "./LineMenu";
import { linkOf, moveLineLink, readTypedLink, setLineLink } from "@/lib/lineLinks";

// Routines (Nov 2026; "Weekly routine" until the quarterly cards joined it in
// Dec 2026). A station's routine changes every day but repeats each week, as on
// the Blue Watch Trello board: each day has its own cards — "Monday weekly
// checks", "Monday monthly checks" (1st Monday only) — each with a header that
// tells them apart, plus the start-of-shift cards done every shift. The watch
// on duty gets the cards due that shift on the board. The quarterly cards are
// together in a section of their own underneath, whoever does them: the report
// to the SC, the references' and any others (backend/lib/quarterly.ts). Each
// card is a template on the server.

const DAYS = [
  { key: "MO", short: "Mon", long: "Monday" },
  { key: "TU", short: "Tue", long: "Tuesday" },
  { key: "WE", short: "Wed", long: "Wednesday" },
  { key: "TH", short: "Thu", long: "Thursday" },
  { key: "FR", short: "Fri", long: "Friday" },
  { key: "SA", short: "Sat", long: "Saturday" },
  { key: "SU", short: "Sun", long: "Sunday" },
] as const;
const SHIFTS = [
  { key: "day", label: "Day", Icon: Sun },
  { key: "night", label: "Night", Icon: Moon },
] as const;
/** One of each weekday to read a shift's hours from (5 Jan 2026 is a Monday). */
const dateOf = (day: string) => addDaysIso("2026-01-05", DAYS.findIndex((d) => d.key === day));

/** A slot in words: "Every shift", "Quarterly", "Monday day". */
const slotName = (slot: string) => {
  const [d, shift] = slot.split("-");
  return slot === "every" ? "Every shift" : slot === QUARTER ? "Quarterly" : `${DAY_NAMES[d]} ${shift}`;
};
type DragState = { slot: string; card: string; idx: number } | null;
type OverState = { slot: string; card: string; idx: number | null } | null;

/** The slot the watch on duty is working now: a night belongs to the day it started. */
function currentSlot(now = new Date()): string {
  const on = shiftOnNow(now);
  return `${DAYS[(new Date(`${on.date}T12:00:00`).getDay() + 6) % 7].key}-${on.type}`;
}

const newKey = () => `new-${Math.random().toString(36).slice(2, 10)}`;

function defaultName(slot: string, existing: PlanCard[]): string {
  if (slot === "every") return existing.length ? "Start of shift – Crew" : "Start of shift";
  if (slot === QUARTER) return "Quarterly checks";
  const [d, shift] = slot.split("-");
  return `${DAY_NAMES[d]}${shift === "night" ? " night" : ""} ${existing.length ? "monthly" : "weekly"} checks`;
}

/** A picked picture, made small enough to store as the card header. */
function shrinkPicture(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Couldn't read that file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That isn't a picture we can use"));
      img.onload = () => {
        const w = 640, h = 240;
        const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
        const ctx = canvas.getContext("2d")!;
        const scale = Math.max(w / img.width, h / img.height);
        ctx.drawImage(img, (w - img.width * scale) / 2, (h - img.height * scale) / 2, img.width * scale, img.height * scale);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

interface Props {
  open: boolean;
  onClose: () => void;
  canManage: boolean;
  /** Opens at this card (by its template), as from a task card's note. */
  showCard?: number | null;
  /** Whose date to give on a card every watch does. */
  myWatch?: string | null;
  /** Opens the other scheduled checks (fortnightly, every few months…). */
  onOpenOtherChecks: () => void;
}

export default function RoutinePlanner({ open, onClose, canManage, showCard = null, myWatch, onOpenOtherChecks }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const isPhone = useIsPhone();
  // Too narrow for seven readable day columns: a day at a time, with tabs.
  const oneDay = useIsNarrowForWeek();
  const dialogRef = useRef<HTMLDivElement>(null);
  const quarterlyRef = useRef<HTMLHeadingElement>(null);
  usePanelKeys(dialogRef, open, onClose);

  const templatesQ = useQuery({
    queryKey: ["task-templates"],
    queryFn: async () => (await backend.task.listTemplates()).templates as unknown as TaskTemplate[],
    enabled: open,
    // Asked for afresh each time it's opened: a card is saved whole, so it's
    // changed from how it is now, not how it was a few minutes ago.
    staleTime: 0,
  });
  const templates = templatesQ.data ?? [];
  const onServer = useMemo(() => cardsByPart(templatesQ.data ?? []), [templatesQ.data]);
  const onServerNow = useRef(onServer);
  onServerNow.current = onServer;
  const otherChecks = templates.filter((t) => !t.routine_slot && t.reference_no == null).length;

  // Changes show at once and save in order (lib/routineSaves.ts).
  const [draft, setDraft] = useState<PlanParts>({});
  const [saver] = useState(() => routineSaver({
    onServer: (part) => onServerNow.current.get(part) ?? [],
    put: (part, body) => backend.task.saveRoutine(part, body),
    show: setDraft,
    saved: (part, cards) => {
      // A list still on its way was asked for before this was saved.
      void qc.cancelQueries({ queryKey: ["task-templates"] });
      qc.setQueryData(["task-templates"], (old: TaskTemplate[] | undefined) => old && withSaved(old, part, cards as unknown as TaskTemplate[]));
      qc.invalidateQueries({ queryKey: ["tasks"] });
      if (part === QUARTER) qc.invalidateQueries({ queryKey: ["references"] });
    },
    failed: (e) => {
      qc.invalidateQueries({ queryKey: ["task-templates"] });
      toast({ title: "That change wasn't saved", description: e.message, variant: "destructive" });
    },
  }));
  useEffect(() => { if (open) saver.fresh(); }, [open, saver]);
  const cardsOf = saver.cards;

  const patchCard = (slot: string, key: string, patch: Partial<PlanCard>) =>
    saver.change({ [slot]: cardsOf(slot).map((c) => (c.key === key ? { ...c, ...patch } : c)) });

  const addCard = (slot: string) => {
    const cards = cardsOf(slot);
    saver.change({
      [slot]: [...cards, {
        key: newKey(), name: defaultName(slot, cards), cover: null, items: [], cardLinks: [],
        ...(slot === QUARTER ? { rule: "quarter-last", who: QUARTER } : { rule: cards.length && slot !== "every" ? "first" : "weekly" }),
      }],
    });
  };
  const removeCard = (slot: string, key: string) => {
    const at = cardsOf(slot).findIndex((c) => c.key === key);
    if (at < 0) return;
    const gone = cardsOf(slot)[at];
    saver.remove(slot, key);
    toast({
      title: `Removed "${gone.name}"`,
      duration: 10_000,
      action: <ToastAction altText="Undo" onClick={() => saver.restore(slot, gone, at)}>Undo</ToastAction>,
    });
  };
  /** To another day, or for another watch. */
  const copyCard = (slot: string, key: string, to: string) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (!card) return;
    const quarterly = slot === QUARTER;
    const copy: PlanCard = {
      ...card, key: newKey(), id: undefined, name: nameForDay(card.name, quarterly ? card.who : slot, to),
      ...(quarterly ? { who: to, refNo: null, rule: "quarter-last" } : {}),
    };
    // Beside the one it's a copy of, in the section they share.
    if (quarterly) saver.change({ [slot]: cardsOf(slot).flatMap((c) => (c.key === key ? [c, copy] : [c])) });
    else saver.change({ [to]: [...cardsOf(to), copy] });
    const watch = tourCard({ routine_slot: to });
    toast({ title: watch ? `Copied for ${watch.only ? `${watch.only} Watch` : "every watch"}` : `Copied to ${DAY_NAMES[to.slice(0, 2)]}` });
  };
  /** A card made quarterly goes to that section; one that isn't any more goes back to its day. */
  const setRule = (slot: string, key: string, rule: string) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (!card || card.rule === rule) return;
    const day = slot === QUARTER ? card.who ?? "" : slot;
    const to = rule === "quarter-last" ? QUARTER : day;
    if (to === slot) { patchCard(slot, key, { rule }); return; }
    saver.change({
      [slot]: cardsOf(slot).filter((c) => c.key !== key),
      [to]: [...cardsOf(to), { ...card, rule, who: to === QUARTER ? day : undefined }],
    }, [to]);
    toast({
      title: `"${card.name}" is ${to === QUARTER ? "in Quarterly" : `on ${DAY_NAMES[day.slice(0, 2)]}`} now`,
      action: <ToastAction altText="Show it" onClick={() => goTo(to, key)}>Show</ToastAction>,
    });
  };
  const addItem = (slot: string, key: string, label: string) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (!card) return;
    if (card.items.some((i) => i.toLowerCase() === label.toLowerCase())) {
      toast({ variant: "info", title: "Already there", description: `"${label}" is already on this card.` });
      return;
    }
    patchCard(slot, key, { items: [...card.items, label] });
  };
  const renameItem = (slot: string, key: string, idx: number, label: string) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (!card) return;
    const res = rewordLine(card.items, idx, label);
    if ("skip" in res) {
      if (res.skip === "duplicate") toast({ variant: "info", title: "Already there", description: "Another check on this card says the same." });
      return;
    }
    // The line's link follows its new wording.
    patchCard(slot, key, { items: res.labels, links: moveLineLink(card.links, card.items[idx], res.labels[idx]) });
  };
  const removeItem = (slot: string, key: string, idx: number) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (card) patchCard(slot, key, { items: card.items.filter((_, i) => i !== idx) });
  };
  // Move up / Move down: the tap and keyboard way to reorder (dragging needs a mouse).
  const moveItem = (slot: string, key: string, from: number, to: number) => {
    const card = cardsOf(slot).find((c) => c.key === key);
    if (!card || to < 0 || to >= card.items.length || from === to) return;
    const items = [...card.items];
    const [label] = items.splice(from, 1);
    items.splice(to, 0, label);
    patchCard(slot, key, { items });
  };

  // Drag an item onto another card (any day), or onto an item to go before it.
  const [drag, setDrag] = useState<DragState>(null);
  const [over, setOver] = useState<OverState>(null);
  const drop = (slot: string, cardKey: string, beforeIdx: number | null) => {
    const from = drag;
    setDrag(null); setOver(null);
    if (!from) return;
    const src = cardsOf(from.slot).find((c) => c.key === from.card);
    const label = src?.items[from.idx];
    if (!src || label === undefined) return;
    if (from.slot === slot && from.card === cardKey) {
      const items = src.items.filter((_, i) => i !== from.idx);
      const at = Math.max(0, Math.min(items.length, beforeIdx === null ? items.length : beforeIdx > from.idx ? beforeIdx - 1 : beforeIdx));
      items.splice(at, 0, label);
      if (items.join("\n") !== src.items.join("\n")) patchCard(slot, cardKey, { items });
      return;
    }
    const dest = cardsOf(slot).find((c) => c.key === cardKey);
    if (!dest) return;
    if (dest.items.some((i) => i.toLowerCase() === label.toLowerCase())) {
      toast({ variant: "info", title: "Already there", description: `"${label}" is already on that card.` });
      return;
    }
    const items = [...dest.items];
    items.splice(beforeIdx ?? items.length, 0, label);
    // A line dragged to another card takes its link with it.
    const links = setLineLink(dest.links, label, linkOf(src.links, label) ?? null);
    const moved = (cards: PlanCard[]) => cards.map((c) =>
      c.key === cardKey ? { ...c, items, links } : c.key === from.card ? { ...c, items: c.items.filter((_, i) => i !== from.idx) } : c);
    // Saved where it's gone before it's taken from where it was, so it's never on neither.
    saver.change({ [slot]: moved(cardsOf(slot)), ...(from.slot === slot ? {} : { [from.slot]: moved(cardsOf(from.slot)) }) });
  };

  const now = currentSlot();
  const [phoneDay, setPhoneDay] = useState<string>(now.slice(0, 2));

  // Going to a card: its day first, then the card, with a ring round it for a moment.
  const [ringed, setRinged] = useState<{ card: string } | null>(null);
  const goTo = (slot: string, key: string) => {
    if (DAY_NAMES[slot.slice(0, 2)]) setPhoneDay(slot.slice(0, 2));
    setRinged({ card: key });
  };
  useEffect(() => {
    if (!ringed) return;
    const card = dialogRef.current?.querySelector<HTMLElement>(`[data-card="${ringed.card}"]`);
    card?.scrollIntoView({ block: card.offsetHeight > window.innerHeight / 2 ? "start" : "center", behavior: glide() });
    card?.focus({ preventScroll: true });
    const t = setTimeout(() => setRinged(null), 2500);
    return () => clearTimeout(t);
  }, [ringed]);
  // Opened at a card: once its cards are in, and only the once.
  const went = useRef(false);
  if (!open) went.current = false;
  useEffect(() => {
    if (!open || showCard == null || went.current || !templatesQ.data) return;
    went.current = true;
    const slot = [...onServer].find(([, cards]) => cards.some((c) => c.id === showCard))?.[0];
    if (slot) goTo(slot, String(showCard));
  }, [open, showCard, templatesQ.data, onServer]);

  if (!open) return null;

  const cell = (slot: string, opts: { title?: React.ReactNode; row?: boolean; minHeight?: number; compact?: boolean }) => (
    <SlotCell
      key={slot}
      slot={slot}
      cards={draft[slot] ?? onServer.get(slot) ?? []}
      canManage={canManage}
      isNow={slot === now}
      myWatch={myWatch}
      ringed={ringed?.card ?? null}
      title={opts.title}
      row={opts.row}
      minHeight={opts.minHeight}
      compact={opts.compact}
      onAddCard={() => addCard(slot)}
      onPatch={(key, patch) => patchCard(slot, key, patch)}
      onRule={(key, rule) => setRule(slot, key, rule)}
      onRemoveCard={(key) => removeCard(slot, key)}
      onCopyCard={(key, to) => copyCard(slot, key, to)}
      onAddItem={(key, label) => addItem(slot, key, label)}
      onRenameItem={(key, idx, label) => renameItem(slot, key, idx, label)}
      onRemoveItem={(key, idx) => removeItem(slot, key, idx)}
      onMoveItem={(key, from, to) => moveItem(slot, key, from, to)}
      onUploadError={(msg) => toast({ title: msg, variant: "destructive" })}
      drag={drag}
      over={over}
      onDragStart={(card, idx) => setDrag({ slot, card, idx })}
      onDragEnd={() => { setDrag(null); setOver(null); }}
      onDragOver={(card, idx) => setOver({ slot, card, idx })}
      onDrop={(card, idx) => drop(slot, card, idx)}
    />
  );

  return createPortal(
    <div className="cal-ui vv-fit" style={{ position: "fixed", inset: 0, zIndex: 60, display: "grid", placeItems: isPhone ? "end stretch" : "center", padding: isPhone ? 0 : 20 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "var(--cal-scrim)" }} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rp-title"
        style={{
          position: "relative", width: isPhone ? "100%" : "min(1440px, 100%)", maxHeight: isPhone ? "min(94dvh, 100dvh - 8px - env(safe-area-inset-top, 0px))" : "calc(100dvh - 40px)",
          display: "flex", flexDirection: "column", background: "var(--cal-bg)", outline: "none",
          borderRadius: isPhone ? "28px 28px 0 0" : 28, boxShadow: "var(--cal-pop)", overflow: "hidden",
        }}
      >
        <header style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: isPhone ? "16px 16px 12px" : "22px 28px 16px", background: "var(--cal-surface)", borderBottom: "1px solid var(--cal-line)" }}>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="cal-mono" style={{ fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--cal-muted)" }}>
              The station's checks{canManage ? "" : ", view only"}
            </span>
            <h2 id="rp-title" style={{ margin: 0, fontSize: isPhone ? 24 : 30, fontWeight: 600, letterSpacing: "-.02em", lineHeight: 1.1 }}>Routines</h2>
            {!isPhone && (
              <p style={{ margin: 0, fontSize: 14, color: "var(--cal-ink-2)", maxWidth: 820 }}>
                Each day has its weekly cards, plus monthly ones that only come round in their week. Whichever watch is on duty gets the cards due that shift, and ticks show who did each item. The quarterly cards have their own section underneath.
              </p>
            )}
          </div>
          {templatesQ.data && (
            <button
              type="button"
              onClick={() => { quarterlyRef.current?.focus({ preventScroll: true }); quarterlyRef.current?.scrollIntoView({ block: "start", behavior: glide() }); }}
              className="cal-btn tap"
              style={{ height: 40, padding: isPhone ? "0 12px" : "0 14px", fontSize: 13, flex: "none" }}
            >
              Quarterly
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!isPhone && (
            <button type="button" onClick={onOpenOtherChecks} className="cal-btn" style={{ height: 40, padding: "0 14px", fontSize: 13 }}>
              <Repeat className="h-4 w-4" />
              Other checks{otherChecks ? ` (${otherChecks})` : ""}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" aria-label="Close" onClick={onClose} className="cal-btn tap" style={{ width: 40, height: 40, padding: 0, flex: "none" }}>
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Positioned, so words only a screen reader sees scroll with their line: held
            by the box instead, they made it scroll as well, and its heading went off the top. */}
        <div style={{ position: "relative", flex: 1, minHeight: 0, overflowY: "auto", padding: isPhone ? "14px 14px calc(14px + var(--home-bar))" : "18px 28px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Saving a day replaces the cards it had, so it can't be changed until they're here. */}
          {didntLoad(templatesQ) ? (
            <DidntLoad what="The routines" of={templatesQ} variant="plain" />
          ) : !templatesQ.data ? (
            <p style={{ fontSize: 14, color: "var(--cal-muted)" }}>Loading the routines…</p>
          ) : (
            <>
              {cell("every", {
                row: !isPhone,
                title: <SlotTitle about="days and nights, every day of the week">Every shift</SlotTitle>,
              })}

              {oneDay ? (
                <>
                  <div role="tablist" aria-label="Day" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, padding: 4, borderRadius: 14, background: "var(--track)" }}>
                    {DAYS.map((d) => {
                      const on = phoneDay === d.key;
                      const n = SHIFTS.reduce((sum, s) => sum + (draft[`${d.key}-${s.key}`] ?? onServer.get(`${d.key}-${s.key}`) ?? []).length, 0);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          role="tab"
                          aria-selected={on}
                          onClick={() => setPhoneDay(d.key)}
                          className="cal-focus"
                          style={{
                            height: 48, borderRadius: 10, border: "none", font: "inherit", fontSize: 12, cursor: "pointer",
                            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3,
                            ...(on ? { background: "var(--raised)", color: "var(--cal-ink)", fontWeight: 600, boxShadow: "var(--raised-shadow)" } : { background: "transparent", color: "var(--cal-ink-2)", fontWeight: 500 }),
                          }}
                        >
                          {d.short}
                          <span style={{ width: 5, height: 5, borderRadius: "50%", background: n ? (now.startsWith(d.key) ? "var(--cal-brand)" : "var(--cal-ink-2)") : "transparent" }} />
                        </button>
                      );
                    })}
                  </div>
                  {SHIFTS.map((s) => cell(`${phoneDay}-${s.key}`, { title: <ShiftTitle shift={s} day={phoneDay} />, minHeight: 100 }))}
                </>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "84px repeat(7, minmax(0, 1fr))", gap: 8, alignItems: "start" }}>
                  <span />
                  {DAYS.map((d) => {
                    const today = now.startsWith(d.key);
                    return (
                      <div key={d.key} style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 4px 2px" }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: today ? "var(--cal-brand-text)" : "var(--cal-ink)" }}>{d.long}</span>
                        {today && <span className="cal-mono" style={{ fontSize: 11, fontWeight: 600, padding: "2px 6px", borderRadius: 6, background: "var(--cal-brand)", color: "var(--cal-on-brand)" }}>TODAY</span>}
                      </div>
                    );
                  })}
                  {SHIFTS.map((s) => (
                    <Fragment key={s.key}>
                      <div style={{ paddingTop: 12 }}><ShiftTitle shift={s} /></div>
                      {DAYS.map((d) => cell(`${d.key}-${s.key}`, { minHeight: s.key === "day" ? 160 : 90, compact: true }))}
                    </Fragment>
                  ))}
                </div>
              )}

              {cell(QUARTER, {
                row: !isPhone,
                title: <SlotTitle ref={quarterlyRef} about="once a quarter, each with who does it and when">Quarterly</SlotTitle>,
              })}

              {/* Wider than a phone, the header has this button already. */}
              {isPhone && (
                <button type="button" onClick={onOpenOtherChecks} className="cal-btn" style={{ height: 48, flexShrink: 0, fontSize: 14 }}>
                  <Repeat className="h-4 w-4" /> Other checks{otherChecks ? ` (${otherChecks})` : ""}
                </button>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13, lineHeight: 1.45, color: "var(--cal-muted)", maxWidth: 860 }}>
                {canManage ? (
                  <>
                    <p style={{ margin: 0 }}>
                      Changes save as you go and reach the cards on the board straight away (ticks are kept). {isPhone ? "" : "Drag a check to move it to another card. "}Use a card's ⋯ to set how often it comes round, or who does a quarterly one, and to copy it or change its header. "Add link" puts a link on the card every time it comes round.
                    </p>
                    <p style={{ margin: 0 }}>
                      A card that isn't done is marked missed and shows on the WC dashboard: an every-shift one when the shift ends, a weekly one when its watch's 2nd Night ends, a monthly or quarterly one when the next comes round.
                    </p>
                  </>
                ) : (
                  <p style={{ margin: 0 }}>Only Watch and Crew Commanders can change the routines.</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

/** The heading of a part that isn't a day's: "Every shift", "Quarterly". */
function SlotTitle({ about, children, ref }: { about: string; children: string; ref?: React.Ref<HTMLHeadingElement> }) {
  return (
    <span style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
      <h3 ref={ref} tabIndex={ref ? -1 : undefined} style={{ margin: 0, fontSize: 15, fontWeight: 600, outline: "none", scrollMarginTop: 12 }}>{children}</h3>
      <span style={{ fontSize: 12, color: "var(--cal-muted)" }}>{about}</span>
    </span>
  );
}

/** A shift and its hours: on one day, or down the side of the week with the day that's different under them. */
function ShiftTitle({ shift, day }: { shift: (typeof SHIFTS)[number]; day?: string }) {
  const { Icon, key: k } = shift;
  const stacked = !day;
  const usual = shiftTimes(dateOf("MO"), k);
  const other = stacked ? DAYS.find((d) => shiftTimes(dateOf(d.key), k) !== usual) : undefined;
  return (
    <span style={{ display: "flex", flexDirection: stacked ? "column" : "row", alignItems: stacked ? "flex-start" : "center", gap: stacked ? 4 : 8 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 9px", borderRadius: 8, fontSize: 13, fontWeight: 600, background: `var(--cal-${k}-bg)`, color: `var(--cal-${k}-fg)` }}>
        <Icon className="h-3.5 w-3.5" /> {shift.label}
      </span>
      <span className="cal-mono" style={{ fontSize: 11, color: "var(--cal-muted)" }}>
        {day ? shiftTimes(dateOf(day), k) : usual}
        {other && <><br />{other.short} {shiftTimesShort(dateOf(other.key), k)}</>}
      </span>
    </span>
  );
}

interface CellProps {
  slot: string;
  cards: PlanCard[];
  canManage: boolean;
  isNow: boolean;
  title?: React.ReactNode;
  row?: boolean;
  minHeight?: number;
  /** In the week grid: each line gets one ⋯ instead of its own buttons, so the wording has room. */
  compact?: boolean;
  myWatch?: string | null;
  /** The card being shown to somebody who's just come to it. */
  ringed: string | null;
  onAddCard: () => void;
  onPatch: (key: string, patch: Partial<PlanCard>) => void;
  onRule: (key: string, rule: string) => void;
  onRemoveCard: (key: string) => void;
  /** To another day's slot, or for another watch ('quarter-blue'). */
  onCopyCard: (key: string, to: string) => void;
  onAddItem: (key: string, label: string) => void;
  onRenameItem: (key: string, idx: number, label: string) => void;
  onRemoveItem: (key: string, idx: number) => void;
  onMoveItem: (key: string, from: number, to: number) => void;
  onUploadError: (msg: string) => void;
  drag: DragState;
  over: OverState;
  onDragStart: (card: string, idx: number) => void;
  onDragEnd: () => void;
  onDragOver: (card: string, idx: number | null) => void;
  onDrop: (card: string, idx: number | null) => void;
}

/** One day + shift, every shift or the quarterly ones: its cards and an "Add card" button. */
function SlotCell(p: CellProps) {
  const fingers = useFingers();
  return (
    <section
      aria-label={slotName(p.slot)}
      style={{
        // flexShrink 0: in the phone sheet's scrolling column, a minHeight
        // would otherwise let the box squash and its cards spill over the next.
        display: "flex", flexDirection: "column", gap: 8, padding: 8, borderRadius: 16, minHeight: p.minHeight, flexShrink: 0,
        background: "var(--cal-surface-2)", border: "1px solid var(--cal-line)",
        boxShadow: p.isNow ? "0 0 0 2px var(--cal-brand)" : undefined,
      }}
    >
      {(p.title || p.isNow) && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 4px" }}>
          <div style={{ flex: 1, minWidth: 0 }}>{p.title}</div>
          {p.isNow && <span className="cal-mono" style={{ fontSize: 11, fontWeight: 600, color: "var(--cal-brand-text)" }}>NOW</span>}
        </div>
      )}
      <div style={{ display: p.row ? "grid" : "flex", gridTemplateColumns: p.row ? "repeat(auto-fill, minmax(280px, 1fr))" : undefined, flexDirection: "column", gap: 8 }}>
        {p.cards.map((c) => (
          <CardEditor key={c.key} {...p} card={c} />
        ))}
      </div>
      {p.cards.length === 0 && !p.canManage && (
        <span style={{ fontSize: 12, color: "var(--cal-muted)", padding: "2px 4px" }}>Nothing set.</span>
      )}
      {p.canManage && (
        <button
          type="button"
          onClick={p.onAddCard}
          className="cal-focus"
          style={{
            alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 5, height: fingers ? 44 : 30, padding: fingers ? "0 12px" : "0 8px", borderRadius: fingers ? 11 : 9,
            border: "1px dashed var(--cal-line-2)", background: "transparent", color: "var(--cal-ink-2)", font: "inherit", fontSize: fingers ? 14 : 12.5, fontWeight: 500, cursor: "pointer",
            marginTop: "auto",
          }}
        >
          <Plus className="h-3.5 w-3.5" /> {p.cards.length ? "Add card" : p.slot === "every" ? "Add every-shift card" : p.slot === QUARTER ? "Add quarterly card" : "Add card"}
        </button>
      )}
    </section>
  );
}

/** A routine card: header, name, ⋯ (how often, who does it, header, copy, delete), and its items. */
function CardEditor({ slot, card, canManage, compact = false, myWatch, ringed, onPatch, onRule, onRemoveCard, onCopyCard, onAddItem, onRenameItem, onRemoveItem, onMoveItem, onUploadError, drag, over, onDragStart, onDragEnd, onDragOver, onDrop }: CellProps & { card: PlanCard }) {
  const isPhone = useIsPhone();
  const fingers = useFingers();
  const quarterly = slot === QUARTER;
  // One ⋯ a line in place of its own link, move and remove buttons: in the week
  // grid there's no room for them, the quarterly cards' long lines need it, and
  // to a finger they're too small.
  const oneMenu = compact || quarterly || fingers;
  /** Finger-sized, outside the week grid (which has no width to spare). */
  const big = fingers && !compact;
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  // A line's link: its wording opens the web page on the card, the tick still ticks.
  const [linkIdx, setLinkIdx] = useState<number | null>(null);
  const commitLink = (label: string, typed: string) => {
    setLinkIdx(null);
    const res = readTypedLink(typed);
    if ("bad" in res) { onUploadError("That isn't a web address. Paste the full address, like https://…"); return; }
    onPatch(card.key, { links: setLineLink(card.links, label, "url" in res ? res.url : null) });
  };
  // The card's own links (John, Nov 2026): on the card every time it comes
  // round, like a task card's links. The one being added ("new") or changed.
  const [cardLinkForm, setCardLinkForm] = useState<"new" | number | null>(null);
  const cardLinks = card.cardLinks ?? [];
  const shownLinks = taskLinks(cardLinks);
  const saveCardLink = (url: string, linkName: string) => {
    const stored = formatTaskLink(url, linkName);
    const at = cardLinkForm === "new" ? -1 : cardLinkForm ?? -1;
    if (cardLinks.some((l, i) => i !== at && taskLinks([l])[0]?.url === url)) {
      onUploadError("That link is already on this card.");
      return;
    }
    onPatch(card.key, { cardLinks: at < 0 ? [...cardLinks, stored] : cardLinks.map((l, i) => (i === at ? stored : l)) });
    setCardLinkForm(null);
  };
  const [name, setName] = useState(card.name);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!renaming) setName(card.name); }, [card.name, renaming]);

  const every = slot === "every";
  // A quarterly card goes by the watches' tours, or by the day like the rest.
  const round = roundOf(slot, card);
  const tour = tourCard(round);
  const [dayKey, shift] = tour || every ? [undefined, undefined] : (round.routine_slot ?? "").split("-");
  const dayName = DAY_NAMES[dayKey ?? ""] ?? "";
  /** The report to the SC is every watch's, and a reference's card whoever holds it. */
  const settled = card.refNo != null;
  const words = quarterly ? quarterlyWords(round, ukParts(new Date()).date, myWatch) : null;
  const setWho = (who: string) => onPatch(card.key, { who, name: nameForDay(card.name, card.who, who) });
  const commitItem = (keepOpen: boolean) => {
    const label = text.trim();
    if (label) onAddItem(card.key, label);
    setText("");
    if (!keepOpen) setAdding(false);
  };
  const commitName = () => {
    const n = name.trim();
    if (n && n !== card.name) onPatch(card.key, { name: n });
    setRenaming(false);
  };
  const dropOnCard = !!drag && over?.slot === slot && over.card === card.key && over.idx === null;

  // The list that's open in the card's ⋯, one at a time.
  const [opened, setOpened] = useState<string | null>(null);
  const list = (name: string, title: React.ReactNode, choices: React.ReactNode) => (
    <SubList title={title} open={opened === name} onToggle={() => setOpened(opened === name ? null : name)}>{choices}</SubList>
  );
  const headers = (
    <>
      <Menu.Item className="cal-menu-item" onSelect={() => onPatch(card.key, { cover: null })}>
        <Tick on={!card.cover} /> Automatic ({every ? "every shift" : tour ? "quarterly" : `${dayName}, ${ruleLabel(card.rule, dayKey).split(" ")[0].toLowerCase()}`})
      </Menu.Item>
      <Menu.Item className="cal-menu-item" onSelect={() => fileRef.current?.click()}>
        <ImagePlus className="h-3.5 w-3.5" /> Use a picture…
      </Menu.Item>
      <div style={{ display: "flex", flexWrap: "wrap", gap: fingers ? 8 : 6, padding: "6px 12px 8px", maxWidth: 290 }}>
        {CARD_COVERS.filter((c) => c.id && !c.id.startsWith("grad")).map((c) => (
          <Menu.Item
            key={c.id}
            onSelect={() => onPatch(card.key, { cover: c.id })}
            aria-label={`${c.name} header`}
            style={{ width: fingers ? 40 : 22, height: fingers ? 40 : 22, borderRadius: fingers ? 10 : 6, background: c.bg, cursor: "pointer", outline: card.cover === c.id ? "2px solid var(--cal-ink)" : "none", outlineOffset: 2 }}
          />
        ))}
      </div>
    </>
  );

  return (
    <article
      data-card={card.key}
      tabIndex={-1}
      onDragOver={(e) => { if (!drag || !canManage) return; e.preventDefault(); if (!(over?.slot === slot && over.card === card.key)) onDragOver(card.key, null); }}
      onDrop={(e) => { e.preventDefault(); onDrop(card.key, over?.slot === slot && over.card === card.key ? over.idx : null); }}
      style={{
        display: "flex", flexDirection: "column", gap: 6, padding: 6, borderRadius: 14, background: "var(--cal-surface)", outline: "none", scrollMarginTop: 12,
        boxShadow: dropOnCard ? "0 0 0 2px var(--cal-brand)" : ringed === card.key ? "0 0 0 3px var(--cal-brand)" : "var(--cal-shadow)", transition: "box-shadow .3s",
      }}
    >
      {tour
        ? <ReferenceHeader refNo={tour.ref} cadence={tour.cadence} name={card.name} cover={card.cover} height={52} radius={10} />
        : <RoutineHeader slot={round.routine_slot ?? ""} rule={card.rule} name={card.name} cover={card.cover} height={52} radius={10} />}

      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 2px" }}>
        {renaming ? (
          <input
            autoFocus
            aria-label="Card name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => { if (e.key === "Enter") commitName(); if (e.key === "Escape") { e.preventDefault(); setName(card.name); setRenaming(false); } }}
            className="cal-field"
            style={{ flex: 1, height: big ? 44 : 30, fontSize: 13, fontWeight: 600 }}
          />
        ) : (
          <button
            type="button"
            disabled={!canManage}
            onClick={() => setRenaming(true)}
            title={canManage ? "Rename" : undefined}
            className="cal-focus"
            style={{ flex: 1, minWidth: 0, minHeight: big && canManage ? 44 : undefined, textAlign: "left", border: "none", background: "transparent", borderRadius: 6, padding: "2px 0", font: "inherit", fontSize: big ? 14.5 : 13, lineHeight: 1.3, fontWeight: 600, color: "var(--cal-ink)", cursor: canManage ? "text" : "default", overflowWrap: "anywhere" }}
          >
            {card.name}
          </button>
        )}
        {canManage && (
          <Menu.Root onOpenChange={(open) => { if (!open) setOpened(null); }}>
            <Menu.Trigger asChild>
              <button type="button" aria-label={`More for ${card.name}`} className="cal-focus" style={{ width: big ? 44 : 28, height: big ? 44 : 28, borderRadius: big ? 10 : 8, border: "none", background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}>
                <MoreHorizontal className={big ? "h-[18px] w-[18px]" : "h-4 w-4"} />
              </button>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="end" sideOffset={4} collisionPadding={12} className="cal-menu" style={{ zIndex: 70, minWidth: 250, maxHeight: "min(70vh, var(--radix-dropdown-menu-content-available-height))", overflowY: "auto" }}>
                {dayKey && (
                  <>
                    <MenuHeading>How often</MenuHeading>
                    {RULE_OPTIONS.map((o) => (
                      <Menu.Item key={o.rule} className="cal-menu-item" onSelect={() => onRule(card.key, o.rule)}>
                        <Tick on={card.rule === o.rule} /> {o.label(dayName)}
                      </Menu.Item>
                    ))}
                  </>
                )}
                {quarterly && <MenuHeading>Who does it</MenuHeading>}
                {quarterly && settled && (
                  <Menu.Label style={{ padding: "2px 12px 6px", maxWidth: 270, fontSize: 13, lineHeight: 1.4, color: "var(--cal-ink-2)" }}>
                    {card.refNo === 0 ? "Every watch sends one, on its last tour." : `Whichever watch holds Reference ${card.refNo}, on its last tour.`}
                  </Menu.Label>
                )}
                {quarterly && !!card.refNo && (
                  <Menu.Item asChild className="cal-menu-item">
                    <Link to={`/references#ref-${card.refNo}`} style={{ color: "inherit", textDecoration: "none" }}>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /> See Reference {card.refNo}
                    </Link>
                  </Menu.Item>
                )}
                {quarterly && !settled && (
                  <>
                    <Menu.Item className="cal-menu-item" onSelect={() => setWho(QUARTER)}>
                      <Tick on={!!tour && !tour.only} /> Every watch, on its last tour
                    </Menu.Item>
                    {list("watch", <><Tick on={!!tour?.only} /> One watch, on its last tour</>, WATCH_NAMES.map((w) => (
                      <Menu.Item key={w} className="cal-menu-item cal-menu-sub" onSelect={() => setWho(quarterSlotFor(w))}>
                        <Tick on={tour?.only === w} /> {w} Watch
                      </Menu.Item>
                    )))}
                    {list("day", <><Tick on={!tour} /> Whoever's on duty</>, DAYS.map((d) => (
                      <Menu.Item key={d.key} className="cal-menu-item cal-menu-sub" onSelect={() => setWho(`${d.key}-${shift ?? "day"}`)}>
                        <Tick on={dayKey === d.key} /> Last {d.long}
                      </Menu.Item>
                    )))}
                  </>
                )}
                {/* Which of the two lists on Home it's on, for the Watch and Crew Commanders. */}
                <MenuHeading>Whose list</MenuHeading>
                {[false, true].map((office) => (
                  <Menu.Item key={String(office)} className="cal-menu-item" onSelect={() => onPatch(card.key, { office })}>
                    <Tick on={!!card.office === office} /> {office ? "The office's" : "The crew's"}
                  </Menu.Item>
                ))}
                {/* On a touch screen the colours are finger-sized, and pushed "Delete card" out of sight. */}
                {fingers ? list("header", <><Palette className="h-3.5 w-3.5" aria-hidden="true" /> Header</>, headers) : <><MenuHeading>Header</MenuHeading>{headers}</>}
                {!every && list("copy", <><Copy className="h-3.5 w-3.5" aria-hidden="true" /> {tour ? "Copy card for…" : "Copy card to…"}</>, tour
                  ? [{ to: QUARTER, name: "Every watch" }, ...WATCH_NAMES.map((w) => ({ to: quarterSlotFor(w), name: `${w} Watch` }))].map((w) => (
                    <Menu.Item key={w.to} className="cal-menu-item cal-menu-sub" onSelect={() => onCopyCard(card.key, w.to)}>{w.name}</Menu.Item>
                  ))
                  : DAYS.filter((d) => d.key !== dayKey).map((d) => (
                    <Menu.Item key={d.key} className="cal-menu-item cal-menu-sub" onSelect={() => onCopyCard(card.key, `${d.key}-${shift}`)}>{d.long}</Menu.Item>
                  )))}
                <Menu.Item className="cal-menu-item cal-menu-danger" onSelect={() => onRemoveCard(card.key)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete card
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try { onPatch(card.key, { cover: await shrinkPicture(f) }); } catch (err) { onUploadError((err as Error).message); }
          }}
        />
      </div>

      {(words || card.office) && (
        <p style={{ display: "flex", flexDirection: "column", margin: 0, padding: "0 2px 2px", fontSize: big ? 13 : 12, lineHeight: 1.4, color: "var(--cal-ink-2)" }}>
          {words && <span>{words.who}</span>}
          {words?.next && card.items.length > 0 && <span style={{ color: "var(--cal-ink)", fontWeight: 500 }}>{words.next}</span>}
          {card.office && <span>On the office's list</span>}
        </p>
      )}

      {(shownLinks.length > 0 || cardLinkForm !== null) && (
        <ul aria-label="Links" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          {shownLinks.map((l) => cardLinkForm === l.index ? (
            <li key={`edit-${l.index}`}>
              <CardLinkForm
                initialUrl={l.url}
                initialName={l.named ? l.label : ""}
                onSave={saveCardLink}
                onRemove={() => { onPatch(card.key, { cardLinks: cardLinks.filter((_, i) => i !== l.index) }); setCardLinkForm(null); }}
                onCancel={() => setCardLinkForm(null)}
              />
            </li>
          ) : (
            <li key={`${l.index}-${l.url}`} className="rp-item" style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                title={l.url}
                className="cal-focus"
                style={{
                  flex: 1, minWidth: 0, display: "inline-flex", alignItems: "center", gap: big ? 8 : 6, minHeight: big ? 44 : 26, padding: big ? "0 10px" : "0 6px",
                  borderRadius: big ? 10 : 8, background: "var(--cal-surface-2)", color: "var(--cal-brand-text)", fontSize: big ? 14 : 12.5, fontWeight: 600, textDecoration: "none",
                }}
              >
                <Link2 className="h-3.5 w-3.5" style={{ flex: "none" }} aria-hidden />
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.label}</span>
              </a>
              {canManage && (
                <button
                  type="button"
                  aria-label={`Change or remove the link ${l.label}`}
                  title="Change link"
                  onClick={() => setCardLinkForm(l.index)}
                  className="rp-del cal-focus"
                  style={{ width: big ? 44 : 22, height: big ? 44 : 22, borderRadius: big ? 10 : 6, border: "none", background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}
                >
                  <Pencil className={big ? "h-3.5 w-3.5" : "h-3 w-3"} />
                </button>
              )}
            </li>
          ))}
          {cardLinkForm === "new" && (
            <li><CardLinkForm onSave={saveCardLink} onCancel={() => setCardLinkForm(null)} /></li>
          )}
        </ul>
      )}

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        {card.items.map((label, idx) => {
          const dragging = drag?.slot === slot && drag.card === card.key && drag.idx === idx;
          const before = !!drag && over?.slot === slot && over.card === card.key && over.idx === idx && !dragging;
          return (
            <li
              key={`${idx}-${label}`}
              className={compact ? "rp-item rp-tight" : "rp-item"}
              draggable={canManage && !isPhone && editingIdx !== idx && linkIdx !== idx}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(card.key, idx); }}
              onDragEnd={onDragEnd}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); onDragOver(card.key, idx); }}
              style={{
                display: "flex", alignItems: compact ? "flex-start" : "center", gap: 4, borderRadius: 8, padding: compact ? "2px 0" : big ? "0 0 0 2px" : "0 2px 0 2px", minHeight: big ? 44 : 28,
                opacity: dragging ? 0.4 : 1, boxShadow: before ? "0 -2px 0 var(--cal-brand)" : undefined,
                cursor: canManage && !isPhone ? "grab" : undefined,
                // In the week grid: no grip or bullet (the wording needs the
                // room), so a hairline keeps wrapped lines apart; the ⋯ sits
                // over the line's end while it's pointed at.
                ...(compact ? { position: "relative" as const, borderTop: idx > 0 ? "1px solid var(--cal-line)" : undefined } : {}),
              }}
            >
              {!compact && (canManage && !isPhone
                ? <GripVertical aria-hidden className="h-3.5 w-3.5" style={{ color: "var(--cal-line-2)", flex: "none" }} />
                : <span aria-hidden style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--cal-ink-2)", margin: "0 5px", flex: "none" }} />)}
              {editingIdx === idx ? (
                <LineEditInput
                  value={label}
                  ariaLabel="Reword this check"
                  onCommit={(next) => { setEditingIdx(null); onRenameItem(card.key, idx, next); }}
                  onCancel={() => setEditingIdx(null)}
                  className="cal-field"
                  style={{ flex: 1, minWidth: 0, height: big ? 44 : 26, fontSize: 12.5 }}
                />
              ) : linkIdx === idx ? (
                <LineEditInput
                  value={linkOf(card.links, label) ?? ""}
                  ariaLabel={`Link for ${label}`}
                  placeholder={LINK_PLACEHOLDER}
                  maxLength={LINK_MAX}
                  inputMode="url"
                  onCommit={(typed) => commitLink(label, typed)}
                  onCancel={() => setLinkIdx(null)}
                  className="cal-field"
                  style={{ flex: 1, minWidth: 0, height: big ? 44 : 26, fontSize: 12.5 }}
                />
              ) : canManage ? (
                <button
                  type="button"
                  onClick={() => setEditingIdx(idx)}
                  title="Reword"
                  className="cal-focus"
                  style={{ flex: 1, minWidth: 0, textAlign: "left", border: "none", background: "transparent", borderRadius: 6, font: "inherit", color: "inherit", fontSize: big ? 14 : 12.5, lineHeight: big ? 1.35 : 1.3, minHeight: big ? 44 : undefined, overflowWrap: "anywhere", padding: "3px 0", cursor: "text" }}
                >
                  {label}
                  {/* With no link button to show a line has a link, a small mark does. */}
                  {oneMenu && linkOf(card.links, label) && (
                    <>
                      <Link2 aria-hidden="true" style={{ display: "inline", width: 12, height: 12, marginLeft: 4, verticalAlign: "-2px", color: "var(--cal-brand-text)" }} />
                      <span className="sr-only"> (has a link)</span>
                    </>
                  )}
                </button>
              ) : (
                <span style={{ flex: 1, minWidth: 0, fontSize: big ? 14 : 12.5, lineHeight: big ? 1.35 : 1.3, overflowWrap: "anywhere", padding: "3px 0" }}>{label}</span>
              )}
              {oneMenu && canManage && editingIdx !== idx && linkIdx !== idx && (
                <LineMenu
                  size={big ? 44 : fingers ? 28 : 22}
                  label={label}
                  url={linkOf(card.links, label)}
                  first={idx === 0}
                  last={idx === card.items.length - 1}
                  onReword={() => setEditingIdx(idx)}
                  onLink={() => setLinkIdx(idx)}
                  onMove={(to) => onMoveItem(card.key, idx, to === "up" ? idx - 1 : idx + 1)}
                  onRemove={() => onRemoveItem(card.key, idx)}
                />
              )}
              {!oneMenu && canManage && editingIdx !== idx && linkIdx !== idx && (
                <LineLinkButton label={label} url={linkOf(card.links, label)} onClick={() => setLinkIdx(idx)} />
              )}
              {!oneMenu && canManage && editingIdx !== idx && linkIdx !== idx && card.items.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={`Move "${label}" up`}
                    disabled={idx === 0}
                    onClick={() => onMoveItem(card.key, idx, idx - 1)}
                    className="rp-del cal-focus disabled:opacity-30"
                    style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}
                  >
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move "${label}" down`}
                    disabled={idx === card.items.length - 1}
                    onClick={() => onMoveItem(card.key, idx, idx + 1)}
                    className="rp-del cal-focus disabled:opacity-30"
                    style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}
                  >
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </>
              )}
              {!oneMenu && canManage && editingIdx !== idx && linkIdx !== idx && (
                <button
                  type="button"
                  aria-label={`Remove "${label}"`}
                  onClick={() => onRemoveItem(card.key, idx)}
                  className="rp-del cal-focus"
                  style={{ width: 22, height: 22, borderRadius: 6, border: "none", background: "transparent", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </li>
          );
        })}
        {card.items.length === 0 && !adding && (
          <li style={{ fontSize: 12, color: "var(--cal-muted)", padding: "2px 6px" }}>No checks yet. The card won't go on the board until it has some.</li>
        )}
      </ul>

      {canManage && (adding ? (
        <input
          autoFocus
          aria-label="New check"
          placeholder="e.g. BA sets 1029 & 1030"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commitItem(true); }
            if (e.key === "Escape") { e.preventDefault(); setText(""); setAdding(false); }
          }}
          onBlur={() => commitItem(false)}
          className="cal-field"
          style={{ height: big ? 44 : 32, width: "100%", fontSize: 12.5 }}
        />
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
          <button type="button" onClick={() => setAdding(true)} className="cal-focus" style={footBtn(big)}>
            <Plus className="h-3 w-3" /> Add check
          </button>
          {cardLinkForm === null && (
            <button type="button" onClick={() => setCardLinkForm("new")} className="cal-focus" style={footBtn(big)}>
              <Link2 className="h-3 w-3" /> Add link
            </button>
          )}
        </div>
      ))}
    </article>
  );
}

const footBtn = (big: boolean): React.CSSProperties => ({
  display: "inline-flex", alignItems: "center", gap: big ? 6 : 4, height: big ? 44 : 26, padding: big ? "0 10px" : "0 6px", borderRadius: big ? 10 : 8, border: "none",
  background: "transparent", color: "var(--cal-ink-2)", font: "inherit", fontSize: big ? 14 : 12, fontWeight: 500, cursor: "pointer",
});

/**
 * Putting a link on a routine card: the address ("https://" added if it's
 * left off) and an optional name. Enter saves, Escape puts it back.
 */
function CardLinkForm({ initialUrl = "", initialName = "", onSave, onRemove, onCancel }: {
  initialUrl?: string;
  initialName?: string;
  onSave: (url: string, name: string) => void;
  onRemove?: () => void;
  onCancel: () => void;
}) {
  const fingers = useFingers();
  const [url, setUrl] = useState(initialUrl);
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = () => {
    const tidy = tidyUrl(url);
    if (!tidy) { setProblem("That isn't a web address. Paste the full address, like https://…"); return; }
    onSave(tidy, name.replace(/\s+/g, " ").trim());
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); submit(); }
    // Escape only closes this; it mustn't also close the routines behind.
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); }
  };
  const btn: React.CSSProperties = { height: fingers ? 44 : 28, padding: fingers ? "0 14px" : "0 10px", borderRadius: fingers ? 11 : 9, fontSize: fingers ? 14 : 12.5 };
  const field: React.CSSProperties = { height: fingers ? 44 : 30, width: "100%", fontSize: 12.5, background: "var(--cal-surface)" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 6, borderRadius: 10, background: "var(--cal-surface-2)", border: "1px solid var(--cal-line)" }}>
      <input
        autoFocus
        type="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-label="Link address"
        placeholder="Paste a link"
        value={url}
        onChange={(e) => { setUrl(e.target.value); setProblem(null); }}
        onKeyDown={keys}
        className="cal-field"
        style={field}
      />
      <input
        aria-label="Name for the link (optional)"
        placeholder="Name (optional)"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={keys}
        className="cal-field"
        style={field}
      />
      {problem && <span role="alert" style={{ fontSize: 12, color: "var(--cal-danger-fg)" }}>{problem}</span>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <button type="button" onClick={submit} className="cal-focus" style={{ ...btn, border: "none", background: "var(--cal-brand)", color: "var(--cal-on-brand)", fontWeight: 600, cursor: "pointer" }}>
          Save
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} className="cal-btn" style={{ ...btn, color: "var(--cal-danger-fg)" }}>
            <Trash2 className="h-3.5 w-3.5" /> Remove link
          </button>
        )}
        <button type="button" onClick={onCancel} className="cal-btn" style={btn}>Cancel</button>
        {initialUrl && (
          <a href={initialUrl} target="_blank" rel="noopener noreferrer" className="cal-btn" style={{ ...btn, textDecoration: "none", color: "var(--cal-brand-text)" }}>
            <ExternalLink className="h-3.5 w-3.5" /> Open
          </a>
        )}
      </div>
    </div>
  );
}

/** The mark beside what's chosen in a menu, and its space beside what isn't. */
const Tick = ({ on }: { on: boolean }) => (
  <span style={{ width: 16, flex: "none", display: "inline-grid", placeItems: "center" }}>{on && <><Check className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Chosen: </span></>}</span>
);

/** A line in a card's ⋯ whose choices open under it, as a task card's do: a list beside the menu is off the edge of a phone. */
function SubList({ title, open, onToggle, children }: { title: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const choices = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) choices.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  return (
    <>
      <Menu.Item className="cal-menu-item" aria-expanded={open} onSelect={(e) => { e.preventDefault(); onToggle(); }}>
        {title}
        <ChevronRight className="ml-auto h-3.5 w-3.5" style={{ color: "var(--cal-muted)", transform: open ? "rotate(90deg)" : undefined }} aria-hidden="true" />
      </Menu.Item>
      {open && <div ref={choices}>{children}</div>}
    </>
  );
}

function MenuHeading({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--cal-muted)", padding: "8px 12px 4px" }}>
      {children}
    </div>
  );
}
