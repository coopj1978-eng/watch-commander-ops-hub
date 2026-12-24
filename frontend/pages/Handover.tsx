import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import { WatchDot } from "@/components/WatchBadge";
import { WATCHES } from "@/components/WatchPerson";
import { Chip } from "@/components/ui/chip";
import { PersonAvatar } from "@/components/PersonAvatar";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { ChefHat, ClipboardList, Users, Plus, Trash2, Printer, MapPin } from "lucide-react";
import { parseISO, format, differenceInCalendarDays } from "date-fns";
import { useUserRole } from "@/lib/rbac";
import { glide } from "@/lib/glide";
import CrewingBoard from "@/components/CrewingBoard";
import { useConfirm } from "@/components/ConfirmBox";
import { HandoverDialog, type Writing } from "@/components/handover/HandoverDialog";
import { HandoverNotes } from "@/components/handover/HandoverNotes";
import { useHandoverNews } from "@/lib/useHandoverNews";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { didntLoad } from "@/lib/loads";

type Tab = "crewing" | "handover" | "detachments";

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
      <PersonAvatar name={name} className="max-sm:hidden print:hidden" />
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

/** Shorter names on a phone, where the page's tab says "Rotas" already. */
const ROTAS = ([
  ["rota", "Detachments", "Detachment rota"],
  ["canteen", "Canteen", "Canteen rota"],
  ["history", "History", "Detachment history"],
] as const).map(([value, short, full]) => ({ value, label: <><span className="sm:hidden">{short}</span><span className="max-sm:hidden">{full}</span></> }));

const ROTA_LIST = "divide-y overflow-hidden rounded-2xl border bg-card shadow-card";

function DetachmentsTabPanel({ watch, initialSub = "rota" }: { watch: string; initialSub?: "rota" | "canteen" | "history" }) {
  const [subTab, setSubTab] = useState<"rota" | "canteen" | "history">(initialSub);
  const [historyLimit, setHistoryLimit] = useState(DET_PAGE_SIZE);

  // A WC or CC can take a detachment off the record — one put on by mistake
  // stays in the history and counts on the rota otherwise.
  const role = useUserRole();
  const canRemove = role === "WC" || role === "CC";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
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
    queryKey: ["detachments-history", watch, historyLimit],
    queryFn: () => backend.detachments.list({ watch: watch || undefined, limit: historyLimit, offset: 0 }),
    enabled: !!watch,
    // "Show more" adds to what's there; another watch starts again.
    placeholderData: (was, before) => (before?.queryKey[1] === watch ? was : undefined),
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
  // Group the history by shift: "Sun 1 Nov · 2nd Night — Amy Reid, Tom Weir".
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

  if (!watch) {
    return <EmptyState icon={Users} title="Pick a watch to see its rotas" />;
  }

  return (
    <div className="space-y-4">
      <Segmented label="Which rota" className="w-full sm:w-[30rem]" value={subTab} onChange={setSubTab} options={ROTAS} />

      {/* ── Fairness Rota ── */}
      {subTab === "rota" && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Whoever has waited longest is at the top. Firefighters only: Watch and Crew Commanders arrange their own.
          </p>

          {didntLoad(rotaQuery) ? (
            <DidntLoad what="The detachment rota" of={rotaQuery} variant="card" />
          ) : rotaQuery.isLoading ? (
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
          {didntLoad(canteenQuery) ? (
            <DidntLoad what="The canteen rota" of={canteenQuery} variant="card" />
          ) : canteenQuery.isLoading ? (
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
            {didntLoad(canteenHistQuery) ? (
              <DidntLoad what="The canteen history" of={canteenHistQuery} variant="card" />
            ) : canteenHistQuery.isLoading ? (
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
          {didntLoad(historyQuery) ? (
            <DidntLoad what="The detachments" of={historyQuery} variant="card" />
          ) : historyQuery.isLoading ? (
            <Skeleton className="h-96 w-full rounded-2xl" />
          ) : records.length === 0 ? (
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
                    <PersonAvatar name={det.firefighter_name} className="print:hidden" />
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
                        className="-mr-2 h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive print:hidden"
                        aria-label={`Remove ${det.firefighter_name}'s detachment on ${format(parseISO(det.detachment_date), "d MMM yyyy")}`}
                        title="Remove"
                        onClick={async () => {
                          if (await confirm({
                            title: "Remove this detachment?",
                            body: `${det.firefighter_name}, ${det.to_station}, ${format(parseISO(det.detachment_date), "d MMM yyyy")}. It comes off the history and no longer counts on the rota. It can't be brought back.`,
                            yes: "Remove",
                          })) removeMutation.mutate(det.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {records.length < total && (
                <div className="text-center">
                  <Button variant="outline" disabled={historyQuery.isFetching} onClick={() => setHistoryLimit((n) => n + DET_PAGE_SIZE)}>
                    {historyQuery.isFetching ? "Loading…" : `Show more (${total - records.length} older)`}
                  </Button>
                </div>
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
  // The handover being written or changed, in its pop-up.
  const [writing, setWriting] = useState<Writing>(null);
  const toRead = useHandoverNews(user?.watch_unit).data?.unread.length;

  // ?tab=handover opens the notes; &new=1 (the "+" button) starts a new one.
  const wantsNew = searchParams.get("new") === "1";
  useEffect(() => {
    if (searchParams.get("tab") === "handover") setActiveTab("handover");
  }, []);
  useEffect(() => {
    if (!wantsNew) return;
    setSearchParams((p) => { p.delete("new"); return p; }, { replace: true });
    setActiveTab("handover");
    if (canWrite) setWriting("new");
  }, [wantsNew]);

  return (
    <div className="space-y-5">
      {/* The tabs under it say what's here, so there's no line of text. On a phone
          the header takes no room at all: its button is under the tabs, so the
          tabs stay put when you go from one to the next. */}
      <PageHeader
        title="Shift"
        // A printed board is headed by its shift, not the page's name.
        className={cn("max-md:contents", activeTab === "crewing" && "print:hidden")}
        actions={
          <div className="flex items-center gap-2 print:hidden">
            {canWrite && (
              <Button variant="outline" className="hidden md:inline-flex" onClick={() => window.print()} title="Print handover"><Printer />Print</Button>
            )}
            {activeTab === "handover" && canWrite && (
              <Button className="hidden md:inline-flex" onClick={() => setWriting("new")}><Plus />New handover</Button>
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
        ready={toRead}
        tabs={[
          { key: "crewing", label: "Crewing board", icon: <Users /> },
          { key: "handover", label: "Handover notes", icon: <ClipboardList />, count: toRead, waiting: true },
          { key: "detachments", label: "Rotas", icon: <MapPin /> },
        ]}
      />

      {/* ── Tab content ─────────────────────────────────────────────────── */}
      {activeTab === "crewing" && (
        <CrewingBoard
          onOpenCanteenRota={() => {
            setRotaSub("canteen");
            setActiveTab("detachments");
            window.scrollTo({ top: 0, behavior: glide() });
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

      {activeTab === "handover" && <HandoverNotes canWrite={canWrite} onWrite={setWriting} />}

      {/* On a phone Print is down here, so the tabs stay put at the top. */}
      {canWrite && (
        <Button variant="ghost" className="w-full text-muted-foreground md:hidden print:hidden" onClick={() => window.print()}><Printer />Print this page</Button>
      )}
      <HandoverDialog writing={writing} onClose={() => setWriting(null)} />
    </div>
  );
}
