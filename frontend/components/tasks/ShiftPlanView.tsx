import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Circle, Clock, Moon, RotateCcw, Sun, XCircle } from "lucide-react";
import { SectionJumps } from "@/components/SectionJumps";
import { tagStyle } from "@/components/TaskCard";
import ShiftCard, { type CardDoes } from "@/components/tasks/ShiftCard";
import { EventCard, InspectionCard, TrainingCard } from "@/components/tasks/ShiftEvents";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import backend from "@/lib/backend";
import { CALENDAR_EVENTS_KEY } from "@/lib/calendarQueries";
import { useIsFeatureEnabled } from "@/lib/feature-flags";
import { comingCard, planParts, shiftEvents } from "@/lib/shiftPlan";
import { chipDay, dateOnShift, sameWatch, shiftWhen, type StripShift } from "@/lib/shiftStrip";
import { useIsPhone } from "@/lib/taskUi";
import type { useShiftPlan } from "@/lib/useShiftPlan";
import { cn } from "@/lib/utils";
import type { task } from "~backend/client";

// A shift opened in full, picked from the row of shifts (John, Dec 2026: "click
// on the tomorrow button or next shift and it should bring everything up in
// full, tick box, calendar entries, training etc."). Everything the shift has
// is on the one page with nothing to tap into: what's on the calendar, the
// training, the watch's tasks, every line of the checks and whatever is still
// to do from before. A shift that's over keeps the short list of how it went.

type PlanItem = task.PlanItem;

interface Props {
  shift: StripShift;
  /** Its cards: the page has them too, to tick and open them. */
  plan: ReturnType<typeof useShiftPlan>;
  me?: string;
  myWatch?: string | null;
  /** WC/CC can see another watch's calendar. */
  isManager: boolean;
  /** What can be done with a card that's been made. */
  cardDoes: (card: task.ShiftTask) => CardDoes;
  /** The shifts either side, among those in the row. */
  prev: StripShift | null;
  next: StripShift | null;
  onGo: (shift: StripShift) => void;
  onBack: () => void;
}

const DAY = 86_400_000;
const UK = "Europe/London";
const hhmm = (d: string | Date) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: UK });
const shortDay = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: UK });
const longDay = (date: string, short?: boolean) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-GB", { weekday: short ? "short" : "long", day: "numeric", month: "long", timeZone: "UTC" });
};
/** "Tomorrow, night, White Watch" */
const nameOf = (s: StripShift) => [chipDay(s.date, new Date()), s.type, s.watch && `${s.watch} Watch`].filter(Boolean).join(", ");

export default function ShiftPlanView({ shift, plan, me, myWatch, isManager, cardDoes, prev, next, onGo, onBack }: Props) {
  const { toast } = useToast();
  const isPhone = useIsPhone();
  const past = (plan.data?.when ?? shiftWhen(shift, new Date())) === "past";
  const own = sameWatch(shift.watch, myWatch);
  const watchCalendar = !!shift.watch && (own || isManager);
  const canOpenCalendar = useIsFeatureEnabled("calendar");
  const hasTraining = useIsFeatureEnabled("training") && !!shift.watch;

  // Going on to the next shift takes away the button that was pressed, so the
  // keyboard and a screen reader start again from the new shift's name.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  const calendar = useQuery({
    queryKey: [CALENDAR_EVENTS_KEY, "shift", shift.key, isManager ? shift.watch : null],
    queryFn: async () => (await backend.calendar.list({
      ...(isManager && shift.watch ? { watch: shift.watch } : {}),
      // A day either side catches all-day entries; each is then checked against the shift.
      start_date: new Date(shift.start.getTime() - DAY).toISOString(),
      end_date: new Date(shift.end.getTime() + DAY).toISOString(),
      limit: 300,
    })).events,
    staleTime: 60_000,
  });
  const inspections = useQuery({
    queryKey: ["cal-inspections", "shift", shift.key],
    queryFn: async () => (await backend.inspection.list({ limit: 500 })).inspections.filter((i) => dateOnShift(i.scheduled_for, shift)),
    staleTime: 60_000,
  });
  const training = useQuery({
    queryKey: ["training", "shift", shift.key],
    queryFn: async () => (await backend.training.list({ watch: shift.watch!, start_date: shift.date, end_date: shift.date, limit: 50 })).records
      .filter((r) => r.status !== "cancelled"),
    enabled: hasTraining,
    staleTime: 60_000,
  });

  const items = plan.data?.items;
  const { entries, drills, jobFor, due, checks, before } = useMemo(() => {
    const events = shiftEvents(calendar.data ?? [], shift, { me, ownWatch: own, watchCalendar })
      // The training's own record says more than its copy on the calendar.
      .filter((e) => !(hasTraining && e.source_type === "training"));
    // The task made for a calendar entry is ticked off on the entry itself.
    const shown = new Set(events.map((e) => Number(e.id)));
    const jobFor = new Map<number, task.ShiftTask>();
    for (const { task: t } of items ?? []) {
      const event = Number(t?.calendar_event_id);
      if (t && shown.has(event) && !jobFor.has(event)) jobFor.set(event, t);
    }
    const parts = planParts(items ?? [], shift, new Set([...jobFor.values()].map((t) => Number(t.id))));
    // Looking back, a job finished on the shift was finished on it, whenever it was due.
    const late = past ? parts.before.filter((i) => i.kind === "watch") : [];
    return {
      entries: events.filter((e) => !(hasTraining && e.event_type === "training")),
      drills: events.filter((e) => hasTraining && e.event_type === "training"),
      jobFor,
      due: { dated: [...late, ...parts.jobs], undated: parts.undated },
      checks: parts.checks,
      before: parts.before.filter((i) => !late.includes(i)),
    };
  }, [calendar.data, items, shift, me, own, watchCalendar, hasTraining, past]);

  // Entries and their tasks are paired up, so both are waited for: a card that
  // showed under Tasks and then jumped to the calendar would look like one gone.
  const waiting = plan.isPending || calendar.isPending;
  const failed = plan.isError && !plan.data;
  const visits = inspections.data ?? [];

  // ── Cards ────────────────────────────────────────────────────────────────
  const shiftStart = shift.start.toISOString();
  const notYet = (opens: string): CardDoes => ({
    mayTick: false,
    onTickLine: () => {},
    onTickCard: () => {},
    onShut: () => toast({
      variant: "info",
      title: `This opens at ${hhmm(opens)} on ${shortDay(opens)}`,
      description: "Checks can be ticked from 2 hours before the shift, so they're done on the day.",
    }),
  });
  const card = (i: PlanItem, n: number) => {
    const key = i.task ? `t${i.task.id}` : `${n}-${i.title}`;
    if (past || (!i.task && !i.preview)) return <Row key={key} item={i} onOpen={i.task ? cardDoes(i.task).onOpen : undefined} />;
    if (i.task) return <ShiftCard key={key} card={i.task} shiftStart={shiftStart} does={cardDoes(i.task)} me={me} />;
    const opens = i.preview!.comes_up_at;
    return (
      <ShiftCard
        key={key}
        card={comingCard(i)}
        shiftStart={shiftStart}
        does={notYet(opens)}
        me={me}
        tag={<span style={tagStyle("var(--cal-surface-3)", "var(--cal-ink-2)")}><Clock aria-hidden="true" className="h-3 w-3" /> Tick from {hhmm(opens)}</span>}
      />
    );
  };
  const entry = (e: (typeof entries)[number]) => {
    const job = jobFor.get(Number(e.id));
    return <EventCard key={`e${e.id}`} event={e} shift={shift} job={job} does={job && cardDoes(job)} me={me} />;
  };
  const opens = checks.flatMap((i) => (i.status === "Coming" && i.preview ? [i.preview.comes_up_at] : [])).sort().at(-1);

  // ── The parts ────────────────────────────────────────────────────────────
  const lane = !isPhone;
  const watchName = shift.watch ? `${shift.watch} Watch` : "the watch";

  // The calendar holds the shift's entries and its inspections, which come
  // separately. It's only counted, or called empty, once both are in.
  const reading = waiting || inspections.isPending;
  const noEntries = calendar.isError && !calendar.data;
  const noVisits = inspections.isError && !inspections.data;
  const onCalendar = entries.length + visits.length;
  const calendarCount = reading || noEntries || noVisits ? undefined : onCalendar;
  const calendarPart = (
    <Part
      id="shift-calendar" title="Calendar" lane={lane} busy={reading} count={calendarCount}
      link={canOpenCalendar ? { to: `/calendar?date=${shift.date}`, text: "Open calendar" } : undefined}
    >
      {reading ? <Waiting heights={[118, 118]} />
        : <>
            {entries.map(entry)}
            {visits.map((i) => <InspectionCard key={`i${i.id}`} record={i} />)}
            {noEntries || noVisits ? (
              <Failed
                what={noEntries ? "the calendar" : "the inspections"}
                onRetry={() => { if (noEntries) void calendar.refetch(); if (noVisits) void inspections.refetch(); }}
              />
            ) : onCalendar === 0 && (
              <Nothing>{watchCalendar ? "Nothing on the calendar for this shift." : "Nothing on the station's calendar for this shift."}</Nothing>
            )}
          </>}
    </Part>
  );

  const planning = waiting || training.isPending;
  const noTraining = training.isError && !training.data;
  const inTraining = (training.data?.length ?? 0) + drills.length;
  const trainingCount = planning || noTraining ? undefined : inTraining;
  const trainingPart = hasTraining && (
    <Part
      id="shift-training" title="Training" lane={lane} busy={planning} count={trainingCount}
      link={{ to: "/training", text: isManager ? "Plan training" : "Open training" }}
    >
      {planning ? <Waiting heights={[92]} />
        : noTraining ? <Failed what="the training" onRetry={training.refetch} />
        : inTraining === 0 ? <Nothing>{past ? "No training was logged for this shift." : "No training planned for this shift yet."}</Nothing>
        : <>{(training.data ?? []).map((r) => <TrainingCard key={`r${r.id}`} record={r} />)}{drills.map(entry)}</>}
    </Part>
  );

  const inTasks = due.dated.length + due.undated.length;
  const tasksPart = (
    <Part id="shift-tasks" title={past ? "Tasks finished" : "Tasks"} lane={lane} busy={waiting} count={waiting || failed ? undefined : inTasks}>
      {waiting ? <Waiting heights={[104, 104, 104]} />
        : failed ? <Failed what="this shift's tasks and checks" onRetry={plan.refetch} />
        : inTasks === 0 ? <Nothing>{past ? "No tasks were finished on this shift." : `Nothing due for ${watchName} on this shift.${watchCalendar ? " Create Task adds one." : ""}`}</Nothing>
        : <>
            {due.dated.map(card)}
            {due.dated.length > 0 && due.undated.length > 0 && !past && (
              <h4 style={{ margin: "6px 4px 0", fontSize: 14, fontWeight: 600, color: "var(--cal-ink-2)" }}>No date set</h4>
            )}
            {due.undated.map(card)}
          </>}
    </Part>
  );

  const checksPart = !failed && (
    <Part id="shift-checks" title="Checks and routine" lane={lane} busy={plan.isPending} count={plan.isPending ? undefined : checks.length}>
      {plan.isPending ? <Waiting heights={[260, 320]} />
        : checks.length === 0 ? <Nothing>{past ? "No checks were on this shift." : "No station checks on this shift."}</Nothing>
        : <>
            {opens && !past && (
              <p style={{ margin: "0 4px 2px", fontSize: 14, lineHeight: 1.45, color: "var(--cal-ink-2)" }}>
                Checks open for ticking at {hhmm(opens)} on the day, 2 hours before the shift starts.
              </p>
            )}
            {checks.map(card)}
          </>}
    </Part>
  );

  const beforePart = before.length > 0 && !waiting && (
    <Part id="shift-before" title={past ? "Carried on from before" : "Still to do from before"} lane={lane} count={before.length}>
      {before.map(card)}
    </Part>
  );

  const jumps = [
    { id: "shift-calendar", label: "Calendar", count: calendarCount },
    ...(hasTraining ? [{ id: "shift-training", label: "Training", count: trainingCount }] : []),
    { id: "shift-tasks", label: "Tasks", count: waiting || failed ? undefined : inTasks },
    ...(failed ? [] : [{ id: "shift-checks", label: "Checks", count: plan.isPending ? undefined : checks.length }]),
    ...(beforePart ? [{ id: "shift-before", label: "From before", count: before.length }] : []),
  ];

  const column = "flex min-w-0 flex-col gap-4";
  return (
    <section aria-labelledby="shift-name" className="flex min-w-0 flex-col gap-4">
      <Head shift={shift} items={past ? items : undefined} heading={heading} isPhone={isPhone} prev={prev} next={next} onGo={onGo} onBack={onBack} />

      {isPhone ? (
        <>
          <SectionJumps label="Jump to a part of this shift" sections={jumps} className="-mx-4 -my-2 px-4" />
          {calendarPart}
          {trainingPart}
          {tasksPart}
          {checksPart}
          {beforePart}
          {next && (
            <button
              type="button"
              onClick={() => onGo(next)}
              className="cal-btn min-h-14 w-full"
              style={{ justifyContent: "space-between", padding: "8px 16px", textAlign: "left" }}
            >
              <span className="flex flex-col">
                <span style={{ fontSize: 15, fontWeight: 600 }}>Next shift</span>
                <span style={{ fontSize: 14, color: "var(--cal-ink-2)" }}>{nameOf(next)}</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-5 w-5" />
            </button>
          )}
        </>
      ) : (
        <div className="@container">
          {/* Two columns on a middling screen, with the checks beside everything else; three on a wide one. */}
          <div className="grid items-start gap-4 @3xl:grid-cols-2 @3xl:grid-rows-[auto_1fr] @5xl:grid-cols-3 @5xl:grid-rows-none">
            <div className={column}>{calendarPart}{trainingPart}</div>
            <div className={column}>{tasksPart}{beforePart}</div>
            <div className={cn(column, "@3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1 @5xl:col-start-3 @5xl:row-span-1")}>{checksPart}</div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Which shift it is, how it went if it's over, and the way to the ones either
 * side. A phone has the short of it: the page's top line says whether it's
 * ahead or over, and the shifts either side are the chips just above.
 */
function Head({ shift, items, heading, isPhone, prev, next, onGo, onBack }: {
  shift: StripShift;
  /** Only for a shift that's over. */
  items?: PlanItem[];
  heading: React.RefObject<HTMLHeadingElement | null>;
  isPhone: boolean;
} & Pick<Props, "prev" | "next" | "onGo" | "onBack">) {
  const when = shiftWhen(shift, new Date());
  const Icon = shift.type === "night" ? Moon : Sun;
  const tone = shift.type === "night" ? "night" : "day";
  const pill =
    when === "now" ? { text: "On now", bg: "var(--cal-brand)", fg: "var(--cal-on-brand)" }
    : when === "past" ? { text: "Finished", bg: "var(--cal-surface-3)", fg: "var(--cal-ink-2)" }
    : { text: "Coming up", bg: `var(--cal-${tone}-bg)`, fg: `var(--cal-${tone}-fg)` };
  const checks = (items ?? []).filter((i) => i.kind !== "watch");
  const done = checks.filter((i) => i.status === "Done").length;
  const missed = checks.filter((i) => i.status === "Missed").length;
  const btn = "cal-btn h-10 flex-none px-3 text-sm pointer-coarse:min-h-11 disabled:opacity-50";
  const small: React.CSSProperties = { margin: 0, fontSize: 14, color: "var(--cal-ink-2)" };

  const name = (
    <div className="flex min-w-0 flex-[1_1_180px] flex-col gap-0.5">
      <h2 id="shift-name" ref={heading} tabIndex={-1} style={{ margin: 0, outline: "none", fontSize: 21, fontWeight: 600, lineHeight: 1.25 }}>
        {longDay(shift.date, isPhone)}
      </h2>
      <p style={small}>
        {[shift.watch && `${shift.watch} Watch`, shift.label ?? (shift.type === "night" ? "Night" : "Day")].filter(Boolean).join(", ")}
        {!isPhone && <>{" "}<span className="cal-mono ml-1" style={{ fontSize: 13 }}>{hhmm(shift.start)}–{hhmm(shift.end)}</span></>}
      </p>
      {checks.length > 0 && (
        <p style={small}>
          {done} of {checks.length} {checks.length === 1 ? "check" : "checks"} done{missed > 0 && <span style={{ color: "var(--cal-danger-fg)", fontWeight: 600 }}>, {missed} missed</span>}
        </p>
      )}
    </div>
  );
  const back = (
    <button type="button" onClick={onBack} aria-label="Back to the board" className={btn}>
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      {isPhone ? "Board" : "Back to the board"}
    </button>
  );
  if (isPhone) return <div className="flex items-center gap-3 px-1">{name}{back}</div>;

  return (
    <div className="cal-card flex flex-wrap items-center gap-3" style={{ padding: "14px 18px", borderRadius: 18 }}>
      <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-xl" style={{ background: `var(--cal-${tone}-bg)`, color: `var(--cal-${tone}-fg)` }}>
        <Icon className="h-5 w-5" strokeWidth={2.2} />
      </span>
      {name}
      <span className="inline-flex h-[26px] flex-none items-center rounded-full px-2.5 text-xs font-bold" style={{ background: pill.bg, color: pill.fg }}>
        {pill.text}
      </span>
      {back}
      <button type="button" disabled={!prev} onClick={() => prev && onGo(prev)} aria-label={prev ? `Previous shift: ${nameOf(prev)}` : "Previous shift"} className={btn}>
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        Previous
      </button>
      <button type="button" disabled={!next} onClick={() => next && onGo(next)} aria-label={next ? `Next shift: ${nameOf(next)}` : "Next shift"} className={btn}>
        Next shift
        <ChevronRight aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

/** One part of the shift, with its name and how many are in it. On a computer it's a lane, like the board's columns. */
function Part({ id, title, count, link, lane, busy, children }: {
  id: string;
  title: string;
  count?: number;
  link?: { to: string; text: string };
  lane: boolean;
  busy?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-name`}
      aria-busy={busy || undefined}
      className="flex min-w-0 scroll-mt-32 flex-col gap-2.5"
      style={lane ? { background: "var(--cal-board)", borderRadius: 20, padding: 12 } : undefined}
    >
      <div className="flex min-h-8 items-center gap-2 px-1">
        <h3 id={`${id}-name`} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{title}</h3>
        {count !== undefined && <span className="cal-mono tabular-nums" style={{ fontSize: 13, color: "var(--cal-muted)" }}>{count}</span>}
        {link && (
          <Link
            to={link.to}
            className="cal-focus -mr-1 ml-auto inline-flex h-8 items-center rounded-lg px-1.5 text-sm font-semibold no-underline pointer-coarse:min-h-11"
            style={{ color: "var(--cal-brand-text)" }}
          >
            {link.text}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

const Nothing = ({ children }: { children: React.ReactNode }) => (
  <p style={{ margin: 0, padding: "0 4px 6px", fontSize: 14, lineHeight: 1.45, color: "var(--cal-ink-2)" }}>{children}</p>
);

const Waiting = ({ heights }: { heights: number[] }) => (
  <>{heights.map((height, i) => <Skeleton key={i} style={{ height, borderRadius: 16 }} />)}</>
);

function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2.5 px-1 pb-1.5">
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>Couldn't load {what}. Check your connection and try again.</p>
      <button type="button" onClick={() => onRetry()} className="cal-btn h-9 px-3 text-sm pointer-coarse:min-h-11">
        <RotateCcw aria-hidden="true" className="h-4 w-4" />
        Try again
      </button>
    </div>
  );
}

const FREQ: Record<string, string> = {
  shift: "Every shift", daily: "Daily", weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly",
  quarterly: "Quarterly", annual: "Yearly", repeat: "Repeats", routine: "Weekly routine",
};

/** How one card went on a shift that's over; pressing it opens the card. */
function Row({ item, onOpen }: { item: PlanItem; onOpen?: () => void }) {
  const look =
    item.status === "Done" ? { Icon: CheckCircle2, colour: "var(--cal-leave-dot)", text: item.completed_by_name ? `Done by ${item.completed_by_name}` : "Done" }
    : item.status === "Missed" ? { Icon: XCircle, colour: "var(--cal-danger-dot)", text: "Missed" }
    : { Icon: Circle, colour: "var(--cal-todo-dot)", text: "Not done" };
  const about = [
    item.kind === "reference" ? "Reference" : item.check_freq ? FREQ[item.check_freq] ?? null : null,
    item.kind !== "watch" && item.watch ? `${item.watch} Watch` : null,
  ].filter(Boolean).join(", ");
  const style: React.CSSProperties = {
    display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 12px", borderRadius: 14, width: "100%", font: "inherit", textAlign: "left",
    background: "var(--cal-surface)", border: "none", boxShadow: "var(--cal-card-shadow)", color: "var(--cal-ink)",
  };
  const body = (
    <>
      <look.Icon aria-hidden="true" className="mt-px h-[18px] w-[18px] flex-none" style={{ color: look.colour }} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span style={{ fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{item.title}</span>
        <span style={{ fontSize: 13, color: "var(--cal-ink-2)" }}>
          <span style={item.status === "Missed" ? { color: "var(--cal-danger-fg)", fontWeight: 600 } : undefined}>{look.text}</span>
          {about && <span className="ml-2">{about}</span>}
        </span>
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" onClick={onOpen} aria-haspopup="dialog" className="cal-focus cursor-pointer pointer-coarse:min-h-11" style={style}>
      {body}
      <ChevronRight aria-hidden="true" className="h-4 w-4 flex-none self-center" style={{ color: "var(--cal-muted)" }} />
    </button>
  ) : <div style={style}>{body}</div>;
}
