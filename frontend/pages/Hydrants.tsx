import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Mail, MoreHorizontal, SearchX, Upload } from "lucide-react";
import backend from "@/lib/backend";
import type { hydrants } from "@/client";
import { useAuth } from "@/App";
import { cn } from "@/lib/utils";
import { didntLoad } from "@/lib/loads";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { pace as paceOf } from "@/lib/quarters";
import { readHydrantWorkbooks } from "@/lib/hydrantWorkbook";
import { ACTION_CODES, INSPECTION_CODES, NEEDS_COMMENT, isFault } from "@/lib/hydrantCodes";
import { useKeptSearch, usePageSettings } from "@/lib/usePageSettings";
import { hydrantFilterFromUrl, tidyHydrantFilter, type HydrantFilter } from "@/lib/watchFilters";
import { WATCHES, watchNamed } from "@/lib/watches";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { HydrantReport } from "@/components/hydrants/HydrantReport";
import { BAR_COLOUR, PaceLines, PacePill } from "@/components/targets/TargetParts";
import { WatchDot } from "@/components/WatchBadge";
import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Hydrants (Nov 2026): the watch's hydrant route for the year, from the SP
// route sheets and the 15-year rota on the station board. One tick per
// hydrant records the usual result (1 Fully functional, 1 Tested, lid
// secured, no trip hazard); the drop-downs change it when something's wrong.
// Anything not fully functional shows red and goes in the fault report that's
// emailed away (components/hydrants/HydrantReport.tsx).
// The year and watch live in the URL (?year=2026&watch=Blue), and it opens on
// this year and your own watch's route. What's shown of it (all, to do, done
// or faults) is as you last left it (lib/watchFilters).

type RouteHydrant = hydrants.RouteHydrant;
type Inspection = hydrants.HydrantInspection;
const FILTERS = [{ value: "all", label: "All" }, { value: "todo", label: "To do" }, { value: "done", label: "Done" }, { value: "faults", label: "Faults" }] as const;

const FIRST_YEAR = 2019;
const thisYear = () => new Date().getFullYear();

function yearPace(year: number) {
  const now = new Date();
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year, 11, 31).getTime(); // as the Targets card and station view
  const phase = now.getTime() < start ? "future" : now.getTime() >= end ? "past" : "now";
  const elapsed = phase === "now" ? (now.getTime() - start) / (end - start) : phase === "past" ? 1 : 0;
  return { phase, elapsed } as const;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function Hydrants() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const ownWatch = user?.watch_unit ?? "";
  const isManager = user?.role === "WC" || user?.role === "CC";
  const [link] = useState(() => hydrantFilterFromUrl(params));
  const kept = usePageSettings("hydrants", tidyHydrantFilter, link);
  const { show: filter, watch: lastPicked }: HydrantFilter = kept.value ?? { show: "all", watch: "" };
  const watch = watchNamed(params.get("watch")) || ownWatch || lastPicked;
  const year = Math.min(Math.max(Number(params.get("year")) || thisYear(), FIRST_YEAR), thisYear() + 1);
  const [search, setSearch] = useKeptSearch("hydrants-search", !!link);
  // A finished route starts folded away, so what's left is what you see. It's
  // worked out once per route sheet, so ticking the last one doesn't shut it.
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const finishedAtFirst = useRef(new Map<string, Set<string>>());
  const [reportOpen, setReportOpen] = useState(false);

  const select = (next: { watch?: string; year?: number }) => {
    const p = new URLSearchParams(params);
    const w = next.watch ?? watch;
    if (w && w !== ownWatch) p.set("watch", w); else p.delete("watch");
    const y = next.year ?? year;
    if (y !== thisYear()) p.set("year", String(y)); else p.delete("year");
    setParams(p, { replace: true });
    const picked = watchNamed(next.watch);
    if (picked && !ownWatch) kept.keep({ show: filter, watch: picked });
  };
  const setFilter = (show: HydrantFilter["show"]) => {
    kept.keep({ show, watch: lastPicked });
    if (params.has("show")) setParams((p) => { p.delete("show"); return p; }, { replace: true });
    setFlipped(new Set());
  };

  const key = ["hydrants", "route", watch, year];
  const routeQ = useQuery({
    queryKey: key,
    queryFn: () => backend.hydrants.getHydrantRoute({ watch: watch || undefined, year }),
    enabled: !!watch,
  });
  const data = kept.ready ? routeQ.data : undefined;

  // ── Saving: optimistic, so a tick lands at once on the street ──────────
  const patchCache = (id: number, inspection: Inspection | null) =>
    qc.setQueryData<hydrants.HydrantRouteResponse>(key, (old) => old && {
      ...old,
      routes: old.routes.map((r) => ({ ...r, hydrants: r.hydrants.map((h) => (h.id === id ? { ...h, inspection } : h)) })),
    });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["hydrants"] });
    invalidateTargetViews(qc);
  };
  const failed = (err: unknown) => {
    qc.invalidateQueries({ queryKey: key });
    toast({ title: "Couldn't save the hydrant", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
  };

  const save = useMutation({
    mutationFn: ({ h, patch }: { h: RouteHydrant; patch: hydrants.SaveHydrantInspectionRequest }) =>
      backend.hydrants.saveHydrantInspection(h.id, patch),
    onMutate: ({ h, patch }) => {
      const base: Inspection = h.inspection ?? {
        hydrant_id: h.id, year, watch, lid_ok: true, trip_hazard: false, inspection_codes: [1], action_codes: [1],
        comment: null, inspected_by: user?.id ?? "", inspected_by_name: user?.name ?? null, inspected_at: new Date().toISOString(),
        reported_at: null, reported_by_name: null,
      };
      patchCache(h.id, { ...base, ...(patch as Partial<Inspection>), year });
    },
    onSuccess: (saved, { h }) => patchCache(h.id, saved),
    onError: failed,
    onSettled: refresh,
  });

  const clear = useMutation({
    mutationFn: (h: RouteHydrant) => backend.hydrants.clearHydrantInspection(h.id, { year }),
    onMutate: (h) => patchCache(h.id, null),
    onError: failed,
    onSettled: refresh,
  });

  const setInUse = useMutation({
    mutationFn: ({ h, inUse }: { h: RouteHydrant; inUse: boolean }) => backend.hydrants.setHydrantInUse(h.id, { in_use: inUse }),
    onError: failed,
    onSettled: refresh,
  });

  // WC/CC: load or refresh the hydrant list from the SharePoint route workbooks.
  const fileInput = useRef<HTMLInputElement>(null);
  const importBooks = useMutation({
    mutationFn: async (files: File[]) => {
      const list = await readHydrantWorkbooks(files);
      if (list.length === 0) throw new Error("No route sheets found. Pick the 'COG Hydrant Records' workbooks.");
      const res = await backend.hydrants.importHydrants({ hydrants: list });
      return { ...res, routes: new Set(list.map((h) => h.route)).size };
    },
    onSuccess: (r) => toast({ title: `Loaded ${r.created + r.updated} hydrants on ${r.routes} routes`, description: r.updated ? `${r.created} new, ${r.updated} updated. Ticks already made are kept.` : undefined }),
    onError: (err) => toast({ title: "Couldn't load the workbooks", description: err instanceof Error ? err.message : undefined, variant: "destructive" }),
    onSettled: refresh,
  });
  const loadButton = isManager && (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        aria-label="Route workbooks"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) importBooks.mutate(files);
        }}
      />
      <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={importBooks.isPending}>
        <Upload /> {importBooks.isPending ? "Loading…" : data?.loaded ? "Update routes from workbooks" : "Load route workbooks"}
      </Button>
    </>
  );

  const tick = (h: RouteHydrant) => {
    if (!h.inspection) {
      save.mutate({ h, patch: { year } });
      return;
    }
    const before = h.inspection;
    clear.mutate(h);
    toast({
      title: `Unticked #${h.seq} ${h.street}`,
      duration: 10_000,
      action: (
        <ToastAction altText="Undo" onClick={() => save.mutate({
          h: { ...h, inspection: null },
          patch: {
            year, lid_ok: before.lid_ok, trip_hazard: before.trip_hazard,
            inspection_codes: before.inspection_codes, action_codes: before.action_codes, comment: before.comment,
          },
        })}>Undo</ToastAction>
      ),
    });
  };

  // ── What's shown ───────────────────────────────────────────────────────
  const q = search.trim().toLowerCase();
  const routes = useMemo(() => (data?.routes ?? []).map((r) => ({
    ...r,
    shown: r.hydrants.filter((h) => {
      if (q && ![h.street, h.location ?? "", h.ref ?? "", `#${h.seq}`].some((s) => s.toLowerCase().includes(q))) return false;
      const i = h.inspection;
      if (filter === "todo") return h.in_use && !i;
      if (filter === "done") return !!i;
      if (filter === "faults") return !!i && isFault(i);
      return true;
    }),
  })), [data, q, filter]);

  const sheet = `${watch} ${year}`;
  if (data?.loaded && !finishedAtFirst.current.has(sheet)) {
    finishedAtFirst.current.set(sheet, new Set(data.routes.filter((r) => {
      const live = r.hydrants.filter((h) => h.in_use);
      return live.length > 0 && live.every((h) => h.inspection);
    }).map((r) => r.route)));
  }
  const looking = !!q || filter !== "all";
  const isOpen = (route: string) => (looking || !finishedAtFirst.current.get(sheet)?.has(route)) !== flipped.has(route);

  const total = data?.total ?? 0;
  const done = data?.done ?? 0;
  const yp = yearPace(year);
  const p = paceOf(done, total, yp.elapsed, yp.phase);
  const notInUse = (data?.routes ?? []).reduce((n, r) => n + r.hydrants.filter((h) => !h.in_use).length, 0);
  const canEdit = !!data?.can_edit && year <= thisYear();

  return (
    <div className="flex flex-col" style={{ gap: "var(--gap-section)" }}>
      <PageHeader
        title="Hydrants"
        back={{ to: "/targets", label: "Targets" }}
        aside={
          <div className="flex items-center gap-1" role="group" aria-label="Year">
            <Button variant="outline" size="icon" aria-label="Previous year" disabled={year <= FIRST_YEAR} onClick={() => select({ year: year - 1 })}><ChevronLeft /></Button>
            <span className="w-14 text-center text-base font-semibold tabular-nums">{year}</span>
            <Button variant="outline" size="icon" aria-label="Next year" disabled={year >= thisYear() + 1} onClick={() => select({ year: year + 1 })}><ChevronRight /></Button>
          </div>
        }
        actions={
          // One of five, so a switch: it fills a phone's width on one line.
          <Segmented
            label="Watch"
            value={watch || null}
            onChange={(w) => select({ watch: w })}
            options={WATCHES.map((w) => ({ value: w, label: <><WatchDot watch={w} size="sm" className="mr-1.5 max-sm:hidden" />{w}</> }))}
            className="w-full sm:w-[25rem]"
          />
        }
      >
        {!watch && !kept.ready ? "Loading…" : <>{watch ? `${watch} Watch's route` : "No watch set"}{data && `, year ${data.cycle_year} of the 15-year rota`}.</>}
      </PageHeader>

      {/* ── This year's route and progress ─────────────────────────────── */}
      <section className="rounded-2xl border border-border/70 bg-card shadow-card p-4 sm:p-5">
        {!watch && kept.ready ? (
          <p className="text-sm text-muted-foreground">Pick a watch above to see its route.</p>
        ) : didntLoad(routeQ) ? (
          <DidntLoad what="The hydrant route" of={routeQ} />
        ) : !data ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !data.loaded ? (
          <div className="flex flex-col items-start gap-3 text-sm">
            <p className="text-muted-foreground">
              The hydrant routes haven't been loaded yet.
              {isManager ? " Pick the four 'COG Hydrant Records' workbooks (1-10, 11-20, 21-30, 31-40) from SharePoint." : " A WC or CC loads them from the route workbooks."}
            </p>
            {loadButton}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-mono text-3xl font-semibold tabular-nums leading-none">
                {done}<span className="text-muted-foreground">/{total}</span>
              </span>
              <div className="min-w-0">
                <div className="font-semibold">{data.label}</div>
                <div className="text-xs text-muted-foreground">
                  {watch} Watch's route for {year}{!data.can_edit && ", to look at only"}
                </div>
                <ReferenceHolder refNo={2} className="mt-1.5" />
              </div>
              {/* On a phone it would sit on a line of its own, and the words under the bar say the same. */}
              <span className="ml-auto max-sm:hidden"><PacePill state={p.state} /></span>
            </div>
            <div className="relative h-2.5 rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Hydrants inspected">
              <div
                className={cn("absolute inset-y-0 left-0 rounded-full transition-[width]", BAR_COLOUR[p.state])}
                style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }}
              />
              {yp.phase === "now" && (
                <span className="absolute -inset-y-1 w-0.5 rounded bg-foreground" style={{ left: `calc(${yp.elapsed * 100}% - 1px)` }} title={`${Math.round(yp.elapsed * 100)}% of ${year} gone`} />
              )}
            </div>
            <PaceLines pace={p} noun="hydrants" shifts={null} watch={watch} />
            {(data.faults > 0 || notInUse > 0) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {data.faults > 0 && (
                  <>
                    <button type="button" onClick={() => setFilter("faults")} className="tap inline-flex items-center gap-1.5 text-sm font-medium text-destructive underline-offset-4 hover:underline">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" /> {data.faults} not fully functional
                    </button>
                    <Button variant={data.to_report > 0 ? "default" : "outline"} size="sm" onClick={() => setReportOpen(true)}>
                      <Mail /> {data.to_report > 0 ? `Send the fault report (${data.to_report} new)` : "Fault report, all sent"}
                    </Button>
                  </>
                )}
                {notInUse > 0 && <span className="text-[13px] text-muted-foreground">{notInUse} not in use, so not counted</span>}
              </div>
            )}
          </div>
        )}
      </section>

      {data?.loaded && (
        <>
          {/* ── Search and filter ──────────────────────────────────────── */}
          <div className="flex flex-wrap items-center gap-2">
            <SearchField value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Street, location or ID" aria-label="Search hydrants" className="min-w-[200px] flex-1" />
            <Segmented label="Show" className="w-full sm:w-[320px]" value={filter} onChange={setFilter} options={FILTERS} />
          </div>

          {/* ── The routes ─────────────────────────────────────────────── */}
          <div className="flex flex-col gap-3">
            {routes.map((r) => {
              const live = r.hydrants.filter((h) => h.in_use);
              const rDone = live.filter((h) => h.inspection).length;
              const open = isOpen(r.route);
              if (r.shown.length === 0 && looking) return null;
              return (
                <section key={r.route} className="rounded-2xl border border-border/70 bg-card shadow-card">
                  <button
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 text-left sm:flex-nowrap"
                    aria-expanded={open}
                    onClick={() => setFlipped((s) => { const n = new Set(s); if (n.has(r.route)) n.delete(r.route); else n.add(r.route); return n; })}
                  >
                    <span className="shrink-0 whitespace-nowrap font-semibold">SP {r.route}</span>
                    <span className="min-w-0 text-xs text-muted-foreground max-sm:order-last max-sm:basis-full sm:truncate">{[...new Set(live.map((h) => h.street))].slice(0, 3).join(", ")}{new Set(live.map((h) => h.street)).size > 3 ? "…" : ""}</span>
                    <span className="ml-auto shrink-0 text-[13px] tabular-nums text-muted-foreground">
                      {rDone === live.length && live.length > 0
                        ? <span className="inline-flex items-center gap-1 font-medium text-success"><Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />All {live.length} done</span>
                        : `${rDone} of ${live.length}`}
                    </span>
                    <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
                  </button>
                  {open && (
                    <ul className="divide-y divide-border/60 border-t border-border/60">
                      {r.shown.map((h) => (
                        <HydrantRow
                          key={h.id}
                          h={h}
                          canEdit={canEdit}
                          isManager={isManager}
                          onTick={() => tick(h)}
                          onSave={(patch) => save.mutate({ h, patch: { year, ...patch } })}
                          onInUse={(inUse) => setInUse.mutate({ h, inUse })}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {looking && routes.every((r) => r.shown.length === 0) && (
              <EmptyState
                icon={SearchX}
                title={q ? `Nothing matches "${search.trim()}"` : { all: "", todo: "Nothing left to do", done: "Nothing done yet", faults: "No faults" }[filter]}
                description={q && filter !== "all" ? `Only looking in ${FILTERS.find((f) => f.value === filter)?.label}.` : undefined}
                action={<Button variant="outline" onClick={() => { setSearch(""); setFilter("all"); }}>Show the whole route</Button>}
              />
            )}
          </div>
          {reportOpen && data && (
            <HydrantReport open={reportOpen} onOpenChange={setReportOpen} data={data} canMark={isManager} />
          )}
          {loadButton && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {loadButton}
              <span>Re-load the SharePoint workbooks when a route changes; ticks are kept.</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function HydrantRow({
  h, canEdit, isManager, onTick, onSave, onInUse,
}: {
  h: RouteHydrant;
  canEdit: boolean;
  isManager: boolean;
  onTick: () => void;
  onSave: (patch: Omit<hydrants.SaveHydrantInspectionRequest, "year">) => void;
  onInUse: (inUse: boolean) => void;
}) {
  const i = h.inspection;
  const fault = !!i && isFault(i);
  const wantsComment = !!i && i.inspection_codes.some((c) => NEEDS_COMMENT.includes(c)) && !i.comment;
  const details = [h.main_size && `${h.main_size}mm main`, h.surface, h.marker?.toLowerCase(), h.dist && `dist ${h.dist}`].filter(Boolean).join(", ");
  // A done hydrant is one line saying what was found. The boxes from the sheet
  // open when you tick it, or from its line; one still short of its comment
  // stays open.
  const [open, setOpen] = useState(false);
  const showForm = !!i && (open || (wantsComment && canEdit));
  const form = useId();

  return (
    <li
      className={cn("px-3 py-2.5 last:rounded-b-2xl sm:px-4", !h.in_use && "opacity-60", fault && "bg-red-500/[0.06]")}
    >
      <div className="flex items-start gap-3">
        {h.in_use ? (
          <button
            type="button"
            onClick={() => { setOpen(!i); onTick(); }}
            disabled={!canEdit}
            aria-pressed={!!i}
            aria-label={i ? `Untick hydrant ${h.seq}, ${h.street}` : `Tick hydrant ${h.seq}, ${h.street} as inspected`}
            className={cn(
              "grid h-9 w-9 shrink-0 place-items-center rounded-lg border transition-colors pointer-coarse:h-11 pointer-coarse:w-11",
              fault ? "border-red-600 bg-red-600 text-white" : i ? "border-emerald-600 bg-emerald-600 text-white" : "border-input bg-background",
              canEdit ? (fault ? "hover:bg-red-700" : i ? "hover:bg-emerald-700" : "hover:border-emerald-600") : "cursor-default",
            )}
          >
            {i && <Check className="h-5 w-5" strokeWidth={3} />}
          </button>
        ) : (
          <span className="grid h-9 w-9 shrink-0 place-items-center text-xs text-muted-foreground pointer-coarse:h-11 pointer-coarse:w-11">Off</span>
        )}
        <div className="min-w-0 flex-1 md:flex md:min-h-9 md:items-center md:gap-6">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] leading-snug">
              <span className={cn("font-medium", !h.in_use && "line-through")}>{h.street}</span>
              {h.location && <span className="text-sm text-muted-foreground">{h.location}</span>}
              {!h.in_use && <span className="text-xs font-medium text-muted-foreground">Not in use</span>}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              No. {h.seq}{h.ref && `, ID ${h.ref}`}{details && `, ${details}`}
            </p>
          </div>
          {i && (
            <div className="min-w-0 max-md:mt-1 md:max-w-[45%] md:text-right">
              <p className={cn("text-sm", fault ? "font-medium text-destructive" : "text-foreground")}>{found(i)}</p>
              <p className="text-xs text-muted-foreground">
                {i.inspected_by_name ?? "Someone"}, {shortDate(i.inspected_at)}
                {fault && <span className={i.reported_at ? undefined : "font-medium text-destructive"}>. {i.reported_at ? `Reported ${shortDate(i.reported_at)}` : "Not reported yet"}</span>}
              </p>
            </div>
          )}
        </div>
        {i && (
          <button
            type="button"
            onClick={() => setOpen(!showForm)}
            aria-expanded={showForm}
            aria-controls={form}
            aria-label={`${showForm ? "Hide" : "Show"} the details for hydrant ${h.seq}, ${h.street}`}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform", !showForm && "-rotate-90")} />
          </button>
        )}
        {isManager && (
          <DropdownMenu>
            <DropdownMenuTrigger className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted pointer-coarse:h-11 pointer-coarse:w-11" aria-label={`More for hydrant ${h.seq}`}>
              <MoreHorizontal className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onInUse(!h.in_use)}>
                {h.in_use ? "Mark not in use (abandoned / removed)" : "Mark back in use"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {showForm && i && (
        <div id={form} className="mt-3 grid grid-cols-2 gap-2 sm:ml-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto_auto] lg:items-center">
          <CodePicker
            label="Inspection"
            codes={i.inspection_codes}
            names={INSPECTION_CODES}
            disabled={!canEdit}
            problem={i.inspection_codes.some((c) => c !== 1 && c !== 6)}
            onChange={(codes, picked) => onSave({ inspection_codes: withoutContradictions(codes, picked) })}
          />
          <CodePicker label="Action" codes={i.action_codes} names={ACTION_CODES} disabled={!canEdit} onChange={(codes) => onSave({ action_codes: codes })} />
          <YesNo label="Lid secured" value={i.lid_ok} problemWhen={false} disabled={!canEdit} onChange={(v) => onSave({ lid_ok: v })} />
          <YesNo
            label="Trip hazard"
            value={i.trip_hazard}
            problemWhen={true}
            disabled={!canEdit}
            // A trip hazard is code 8 on the sheet, so "Yes" puts 8 in place of 1 Fully functional.
            onChange={(v) => onSave(v && !i.inspection_codes.includes(8)
              ? { trip_hazard: true, inspection_codes: withoutContradictions([...i.inspection_codes, 8].sort((a, b) => a - b), 8) }
              : { trip_hazard: v })}
          />
          <CommentBox
            key={`${h.id}-${i.comment ?? ""}`}
            initial={i.comment ?? ""}
            wanted={wantsComment}
            disabled={!canEdit}
            onSave={(comment) => onSave({ comment })}
          />
        </div>
      )}
    </li>
  );
}

/** What was found, in a line: "Fully functional", or everything that wasn't right. */
function found(i: Inspection): string {
  const codes = i.inspection_codes.map((c) => INSPECTION_CODES[c]).filter(Boolean);
  const said = [
    ...codes,
    i.lid_ok === false && "Lid not secured",
    i.trip_hazard && !i.inspection_codes.includes(8) && "Trip hazard",
    ...i.action_codes.filter((c) => c !== 1).map((c) => ACTION_CODES[c]),
  ].filter(Boolean).join(", ");
  return [said, i.comment].filter(Boolean).join(". ") || "Done";
}

/** "1 Fully functional" can't stand beside a problem code: picking one drops the other. */
function withoutContradictions(codes: number[], picked: number): number[] {
  const problem = (c: number) => (c >= 2 && c <= 5) || c >= 7;
  if (picked === 1) return codes.filter((c) => !problem(c));
  if (problem(picked)) return codes.filter((c) => c !== 1);
  return codes;
}

/** A drop-down of codes; more than one can be ticked, as the sheet allows. */
function CodePicker({
  label, codes, names, disabled, problem, onChange,
}: {
  label: string;
  codes: number[];
  names: Record<number, string>;
  disabled: boolean;
  problem?: boolean;
  onChange: (codes: number[], picked: number) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        className={cn(
          "col-span-2 flex h-10 min-w-0 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-left text-sm disabled:cursor-default sm:col-span-1 sm:h-9",
          problem && "border-destructive text-destructive",
        )}
      >
        <span className="shrink-0 text-[11px] text-muted-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate font-medium">
          {codes.length === 0 ? "Pick a code" : <><span className="mr-1 font-mono text-xs text-muted-foreground">{codes[0]}</span> {names[codes[0]]}</>}
        </span>
        {codes.length > 1 && <span className="shrink-0 rounded bg-muted px-1 font-mono text-[11px] font-semibold">+{codes.length - 1}</span>}
        {!disabled && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60vh] w-80 overflow-y-auto">
        <DropdownMenuLabel>{label} code(s)</DropdownMenuLabel>
        {Object.entries(names).map(([n, name]) => {
          const code = Number(n);
          const on = codes.includes(code);
          return (
            <DropdownMenuCheckboxItem
              key={code}
              checked={on}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => {
                const next = on ? codes.filter((c) => c !== code) : [...codes, code].sort((a, b) => a - b);
                if (next.length) onChange(next, code);
              }}
            >
              <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">{code}</span> {name}
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function YesNo({
  label, value, problemWhen, disabled, onChange,
}: {
  label: string;
  value: boolean | null;
  problemWhen: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="min-w-0 lg:flex lg:items-center lg:gap-2">
      <span className={cn("block whitespace-nowrap text-xs max-lg:mb-1", value === problemWhen ? "font-semibold text-destructive" : "text-muted-foreground")}>{label}</span>
      <Segmented
        label={label}
        className="lg:w-[7rem]"
        value={value === null ? null : value ? "yes" : "no"}
        onChange={(v) => onChange(v === "yes")}
        disabled={disabled}
        options={[
          { value: "yes", label: "Yes", tone: problemWhen ? "danger" : undefined },
          { value: "no", label: "No", tone: problemWhen ? undefined : "danger" },
        ]}
      />
    </div>
  );
}

function CommentBox({ initial, wanted, disabled, onSave }: { initial: string; wanted: boolean; disabled: boolean; onSave: (c: string | null) => void }) {
  const [text, setText] = useState(initial);
  const commit = () => { if (text.trim() !== initial.trim()) onSave(text.trim() || null); };
  return (
    <Input
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      placeholder={wanted ? "This code needs a comment" : "Comment (optional)"}
      aria-label="Comment"
      aria-invalid={wanted || undefined}
      maxLength={500}
      className={cn("col-span-2 lg:col-span-4", wanted && "placeholder:text-destructive")}
    />
  );
}
