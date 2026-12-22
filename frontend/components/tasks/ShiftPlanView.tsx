import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronRight, Circle, Clock, Moon, Sun, XCircle } from "lucide-react";
import backend from "@/lib/backend";
import { CALENDAR_EVENTS_KEY } from "@/lib/calendarQueries";
import { eventOnShift, shiftWhen, type StripShift } from "@/lib/shiftStrip";
import ComingCardSheet from "@/components/tasks/ComingCardSheet";
import type { task } from "~backend/client";

// What a shift has on, picked from the shift strip (John, Dec 2026). Past
// shifts show what was done and missed; the shift that's on shows its cards;
// shifts to come show the checks that will come up, the watch's tasks due by
// then and the calendar. Tapping a card that's been made opens it; tapping
// one still to come shows what it will hold (John, Dec 2026: "we should be
// able to view all the upcoming tasks we require").

type PlanItem = task.PlanItem;

interface Props {
  shift: StripShift;
  myWatch?: string | null;
  /** WC/CC can see another watch's calendar. */
  isManager: boolean;
  onOpenTask: (t: task.Task) => void;
  onBack: () => void;
  compact?: boolean;
}

const FREQ: Record<string, string> = {
  shift: "Every shift", daily: "Daily", weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly",
  quarterly: "Quarterly", annual: "Yearly", repeat: "Repeats", routine: "Weekly routine",
};

const hhmm = (d: string | Date) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const longDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
};

interface CalItem { id: number; title: string; start_time: string; end_time: string; all_day?: boolean; station: boolean; location?: string | null }

export default function ShiftPlanView({ shift, myWatch, isManager, onOpenTask, onBack, compact }: Props) {
  const now = new Date();
  const when = shiftWhen(shift, now);
  const [peek, setPeek] = useState<PlanItem | null>(null);
  const ownWatch = !!myWatch && (shift.watch ?? "").toLowerCase() === myWatch.toLowerCase();
  const showWatchCal = !!shift.watch && (ownWatch || isManager);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["tasks", "shift-plan", shift.key],
    queryFn: () => backend.task.shiftPlan({ date: shift.date, type: shift.type }),
    staleTime: 30_000,
  });

  const { data: events = [] } = useQuery({
    queryKey: [CALENDAR_EVENTS_KEY, "shift-plan", shift.key, showWatchCal ? shift.watch : null],
    queryFn: async (): Promise<CalItem[]> => {
      // A day either side catches all-day events, then each is checked against the shift.
      const load = (calendar_visibility: "watch" | "station") =>
        backend.calendar.list({
          calendar_visibility: calendar_visibility as any,
          ...(calendar_visibility === "watch" && isManager && shift.watch ? { watch: shift.watch } : {}),
          start_date: new Date(shift.start.getTime() - 86400000).toISOString(),
          end_date: new Date(shift.end.getTime() + 86400000).toISOString(),
          limit: 200,
        } as any);
      const [watch, station] = await Promise.all([
        showWatchCal ? load("watch") : Promise.resolve({ events: [] as any[] }),
        load("station"),
      ]);
      const pick = (list: any[], isStation: boolean) =>
        list
          .filter((e) => !e.cancelled_at && eventOnShift(e, shift))
          .map((e): CalItem => ({ id: e.id, title: e.title, start_time: e.start_time, end_time: e.end_time, all_day: !!e.all_day, station: isStation, location: e.location }));
      const seen = new Set<number>();
      return [...pick(watch.events, false), ...pick(station.events, true)]
        .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
        .sort((a, b) => Number(!a.all_day) - Number(!b.all_day) || a.start_time.localeCompare(b.start_time));
    },
    staleTime: 60_000,
  });

  const items = data?.items ?? [];
  const checks = items.filter((i) => i.kind === "check" || i.kind === "reference");
  const routine = items.filter((i) => i.kind === "routine");
  const watchTasks = items.filter((i) => i.kind === "watch");
  const cards = items.filter((i) => i.kind !== "watch");
  const done = cards.filter((i) => i.status === "Done").length;
  const missed = cards.filter((i) => i.status === "Missed").length;

  const Icon = shift.type === "night" ? Moon : Sun;
  const tone = shift.type === "night" ? "night" : "day";
  const pill =
    when === "now" ? { text: "On now", bg: "var(--cal-brand)", fg: "var(--cal-on-brand)" }
    : when === "past" ? { text: "Finished", bg: "var(--cal-surface-3)", fg: "var(--cal-ink-2)" }
    : { text: "Coming up", bg: `var(--cal-${tone}-bg)`, fg: `var(--cal-${tone}-fg)` };

  const summary = when === "past"
    ? `${done} of ${cards.length} checks done${missed ? ` · ${missed} missed` : ""}`
    : `${cards.length} check${cards.length === 1 ? "" : "s"} · ${watchTasks.length} watch task${watchTasks.length === 1 ? "" : "s"} · ${events.length} event${events.length === 1 ? "" : "s"}`;

  return (
    <section aria-label="Shift plan" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="cal-card" style={{ padding: compact ? "14px 14px" : "16px 18px", borderRadius: 18, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, display: "grid", placeItems: "center", background: `var(--cal-${tone}-bg)`, color: `var(--cal-${tone}-fg)`, flex: "none" }}>
          <Icon className="h-5 w-5" strokeWidth={2.2} />
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: "1 1 200px" }}>
          <span className="cal-mono" style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--cal-muted)" }}>
            {shift.watch ? `${shift.watch} Watch` : "Station"}{shift.label ? ` · ${shift.label}` : ""}
          </span>
          <span style={{ fontSize: compact ? 17 : 19, fontWeight: 600, lineHeight: 1.25 }}>
            {longDay(shift.date)} · {shift.type === "night" ? "Night" : "Day"}
          </span>
          <span style={{ fontSize: 13, color: "var(--cal-ink-2)" }}>
            <span className="cal-mono">{hhmm(shift.start)}–{hhmm(shift.end)}</span>
            {data && <> · {summary}</>}
          </span>
        </div>
        <span style={{ height: 26, padding: "0 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", background: pill.bg, color: pill.fg }}>
          {pill.text}
        </span>
        <button type="button" onClick={onBack} className="cal-btn" style={{ height: 40, padding: "0 14px", fontSize: 14 }}>
          <ArrowLeft className="h-4 w-4" />
          Back to the board
        </button>
      </div>

      {when === "ahead" && (
        <p style={{ margin: 0, fontSize: 13, color: "var(--cal-ink-2)", padding: "0 4px" }}>
          The checks come up on {shift.watch ? `${shift.watch} Watch's` : "the"} board 2 hours before the shift starts, ready to tick off from then. Tap one to see what's on it.
        </p>
      )}

      {isLoading && <p style={{ margin: 0, fontSize: 14, color: "var(--cal-muted)", padding: "0 4px" }}>Loading the shift…</p>}
      {isError && <p style={{ margin: 0, fontSize: 14, color: "var(--cal-danger-fg)", padding: "0 4px" }}>Couldn't load this shift. Try again in a moment.</p>}

      {data && (
        <div style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, alignItems: "start" }}>
          <Group title="Station checks" empty={when === "past" ? "No checks were on this shift." : "No station checks on this shift."}>
            {checks.map((i, n) => <Row key={`c${n}`} item={i} when={when} onOpenTask={onOpenTask} onPeek={setPeek} />)}
          </Group>
          {routine.length > 0 && (
            <Group title="Weekly routine">
              {routine.map((i, n) => <Row key={`r${n}`} item={i} when={when} onOpenTask={onOpenTask} onPeek={setPeek} />)}
            </Group>
          )}
          <Group title={shift.watch ? `${shift.watch} Watch tasks` : "Watch tasks"} empty={when === "past" ? "No watch tasks were finished on this shift." : "Nothing due for the watch by the end of this shift."}>
            {watchTasks.map((i, n) => <Row key={`w${n}`} item={i} when={when} onOpenTask={onOpenTask} onPeek={setPeek} />)}
          </Group>
          <Group title="Calendar" empty={showWatchCal ? "Nothing in the watch or station calendar." : "Nothing in the station calendar."}>
            {events.map((e) => (
              <div key={e.id} style={rowStyle}>
                <span aria-hidden style={{ color: e.station ? "var(--cal-station-dot)" : "var(--cal-watch-dot)", display: "grid", paddingTop: 1 }}>
                  <CalendarDays className="h-[18px] w-[18px]" />
                </span>
                <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{e.title}</span>
                  <span style={{ fontSize: 12, color: "var(--cal-ink-2)" }}>
                    {e.all_day ? "All day" : <span className="cal-mono">{hhmm(e.start_time)}–{hhmm(e.end_time)}</span>}
                    {" · "}{e.station ? "Station" : `${shift.watch} Watch`}
                    {e.location ? ` · ${e.location}` : ""}
                  </span>
                </span>
              </div>
            ))}
          </Group>
        </div>
      )}

      <ComingCardSheet
        item={peek}
        shiftLabel={`${shift.watch ? `${shift.watch} Watch · ` : ""}${longDay(shift.date)} · ${shift.type === "night" ? "Night" : "Day"}`}
        kindLabel={peek ? [kindOf(peek), peek.watch && peek.watch !== shift.watch ? `${peek.watch} Watch` : null].filter(Boolean).join(" · ") : ""}
        onClose={() => setPeek(null)}
      />
    </section>
  );
}

/** "Every shift", "Weekly routine", "Reference". */
const kindOf = (item: PlanItem) =>
  item.kind === "reference" ? "Reference" : item.check_freq ? FREQ[item.check_freq] ?? item.check_freq : null;

const rowStyle: React.CSSProperties = {
  display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 12px", borderRadius: 12,
  background: "var(--cal-surface)", border: "1px solid var(--cal-line)", textAlign: "left", width: "100%", font: "inherit", color: "var(--cal-ink)",
};

function Group({ title, empty, children }: { title: string; empty?: string; children: React.ReactNode[] | React.ReactNode }) {
  const list = Array.isArray(children) ? children : [children];
  const count = list.filter(Boolean).length;
  return (
    <section aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 6, background: "var(--cal-board)", borderRadius: 18, padding: 12 }}>
      <h3 style={{ margin: "0 4px 2px", fontSize: 14, fontWeight: 700, display: "flex", justifyContent: "space-between" }}>
        {title}
        <span className="cal-mono" style={{ fontSize: 12, fontWeight: 600, color: "var(--cal-muted)" }}>{count}</span>
      </h3>
      {count === 0 ? <span style={{ fontSize: 13, color: "var(--cal-muted)", padding: "2px 4px 4px" }}>{empty}</span> : list}
    </section>
  );
}

function Row({ item, when, onOpenTask, onPeek }: { item: PlanItem; when: "past" | "now" | "ahead"; onOpenTask: (t: task.Task) => void; onPeek: (item: PlanItem) => void }) {
  const s = item.status;
  const lines = item.preview?.checklist.length ?? 0;
  const look =
    s === "Done" ? { Icon: CheckCircle2, colour: "var(--cal-leave-dot)", text: item.completed_by_name ? `Done · ${item.completed_by_name}` : "Done" }
    : s === "Missed" ? { Icon: XCircle, colour: "var(--cal-danger-dot)", text: "Missed" }
    : s === "Coming" ? { Icon: Clock, colour: "var(--cal-muted)", text: item.preview ? `Comes up ${hhmm(item.preview.comes_up_at)}` : "Comes up 2h before" }
    : { Icon: Circle, colour: "var(--cal-todo-dot)", text: when === "past" ? "Not done" : s === "InProgress" ? "In progress" : "To do" };
  const bits = [
    kindOf(item),
    lines ? `${lines} item${lines === 1 ? "" : "s"}` : null,
    item.watch && item.kind !== "watch" ? `${item.watch} Watch` : null,
    item.carried ? "Carried over" : null,
    item.kind === "watch" && item.due_at ? `Due ${new Date(item.due_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" })}` : null,
    item.assigned_to_name ?? null,
  ].filter(Boolean);
  const body = (
    <>
      <span aria-hidden style={{ color: look.colour, display: "grid", paddingTop: 1 }}>
        <look.Icon className="h-[18px] w-[18px]" />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
        <span style={{ fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{item.title}</span>
        <span style={{ fontSize: 12, color: "var(--cal-ink-2)" }}>
          <span style={{ color: s === "Missed" ? "var(--cal-danger-fg)" : undefined, fontWeight: s === "Missed" ? 600 : undefined }}>{look.text}</span>
          {bits.length > 0 && <> · {bits.join(" · ")}</>}
        </span>
      </span>
    </>
  );
  // Made cards open; ones still to come show what they'll hold.
  const open = item.task ? () => onOpenTask(item.task!) : item.preview ? () => onPeek(item) : null;
  return open ? (
    <button type="button" onClick={open} aria-haspopup="dialog" className="cal-focus" style={{ ...rowStyle, cursor: "pointer" }}>
      {body}
      <ChevronRight aria-hidden="true" className="h-4 w-4" style={{ flex: "none", alignSelf: "center", color: "var(--cal-muted)" }} />
    </button>
  ) : (
    <div style={rowStyle}>{body}</div>
  );
}
