import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ShieldAlert, Truck, X } from "lucide-react";
import { useBackend, useCanViewPeople } from "@/lib/rbac";
import { useAuth } from "@/App";
import { STATION_OPTIONS } from "@/lib/constants";
import { PATHWAY_STAGES, pathwayGroup, pathwayLabel } from "@/lib/driverPathway";
import { drivingSkill } from "@/lib/qualifications";
import { ukDate } from "@/lib/ukDate";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { WatchDot } from "@/components/WatchBadge";
import { cn } from "@/lib/utils";

// The driver pathway, every watch at a glance (John, Dec 2026): who's a
// Driver (passed ERD) and who's on the way, at what stage. It reads each
// person's driver pathway, the one record of driving, so it's always as up
// to date as their profiles. Tap a number to see who it is.

const WATCHES = ["Green", "Red", "White", "Blue", "Amber"];
const ALL = "__all__";

/** The columns, in the order the pathway goes: each stage, then Drivers. */
const COLUMNS: { key: string; label: string; short: string }[] = [
  ...PATHWAY_STAGES.map((s) => ({ key: s.value as string, label: s.label, short: s.short })),
  { key: "passed", label: "Drivers (passed ERD)", short: "Drivers" },
];
/** The list, closest to Driver first, then the Drivers. */
const LIST_ORDER = [...PATHWAY_STAGES.map((s) => s.value as string).reverse(), "passed"];

interface Row {
  id: string;
  name: string;
  watch: string;
  rank: string;
  stage: string; // a pathway status, or "none"
  lgv?: string;
  erd?: string;
  erdFlag?: "expired" | "warning";
}

export default function DriverPathwayPage() {
  const backend = useBackend();
  const canView = useCanViewPeople();
  const { user: me } = useAuth();
  const [station, setStation] = useState<string | null>(null);
  const [pick, setPick] = useState<{ watch: string | null; stage: string | null }>({ watch: null, stage: null });

  // The same list (and cache) as People on "Current".
  const { data, isLoading } = useQuery({
    queryKey: ["people", "active"],
    queryFn: () => backend.profile.listWithUsers({ limit: 500, status: "active" }),
    enabled: canView,
  });
  // ERD refreshers expired or due within 30 days (the same cache as the Home alerts).
  const { data: expiring } = useQuery({
    queryKey: ["wc-skills-expiring"],
    queryFn: () => backend.skill.listExpiring(),
    enabled: canView,
  });

  const people = data?.people ?? [];
  const myStation = people.find((p) => p.user.id === me?.id)?.profile?.station ?? "";
  // Your own station to start with; "All stations" is a choice.
  const stationShown = station ?? myStation;
  const stations = useMemo(() => {
    const present = new Set(people.map((p) => p.profile?.station).filter(Boolean) as string[]);
    return STATION_OPTIONS.map((o) => o.value).filter((v) => present.has(v));
  }, [people]);

  const rows: Row[] = useMemo(() => {
    const erdFlags = new Map<string, "expired" | "warning">();
    for (const s of expiring?.skills ?? []) {
      if (drivingSkill(s.skill_name) === "erd") erdFlags.set(s.user_id, s.status);
    }
    return people
      .filter((p) => !stationShown || p.profile?.station === stationShown)
      .map((p) => {
        const status = p.profile?.driverPathway?.status;
        return {
          id: p.user.id,
          name: p.user.name,
          watch: p.user.watch_unit || p.profile?.watch || "",
          rank: p.profile?.rank || "",
          stage: pathwayGroup(status) === "none" ? "none" : (status as string),
          lgv: p.profile?.driverPathway?.lgvPassedDate,
          erd: p.profile?.driverPathway?.erdPassedDate,
          erdFlag: status === "passed" ? erdFlags.get(p.user.id) : undefined,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [people, stationShown, expiring]);

  const watches = useMemo(() => {
    const present = new Set(rows.map((r) => r.watch));
    return [...WATCHES.filter((w) => present.has(w)), ...(present.has("") ? [""] : [])];
  }, [rows]);
  const count = (watch: string | null, stage: string) =>
    rows.filter((r) => (watch === null || r.watch === watch) && r.stage === stage).length;
  const drivers = count(null, "passed");
  const onPathway = rows.filter((r) => pathwayGroup(r.stage) === "pathway").length;

  const shown = rows.filter(
    (r) =>
      (pick.watch === null || r.watch === pick.watch) &&
      (pick.stage ? r.stage === pick.stage : r.stage !== "none")
  );
  const groups = (pick.stage ? [pick.stage] : LIST_ORDER)
    .map((stage) => ({ stage, people: shown.filter((r) => r.stage === stage) }))
    .filter((g) => g.people.length > 0);
  const pickText = [pick.watch !== null && (pick.watch || "No watch"), pick.stage && (pick.stage === "none" ? "Not on the pathway" : pathwayLabel(pick.stage))]
    .filter(Boolean)
    .join(" · ");

  if (!canView) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-8">
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription>The driver pathway is for Watch and Crew Commanders.</AlertDescription>
        </Alert>
      </div>
    );
  }

  const cell = (watch: string | null, stage: string, n: number, strong?: boolean) => (
    <button
      type="button"
      onClick={() => setPick({ watch, stage })}
      disabled={n === 0}
      aria-label={`${n} ${stage === "none" ? "not on the pathway" : pathwayLabel(stage)}${watch !== null ? ` on ${watch || "no"} watch` : ""}`}
      className={cn(
        "tap min-w-[2.5rem] rounded-md px-2 py-1 text-sm tabular-nums transition-colors",
        n === 0 ? "text-muted-foreground/40" : "hover:bg-muted",
        strong && n > 0 && "font-semibold text-foreground",
        pick.watch === watch && pick.stage === stage && "bg-foreground text-background hover:bg-foreground"
      )}
    >
      {n === 0 ? "–" : n}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link to="/people" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> People
          </Link>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="flex items-center gap-3 text-3xl font-bold text-foreground">
              <Truck className="h-7 w-7 shrink-0 text-brand" />
              Driver pathway
            </h1>
            {!isLoading && (
              <span className="eyebrow whitespace-nowrap">
                {drivers} Driver{drivers === 1 ? "" : "s"}
                <span className="crumb-sep">·</span>
                {onPathway} on the pathway
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Someone is a Driver once they pass ERD. Change a person's stage on their profile, and it shows here straight away.
          </p>
        </div>
        {stations.length > 1 && (
          <Select value={stationShown || ALL} onValueChange={(v) => { setStation(v === ALL ? "" : v); setPick({ watch: null, stage: null }); }}>
            <SelectTrigger className="w-full sm:w-56" aria-label="Station">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All stations</SelectItem>
              {stations.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* ── Every watch at a glance ─────────────────────────────────────── */}
      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="eyebrow !text-foreground">By watch</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              {/* Computer: a table, the stages in pathway order. */}
              <table className="hidden w-full text-left md:table">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-2 font-medium">Watch</th>
                    {COLUMNS.map((c) => (
                      <th key={c.key} className={cn("px-1 py-2 text-center font-medium", c.key === "passed" && "text-foreground")} title={c.label}>{c.short}</th>
                    ))}
                    <th className="px-1 py-2 text-center font-medium">Not on it</th>
                  </tr>
                </thead>
                <tbody>
                  {watches.map((w) => (
                    <tr key={w || "none"} className="border-b border-border/50">
                      <th scope="row" className="py-1.5 pr-2 font-medium">
                        <button type="button" onClick={() => setPick({ watch: w, stage: null })} className="tap inline-flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted">
                          {w && <WatchDot watch={w} size="sm" />}
                          {w || "No watch"}
                        </button>
                      </th>
                      {COLUMNS.map((c) => <td key={c.key} className="text-center">{cell(w, c.key, count(w, c.key), c.key === "passed")}</td>)}
                      <td className="text-center">{cell(w, "none", count(w, "none"))}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="py-1.5 pr-2 text-sm font-semibold">All watches</th>
                    {COLUMNS.map((c) => <td key={c.key} className="text-center">{cell(null, c.key, count(null, c.key), true)}</td>)}
                    <td className="text-center">{cell(null, "none", count(null, "none"))}</td>
                  </tr>
                </tbody>
              </table>

              {/* Phone: a line per watch, only the stages someone is at. */}
              <ul className="flex flex-col divide-y md:hidden">
                {watches.map((w) => {
                  const atStages = COLUMNS.filter((c) => c.key !== "passed").map((c) => ({ ...c, n: count(w, c.key) })).filter((c) => c.n > 0);
                  const d = count(w, "passed");
                  return (
                    <li key={w || "none"} className="flex flex-col gap-2 py-3">
                      <button type="button" onClick={() => setPick({ watch: w, stage: null })} className="tap flex items-center justify-between gap-2 text-left">
                        <span className="flex items-center gap-2 font-medium">{w && <WatchDot watch={w} size="sm" />}{w || "No watch"}</span>
                        <span className="text-sm"><span className="font-semibold">{d}</span> Driver{d === 1 ? "" : "s"}</span>
                      </button>
                      {atStages.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {atStages.map((c) => (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => setPick({ watch: w, stage: c.key })}
                              className={cn(
                                "tap-chip rounded-full border px-2.5 py-1 text-xs",
                                pick.watch === w && pick.stage === c.key ? "border-foreground bg-foreground text-background" : "border-border"
                              )}
                            >
                              {c.label}: <span className="font-semibold">{c.n}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Nobody on the pathway.</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Who's where ─────────────────────────────────────────────────── */}
      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="eyebrow !text-foreground">{pickText || "Everyone on the pathway, and the Drivers"}</CardTitle>
            {pickText && (
              <button type="button" onClick={() => setPick({ watch: null, stage: null })} className="tap-chip inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                <X className="h-3.5 w-3.5" /> Show all
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody here.</p>
          ) : (
            groups.map((g) => (
              <section key={g.stage}>
                <h2 className="mb-1 text-sm font-semibold">
                  {g.stage === "none" ? "Not on the pathway" : pathwayLabel(g.stage)}{" "}
                  <span className="font-normal text-muted-foreground">({g.people.length})</span>
                </h2>
                <ul className="divide-y rounded-lg border">
                  {g.people.map((r) => (
                    <li key={r.id}>
                      <Link to={`/people/${r.id}`} className="flex flex-col gap-0.5 px-3 py-2.5 hover:bg-muted/50 sm:flex-row sm:items-center sm:gap-3">
                        <span className="flex min-w-0 items-center gap-2 sm:w-64">
                          {r.watch && <WatchDot watch={r.watch} size="sm" />}
                          <span className="truncate font-medium">{r.name}</span>
                        </span>
                        <span className="text-xs text-muted-foreground sm:w-40">{[r.watch && `${r.watch} Watch`, r.rank].filter(Boolean).join(" · ")}</span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          {r.lgv && <span>LGV {ukDate(r.lgv)}</span>}
                          {r.erd && <span>ERD {ukDate(r.erd)}</span>}
                          {r.erdFlag && (
                            <span className={cn("inline-flex items-center gap-1 font-medium", r.erdFlag === "expired" ? "text-red-700 dark:text-red-400" : "text-amber-800 dark:text-amber-300")}>
                              <AlertTriangle className="h-3 w-3" />
                              {r.erdFlag === "expired" ? "ERD refresher overdue" : "ERD refresher due soon"}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
