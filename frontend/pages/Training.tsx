import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Calendar, CheckCircle2, ChevronDown, Plus, X } from "lucide-react";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/App";
import type { training } from "@/client";
import backend from "@/lib/backend";
import { localTodayIso } from "@/lib/absences";
import { refreshCalendar } from "@/lib/calendarQueries";
import { didntLoad, type Asked } from "@/lib/loads";
import { useUserRole } from "@/lib/rbac";
import { TRAINING_TYPE_LABELS } from "@/lib/trainingTypes";
import { usePageSettings } from "@/lib/usePageSettings";
import { cn } from "@/lib/utils";
import { planFor, tidyTrainingFilter, trainingFilterFromUrl } from "@/lib/watchFilters";
import { WATCHES, watchNamed, type Watch } from "@/lib/watches";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { LogTrainingDialog } from "@/components/LogTrainingDialog";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { PersonAvatar } from "@/components/PersonAvatar";
import ScheduleTrainingDialog from "@/components/ScheduleTrainingDialog";
import { WatchBadge, WatchDot } from "@/components/WatchBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

// ── Constants ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 20;

type Tab = "upcoming" | "history";
type TrainingRecord = training.TrainingRecord;

// ── Main component ───────────────────────────────────────────────────────────

export default function Training() {
  const { user } = useAuth();
  const role = useUserRole();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const canEdit = role === "WC" || role === "CC";

  const [activeTab, setActiveTab] = useState<Tab>("upcoming");
  // Whose training: as this person last left it, on any computer or phone, and
  // their own watch's until they've picked. A link to a session (the calendar,
  // a shift, Home) says whose it is: /training?watch=Blue.
  const [params, setParams] = useSearchParams();
  const [link] = useState(() => trainingFilterFromUrl(params));
  const kept = usePageSettings("training", tidyTrainingFilter, link);
  const watchFilter = kept.value?.watch ?? watchNamed(user?.watch_unit);
  const [pickedNow, setPickedNow] = useState(!!link);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [logging, setLogging] = useState<TrainingRecord | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [upcomingLimit, setUpcomingLimit] = useState(PAGE_SIZE);
  const [historyLimit, setHistoryLimit] = useState(PAGE_SIZE);
  const pickWatch = (watch: Watch | "") => {
    setPickedNow(true);
    kept.keep({ watch });
    if (params.has("watch")) setParams((p) => { p.delete("watch"); return p; }, { replace: true });
    setUpcomingLimit(PAGE_SIZE);
    setHistoryLimit(PAGE_SIZE);
  };

  // ── Queries ──────────────────────────────────────────────────────────────

  const upcomingQuery = useQuery({
    queryKey: ["training", "planned", watchFilter, upcomingLimit],
    queryFn: () =>
      backend.training.list({
        watch: watchFilter || undefined,
        status: "planned",
        limit: upcomingLimit,
        offset: 0,
      }),
    enabled: kept.ready,
    // "Show more" adds to what's there; another watch starts again.
    placeholderData: (was, before) => (before?.queryKey[2] === watchFilter ? was : undefined),
  });

  const historyQuery = useQuery({
    queryKey: ["training", "history", watchFilter, historyLimit],
    queryFn: () =>
      backend.training.list({
        watch: watchFilter || undefined,
        limit: historyLimit,
        offset: 0,
      }),
    enabled: kept.ready,
    placeholderData: (was, before) => (before?.queryKey[2] === watchFilter ? was : undefined),
    // The list only filters by one status, so the planned ones come out here.
    // "more" is about what's still on the server, planned or not.
    select: (data) => ({
      records: data.records.filter((r) => r.status !== "planned"),
      more: data.records.length < data.total,
    }),
  });

  // ── Calling a session off ────────────────────────────────────────────────

  const callOff = useMutation({
    mutationFn: (id: number) => backend.training.update(id, { status: "cancelled" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["training"] });
      refreshCalendar(queryClient);
      toast({ title: "Session called off", description: "It's under Done, marked cancelled." });
    },
    onError: (e: Error) => toast({ title: "Couldn't call it off", description: e.message, variant: "destructive" }),
  });
  const handleCancel = async (r: TrainingRecord, late: boolean) => {
    const yes = await confirm({
      title: late ? "Didn't this one happen?" : "Call this session off?",
      body: `${r.topic}, ${format(parseISO(r.training_date), "EEE d MMM yyyy")}. It'll show as cancelled under Done.`,
      yes: late ? "It didn't happen" : "Call it off",
    });
    if (yes) callOff.mutate(r.id);
  };

  // ── Derived data ─────────────────────────────────────────────────────────

  const upcoming = upcomingQuery.data?.records ?? [];
  const upcomingTotal = upcomingQuery.data?.total ?? 0;
  const history = historyQuery.data?.records ?? [];
  const moreHistory = historyQuery.data?.more ?? false;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Training"
        actions={canEdit && <Button onClick={() => setScheduleOpen(true)}><Plus />Plan training</Button>}
      >
        Plan drills, log what was done and see who was there.
      </PageHeader>

      <PageTabs
        label="Training"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { key: "upcoming", label: "Coming up", icon: <Calendar /> },
          { key: "history", label: "Done", icon: <CheckCircle2 /> },
        ]}
      />

      {/* ── Watch filter ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Watch">
        {(["", ...WATCHES] as const).map((w) => (
          <Chip key={w || "all"} on={kept.ready && watchFilter === w} onClick={() => pickWatch(w)}>
            {w && <WatchDot watch={w} size="sm" />}
            {w || "All watches"}
          </Chip>
        ))}
      </div>

      {/* ── Tab content ─────────────────────────────────────────────────── */}
      {activeTab === "upcoming" && (
        <UpcomingPanel
          records={upcoming}
          mixed={!watchFilter}
          total={upcomingTotal}
          asked={upcomingQuery}
          canEdit={canEdit}
          onLog={setLogging}
          onCancel={handleCancel}
          hasMore={upcoming.length < upcomingTotal}
          onLoadMore={() => setUpcomingLimit((l) => l + PAGE_SIZE)}
        />
      )}

      {activeTab === "history" && (
        <HistoryPanel
          records={history}
          mixed={!watchFilter}
          asked={historyQuery}
          expandedId={expandedId}
          onToggleExpand={(id) => setExpandedId(expandedId === id ? null : id)}
          hasMore={moreHistory}
          onLoadMore={() => setHistoryLimit((l) => l + PAGE_SIZE)}
        />
      )}

      {/* ── Schedule Training dialog ────────────────────────────────────── */}
      <ScheduleTrainingDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        watch={planFor(user?.watch_unit, watchFilter, pickedNow)}
      />

      <LogTrainingDialog session={logging} onClose={() => setLogging(null)} />
    </div>
  );
}

// ── The lists ────────────────────────────────────────────────────────────────

const sessionDay = (r: TrainingRecord) => format(parseISO(r.training_date), "EEE d MMM yyyy");
const typeLabel = (r: TrainingRecord) => TRAINING_TYPE_LABELS[r.training_type] ?? r.training_type;

function ListSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card" aria-busy="true">
      {[...Array(3)].map((_, i) => (
        <div key={i} className="space-y-2 border-b border-border/60 px-4 py-4 last:border-b-0 sm:px-5">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </div>
      ))}
    </div>
  );
}

function SessionList({ title, count, note, children }: { title: string; count: number; note?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="px-4 py-3.5 sm:px-5">
        <h2 className="text-sm font-semibold">{title}<span className="ml-2 font-normal tabular-nums text-muted-foreground">{count}</span></h2>
        {note && <p className="mt-0.5 text-[13px] text-muted-foreground">{note}</p>}
      </header>
      <ul className="divide-y divide-border/60 border-t border-border/60">{children}</ul>
    </section>
  );
}

/** What it is and when, the same two lines wherever a session is listed. Whose it is only shows when every watch's are mixed together. */
function SessionWords({ r, mixed, cancelled }: { r: TrainingRecord; mixed: boolean; cancelled?: boolean }) {
  return (
    <span className="block min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium">
        <span className="min-w-0 break-words">{r.topic}</span>
        {cancelled && <Badge variant="outline">Cancelled</Badge>}
      </span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
        <span className="whitespace-nowrap">{sessionDay(r)}{r.shift_type && `, ${r.shift_type}`}</span>
        <span className="whitespace-nowrap">{typeLabel(r)}{!!r.duration_hours && `, ${r.duration_hours} ${r.duration_hours === 1 ? "hour" : "hours"}`}</span>
        {mixed && r.watch && <WatchBadge watch={r.watch} />}
      </span>
    </span>
  );
}

function LoadMore({ left, busy, onClick }: { left?: number; busy: boolean; onClick: () => void }) {
  return (
    <div className="text-center">
      <Button variant="outline" size="sm" disabled={busy} onClick={onClick}>
        {busy ? "Loading…" : left ? `Show more (${left} left)` : "Show more"}
      </Button>
    </div>
  );
}

function UpcomingPanel({ records, mixed, total, asked, canEdit, onLog, onCancel, hasMore, onLoadMore }: {
  records: TrainingRecord[]; mixed: boolean; total: number; asked: Asked;
  canEdit: boolean; onLog: (r: TrainingRecord) => void; onCancel: (r: TrainingRecord, late: boolean) => void;
  hasMore: boolean; onLoadMore: () => void;
}) {
  if (didntLoad(asked)) return <DidntLoad what="What's coming up" of={asked} variant="card" />;
  if (!asked.data) return <ListSkeleton />;

  // A planned session whose date has gone isn't "coming up": it's waiting to be
  // logged, or called off if it didn't happen. Only a WC or CC can do either, so
  // only they see those.
  const today = localTodayIso();
  const ahead = records.filter((r) => r.training_date >= today).sort((a, b) => a.training_date.localeCompare(b.training_date));
  const past = canEdit ? records.filter((r) => r.training_date < today) : [];

  const row = (r: TrainingRecord, late: boolean) => (
    <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:flex-nowrap sm:px-5">
      <SessionWords r={r} mixed={mixed} />
      {canEdit && (
        <div className="flex shrink-0 items-center gap-1 max-sm:w-full">
          <Button size="sm" variant={late ? "default" : "outline"} className="max-sm:flex-1" onClick={() => onLog(r)}>Log training</Button>
          <Button
            size="icon"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => onCancel(r, late)}
            aria-label={late ? `${r.topic} didn't happen` : `Call off ${r.topic}`}
            title={late ? "It didn't happen" : "Call it off"}
          >
            <X />
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <div className="space-y-4">
      {past.length > 0 && (
        <SessionList title="Waiting to be logged" count={past.length} note="Their date has passed. Log what was done, or use the X if it didn't happen.">
          {past.map((r) => row(r, true))}
        </SessionList>
      )}
      {ahead.length > 0 ? (
        <SessionList title="Coming up" count={ahead.length}>{ahead.map((r) => row(r, false))}</SessionList>
      ) : (
        <EmptyState
          icon={Calendar}
          title="Nothing coming up"
          description={canEdit ? "Plan a session with the button above." : "Sessions show here once they're planned."}
        />
      )}
      {hasMore && <LoadMore left={total - records.length} busy={asked.isFetching} onClick={onLoadMore} />}
    </div>
  );
}

function HistoryPanel({ records, mixed, asked, expandedId, onToggleExpand, hasMore, onLoadMore }: {
  records: TrainingRecord[]; mixed: boolean; asked: Asked;
  expandedId: number | null; onToggleExpand: (id: number) => void;
  hasMore: boolean; onLoadMore: () => void;
}) {
  if (didntLoad(asked)) return <DidntLoad what="The sessions" of={asked} variant="card" />;
  if (!asked.data) return <ListSkeleton />;

  return (
    <div className="space-y-4">
      {records.length > 0 ? (
        // No heading: the tab above says what they are.
        <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
          {records.map((r) => (
            <DoneSession key={r.id} record={r} mixed={mixed} open={expandedId === r.id} onToggle={() => onToggleExpand(r.id)} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={CheckCircle2} title="Nothing logged yet" description="Sessions show here once they've been logged." />
      )}
      {hasMore && <LoadMore busy={asked.isFetching} onClick={onLoadMore} />}
    </div>
  );
}

/** A finished session: tap it for who was there and what it covered. */
function DoneSession({ record: r, mixed, open, onToggle }: { record: TrainingRecord; mixed: boolean; open: boolean; onToggle: () => void }) {
  const detail = useQuery({
    queryKey: ["training-detail", r.id],
    queryFn: () => backend.training.get(r.id),
    enabled: open,
  });
  const people = detail.data?.attendees ?? [];
  // It's saved against each person, but it's nearly always the same for all of them: say it once.
  const covered = (a: (typeof people)[number]) => a.competencies_covered ?? [];
  const same = people.length > 0 && people.every((a) => covered(a).join() === covered(people[0]).join());
  const id = `training-${r.id}`;

  return (
    <li>
      <button // web-design-ok: SessionWords below is its words
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5"
      >
        <SessionWords r={r} mixed={mixed} cancelled={r.status === "cancelled"} />
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id={id} className="space-y-4 border-t border-border/60 bg-muted/30 px-4 py-4 sm:px-5">
          {didntLoad(detail) ? (
            <DidntLoad what="Who was there" of={detail} />
          ) : !detail.data ? (
            <div className="space-y-2" aria-busy="true">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-6 w-48" />)}</div>
          ) : (
            <>
              <div>
                <h3 className="text-[13px] font-medium text-muted-foreground">Who was there</h3>
                {people.length === 0 ? (
                  <p className="mt-1 text-sm">{r.status === "cancelled" ? "It was called off." : "Nobody was recorded."}</p>
                ) : (
                  <ul className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {people.map((a, i) => (
                      <li key={a.user_id ?? `visitor-${i}`} className="flex min-w-0 items-start gap-2.5 text-sm">
                        <PersonAvatar size="xs" name={a.user_name ?? "?"} tone={a.is_external ? "visitor" : "person"} />
                        <span className="min-w-0 pt-0.5">
                          {a.external_rank && `${a.external_rank} `}{a.user_name}
                          {a.is_external && (
                            <span className="block text-[13px] text-muted-foreground">{a.external_station ? `From ${a.external_station}` : "From another station"}</span>
                          )}
                          {!same && covered(a).length > 0 && (
                            <span className="block text-[13px] text-muted-foreground">{covered(a).join(", ")}</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {same && covered(people[0]).length > 0 && (
                <div>
                  <h3 className="text-[13px] font-medium text-muted-foreground">What it covered</h3>
                  <p className="mt-1 text-sm">{covered(people[0]).join(", ")}</p>
                </div>
              )}
              {r.notes && (
                <div>
                  <h3 className="text-[13px] font-medium text-muted-foreground">Notes</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{r.notes}</p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}
