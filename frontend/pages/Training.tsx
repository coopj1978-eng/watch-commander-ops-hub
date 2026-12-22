import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { localTodayIso } from "@/lib/absences";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { useUserRole } from "@/lib/rbac";
import { WatchBadge, WatchDot } from "@/components/WatchBadge";
import { Chip } from "@/components/ui/chip";
import { PersonAvatar } from "@/components/PersonAvatar";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import {
  Plus, Calendar, Clock, Users, CheckCircle2,
  ChevronDown, ChevronUp, X, Loader2,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import ScheduleTrainingDialog from "@/components/ScheduleTrainingDialog";
import { EmptyState } from "@/components/EmptyState";
import { TRAINING_TYPE_LABELS } from "@/lib/trainingTypes";

// ── Constants ────────────────────────────────────────────────────────────────

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;
type WatchName = (typeof WATCHES)[number];

const COMPETENCIES = [
  "BA", "PRPS", "Driver LGV", "Driver ERD",
  "First Aid", "Water", "HAZMAT", "RTC",
] as const;

const SHIFT_TYPES = [
  { value: "1st Day", label: "1st Day" },
  { value: "2nd Day", label: "2nd Day" },
  { value: "1st Night", label: "1st Night" },
  { value: "2nd Night", label: "2nd Night" },
];

const PAGE_SIZE = 20;

type Tab = "upcoming" | "history";

// ── Schedule Training form state ─────────────────────────────────────────────

interface ScheduleForm {
  training_date: string;
  training_type: string;
  topic: string;
  shift_type: string;
}

const emptyScheduleForm: ScheduleForm = {
  training_date: new Date().toISOString().split("T")[0],
  training_type: "",
  topic: "",
  shift_type: "",
};

// ── Log Training form state ──────────────────────────────────────────────────

interface ExternalAttendeeDraft {
  id: string;       // client-only uuid-ish key for react list rendering
  name: string;
  rank: string;
  station: string;
}

interface LogForm {
  duration_hours: string;
  notes: string;
  selectedUserIds: string[];
  externalAttendees: ExternalAttendeeDraft[];
  competencies: string[];
}

const emptyLogForm: LogForm = {
  duration_hours: "",
  notes: "",
  selectedUserIds: [],
  externalAttendees: [],
  competencies: [],
};

// ── Main component ───────────────────────────────────────────────────────────

export default function Training() {
  const { user } = useAuth();
  const role = useUserRole();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canEdit = role === "WC" || role === "CC";

  const [activeTab, setActiveTab] = useState<Tab>("upcoming");
  const [watchFilter, setWatchFilter] = useState<WatchName | "">(
    (user?.watch_unit as WatchName) || ""
  );
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logRecordId, setLogRecordId] = useState<number | null>(null);
  const [logForm, setLogForm] = useState<LogForm>(emptyLogForm);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [upcomingLimit, setUpcomingLimit] = useState(PAGE_SIZE);
  const [historyLimit, setHistoryLimit] = useState(PAGE_SIZE);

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
  });

  const historyQuery = useQuery({
    queryKey: ["training", "history", watchFilter, historyLimit],
    queryFn: () =>
      backend.training.list({
        watch: watchFilter || undefined,
        limit: historyLimit,
        offset: 0,
      }),
    // We want all non-planned for history — but API only filters one status.
    // We'll fetch all and filter client-side for completed+cancelled.
    select: (data) => ({
      records: data.records.filter((r) => r.status !== "planned"),
      total: data.total,
    }),
  });

  const rosterQuery = useQuery({
    queryKey: ["crewing-roster", watchFilter || user?.watch_unit],
    queryFn: () =>
      backend.crewing.roster({ watch: watchFilter || user?.watch_unit || "" }),
    enabled: logOpen && !!(watchFilter || user?.watch_unit),
  });

  // ── Mutations ────────────────────────────────────────────────────────────
  // createMutation is handled inside ScheduleTrainingDialog.

  const updateMutation = useMutation({
    mutationFn: ({ id, ...params }: { id: number; status?: string; duration_hours?: number; notes?: string }) =>
      backend.training.update(id, params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["training"] });
    },
  });

  const attendanceMutation = useMutation({
    mutationFn: ({ id, ...params }: {
      id: number;
      user_ids: string[];
      externals?: { name: string; rank?: string; station?: string }[];
      competencies_covered?: string[];
      notes?: string;
    }) => backend.training.addAttendance(id, params),
  });

  const handleLogSubmit = async () => {
    if (!logRecordId) return;
    try {
      await updateMutation.mutateAsync({
        id: logRecordId,
        status: "completed",
        duration_hours: logForm.duration_hours ? parseFloat(logForm.duration_hours) : undefined,
        notes: logForm.notes || undefined,
      });

      const validExternals = logForm.externalAttendees
        .filter((e) => e.name.trim().length > 0)
        .map((e) => ({
          name: e.name.trim(),
          rank: e.rank.trim() || undefined,
          station: e.station.trim() || undefined,
        }));

      if (logForm.selectedUserIds.length > 0 || validExternals.length > 0) {
        await attendanceMutation.mutateAsync({
          id: logRecordId,
          user_ids: logForm.selectedUserIds,
          externals: validExternals.length > 0 ? validExternals : undefined,
          competencies_covered: logForm.competencies.length > 0 ? logForm.competencies : undefined,
          notes: logForm.notes || undefined,
        });
      }

      queryClient.invalidateQueries({ queryKey: ["training"] });
      setLogOpen(false);
      setLogRecordId(null);
      setLogForm(emptyLogForm);
      toast({ title: "Training logged", description: "Session marked as completed with attendance recorded." });
    } catch {
      toast({ title: "Error", description: "Failed to log training.", variant: "destructive" });
    }
  };

  const handleCancel = async (id: number) => {
    try {
      await updateMutation.mutateAsync({ id, status: "cancelled" });
      toast({ title: "Training cancelled" });
    } catch {
      toast({ title: "Error", description: "Failed to cancel training.", variant: "destructive" });
    }
  };

  const openLogDialog = (recordId: number) => {
    setLogRecordId(recordId);
    setLogForm(emptyLogForm);
    setLogOpen(true);
  };

  // ── Derived data ─────────────────────────────────────────────────────────

  const upcoming = upcomingQuery.data?.records ?? [];
  const upcomingTotal = upcomingQuery.data?.total ?? 0;
  const history = historyQuery.data?.records ?? [];
  const historyTotal = historyQuery.data?.total ?? 0;
  const roster = rosterQuery.data?.members ?? [];

  const isSubmitting = updateMutation.isPending || attendanceMutation.isPending;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Training"
        actions={canEdit && <Button onClick={() => setScheduleOpen(true)}><Plus />Schedule training</Button>}
      >
        Schedule drills, log sessions and see who attended.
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
        {(["", ...WATCHES] as (WatchName | "")[]).map((w) => (
          <Chip
            key={w || "all"}
            on={watchFilter === w}
            onClick={() => {
              setWatchFilter(w);
              setUpcomingLimit(PAGE_SIZE);
              setHistoryLimit(PAGE_SIZE);
            }}
          >
            {w && <WatchDot watch={w} size="sm" />}
            {w || "All watches"}
          </Chip>
        ))}
      </div>

      {/* ── Tab content ─────────────────────────────────────────────────── */}
      {activeTab === "upcoming" && (
        <UpcomingPanel
          records={upcoming}
          total={upcomingTotal}
          isLoading={upcomingQuery.isLoading}
          isFetching={upcomingQuery.isFetching}
          canEdit={canEdit}
          onLog={openLogDialog}
          onCancel={handleCancel}
          hasMore={upcoming.length < upcomingTotal}
          onLoadMore={() => setUpcomingLimit((l) => l + PAGE_SIZE)}
        />
      )}

      {activeTab === "history" && (
        <HistoryPanel
          records={history}
          total={historyTotal}
          isLoading={historyQuery.isLoading}
          isFetching={historyQuery.isFetching}
          expandedId={expandedId}
          onToggleExpand={(id) => setExpandedId(expandedId === id ? null : id)}
          hasMore={history.length < historyTotal}
          onLoadMore={() => setHistoryLimit((l) => l + PAGE_SIZE)}
        />
      )}

      {/* ── Schedule Training dialog ────────────────────────────────────── */}
      <ScheduleTrainingDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        watch={watchFilter || user?.watch_unit || ""}
      />

      {/* ── Log Training dialog ─────────────────────────────────────────── */}
      <Dialog open={logOpen} onOpenChange={(open) => { if (!open) { setLogOpen(false); setLogRecordId(null); } }}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Log training
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 pt-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Duration (hours)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  placeholder="e.g. 2"
                  value={logForm.duration_hours}
                  onChange={(e) => setLogForm((f) => ({ ...f, duration_hours: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes / Debrief</Label>
              <Textarea
                rows={3}
                placeholder="Summary of the session, key observations…"
                value={logForm.notes}
                onChange={(e) => setLogForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>

            {/* Competencies */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">
                Competencies covered
              </Label>
              <div className="flex flex-wrap gap-2">
                {COMPETENCIES.map((comp) => {
                  const checked = logForm.competencies.includes(comp);
                  return (
                    <button
                      key={comp}
                      type="button"
                      onClick={() =>
                        setLogForm((f) => ({
                          ...f,
                          competencies: checked
                            ? f.competencies.filter((c) => c !== comp)
                            : [...f.competencies, comp],
                        }))
                      }
                      className={`tap-chip rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        checked
                          ? "border-brand/45 bg-brand-soft text-brand-strong"
                          : "border-border-strong bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      {checked && <CheckCircle2 className="h-3 w-3 inline mr-1" />}
                      {comp}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Attendees */}
            <div className="space-y-2">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Users className="h-3.5 w-3.5" />
                Attendees
                {logForm.selectedUserIds.length > 0 && (
                  <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                    {logForm.selectedUserIds.length} selected
                  </Badge>
                )}
              </Label>

              {rosterQuery.isLoading ? (
                <div className="space-y-2">
                  {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}
                </div>
              ) : roster.length === 0 ? (
                <p className="text-sm text-muted-foreground py-3">
                  No roster members found for this watch.
                </p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto rounded-lg border border-border/60 p-2">
                  {/* Select all */}
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = roster.map((m: any) => m.id);
                      const allSelected = allIds.every((id: string) => logForm.selectedUserIds.includes(id));
                      setLogForm((f) => ({
                        ...f,
                        selectedUserIds: allSelected ? [] : allIds,
                      }));
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-brand hover:bg-brand/5 dark:hover:bg-brand/10 transition-colors"
                  >
                    <Checkbox
                      checked={roster.length > 0 && roster.every((m: any) => logForm.selectedUserIds.includes(m.id))}
                      className="pointer-events-none"
                    />
                    Select all ({roster.length})
                  </button>
                  <div className="h-px bg-border/50 my-1" />
                  {roster.map((member: any) => {
                    const checked = logForm.selectedUserIds.includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() =>
                          setLogForm((f) => ({
                            ...f,
                            selectedUserIds: checked
                              ? f.selectedUserIds.filter((id) => id !== member.id)
                              : [...f.selectedUserIds, member.id],
                          }))
                        }
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                          checked ? "bg-brand-soft" : "hover:bg-muted/50"
                        }`}
                      >
                        <Checkbox checked={checked} className="pointer-events-none" />
                        <PersonAvatar name={member.name} size="sm" />
                        <div className="flex-1 text-left min-w-0">
                          <span className="font-medium truncate block">{member.name}</span>
                        </div>
                        <Badge variant="outline" className="text-[10px] py-0 shrink-0">
                          {member.system_role ?? member.role}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* External Attendees — firefighters from other watches/stations */}
            <div className="space-y-2">
              <Label className="text-sm font-medium flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5" />
                  External Attendees
                  {logForm.externalAttendees.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                      {logForm.externalAttendees.length}
                    </Badge>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLogForm((f) => ({
                      ...f,
                      externalAttendees: [
                        ...f.externalAttendees,
                        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "", rank: "", station: "" },
                      ],
                    }))
                  }
                  className="tap text-xs font-semibold text-brand hover:text-brand-strong flex items-center gap-1 normal-case tracking-normal"
                >
                  <Plus className="h-3 w-3" />
                  Add person
                </button>
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Use this for firefighters visiting from other watches or stations.
              </p>

              {logForm.externalAttendees.length > 0 && (
                <div className="space-y-2 rounded-lg border border-border/60 p-2">
                  {logForm.externalAttendees.map((ext) => (
                    <div key={ext.id} className="grid grid-cols-[1fr_auto] gap-2 items-start">
                      <div className="grid gap-1.5 sm:grid-cols-3">
                        <Input
                          placeholder="Name *"
                          value={ext.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLogForm((f) => ({
                              ...f,
                              externalAttendees: f.externalAttendees.map((x) =>
                                x.id === ext.id ? { ...x, name: val } : x
                              ),
                            }));
                          }}
                        />
                        <Input
                          placeholder="Rank"
                          value={ext.rank}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLogForm((f) => ({
                              ...f,
                              externalAttendees: f.externalAttendees.map((x) =>
                                x.id === ext.id ? { ...x, rank: val } : x
                              ),
                            }));
                          }}
                        />
                        <Input
                          placeholder="Watch / Station"
                          value={ext.station}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLogForm((f) => ({
                              ...f,
                              externalAttendees: f.externalAttendees.map((x) =>
                                x.id === ext.id ? { ...x, station: val } : x
                              ),
                            }));
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setLogForm((f) => ({
                            ...f,
                            externalAttendees: f.externalAttendees.filter((x) => x.id !== ext.id),
                          }))
                        }
                        className="h-9 w-9 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-red-500/10"
                        title="Remove"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => { setLogOpen(false); setLogRecordId(null); }}>
                Cancel
              </Button>
              <Button
                disabled={isSubmitting}
                onClick={handleLogSubmit}
              >
                {isSubmitting ? (
                  <><Loader2 className="animate-spin" />Saving…</>
                ) : (
                  "Save it as done"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Upcoming panel ───────────────────────────────────────────────────────────

function UpcomingPanel({
  records, total, isLoading, isFetching, canEdit,
  onLog, onCancel, hasMore, onLoadMore,
}: {
  records: any[]; total: number; isLoading: boolean; isFetching: boolean;
  canEdit: boolean; onLog: (id: number) => void; onCancel: (id: number) => void;
  hasMore: boolean; onLoadMore: () => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <Card key={i}><CardContent className="py-6"><Skeleton className="h-16 w-full" /></CardContent></Card>
        ))}
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <EmptyState
        icon={Calendar}
        title="Nothing coming up"
        description={canEdit ? "Plan a session with the button above." : "Sessions show here once they're planned."}
      />
    );
  }

  // A planned session whose date has gone isn't "upcoming" — it's waiting to
  // be logged (or removed, if it didn't happen). Soonest first for what's
  // ahead; the overdue ones sit under it, and only for those who can log them.
  const today = localTodayIso();
  const ahead = records.filter((r) => r.training_date >= today).sort((a, b) => a.training_date.localeCompare(b.training_date));
  const past = canEdit ? records.filter((r) => r.training_date < today) : [];

  const card = (r: any, late: boolean) => (
    <Card key={r.id} className={late ? "border-t-2 border-t-amber-500" : undefined}>
      <CardContent>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-foreground">
                {format(parseISO(r.training_date), "EEE d MMM yyyy")}
              </span>
              <TypeBadge type={r.training_type} />
              {r.shift_type && <span className="text-xs text-muted-foreground">{r.shift_type}</span>}
              {r.watch && <WatchBadge watch={r.watch} className="text-xs text-muted-foreground" />}
            </div>
            <p className="text-sm text-muted-foreground">{r.topic}</p>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <Button
                size="sm"
                onClick={() => onLog(r.id)}
              >
                <CheckCircle2 />
                Log training
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => onCancel(r.id)}
                aria-label={late ? "It didn't happen — remove this session" : "Cancel this session"}
                title={late ? "It didn't happen — remove it" : "Cancel this session"}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-3">
      {ahead.length > 0 ? (
        <>
          <p className="text-xs text-muted-foreground">{ahead.length} session{ahead.length !== 1 ? "s" : ""} coming up</p>
          {ahead.map((r) => card(r, false))}
        </>
      ) : (
        <EmptyState icon={Calendar} title="Nothing coming up" description={canEdit ? "Plan a session with the button above." : undefined} />
      )}

      {past.length > 0 && (
        <>
          <div className="pt-3">
            <h2 className="text-base font-semibold">Waiting to be logged <span className="font-normal text-muted-foreground">{past.length}</span></h2>
            <p className="text-sm text-muted-foreground">The date has passed. Log what was done, or tap the X if it didn't happen.</p>
          </div>
          {past.map((r) => card(r, true))}
        </>
      )}

      {hasMore && (
        <div className="pt-2 text-center">
          <Button variant="outline" size="sm" disabled={isFetching} onClick={onLoadMore}>
            {isFetching ? "Loading…" : `Load more (${total - records.length} remaining)`}
          </Button>
        </div>
      )}
    </div>
  );
}

// ── History panel ────────────────────────────────────────────────────────────

function HistoryPanel({
  records, total, isLoading, isFetching,
  expandedId, onToggleExpand, hasMore, onLoadMore,
}: {
  records: any[]; total: number; isLoading: boolean; isFetching: boolean;
  expandedId: number | null; onToggleExpand: (id: number) => void;
  hasMore: boolean; onLoadMore: () => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <Card key={i}><CardContent className="py-6"><Skeleton className="h-16 w-full" /></CardContent></Card>
        ))}
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <EmptyState icon={CheckCircle2} title="Nothing logged yet" description="Sessions show here once they've been logged." />
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{records.length} record{records.length !== 1 ? "s" : ""}</p>
      {records.map((r) => {
        const isExpanded = expandedId === r.id;
        return (
          <HistoryCard
            key={r.id}
            record={r}
            isExpanded={isExpanded}
            onToggle={() => onToggleExpand(r.id)}
          />
        );
      })}

      {hasMore && (
        <div className="pt-2 text-center">
          <Button variant="outline" size="sm" disabled={isFetching} onClick={onLoadMore}>
            {isFetching ? "Loading…" : `Load more`}
          </Button>
        </div>
      )}
    </div>
  );
}

// ── History card with expand to show attendees ───────────────────────────────

function HistoryCard({ record: r, isExpanded, onToggle }: {
  record: any; isExpanded: boolean; onToggle: () => void;
}) {
  const detailQuery = useQuery({
    queryKey: ["training-detail", r.id],
    queryFn: () => backend.training.get(r.id),
    enabled: isExpanded,
  });

  const attendees = detailQuery.data?.attendees ?? [];

  return (
    <Card>
      <CardHeader
        className="cursor-pointer select-none"
        onClick={onToggle}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-foreground">
                {format(parseISO(r.training_date), "EEE d MMM yyyy")}
              </span>
              <TypeBadge type={r.training_type} />
              <StatusBadge status={r.status} />
              {r.watch && <WatchBadge watch={r.watch} className="text-xs text-muted-foreground" />}
            </div>
            <p className="text-sm text-muted-foreground">{r.topic}</p>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {r.duration_hours && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {r.duration_hours}h
                </span>
              )}
            </div>
          </div>
          <div className="shrink-0">
            {isExpanded
              ? <ChevronUp className="h-4 w-4 text-muted-foreground" />
              : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          </div>
        </div>
      </CardHeader>

      {isExpanded && (
        <CardContent className="border-t">
          <div className="space-y-3 pt-3">
            {r.notes && (
              <div>
                <h3 className="mb-1 text-sm font-semibold">Notes</h3>
                <p className="text-sm text-foreground whitespace-pre-wrap">{r.notes}</p>
              </div>
            )}

            <div>
              <h3 className="mb-2 text-sm font-semibold">Who was there</h3>
              {detailQuery.isLoading ? (
                <div className="space-y-1.5">
                  {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-8 w-48" />)}
                </div>
              ) : attendees.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nobody was recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {attendees.map((a: any, idx: number) => (
                    <div key={a.user_id ?? `ext-${idx}`} className="flex items-center gap-2 flex-wrap">
                      <PersonAvatar size="xs" name={a.user_name ?? "?"} tone={a.is_external ? "visitor" : "person"} />
                      <span className="text-sm font-medium">
                        {a.external_rank ? `${a.external_rank} ` : ""}{a.user_name}
                      </span>
                      {a.is_external && (
                        <span className="text-xs text-muted-foreground">{a.external_station ? `from ${a.external_station}` : "from outside the station"}</span>
                      )}
                      {a.competencies_covered?.length > 0 && (
                        <div className="flex gap-1 flex-wrap">
                          {a.competencies_covered.map((c: string) => (
                            <Badge key={c} variant="outline">{c}</Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ── Shared sub-components ────────────────────────────────────────────────────

function TypeBadge({ type }: { type: string }) {
  const label = TRAINING_TYPE_LABELS[type] ?? type;
  return <Badge variant="secondary">{label}</Badge>;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") return <Badge variant="success"><CheckCircle2 />Done</Badge>;
  if (status === "cancelled") return <Badge variant="danger"><X />Cancelled</Badge>;
  return null;
}
