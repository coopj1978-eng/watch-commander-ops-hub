import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import { WatchBadge, WatchDot } from "@/components/WatchBadge";
import { Chip } from "@/components/ui/chip";
import { PersonAvatar } from "@/components/PersonAvatar";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { ChefHat, ClipboardList, Users, Plus, ChevronDown, ChevronUp, Trash2, Pencil, Printer, Wand2, MapPin } from "lucide-react";
import { formatDistanceToNow, parseISO, format, differenceInCalendarDays } from "date-fns";
import { useUserRole } from "@/lib/rbac";
import CrewingBoard from "@/components/CrewingBoard";
import { handoverShiftFor, shiftDisplay } from "@/lib/shiftRota";
import HandoverItemsEditor, { KindBadge, tagLabel } from "@/components/HandoverItemsEditor";
import type { handover as handoverApi } from "@/client";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/EmptyState";

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;
type WatchName = typeof WATCHES[number];

interface HandoverFormData {
  watch: WatchName | "";
  shift_type: "Day" | "Night";
  shift_date: string;
  incidents: string;
  outstanding_tasks: string;
  equipment_notes: string;
  staff_notes: string;
  general_notes: string;
  /** The handover itself: short "needs doing" / "for info" lines. */
  items: handoverApi.HandoverItem[];
}

const emptyForm: HandoverFormData = {
  watch: "",
  shift_type: "Day",
  shift_date: new Date().toISOString().split("T")[0],
  incidents: "",
  outstanding_tasks: "",
  equipment_notes: "",
  staff_notes: "",
  general_notes: "",
  items: [],
};

type Tab = "crewing" | "handover" | "detachments";

const PAGE_SIZE = 20;

// ── Detachments helpers ───────────────────────────────────────────────────────

const DET_PAGE_SIZE = 30;

function daysAgoLabel(dateStr: string | null): string {
  if (!dateStr) return "Never";
  // Calendar days: a detachment tomorrow is "Tomorrow", however few hours off it is.
  const days = differenceInCalendarDays(new Date(), parseISO(dateStr));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days === -1) return "Tomorrow";
  if (days < 0) return `In ${Math.abs(days)} days`; // planned ahead
  return `${days} days ago`;
}

/** One person on a fairness rota: whose turn it is, and when they last had one. */
function RotaRow({ place, name, next, detail, when, ago }: {
  place: number; name: string;
  /** Said beside the first name on the list, e.g. "Next in line". */
  next: string;
  detail?: string | null;
  when?: string;
  ago: string;
}) {
  const isNext = place === 1;
  return (
    <li className={cn("flex items-center gap-3 px-4 py-3", isNext && "bg-amber-500/[0.06]")}>
      <span className={cn(
        "grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
        isNext ? "bg-amber-500/15 text-warning" : "bg-muted text-muted-foreground",
      )}>
        {place}
      </span>
      <PersonAvatar name={name} className="max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium">{name}</span>
          {isNext && <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-warning">{next}</span>}
        </div>
        {detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}
      </div>
      <div className="shrink-0 text-right">
        {when && <p className="text-sm font-medium tabular-nums">{when}</p>}
        <p className="text-xs text-muted-foreground">{ago}</p>
      </div>
    </li>
  );
}

const ROTA_LIST = "divide-y overflow-hidden rounded-2xl border bg-card shadow-card";

function DetachmentsTabPanel({ watch, initialSub = "rota" }: { watch: string; initialSub?: "rota" | "canteen" | "history" }) {
  const [subTab, setSubTab] = useState<"rota" | "canteen" | "history">(initialSub);
  const [historyPage, setHistoryPage] = useState(0);

  // A WC or CC can take a detachment off the record — one put on by mistake
  // stays in the history and counts on the rota otherwise.
  const role = useUserRole();
  const canRemove = role === "WC" || role === "CC";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [removing, setRemoving] = useState<{ id: number; label: string } | null>(null);
  const removeMutation = useMutation({
    mutationFn: (id: number) => backend.detachments.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["detachments-history"] });
      queryClient.invalidateQueries({ queryKey: ["detachments-rota"] });
      toast({ title: "Detachment removed" });
    },
    onError: (e: Error) => toast({ title: "Couldn't remove it", description: e.message, variant: "destructive" }),
  });

  const rotaQuery = useQuery({
    queryKey: ["detachments-rota", watch],
    queryFn: () => backend.detachments.getRota({ watch }),
    enabled: !!watch,
  });

  const historyQuery = useQuery({
    queryKey: ["detachments-history", watch, historyPage],
    queryFn: () => backend.detachments.list({
      watch: watch || undefined,
      limit: DET_PAGE_SIZE,
      offset: historyPage * DET_PAGE_SIZE,
    }),
    enabled: !!watch,
  });

  // Canteen fairness rota (Nov 2026) — same idea: longest since canteen first.
  const canteenQuery = useQuery({
    queryKey: ["canteen-rota", watch],
    queryFn: () => backend.crewing.canteenRota({ watch }),
    enabled: !!watch && subTab === "canteen",
  });
  const canteenMembers = canteenQuery.data?.members ?? [];
  const canteenHistQuery = useQuery({
    queryKey: ["canteen-history", watch],
    queryFn: () => backend.crewing.canteenHistory({ watch, limit: 60 }),
    enabled: !!watch && subTab === "canteen",
  });
  // Group the history by shift: "Sun 1 Nov · 2nd Night — Andy James, Chris Wilson".
  const canteenShifts = (() => {
    const out: { key: string; date: string; type: string; names: string[] }[] = [];
    for (const d of canteenHistQuery.data?.duties ?? []) {
      const key = `${d.shift_date}|${d.shift_type}`;
      const last = out[out.length - 1];
      if (last && last.key === key) last.names.push(d.user_name ?? "Unknown");
      else out.push({ key, date: d.shift_date, type: d.shift_type, names: [d.user_name ?? "Unknown"] });
    }
    return out;
  })();

  const members = rotaQuery.data?.members ?? [];
  const records = historyQuery.data?.detachments ?? [];
  const total   = historyQuery.data?.total ?? 0;
  const hasMore = (historyPage + 1) * DET_PAGE_SIZE < total;

  if (!watch) {
    return <EmptyState icon={Users} title="Pick a watch to see its rotas" />;
  }

  return (
    <div className="space-y-4">
      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this detachment?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.label}. It comes off the history and no longer counts on the rota. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => { if (removing) removeMutation.mutate(removing.id); setRemoving(null); }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="seg w-full pointer-coarse:h-11 sm:w-[30rem]" role="group" aria-label="Which rota">
        {([
          ["rota", "Detachments", "Detachment rota"],
          ["canteen", "Canteen", "Canteen rota"],
          ["history", "History", "Detachment history"],
        ] as const).map(([key, short, full]) => (
          <button key={key} type="button" aria-pressed={subTab === key} data-on={subTab === key} onClick={() => setSubTab(key)}>
            <span className="sm:hidden">{short}</span>
            <span className="max-sm:hidden">{full}</span>
          </button>
        ))}
      </div>

      {/* ── Fairness Rota ── */}
      {subTab === "rota" && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Whoever has waited longest is at the top. Firefighters only: Watch and Crew Commanders arrange their own.
          </p>

          {rotaQuery.isLoading ? (
            <Skeleton className="h-96 w-full rounded-2xl" />
          ) : members.length === 0 ? (
            <EmptyState icon={Users} title={`Nobody on ${watch} Watch yet`} />
          ) : (
            <ol className={ROTA_LIST}>
              {members.map((m, idx) => {
                const last = m.last_detachment_date;
                const booked = !!last && differenceInCalendarDays(parseISO(last), new Date()) > 0;
                return (
                  <RotaRow
                    key={m.firefighter_id}
                    place={idx + 1}
                    name={m.firefighter_name}
                    next="Next in line"
                    detail={m.last_to_station && `${booked ? "Booked" : "Last"}: ${[m.last_to_station, m.last_reason].filter(Boolean).join(", ")}`}
                    when={last ? format(parseISO(last), "d MMM yyyy") : undefined}
                    ago={last ? `${daysAgoLabel(last)}${m.total_detachments > 1 ? `, ${m.total_detachments} in all` : ""}` : "Never detached"}
                  />
                );
              })}
            </ol>
          )}
        </div>
      )}

      {/* ── Canteen rota ── */}
      {subTab === "canteen" && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Whoever has waited longest is at the top. Pick them on the crewing board. Firefighters only: Watch and Crew Commanders don't do canteen.
          </p>
          {canteenQuery.isLoading ? (
            <Skeleton className="h-96 w-full rounded-2xl" />
          ) : canteenMembers.length === 0 ? (
            <EmptyState icon={Users} title={`Nobody on ${watch} Watch yet`} />
          ) : (
            <ol className={ROTA_LIST}>
              {canteenMembers.map((m, idx) => (
                <RotaRow
                  key={m.user_id}
                  place={idx + 1}
                  name={m.name ?? "Unknown"}
                  next="Next up"
                  detail={m.last_date && [m.last_shift_type, m.recent_count > 1 && `${m.recent_count} in the last 90 days`].filter(Boolean).join(", ")}
                  when={m.last_date ? format(parseISO(m.last_date), "d MMM yyyy") : undefined}
                  ago={m.last_date ? daysAgoLabel(m.last_date) : "Never on canteen"}
                />
              ))}
            </ol>
          )}

          {/* Canteen history — who did it, shift by shift */}
          <section className="pt-3">
            <h2 className="mb-2 text-base font-semibold">Canteen history</h2>
            {canteenHistQuery.isLoading ? (
              <Skeleton className="h-24 w-full rounded-2xl" />
            ) : canteenShifts.length === 0 ? (
              <EmptyState icon={ChefHat} title="Nobody has been put on canteen yet" description="Pick them on the crewing board and they'll show here." />
            ) : (
              <ul className={ROTA_LIST}>
                {canteenShifts.map((sh) => (
                  <li key={sh.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm">
                    <span className="font-medium">
                      {format(parseISO(sh.date), "EEE d MMM yyyy")} <span className="ml-1 font-normal text-muted-foreground">{sh.type}</span>
                    </span>
                    <span className="text-muted-foreground">{sh.names.join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ── History ── */}
      {subTab === "history" && (
        <div className="space-y-3">
          {historyQuery.isLoading && historyPage === 0 ? (
            <Skeleton className="h-96 w-full rounded-2xl" />
          ) : records.length === 0 && !historyQuery.isLoading ? (
            <EmptyState
              icon={MapPin}
              title={`No detachments on ${watch} Watch yet`}
              description="Put someone on Detached on the crewing board and it's kept here."
            />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{total} detachment{total !== 1 ? "s" : ""}, newest first</p>
              <ul className={ROTA_LIST}>
                {records.map(det => (
                  <li key={det.id} className="flex items-center gap-3 px-4 py-3">
                    <PersonAvatar name={det.firefighter_name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{det.firefighter_name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{[det.to_station, det.reason].filter(Boolean).join(", ")}</p>
                      {det.notes && <p className="mt-0.5 text-xs text-muted-foreground">{det.notes}</p>}
                    </div>
                    <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{format(parseISO(det.detachment_date), "d MMM yyyy")}</span>
                    {canRemove && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="-mr-2 h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${det.firefighter_name}'s detachment on ${format(parseISO(det.detachment_date), "d MMM yyyy")}`}
                        title="Remove"
                        onClick={() => setRemoving({ id: det.id, label: `${det.firefighter_name}, ${det.to_station}, ${format(parseISO(det.detachment_date), "d MMM yyyy")}` })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {hasMore && (
                <Button variant="outline" size="sm" className="w-full gap-1.5"
                  onClick={() => setHistoryPage(p => p + 1)} disabled={historyQuery.isLoading}>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Load more ({total - (historyPage + 1) * DET_PAGE_SIZE} remaining)
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function Handover() {
  const { user } = useAuth();
  const role = useUserRole();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = role === "WC" || role === "CC";

  const [activeTab, setActiveTab]     = useState<Tab>((searchParams.get("tab") as Tab) ?? "crewing");
  // Which rota the Rotas tab opens on — "?tab=detachments&rota=canteen" or the
  // Canteen card's "Rota & history" link.
  const [rotaSub, setRotaSub] = useState<"rota" | "canteen" | "history">(
    searchParams.get("rota") === "canteen" ? "canteen" : searchParams.get("rota") === "history" ? "history" : "rota",
  );
  // Whose rotas an account with no watch of its own is looking at.
  const [rotaWatch, setRotaWatch]     = useState<string>("");
  const [showForm, setShowForm]       = useState(false);
  const [expandedId, setExpandedId]   = useState<number | null>(null);
  const [editingId, setEditingId]     = useState<number | null>(null);
  const [editForm, setEditForm]       = useState<{ incidents: string; outstanding_tasks: string; equipment_notes: string; staff_notes: string; general_notes: string; items: handoverApi.HandoverItem[] }>({ incidents: "", outstanding_tasks: "", equipment_notes: "", staff_notes: "", general_notes: "", items: [] });
  const [form, setForm]               = useState<HandoverFormData>(emptyForm);
  const [watchFilter, setWatchFilter] = useState<WatchName | "">("");
  const [limit, setLimit]             = useState(PAGE_SIZE);

  // ── Handovers query (respects watch filter + pagination) ──────────────────
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["handovers", watchFilter, limit],
    queryFn: async () => backend.handover.list({
      watch: watchFilter || undefined,
      limit,
      offset: 0,
    }),
  });

  // ?tab=handover opens the handover tab; &new=1 (the quick-add button) also
  // starts a new handover note.
  const wantsNewHandover = searchParams.get("new") === "1";
  useEffect(() => {
    if (searchParams.get("tab") === "handover") setActiveTab("handover");
  }, []);

  const createMutation = useMutation({
    mutationFn: async (data: HandoverFormData) => {
      if (!data.watch) throw new Error("Watch is required");
      return backend.handover.create({
        watch:             data.watch,
        shift_type:        data.shift_type,
        shift_date:        data.shift_date,
        incidents:         data.incidents || undefined,
        outstanding_tasks: data.outstanding_tasks || undefined,
        equipment_notes:   data.equipment_notes || undefined,
        staff_notes:       data.staff_notes || undefined,
        general_notes:     data.general_notes || undefined,
        items:             data.items,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
      queryClient.invalidateQueries({ queryKey: ["wc-latest-handover"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      setForm(emptyForm);
      setShowForm(false);
      toast({ title: "Handover saved", description: "The handover note has been recorded." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to save handover. Please try again.", variant: "destructive" });
    },
  });

  // The handover waiting on "Delete it?".
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => backend.handover.deleteHandover(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
      queryClient.invalidateQueries({ queryKey: ["wc-latest-handover"] });
      toast({ title: "Handover deleted" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: typeof editForm }) =>
      // Pass empty strings through (not `|| undefined`) so the WC can actually
      // clear a field that is no longer relevant — the backend COALESCE treats
      // "" as a real value and writes it, while undefined keeps the old text.
      backend.handover.update(id, {
        incidents:         data.incidents,
        outstanding_tasks: data.outstanding_tasks,
        equipment_notes:   data.equipment_notes,
        staff_notes:       data.staff_notes,
        general_notes:     data.general_notes,
        items:             data.items,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
      queryClient.invalidateQueries({ queryKey: ["wc-latest-handover"] });
      setEditingId(null);
      toast({ title: "Handover updated", description: "Your changes have been saved." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update handover. Please try again.", variant: "destructive" });
    },
  });

  const handovers = data?.handovers ?? [];
  const total     = data?.total ?? 0;
  const hasMore   = handovers.length < total;

  // ── "New Handover": the shift your watch is on, or has just finished ─────
  // From the rota, not the clock — a night belongs to the day it started, so
  // a handover written at 07:45 is for last night; one finished at 18:10 is
  // still the day shift's.
  const handleNewHandover = () => {
    const watch = (user?.watch_unit as WatchName) || "";
    const shift = watch ? handoverShiftFor(watch) : null;
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    setForm({
      ...emptyForm,
      items: [],
      watch,
      shift_type: shift?.type ?? (now.getHours() >= 8 && now.getHours() < 18 ? "Day" : "Night"),
      shift_date: shift?.date ?? todayIso,
    });
    setShowForm(true);
  };

  useEffect(() => {
    if (!wantsNewHandover) return;
    setSearchParams((p) => { p.delete("new"); return p; }, { replace: true });
    setActiveTab("handover");
    handleNewHandover();
  }, [wantsNewHandover]);

  return (
    <div className="space-y-5">
      <AlertDialog open={deletingId !== null} onOpenChange={(open) => !open && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this handover?</AlertDialogTitle>
            <AlertDialogDescription>
              It's removed for everyone, including the watch it was written for. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => { if (deletingId !== null) deleteMutation.mutate(deletingId); setDeletingId(null); }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* The tabs under it say what's here, so there's no line of text. On a phone
          the header takes no room at all: its button is under the tabs, so the
          tabs stay put when you go from one to the next. */}
      <PageHeader
        title="Shift"
        className="max-md:contents"
        actions={
          <div className="flex items-center gap-2 print:hidden">
            {canWrite && (
              <Button variant="outline" className="hidden md:inline-flex" onClick={() => window.print()} title="Print handover"><Printer />Print</Button>
            )}
            {activeTab === "handover" && canWrite && !showForm && (
              <Button className="hidden md:inline-flex" onClick={handleNewHandover}><Plus />New handover</Button>
            )}
          </div>
        }
      />

      {/* (The old context strip — watch · today's date · shift — repeated the
          top bar, and showed today's date while the board showed last
          night's shift. Each tab now says which shift it's on.) */}

      {/* ── Tab bar ─────────────────────────────────────────────────────── */}
      <PageTabs
        label="Shift"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { key: "crewing", label: "Crewing board", icon: <Users /> },
          { key: "handover", label: "Handover notes", icon: <ClipboardList /> },
          { key: "detachments", label: "Rotas", icon: <MapPin /> },
        ]}
      />

      {/* ── Tab content ─────────────────────────────────────────────────── */}
      {activeTab === "crewing" && (
        <CrewingBoard
          onOpenCanteenRota={() => {
            setRotaSub("canteen");
            setActiveTab("detachments");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}

      {activeTab === "detachments" && (
        <>
          {/* Someone not on a watch (the admin account) picks whose rotas to look at. */}
          {!user?.watch_unit && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Watch">
              {WATCHES.map((w) => (
                <Chip key={w} on={rotaWatch === w} onClick={() => setRotaWatch(w)}>
                  <WatchDot watch={w} size="sm" />
                  {w}
                </Chip>
              ))}
            </div>
          )}
          <DetachmentsTabPanel key={`${rotaSub}-${user?.watch_unit || rotaWatch}`} initialSub={rotaSub} watch={user?.watch_unit || rotaWatch} />
        </>
      )}

      {activeTab === "handover" && (
        <div className="space-y-6">

          {canWrite && !showForm && (
            <Button className="w-full md:hidden print:hidden" onClick={handleNewHandover}><Plus />New handover</Button>
          )}

          {/* ── Watch filter strip ──────────────────────────────────────── */}
          {!showForm && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Watch">
              {(["", ...WATCHES] as (WatchName | "")[]).map((w) => (
                <Chip key={w || "all"} on={watchFilter === w} onClick={() => { setWatchFilter(w); setLimit(PAGE_SIZE); }}>
                  {w && <WatchDot watch={w} size="sm" />}
                  {w || "All watches"}
                </Chip>
              ))}
              {!isLoading && total > 0 && (
                <span className="ml-1 text-sm text-muted-foreground">
                  {total} note{total !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          )}

          {/* Create Form — hidden on print */}
          {showForm && canWrite && (
            <Card className="border-brand/25 dark:border-brand/30 handover-create-form">
              <CardHeader>
                <CardTitle>New handover note</CardTitle>
                <CardDescription>What the next watch needs to know</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Watch / Shift / Date row */}
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Watch *</Label>
                    <Select
                      value={form.watch}
                      onValueChange={(v) => setForm((f) => ({ ...f, watch: v as WatchName }))}
                    >
                      <SelectTrigger><SelectValue placeholder="Select watch" /></SelectTrigger>
                      <SelectContent>
                        {WATCHES.map((w) => (
                          <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Shift *</Label>
                    <Select
                      value={form.shift_type}
                      onValueChange={(v) => setForm((f) => ({ ...f, shift_type: v as "Day" | "Night" }))}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Day">Day</SelectItem>
                        <SelectItem value="Night">Night</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Date *</Label>
                    <Input
                      type="date"
                      value={form.shift_date}
                      onChange={(e) => setForm((f) => ({ ...f, shift_date: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Handover for the next watch</Label>
                  <p className="text-xs text-muted-foreground">
                    Short lines, as you'd say them at changeover. "Needs doing" goes on the board until someone does it; "For info" shows on the next watch's Tasks page.
                  </p>
                  <HandoverItemsEditor items={form.items} onChange={(items) => setForm((f) => ({ ...f, items }))} />
                </div>

                <div className="space-y-1.5">
                  <Label>Anything else <span className="font-normal text-muted-foreground">(optional)</span></Label>
                  <Textarea
                    placeholder="A longer note, if one is needed…"
                    rows={2}
                    value={form.general_notes}
                    onChange={(e) => setForm((f) => ({ ...f, general_notes: e.target.value }))}
                  />
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <Button variant="outline" onClick={() => { setShowForm(false); setForm(emptyForm); }}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => createMutation.mutate(form)}
                    disabled={!form.watch || !form.shift_date || (form.items.length === 0 && !form.general_notes.trim()) || createMutation.isPending}
                  >
                    {createMutation.isPending ? "Saving…" : "Save handover"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Handover history */}
          {isLoading ? (
            <div className="space-y-3">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-20 w-full rounded-2xl" />
              ))}
            </div>
          ) : handovers.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No handover notes yet"
              description={canWrite
                ? "Write the first one with the button above."
                : "They show here once a watch writes one."}
            />
          ) : (
            <div className="space-y-3">
              {handovers.map((h) => {
                const isExpanded = expandedId === h.id;

                const timeAgo = formatDistanceToNow(parseISO(h.created_at), { addSuffix: true });
                const isOwn = h.written_by_user_id === user?.id;
                const wasEdited = Math.abs(
                  parseISO(h.updated_at).getTime() - parseISO(h.created_at).getTime()
                ) > 60_000; // edited if updated >60s after creation
                const editedAt = wasEdited
                  ? format(parseISO(h.updated_at), "HH:mm d MMM")
                  : null;

                return (
                  <Card key={h.id}>
                    <CardHeader
                      className="cursor-pointer select-none"
                      onClick={() => setExpandedId(isExpanded ? null : h.id)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-foreground">
                              {format(parseISO(h.shift_date), "EEE d MMM yyyy")}
                            </span>
                            <span className="text-sm text-muted-foreground">{h.shift_type}</span>
                            <WatchBadge watch={h.watch} />
                            {(() => {
                              const actions = (h.items ?? []).filter((i) => i.kind === "action");
                              const open = actions.filter((i) => i.task_status !== "Done").length;
                              const infos = (h.items ?? []).filter((i) => i.kind === "info").length;
                              return (
                                <>
                                  {actions.length > 0 && (
                                    <Badge variant={open ? "warning" : "success"}>
                                      {open ? `${open} of ${actions.length} still to do` : `${actions.length} done`}
                                    </Badge>
                                  )}
                                  {infos > 0 && <Badge variant="secondary">{infos} for info</Badge>}
                                </>
                              );
                            })()}
                            {h.incidents && <Badge variant="secondary">Incidents</Badge>}
                            {h.outstanding_tasks && <Badge variant="secondary">Outstanding tasks</Badge>}
                            {h.equipment_notes && <Badge variant="secondary">Equipment</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            By {h.written_by_name ?? "someone who has left"}, {timeAgo}{editedAt && `, edited ${editedAt}`}.
                            {h.next_watch && (
                              <> For {h.next_watch} Watch{h.read_at
                                ? <span className="font-medium text-success">, read{h.read_by_name ? ` by ${h.read_by_name}` : ""}</span>
                                : (h.items ?? []).some((i) => i.kind === "info") ? ", not read yet" : ""}</>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 handover-card-actions">
                          {(isOwn || role === "WC") && editingId !== h.id && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              aria-label="Edit this handover"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditForm({
                                  incidents:         h.incidents         ?? "",
                                  outstanding_tasks: h.outstanding_tasks ?? "",
                                  equipment_notes:   h.equipment_notes   ?? "",
                                  staff_notes:       h.staff_notes       ?? "",
                                  general_notes:     h.general_notes     ?? "",
                                  items:             h.items             ?? [],
                                });
                                setEditingId(h.id);
                                setExpandedId(h.id);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {(isOwn || role === "WC") && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              aria-label="Delete this handover"
                              onClick={(e) => { e.stopPropagation(); setDeletingId(h.id); }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {isExpanded
                            ? <ChevronUp className="h-4 w-4 text-muted-foreground" />
                            : <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          }
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className={`border-t handover-card-body ${isExpanded ? "" : "hidden"}`}>
                      {editingId === h.id ? (
                        <div className="space-y-4 pt-4">
                          <div className="space-y-1.5">
                            <Label>Handover lines</Label>
                            <HandoverItemsEditor items={editForm.items} onChange={(items) => setEditForm((f) => ({ ...f, items }))} />
                          </div>
                          <EditField
                            label="Anything else"
                            value={editForm.general_notes}
                            onChange={(v) => setEditForm((f) => ({ ...f, general_notes: v }))}
                          />
                          {h.incidents && <EditField
                            label="Incidents"
                            value={editForm.incidents}
                            onChange={(v) => setEditForm((f) => ({ ...f, incidents: v }))}
                          />}
                          {h.outstanding_tasks && <EditField
                            label="Outstanding tasks"
                            value={editForm.outstanding_tasks}
                            onChange={(v) => setEditForm((f) => ({ ...f, outstanding_tasks: v }))}
                          />}
                          {h.equipment_notes && <EditField
                            label="Equipment and defects"
                            value={editForm.equipment_notes}
                            onChange={(v) => setEditForm((f) => ({ ...f, equipment_notes: v }))}
                          />}
                          {h.staff_notes && <EditField
                            label="Staff notes"
                            value={editForm.staff_notes}
                            onChange={(v) => setEditForm((f) => ({ ...f, staff_notes: v }))}
                          />}
                          <div className="flex justify-end gap-2 pt-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => { e.stopPropagation(); setEditingId(null); }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              disabled={updateMutation.isPending}
                              onClick={(e) => { e.stopPropagation(); updateMutation.mutate({ id: h.id, data: editForm }); }}
                            >
                              {updateMutation.isPending ? "Saving…" : "Save changes"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4 pt-0">
                          {(h.items ?? []).length > 0 && (
                            <ul className="cal-ui" style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                              {(h.items ?? []).map((it) => (
                                <li key={it.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, flexWrap: "wrap", padding: "8px 10px", borderRadius: 10, background: "var(--cal-surface-2)" }}>
                                  <KindBadge kind={it.kind} />
                                  {it.tag && <span style={{ fontSize: 11, fontWeight: 600, color: "var(--cal-muted)", lineHeight: "22px" }}>{tagLabel(it.tag) ?? it.tag}</span>}
                                  <span style={{ flex: "1 1 200px", fontSize: 14, lineHeight: "22px", ...(it.task_status === "Done" ? { color: "var(--cal-muted)" } : {}) }}>{it.text}</span>
                                  {it.kind === "action" && (
                                    <span style={{ fontSize: 12, fontWeight: 600, lineHeight: "22px", color: it.task_status === "Done" ? "var(--cal-leave-fg)" : "var(--cal-day-fg)" }}>
                                      {it.task_status === "Done" ? `Done${it.done_by_name ? ` by ${it.done_by_name}` : ""}` : it.task_id ? "On the board" : "Taken off the board"}
                                    </span>
                                  )}
                                  {it.kind === "info" && it.show_until && (
                                    <span style={{ fontSize: 12, lineHeight: "22px", color: "var(--cal-muted)" }}>
                                      showing until {format(parseISO(it.show_until), "EEE d MMM")}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          {h.general_notes && <Section label="Anything else" value={h.general_notes} />}
                          {h.incidents && <Section label="Incidents" value={h.incidents} />}
                          {h.outstanding_tasks && <Section label="Outstanding tasks" value={h.outstanding_tasks} />}
                          {h.equipment_notes && <Section label="Equipment and defects" value={h.equipment_notes} />}
                          {h.staff_notes && <Section label="Staff notes" value={h.staff_notes} />}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}

              {/* Load more */}
              {hasMore && (
                <div className="pt-2 text-center">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isFetching}
                    onClick={() => setLimit(l => l + PAGE_SIZE)}
                  >
                    {isFetching ? "Loading…" : `Load more (${total - handovers.length} remaining)`}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Edit field helper ─────────────────────────────────────────────────────────

function EditField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Textarea aria-label={label}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="text-sm resize-none"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

// ── Section helper ───────────────────────────────────────────────────────────

function Section({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">{label}</h3>
      <p className="whitespace-pre-wrap text-sm text-foreground">{value}</p>
    </div>
  );
}
