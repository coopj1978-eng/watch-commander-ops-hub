import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, ExternalLink, Link2, ListChecks, MessageSquareText, Plus, SquareArrowOutUpRight, Target, Truck, type LucideIcon } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { crewing, handover, task } from "@/client";
import { DidntLoad } from "@/components/DidntLoad";
import { LogSickDialog } from "@/components/LogSickDialog";
import { ShiftHero } from "@/components/ShiftHero";
import { CardLink, TickBox, cardPage } from "@/components/TaskCard";
import { Lines, NoteBody, saysHowMany } from "@/components/handover/NoteBody";
import { refreshHandovers, shiftWords } from "@/components/handover/HandoverDialog";
import { CrewPanel, type CrewStep } from "@/components/home/CrewPanels";
import { CrewSheet, SHEET_FOOT, type SheetChange } from "@/components/home/CrewSheet";
import { useMyShifts } from "@/components/home/MyNextShifts";
import { Body, Choice, Choices, LINE, PRESS, ROOM, Top } from "@/components/home/PanelParts";
import { ShiftWeatherChip } from "@/components/home/ShiftWeather";
import { BAND, ON_BAND, type Band } from "@/components/home/bands";
import { LineLinkText } from "@/components/tasks/LineEditInput";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import { copyLast, fillCrew, howFilled, onDay } from "@/lib/crewPicks";
import { keepSheet, keptSheet } from "@/lib/keptSheet";
import { didntLoad } from "@/lib/loads";
import { MANAGER_ACTIONS, useCanOpen } from "@/lib/navigation";
import { useIsCrewCommander, useUserRole } from "@/lib/rbac";
import {
  boardLink, checkRows, dayLists, dayWords, leftOn, notesForShift, offList, outOnBoard, sheetShifts, whyWords, type CheckRow, type SheetShift, type Timed,
} from "@/lib/rollCall";
import { carriedOver, jobPlace } from "@/lib/shiftPlan";
import { sameWatch, shiftWhen } from "@/lib/shiftStrip";
import { shortName } from "@/lib/shiftToday";
import { taskLinks } from "@/lib/taskLinks";
import { canTickTask, tickTime, useIsPhone } from "@/lib/taskUi";
import { useCrewChange, type CrewChanging } from "@/lib/useCrewChange";
import { useCrewSheet } from "@/lib/useCrewSheet";
import { useHandoverNews } from "@/lib/useHandoverNews";
import { useKept } from "@/lib/useKept";
import { useNow } from "@/lib/useNow";
import { useShiftPlan } from "@/lib/useShiftPlan";
import { useTicks } from "@/lib/useTicks";
import { cn } from "@/lib/utils";

type ShiftTask = task.ShiftTask;

// A WC's and CC's Home on a phone (John, 31 Dec 2026), in the order a shift
// starts: the crew sheet to set up and read out at roll call, one press to the
// pages they use most, the day's jobs and calendar, then the crew's checks and
// the office's to work through and tick. Everything is done from here. Below it
// the rest of Home is as it was, and a wider screen keeps the shift panel.

/** The top of a WC's and CC's Home. */
export function HomeTop() {
  const phone = useIsPhone();
  const { user } = useAuth();
  const theirs = useIsCrewCommander();
  const now = useNow();
  const mine = useMyShifts(phone && theirs);
  const shifts = useMemo(() => sheetShifts(now, user?.watch_unit, mine.data?.shifts), [now, user?.watch_unit, mine.data]);

  if (!phone || !theirs || shifts.length === 0) return <ShiftHero />;
  // On a rest day the first might be an extra shift with another watch, so wait to be told.
  if (mine.isLoading && shiftWhen(shifts[0], now) !== "now") return <Skeleton className="h-96 w-full rounded-2xl" />;
  return <RollCall key={shifts[0].key} shifts={shifts} now={now} />;
}

const FOLDED = "crew-sheet-folded";
/** Somebody's pressed a name on this phone, so they know they can. */
const PRESSED = "crew-sheet-pressed";
/** The last answer is from a while back: the signal's gone, or the phone was in a pocket. */
const OLD_AFTER = 3 * 60_000;

type Panel =
  | { kind: "off" | "add" | "handover" | "mine" | "jobs" }
  | { kind: "finished"; list: "crew" | "office" }
  | { kind: "card"; id: number }
  /** Something on the crew sheet, as the sheet was when it was pressed. */
  | { kind: "crew"; opened: number; first: CrewStep; shift: SheetShift; sheet: crewing.CrewSheet };

function RollCall({ shifts, now }: { shifts: SheetShift[]; now: Date }) {
  const { user } = useAuth();
  const canOpen = useCanOpen();
  const { dismiss, toast } = useToast();
  /** This shift's sheet (0) or the one after it. */
  const [which, setWhich] = useState<0 | 1>(0);
  const shift = shifts[which] ?? shifts[0];
  const ahead = shiftWhen(shift, now) === "ahead";

  const [folded, setFolded] = useState(() => localStorage.getItem(FOLDED) === shifts[0].key);
  const fold = (to: boolean) => {
    setFolded(to);
    if (which !== 0) return;
    if (to) localStorage.setItem(FOLDED, shift.key);
    else localStorage.removeItem(FOLDED);
  };

  const sheetQ = useCrewSheet(shift);
  const me = user?.id ?? "";
  // Kept on the phone for a bay with no signal.
  useEffect(() => { if (sheetQ.data) keepSheet(me, shift, sheetQ.data, new Date()); }, [sheetQ.data, me, shift.key, shift.watch]);
  const kept = useMemo(() => (sheetQ.data ? null : keptSheet(me, shift, new Date())), [sheetQ.data, me, shift.key, shift.watch]);
  const sheet = sheetQ.data ?? kept;
  const old = sheetQ.data ? now.getTime() - sheetQ.dataUpdatedAt > OLD_AFTER : true;

  // The panel keeps what it shows while it closes.
  const [panel, setPanel] = useState<Panel | null>(null);
  // A message still up would cover the panel's heading.
  const open = (p: Panel) => { dismiss(); setPanel(p); };
  /** A finished card's list closes itself, unless something else has been opened while it was being saved. */
  const finished = (id: number) => setPanel((now) => (now?.kind === "card" && now.id === id ? null : now));

  const board = canOpen("/handover");
  const crew = useCrewChange(!!panel);
  const opened = useRef(0);
  const [pressed, setPressed] = useState(() => !!localStorage.getItem(PRESSED));
  const [sick, setSick] = useState<{ id: string; name: string } | null>(null);
  const sickPerson = useKept(sick);
  const openCrew = (first: CrewStep) => {
    if (!sheetQ.data) return;
    if (first.at === "person" && !pressed) { localStorage.setItem(PRESSED, "yes"); setPressed(true); }
    open({ kind: "crew", opened: ++opened.current, first, shift, sheet: sheetQ.data });
  };
  const filling = (["fill", "copy"] as const).find((how) => crew.saving.includes(`${how} ${shift.key}`));
  const change: SheetChange | undefined = !board || !sheetQ.data?.picks ? undefined : {
    open: openCrew,
    filling,
    hint: !pressed,
    whole: (how) => {
      if (filling) return;
      const was = sheetQ.data;
      const seats = how === "fill" ? fillCrew(was) : copyLast(was);
      if (!seats) {
        return void toast({ variant: "info", title: "Nobody could be placed", description: "Nobody who's in has the skills for a seat. Use the crewing board to do it by hand." });
      }
      void crew.save(shift, `${how} ${shift.key}`, seats, ({ undo, sheet: now }) => {
        const { said, also } = howFilled(now);
        return { undo, ...(how === "fill" ? { said, also } : { said: `Copied from ${onDay(was.picks!.last!.date, shift.date)}`, also: [said, also].filter(Boolean).join(". ") }) };
      });
    },
  };

  const day = useDay(shift, now);
  const turn = (to: 0 | 1) => {
    setWhich(to);
    setFolded(to === 0 && localStorage.getItem(FOLDED) === shifts[0].key);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="flex flex-col">
      <CrewSheet
        shift={shift}
        now={now}
        sheet={sheet}
        old={old}
        folded={folded}
        onFold={fold}
        onOff={sheetQ.data ? () => open({ kind: "off" }) : undefined}
        change={change}
        readOnly={!board}
        foot={(
          <>
            {board && <Link to={boardLink(shift)} className={SHEET_FOOT}>Crewing board</Link>}
            {shifts.length > 1 && (
              <button type="button" onClick={() => turn(which === 0 ? 1 : 0)} className={SHEET_FOOT}>
                {shiftWhen(shifts[0], now) === "ahead" ? (which === 0 ? "Shift after" : "Shift before") : which === 0 ? "Next shift" : "This shift"}
              </button>
            )}
          </>
        )}
      >
        {didntLoad(sheetQ)
          ? <DidntLoad what="The crew" of={sheetQ} className="px-4 py-4" />
          : <div className="space-y-3 px-4 py-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-7 w-full" />)}</div>}
      </CrewSheet>

      <QuickLinks />
      <DaySections shift={shift} now={now} ahead={ahead} day={day} open={open} />
      <DayPanel
        panel={panel} close={() => setPanel(null)} open={setPanel} finished={finished} shift={shift} now={now} thisShift={which === 0} day={day}
        sheet={sheetQ.data} onMarked={change && ((who) => openCrew({ at: "out", who }))}
      >
        {(shown) => (
          <CrewPanel
            key={shown.opened} first={shown.first} sheet={shown.sheet} shift={shown.shift} crew={crew} open={panel === shown}
            // Not one that's been opened since.
            close={() => setPanel((now) => (now?.kind === "crew" && now.opened === shown.opened ? null : now))}
            onSick={(who) => { setPanel(null); setSick(who); }}
          />
        )}
      </DayPanel>
      <LogSickDialog open={!!sick} onOpenChange={(to) => { if (!to) setSick(null); }} person={sickPerson} />
    </div>
  );
}

// ── The day: cards, calendar and handover, wherever they come from ──────────

type Day = ReturnType<typeof useDay>;

function useDay(shift: SheetShift, now: Date) {
  const { user } = useAuth();
  const role = useUserRole();
  const canOpen = useCanOpen();
  const boardQ = useQuery({
    queryKey: ["tasks", "shift", "mine", shift.watch],
    queryFn: () => backend.task.shiftBoard({ watch: shift.watch }),
    refetchInterval: 60_000,
  });
  // The board is the watch's shift that's on, or its next. Any other comes from its plan.
  const board = boardQ.data;
  const onBoard = board?.shift.date === shift.date && board.shift.type === shift.type;
  const planQ = useShiftPlan(board && !onBoard ? shift : null);
  const cardsQ = board && !onBoard ? planQ : boardQ;
  // Whatever's left on the check lists belongs to the shift before it, not to one
  // still to come. Its other jobs may yet be done first, so they're only counted.
  const { cards, before } = useMemo(() => {
    if (onBoard) return { cards: board.tasks, before: 0 };
    const work = (planQ.data?.items ?? []).flatMap((i) => (i.task && i.task.kind !== "check" ? [i.task] : []));
    const left = work.filter((t) => jobPlace(t.due_at, shift) === "before");
    return { cards: work.filter((t) => !left.includes(t)), before: left.filter((t) => !t.only_me && t.status !== "Done" && t.status !== "Missed").length };
  }, [onBoard, board, planQ.data, shift]);

  const from = shift.date;
  const to = shift.end.toISOString().slice(0, 10);
  const theirs = sameWatch(shift.watch, user?.watch_unit) ? undefined : shift.watch;
  const eventsQ = useQuery({
    queryKey: ["schedule", from, to, ...(theirs ? [theirs] : [])],
    queryFn: () => backend.schedule.list({ from, to, watch: theirs }),
    refetchInterval: 5 * 60_000,
  });

  const reads = canOpen("/handover");
  const newsQ = useHandoverNews(shift.watch);
  const notesQ = useQuery({
    queryKey: ["handovers", "", 20],
    queryFn: () => backend.handover.list({ limit: 20, offset: 0 }),
    enabled: reads,
  });
  const unread = newsQ.data?.unread ?? [];
  const notes = reads ? notesForShift(shift, notesQ.data?.handovers ?? [], unread) : [];
  const standing = reads ? (newsQ.data?.standing ?? []).filter((l) => !notes.some((n) => n.id === l.handover_id)) : [];

  const lists = useMemo(() => dayLists(shift, cards, eventsQ.data?.events ?? []), [shift, cards, eventsQ.data]);
  const dutyWatch = board?.on_duty_watch;
  return {
    cards, before, lists, notes, standing, unread,
    crew: checkRows(lists.crew, shift.start, now),
    office: checkRows(lists.office, shift.start, now),
    cardsQ, eventsQ, notesQ, newsQ,
    /** The server's rule: a WC or CC, your own watch's cards, or anyone's while their watch is on duty.
        Another watch's card is only here because somebody on this one has it. */
    canTick: (t: ShiftTask) => canTickTask(t, user, role, { dutyWatch, assigneeWatch: shift.watch }),
    /** A card on Tasks, which opens on your own watch's board: another watch's is on its shift. */
    onTasks: (t: ShiftTask) => (theirs ? `/tasks?shift=${shift.key}&task=${t.id}` : `/tasks?task=${t.id}`),
  };
}

/** "Done" with a way back, for a card ticked in one press. Gives back whether it was saved. */
function useFinish() {
  const { toast } = useToast();
  const { tickCard } = useTicks();
  return async (card: ShiftTask) => {
    if (!(await tickCard(card, true))) return false; // it's been said that it wasn't
    toast({
      title: "Done", description: card.title, duration: 10_000,
      action: <ToastAction altText="Undo" onClick={() => void tickCard({ ...card, status: "Done" }, false, card.status)}>Undo</ToastAction>,
    });
    return true;
  };
}

// ── One press to the pages they use most ────────────────────────────────────

const QUICK: { name: string; to: string; Icon: LucideIcon }[] = [
  { name: "Assistant", to: "/assistant", Icon: MessageSquareText },
  { name: "J4", to: "/equipment", Icon: Truck },
  { name: "Targets", to: "/targets", Icon: Target },
  { name: "Links", to: "/links", Icon: Link2 },
  { name: "Guides", to: "/guides", Icon: ListChecks },
];

function QuickLinks() {
  const canOpen = useCanOpen();
  return (
    <nav aria-label="Quick links" className="-mx-1.5 mt-3.5 flex flex-wrap">
      {QUICK.filter((q) => canOpen(q.to)).map(({ name, to, Icon }) => (
        <Link key={name} to={to} className="flex flex-[1_0_2.9rem] flex-col items-center gap-1 rounded-xl py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="grid h-10 w-11 place-items-center rounded-xl border border-border bg-card"><Icon aria-hidden className="h-5 w-5" /></span>
          {name}
        </Link>
      ))}
    </nav>
  );
}

// ── The lists on the page ───────────────────────────────────────────────────

const LABEL = "w-[5.25rem] shrink-0 text-sm text-muted-foreground";
const ROW = "flex min-h-12 w-full items-center gap-2 px-4 py-1.5 text-left leading-snug";
const SMALL = "block text-[13px] text-muted-foreground";

/** One part of the page: its name on a band of its own colour, and its lines under it. */
function Part({ title, band, more, children }: { title: string; band: Band; more?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-4 overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <div className={cn("flex min-h-11 flex-wrap items-center gap-x-2 pl-4 pr-2", BAND[band])}>
        <h2 id={id} className="py-1 text-base font-semibold">{title}</h2>
        {more && <div className="ml-auto flex min-h-11 items-center gap-2">{more}</div>}
      </div>
      <ul className="divide-y divide-border">{children}</ul>
    </section>
  );
}

/** A line that opens something, with how much is in it on the right. */
function OpenRow({ label, children, right, onClick, to }: { label: ReactNode; children: ReactNode; right?: ReactNode; onClick?: () => void; to?: string }) {
  const inner = (
    <>
      <span className={LABEL}>{label}</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {right && <span className="shrink-0 text-[15px] font-semibold">{right}</span>}
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
    </>
  );
  return <li>{to ? <Link to={to} className={cn(ROW, PRESS)}>{inner}</Link> : <button type="button" onClick={onClick} className={cn(ROW, PRESS)}>{inner}</button>}</li>;
}

/** A line whose box, on the right like everything else you press, finishes its card. The rest of it opens the job or the entry. */
function TickRow({ label, children, to, card, can, onDone }: { label: ReactNode; children: ReactNode; to: string; card: ShiftTask; can: boolean; onDone: (card: ShiftTask) => void }) {
  return (
    <li className="flex min-h-12 items-stretch">
      <Link to={to} className={cn("flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-4 leading-snug", PRESS)}>
        <span className={LABEL}>{label}</span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      </Link>
      <button
        type="button"
        role="checkbox"
        aria-checked={false}
        aria-label={`Done: ${card.title}`}
        disabled={!can}
        onClick={() => onDone(card)}
        className={cn("flex shrink-0 items-center pl-3 pr-4", PRESS)}
      >
        <TickBox size={26} shut={!can} />
      </button>
    </li>
  );
}

const hasLines = (t: ShiftTask) => !!t.checklist?.length;
const whoFor = (t: ShiftTask, me?: string) => (!t.assigned_to_user_id ? "For anyone" : t.assigned_to_user_id === me ? "For you" : `For ${t.assigned_to_name ?? "somebody"}`);

/** A job. One with a list opens the list. */
function JobRow({ card, to, shift, now, can, onDone, onList }: { card: ShiftTask; to: string; shift: SheetShift; now: Date; can: boolean; onDone: (card: ShiftTask) => void; onList: () => void }) {
  const { user } = useAuth();
  const late = carriedOver(card.due_at, shift.start, now);
  const about = [
    whoFor(card, user?.id),
    card.priority === "High" && "high priority",
    late && `due ${new Date(card.due_at!).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" })}`,
  ].filter(Boolean).join(", ");
  const words = <>{card.title}<span className={SMALL}>{about}</span></>;
  if (hasLines(card)) return <OpenRow label="Job" right={`${leftOn(card)} left`} onClick={onList}>{words}</OpenRow>;
  return <TickRow label="Job" to={to} card={card} can={can} onDone={onDone}>{words}</TickRow>;
}

/** Something in the calendar, ticked here too when it has a card. */
function TimedRow({ line, can, onDone, onList }: { line: Timed; can: boolean; onDone: (card: ShiftTask) => void; onList: (id: number) => void }) {
  const label = line.time ? <span className="font-mono text-[15px] font-medium">{line.time}</span> : "All day";
  const card = line.card?.status === "Done" ? undefined : line.card;
  if (card && hasLines(card)) return <OpenRow label={label} right={`${leftOn(card)} left`} onClick={() => onList(card.id)}>{line.what}</OpenRow>;
  if (!card) return <OpenRow label={label} to={line.to}>{line.what}</OpenRow>;
  return <TickRow label={label} to={line.to} card={card} can={can} onDone={onDone}>{line.what}</TickRow>;
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The most of the calendar to list before folding the rest: on some days the station has nine whole-day entries. */
const EVENTS_SHOWN = 6;
const DoneRow = ({ n, onClick }: { n: number; onClick: () => void }) => (
  <OpenRow label={<TickBox done size={26} />} onClick={onClick}><span className="text-muted-foreground">{n} done</span></OpenRow>
);

function DaySections({ shift, now, ahead, day, open }: { shift: SheetShift; now: Date; ahead: boolean; day: Day; open: (p: Panel) => void }) {
  const { lists, before, notes, standing, unread, cardsQ, eventsQ, notesQ, newsQ, canTick, onTasks } = day;
  const finish = useFinish();
  const onDone = (card: ShiftTask) => void finish(card);
  /** The shift whose calendar has been opened out. */
  const [unfolded, setUnfolded] = useState<string | null>(null);
  // One over isn't worth a line to say so.
  const timed = unfolded === shift.key || lists.timed.length <= EVENTS_SHOWN + 1 ? lists.timed : lists.timed.slice(0, EVENTS_SHOWN);
  const folded = lists.timed.length - timed.length;
  const mine = [lists.mine.events.length && `${lists.mine.events.length} on your calendar`, lists.mine.tasks.length && many(lists.mine.tasks.length, "job")].filter(Boolean).join(", ");
  const toRead = notes.filter((n) => unread.includes(n.id)).length;
  const from = [...new Set(notes.map((n) => n.watch))];
  const loading = cardsQ.isLoading || eventsQ.isLoading;
  const missing = [cardsQ, eventsQ].filter((q) => didntLoad(q));
  const nothing = !loading && missing.length === 0 && !lists.timed.length && !lists.jobs.length && !lists.done.length && !before && !notes.length && !standing.length && !mine;

  return (
    <>
      <Part
        title={ahead ? dayWords(shift, now) : "This shift"}
        band="shift"
        more={(
          <>
            <ShiftWeatherChip start={shift.start} end={shift.end} ahead={ahead} />
            <button type="button" onClick={() => open({ kind: "add" })} className={cn(ON_BAND, "gap-1 pr-2.5 text-[15px] font-semibold text-brand")}>
              <Plus aria-hidden className="h-[18px] w-[18px]" />Add
            </button>
          </>
        )}
      >
        {timed.map((t) => <TimedRow key={t.key} line={t} can={!!t.card && canTick(t.card)} onDone={onDone} onList={(id) => open({ kind: "card", id })} />)}
        {folded > 0 && (
          <li>
            <button type="button" aria-expanded={false} onClick={() => setUnfolded(shift.key)} className={cn(ROW, PRESS, "font-semibold text-brand")}>
              <span className={LABEL} />{folded} more in the calendar
            </button>
          </li>
        )}
        {lists.jobs.map((t) => <JobRow key={t.id} card={t} to={onTasks(t)} shift={shift} now={now} can={canTick(t)} onDone={onDone} onList={() => open({ kind: "card", id: t.id })} />)}
        {loading && [0, 1, 2].map((i) => <li key={i} className="flex min-h-12 items-center px-4"><Skeleton className="h-6 w-full" /></li>)}
        {missing.length > 0 && (
          <li><DidntLoad what={missing.length === 2 ? "The jobs and the calendar" : missing[0] === eventsQ ? "The calendar" : "The jobs and checks"} of={missing} className="px-4 py-3" /></li>
        )}
        {nothing && <li className={cn(ROW, "text-muted-foreground")}>Nothing on the board or the calendar</li>}
        {didntLoad(notesQ, newsQ)
          ? <li><DidntLoad what="The handover" of={[notesQ, newsQ]} className="px-4 py-3" /></li>
          : (notes.length > 0 || standing.length > 0) && (
            <OpenRow label="Handover" onClick={() => open({ kind: "handover" })} right={toRead > 1 ? `${toRead} to read` : toRead ? "To read" : many(notes.reduce((n, x) => n + saysHowMany(x), 0) + standing.length, "note")}>
              {from.length ? `From ${from.join(" and ")} Watch` : "For every watch"}
            </OpenRow>
          )}
        {before > 0 && <OpenRow label="Before" to={`/tasks?shift=${shift.key}`}>{before} still to do</OpenRow>}
        {mine && <OpenRow label="Just you" onClick={() => open({ kind: "mine" })}>{mine}</OpenRow>}
        {lists.done.length > 0 && <DoneRow n={lists.done.length} onClick={() => open({ kind: "jobs" })} />}
      </Part>

      <CheckSection title="Crew's checks" rows={day.crew} open={open} list="crew" />
      <CheckSection title="Office" rows={day.office} open={open} list="office">
        {lists.oneToOnes.map((o) => <OpenRow key={o.key} label="1:1" to={o.to}>{o.name}</OpenRow>)}
      </CheckSection>
    </>
  );
}

/** One of the two check lists: what's left on each card, and the finished ones folded into a line. */
function CheckSection({ title, rows, list, open, children }: { title: string; rows: CheckRow[]; list: "crew" | "office"; open: (p: Panel) => void; children?: ReactNode[] }) {
  const todo = rows.filter((r) => r.left > 0 || r.card.status !== "Done");
  const done = rows.length - todo.length;
  if (rows.length === 0 && !children?.length) return null;
  return (
    <Part title={title} band={list}>
      {todo.map((r) => (
        <OpenRow key={r.card.id} label={r.often} right={hasLines(r.card) ? `${r.left} left` : "To do"} onClick={() => open({ kind: "card", id: r.card.id })}>
          {r.name}{r.due && <span className={SMALL}>{r.due}</span>}
        </OpenRow>
      ))}
      {children}
      {done > 0 && <DoneRow n={done} onClick={() => open({ kind: "finished", list })} />}
    </Part>
  );
}

// ── What opens over the page ────────────────────────────────────────────────

function DayPanel({ panel, close, open, finished, shift, now, thisShift, day, sheet, onMarked, children }: {
  panel: Panel | null;
  close: () => void;
  open: (p: Panel) => void;
  finished: (id: number) => void;
  shift: SheetShift;
  now: Date;
  thisShift: boolean;
  day: Day;
  sheet?: crewing.CrewSheet;
  /** Somebody who was only marked as not in, pressed on the list of who's off. */
  onMarked?: (who: crewing.SheetPerson) => void;
  /** What opens when the crew sheet's pressed. */
  children: (shown: Extract<Panel, { kind: "crew" }>) => ReactNode;
}) {
  const shown = useKept(panel);
  const card = shown?.kind === "card" ? day.cards.find((t) => t.id === shown.id) ?? null : null;
  // A card that's done and left over from an earlier day comes off the list: it stays here until this closes.
  const keptCard = useKept(card);
  return (
    <Dialog open={!!panel} onOpenChange={(to) => { if (!to) close(); }}>
      {/* web-design-ok: each panel brings its own title (Top, in PanelParts) */}
      <DialogContent pinned className="sm:max-w-md">
        {shown?.kind === "crew" && children(shown)}
        {shown?.kind === "off" && sheet && <OffPanel sheet={sheet} onMarked={onMarked} />}
        {shown?.kind === "add" && <AddPanel shift={shift} thisShift={thisShift} />}
        {shown?.kind === "handover" && <HandoverPanel watch={shift.watch} notes={day.notes} standing={day.standing} unread={day.unread} />}
        {shown?.kind === "mine" && <MinePanel day={day} openCard={(id) => open({ kind: "card", id })} />}
        {shown?.kind === "jobs" && <JobsDonePanel cards={day.lists.done} canTick={day.canTick} openCard={(id) => open({ kind: "card", id })} />}
        {shown?.kind === "finished" && <FinishedPanel rows={day[shown.list].filter((r) => r.card.status === "Done")} openCard={(id) => open({ kind: "card", id })} />}
        {shown?.kind === "card" && keptCard && (
          <CardPanel key={keptCard.id} card={keptCard} row={[...day.crew, ...day.office].find((r) => r.card.id === keptCard.id)} can={day.canTick(keptCard)} to={day.onTasks(keptCard)} onFinished={() => finished(keptCard.id)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function OffPanel({ sheet, onMarked }: { sheet: crewing.CrewSheet; onMarked?: (who: crewing.SheetPerson) => void }) {
  const why = new Map(sheet.why.map((w) => [w.id, w]));
  const down = new Map(outOnBoard(sheet).map((o) => [o.id ?? o.name, `Still down for ${o.label} on ${o.pump.toUpperCase()}`]));
  return (
    <>
      <Top title="Off this shift">Only WCs and CCs see why</Top>
      <Body>
        <Choices>
          {offList(sheet).map((p) => {
            const reason = why.get(p.id ?? "");
            const about = [whyWords(reason), down.get(p.id ?? p.name)].filter(Boolean).join(". ");
            // Marked from the sheet, so it's put right there. Everyone else is booked off, on their own page.
            const marked = onMarked && reason?.why === "Not in";
            return <Choice key={p.id ?? p.name} name={p.name} about={about} {...(marked ? { onClick: () => onMarked(p), more: true } : { to: p.id && `/people/${encodeURIComponent(p.id)}` })} />;
          })}
        </Choices>
      </Body>
    </>
  );
}

function AddPanel({ shift, thisShift }: { shift: SheetShift; thisShift: boolean }) {
  const { user } = useAuth();
  const canOpen = useCanOpen();
  // The Tasks page opens on your own watch's board. Another shift has to be named.
  const job = thisShift && sameWatch(shift.watch, user?.watch_unit) ? "/tasks?new=1" : `/tasks?shift=${shift.key}&new=1`;
  // The same things as the "+" on every other page, for the shift on the sheet.
  const like = (page: string) => MANAGER_ACTIONS.find((a) => a.to.startsWith(page) && a.to.includes("new=1"))!;
  const add = [
    { ...like("/tasks"), to: job, name: "A job for this shift" },
    { ...like("/calendar"), to: `/calendar?new=1&date=${shift.date}&shift=${shift.key}`, name: "A calendar event" },
    { ...like("/handover"), name: "A handover note" },
  ].filter((a) => canOpen(a.to));
  return (
    <>
      <Top title="Add" />
      <Body>
        <Choices>
          {add.map(({ name, hint, to, Icon, tint }) => (
            <Choice key={name} to={to} name={name} about={hint} icon={<span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", tint)}><Icon aria-hidden className="h-5 w-5" /></span>} />
          ))}
        </Choices>
      </Body>
    </>
  );
}

function HandoverPanel({ watch, notes, standing, unread }: { watch: string; notes: handover.Handover[]; standing: handover.StandingLine[]; unread: number[] }) {
  const { user } = useAuth();
  /** You're working another watch's shift: what's for them is theirs to mark, and the server says so. */
  const theirs = !sameWatch(watch, user?.watch_unit);
  const client = useQueryClient();
  const { toast } = useToast();
  const read = useMutation({
    mutationFn: (id: number) => backend.handover.markRead(id),
    networkMode: "always", // with no signal it says so, like a tick
    onSuccess: () => { refreshHandovers(client); toast({ title: "Marked as read" }); },
    onError: (e: Error) => toast({ title: "It wasn't marked as read", description: e.message, variant: "destructive" }),
  });
  const only = notes.length === 1 ? notes[0] : null;
  return (
    <>
      <Top title={only ? `Handover from ${only.watch} Watch` : "Handover"}>{only ? shiftWords(only) : `From the last shift, and any ${theirs ? `${watch} Watch` : "your watch"} hasn't read`}</Top>
      <DialogBody className="py-4">
        {notes.map((n) => (
          <section key={n.id} className="space-y-4">
            {!only && <h3 className="font-semibold">{n.watch} Watch, {shiftWords(n)}</h3>}
            <NoteBody note={n} />
            <p className="text-[13px] text-muted-foreground">By {n.written_by_name ?? "someone who has left"}{n.read_at && `, read${n.read_by_name ? ` by ${n.read_by_name}` : ""}`}{theirs && unread.includes(n.id) && `. Only ${watch} Watch can mark it as read.`}</p>
            {!theirs && unread.includes(n.id) && <Button variant="outline" className="w-full" disabled={read.isPending} onClick={() => read.mutate(n.id)}><Check />Mark as read</Button>}
          </section>
        ))}
        {standing.length > 0 && <section><h3 className="text-[13px] font-medium text-muted-foreground">For every watch</h3><Lines items={standing} /></section>}
      </DialogBody>
      <DialogFooter><Button asChild variant="ghost"><Link to="/handover?tab=handover">All handover notes</Link></Button></DialogFooter>
    </>
  );
}

function MinePanel({ day, openCard }: { day: Day; openCard: (id: number) => void }) {
  const finish = useFinish();
  const { events, tasks } = day.lists.mine;
  return (
    <>
      <Top title="Just you">Only you see these on Home. They're off the list you read out.</Top>
      <Body className="px-1">
        <ul className="divide-y divide-border">
          {events.map((e) => <TimedRow key={e.key} line={e} can={!!e.card && day.canTick(e.card)} onDone={(c) => void finish(c)} onList={openCard} />)}
          {tasks.filter((t) => t.status !== "Done").map((t) => (hasLines(t)
            ? <OpenRow key={t.id} label="Job" right={`${leftOn(t)} left`} onClick={() => openCard(t.id)}>{t.title}</OpenRow>
            : <TickRow key={t.id} label="Job" to={day.onTasks(t)} card={t} can onDone={(c) => void finish(c)}>{t.title}</TickRow>))}
          {tasks.filter((t) => t.status === "Done").map((t) => (hasLines(t)
            ? <FinishedRow key={t.id} card={t} name={t.title} openCard={openCard} className="w-full px-4" />
            : <DoneCard key={t.id} card={t} can className="w-full px-4" />))}
        </ul>
      </Body>
    </>
  );
}

/** "You, 08:20" or "Tom W, 08:41". */
function useWhen() {
  const { user } = useAuth();
  return (id?: string, name?: string, at?: string) =>
    [id && id === user?.id ? "You" : name && shortName(name), at && tickTime(at)].filter(Boolean).join(", ");
}

/** A finished card with no list. Pressing it puts it back. */
function DoneCard({ card, can, className = ROOM }: { card: ShiftTask; can: boolean; className?: string }) {
  const { tickCard } = useTicks();
  const when = useWhen();
  return (
    <li>
      <button type="button" role="checkbox" aria-checked disabled={!can} onClick={() => void tickCard(card, false)} className={cn(LINE, PRESS, className)}>
        <TickBox done size={26} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{card.title}</span>
        <span className="max-w-[45%] shrink-0 text-right text-[13px] text-muted-foreground">{when(card.completed_by, card.completed_by_name, card.completed_at)}</span>
      </button>
    </li>
  );
}

function JobsDonePanel({ cards, canTick, openCard }: { cards: ShiftTask[]; canTick: (t: ShiftTask) => boolean; openCard: (id: number) => void }) {
  return (
    <>
      <Top title="Done this shift">{cards.length ? "Press one to put it back" : "Nothing's done now"}</Top>
      <Body>
        <ul className="divide-y divide-border">
          {cards.map((t) => (hasLines(t) ? <FinishedRow key={t.id} card={t} name={t.title} openCard={openCard} /> : <DoneCard key={t.id} card={t} can={canTick(t)} />))}
        </ul>
      </Body>
    </>
  );
}

/** A finished card with a list. Pressing it opens the list. */
function FinishedRow({ card, name, about, openCard, className = ROOM }: { card: ShiftTask; name: string; about?: string; openCard: (id: number) => void; className?: string }) {
  const when = useWhen();
  return (
    <li>
      <button type="button" onClick={() => openCard(card.id)} className={cn(LINE, PRESS, className)}>
        <TickBox done size={26} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}{about && <span className={SMALL}>{about}</span>}</span>
        <span className="max-w-[45%] shrink-0 text-right text-[13px] text-muted-foreground">{when(card.completed_by, card.completed_by_name, card.completed_at)}</span>
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

function FinishedPanel({ rows, openCard }: { rows: CheckRow[]; openCard: (id: number) => void }) {
  return (
    <>
      <Top title="Finished">Press one to see its list</Top>
      <Body><ul className="divide-y divide-border">{rows.map((r) => <FinishedRow key={r.card.id} card={r.card} name={r.name} about={r.often} openCard={openCard} />)}</ul></Body>
    </>
  );
}

// ── A card's list ───────────────────────────────────────────────────────────

/**
 * A check or a job, with every line to tick. Somebody else's tick is only taken
 * off when it's asked for twice. The last tick closes it: the message that says
 * it's in Done, with Undo, comes up where its heading and its ✕ are.
 */
function CardPanel({ card, row, can, to, onFinished }: { card: ShiftTask; row?: CheckRow; can: boolean; to: string; onFinished: () => void }) {
  const { user } = useAuth();
  const { tickLine, tickCard } = useTicks();
  const finish = useFinish();
  const when = useWhen();
  /** The line whose tick somebody else made, being asked about. */
  const [asking, setAsking] = useState<string | null>(null);
  const lines = card.checklist ?? [];
  const left = leftOn(card);
  const stillLeft = useRef(left);
  useEffect(() => { stillLeft.current = left; }, [left]);
  const tick = async (label: string, done: boolean) => {
    const saved = await tickLine(card, label, done);
    // Not if a line's been unticked again while that one was being saved.
    if (done && saved?.status === "Done" && !stillLeft.current) onFinished();
  };
  const how = [row ? row.often : whoFor(card, user?.id), row?.due && row.due[0].toLowerCase() + row.due.slice(1), left ? (lines.length ? `${left} left` : "to do") : "all done"].filter(Boolean).join(", ");
  const page = cardPage(card as unknown as Parameters<typeof cardPage>[0]);
  const links = taskLinks(card.attachments);

  return (
    <>
      <Top title={row?.name ?? card.title}>{how}</Top>
      <Body>
        {card.description && <p className="whitespace-pre-wrap py-2 text-[15px] [overflow-wrap:anywhere]">{card.description}</p>}
        {(page || links.length > 0) && (
          <div className="flex flex-wrap gap-2 py-2">
            {page && <CardLink href={page.href} icon={ExternalLink} full>{page.label}</CardLink>}
            {links.map((l) => <CardLink key={l.index} href={l.url} icon={Link2} full>{l.label}</CardLink>)}
          </div>
        )}
        <ul className="divide-y divide-border">
          {lines.length === 0 && (
            <li>
              <button type="button" role="checkbox" aria-checked={!left} disabled={!can} onClick={() => (left ? void finish(card).then((ok) => ok && onFinished()) : void tickCard(card, false))} className={cn(LINE, ROOM, PRESS)}>
                <TickBox done={!left} shut={!can} size={26} />
                <span className="min-w-0 flex-1">Done</span>
                {!left && <span className="shrink-0 text-[13px] text-muted-foreground">{when(card.completed_by, card.completed_by_name, card.completed_at)}</span>}
              </button>
            </li>
          )}
          {lines.map((l, i) => {
            const byOther = !!l.done && !!l.done_by && l.done_by !== user?.id;
            const press = () => {
              if (byOther) return setAsking((a) => (a === l.label ? null : l.label));
              void tick(l.label, !l.done);
            };
            const by = l.done ? when(l.done_by, l.done_by_name, l.done_at) : "";
            const box = <TickBox done={!!l.done} shut={!can} size={26} />;
            const who = by && <span className="max-w-[45%] shrink-0 text-right text-[13px] text-muted-foreground">{by}</span>;
            const pressable = { type: "button", role: "checkbox", "aria-checked": !!l.done, disabled: !can, onClick: press } as const;
            return (
              <li key={`${i}-${l.label}`}>
                {l.url ? (
                  <div className="flex min-h-[46px] items-center">
                    <button {...pressable} aria-label={by ? `${l.label}, ${by}` : l.label} className={cn("-ml-2 flex min-h-[46px] w-[50px] shrink-0 items-center rounded-lg pl-2", PRESS)}>{box}</button>
                    <LineLinkText label={l.label} url={l.url} className="py-2" style={{ marginLeft: -4 }} />
                    {who && <span aria-hidden className="ml-2 contents">{who}</span>}
                  </div>
                ) : (
                  <button {...pressable} className={cn(LINE, ROOM, PRESS)}>
                    {box}
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{l.label}</span>
                    {who}
                  </button>
                )}
                {asking === l.label && byOther && (
                  <div role="status" className="mb-2 flex items-center gap-3 rounded-xl bg-accent py-1 pl-3 pr-1 text-sm">
                    <span className="min-w-0 flex-1">Ticked by {l.done_by_name ?? "somebody else"}{l.done_at && `, ${tickTime(l.done_at)}`}</span>
                    <Button size="sm" variant="outline" className="min-h-10" onClick={() => { setAsking(null); void tick(l.label, false); }}>Untick</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <Link to={to} className={cn("mt-1 flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-brand", PRESS)}>
          <SquareArrowOutUpRight aria-hidden className="h-4 w-4" />Open on Tasks
        </Link>
      </Body>
    </>
  );
}
