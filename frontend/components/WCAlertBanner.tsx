import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import backend from "@/lib/backend";
import { useAuth } from "@/App";
import { cn } from "@/lib/utils";
import { DidntLoad } from "@/components/DidntLoad";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CalendarCheck,
  ClipboardCheck,
  ShieldAlert,
  UserX,
  XCircle,
  MessageSquare,
  Flame,
} from "lucide-react";
import { isBefore, parseISO, startOfDay } from "date-fns";
import { crewingShiftFor } from "@/lib/shiftRota";
import { useSickOn } from "@/lib/absences";
import { didntLoad } from "@/lib/loads";



// ── Types ──────────────────────────────────────────────────────────────────────

type Severity = "critical" | "warning" | "info";

interface AlertItem {
  id: string;
  severity: Severity;
  Icon: React.ElementType;
  label: string;
  count: number;
  href: string;
  /** People the alert is about — each links to their profile (or `href` when given). */
  people?: { id: string; name: string; href?: string }[];
  /** How many more people there are than are named. */
  morePeople?: number;
}

/** Names shown on one alert row before it says "and N more". */
const MAX_NAMED = 3;

/**
 * Certifications by person, for an alert that says who: each person once,
 * with the certs in brackets, linking to their Skills tab.
 */
function certPeople(entries: { user_id: string; user_name: string; skill_name: string }[]) {
  const byPerson = new Map<string, { name: string; skills: string[] }>();
  for (const e of entries) {
    const p = byPerson.get(e.user_id) ?? { name: e.user_name || "Unknown", skills: [] };
    if (!p.skills.includes(e.skill_name)) p.skills.push(e.skill_name);
    byPerson.set(e.user_id, p);
  }
  return [...byPerson.entries()].map(([id, p]) => ({
    id,
    name: `${p.name} (${p.skills.join(", ")})`,
    href: `/people/${id}?tab=skills`,
  }));
}

// ── Severity styling ───────────────────────────────────────────────────────────

const countText: Record<Severity, string> = {
  critical: "text-destructive",
  warning:  "text-warning",
  info:     "text-info",
};

const tile: Record<Severity, string> = {
  critical: "bg-red-500/10 text-destructive",
  warning:  "bg-amber-500/10 text-warning",
  info:     "bg-blue-500/10 text-info",
};

const rowHover: Record<Severity, string> = {
  critical: "hover:bg-red-500/5",
  warning:  "hover:bg-amber-500/5",
  info:     "hover:bg-blue-500/5",
};

// ── Component ──────────────────────────────────────────────────────────────────

export function WCAlertBanner() {
  const [expanded, setExpanded] = useState(true);
  const { user } = useAuth();
  const watch     = user?.watch_unit ?? "";
  // The crewing board that matters now (from the watch's rota): the shift
  // running, or the next one today — e.g. tonight's night in the afternoon.
  const crewShift = crewingShiftFor(watch);
  const shiftDate = crewShift?.shiftDate ?? "";
  const shiftType = crewShift?.shiftType;

  // Re-use same queryKeys as the individual widgets → React Query returns cached
  // data instantly; no extra network requests are made.
  // Back to work interviews still to do for this WC/CC's watch.
  const btwQ = useQuery({
    queryKey: ["back-to-work", "due"],
    queryFn: () => backend.absence.listBackToWork({}),
    staleTime: 60_000,
  });
  // Flexi Day and Head for Head requests waiting on a signature.
  const requestsQ = useQuery({
    queryKey: ["shift-requests", "needs-me"],
    queryFn: () => backend.shift_adjustments.requestsNeedingMe(),
    staleTime: 30_000,
  });
  // Hydrant faults found on this watch's route and not yet emailed away.
  const hydrantYear = new Date().getFullYear();
  const hydrantQ = useQuery({
    queryKey: ["hydrants", "route", watch, hydrantYear],
    queryFn: () => backend.hydrants.getHydrantRoute({ watch: watch || undefined, year: hydrantYear }),
    enabled: !!watch,
    staleTime: 5 * 60_000,
  });
  const missedQ = useQuery({
    queryKey: ["missed-checks"],
    queryFn: () => backend.task.missedChecks({ days: 7 }),
    staleTime: 5 * 60_000,
  });
  const inspectionsQ = useQuery({
    queryKey: ["wc-inspections"],
    queryFn: () => backend.inspection.list({ limit: 200 }),
  });

  // Names for alerts about people (same cache as the Tasks page).
  const peopleQ = useQuery({
    queryKey: ["people-for-tasks"],
    queryFn: async () => (await backend.profile.listWithUsers({ limit: 500 })).people ?? [],
    staleTime: 5 * 60 * 1000,
  });
  const nameOf = (id: string) => {
    const p = (peopleQ.data ?? []).find((x) => x.user.id === id);
    return p?.user.name || p?.user.email?.split("@")[0] || "Unknown";
  };

  const profilesQ = useQuery({
    queryKey: ["wc-sickness-triggers"],
    queryFn: () => backend.profile.list({ limit: 200 }),
  });

  const statsQ = useQuery({
    queryKey: ["wc-crew-stats"],
    queryFn: () => backend.crew.getStats(),
  });

  const skillsQ = useQuery({
    queryKey: ["wc-skills-expiring"],
    queryFn: () => backend.skill.listExpiring(),
    refetchInterval: 5 * 60 * 1000,
  });

  // Who is off sick on that shift's date (station-wide, so a Head for Head
  // from another watch counts too)?
  const sickOnQ = useSickOn(shiftDate, !!crewShift);

  // That shift's crewing for this watch (same key as WCShiftWidget → cache hit)
  const crewingQ = useQuery({
    queryKey: ["wc-shift-crewing", watch, shiftDate, shiftType],
    queryFn: () => backend.crewing.list({ watch, shift_date: shiftDate, shift_type: shiftType! }),
    enabled: !!watch && !!crewShift,
  });

  // Everything the list is made from (the names only label it).
  const asked = [btwQ, requestsQ, hydrantQ, missedQ, inspectionsQ, profilesQ, statsQ, skillsQ, sickOnQ, crewingQ];
  const failed = didntLoad(...asked);

  // ── Derive alert items ─────────────────────────────────────────────────────

  const alerts: AlertItem[] = [];
  const now = startOfDay(new Date());

  // CRITICAL: Overdue inspections
  const overdueCount = (inspectionsQ.data?.inspections ?? []).filter((i) => {
    if (i.status === "Complete") return false;
    if (!i.scheduled_for) return false;
    return isBefore(parseISO(i.scheduled_for), now);
  }).length;
  if (overdueCount > 0) {
    alerts.push({
      id:    "overdue-inspections",
      severity: "critical",
      Icon:  CalendarCheck,
      label: overdueCount === 1 ? "Overdue inspection" : "Overdue inspections",
      count: overdueCount,
      href:  "/calendar",
    });
  }

  // CRITICAL: Expired certifications — say whose, and open their Skills tab
  // (one person) or People showing just those who have one (several).
  const expiredSkills = skillsQ.data?.expired_count ?? 0;
  if (expiredSkills > 0) {
    const who = certPeople((skillsQ.data?.skills ?? []).filter((s) => s.status === "expired"));
    alerts.push({
      id:    "expired-skills",
      severity: "critical",
      Icon:  XCircle,
      label: expiredSkills === 1 ? "Expired certification" : "Expired certifications",
      count: expiredSkills,
      href:  who.length === 1 ? who[0].href : "/people?certs=expired",
      people: who.slice(0, MAX_NAMED),
      morePeople: Math.max(0, who.length - MAX_NAMED),
    });
  }

  // Absence triggers: the app only flags that someone has reached them —
  // the stage is a note the Station Commander puts on their attendance
  // file. Names link to the profile (one person: straight there).
  const profiles = profilesQ.data?.profiles ?? [];
  const triggered = profiles
    .filter((p) => p.trigger_stage && p.trigger_stage !== "None")
    .map((p) => ({ id: p.user_id, name: nameOf(p.user_id) }));
  if (triggered.length > 0) {
    alerts.push({
      id:    "absence-triggers",
      severity: "warning",
      Icon:  ShieldAlert,
      label: triggered.length === 1 ? "Absence trigger hit" : "Absence triggers hit",
      count: triggered.length,
      href:  triggered.length === 1 ? `/people/${triggered[0].id}` : "/people",
      people: peopleQ.data && triggered, // named once the names are in
    });
  }

  // CRITICAL: Sick staff assigned to today's crewing slots → gap alert
  const sickUserIds  = sickOnQ.data?.ids ?? new Set<string>();
  const crewEntries  = crewingQ.data?.entries ?? [];
  const sickOnCrew   = crewEntries.filter((e) => e.user_id && sickUserIds.has(e.user_id));

  if (sickOnCrew.length > 0) {
    // Build a short label: first person's name + role, then "and N others" if multiple
    const roleLabel = (role: string) =>
      role === "oic" ? "OIC" : role === "driver" ? "Driver" : role === "ba" ? "BA" : role === "baeco" ? "BA ECO" : role.toUpperCase();
    const applianceLabel = (a: string) =>
      a === "b10p1" ? "B10P1" : a === "b10p2" ? "B10P2" : a;

    const first = sickOnCrew[0];
    const firstName = first.user_name ?? "Unknown";
    const firstSlot = `${roleLabel(first.crew_role)}, ${applianceLabel(first.appliance)}`;
    const rest = sickOnCrew.length - 1;

    const label = rest === 0
      ? `crew gap: ${firstName} (${firstSlot}) is off sick`
      : `crew gaps: ${firstName} (${firstSlot}) and ${rest} other${rest > 1 ? "s" : ""} off sick`;

    alerts.push({
      id:       "sick-crew-gap",
      severity: "critical",
      Icon:     UserX,
      label,
      count:    sickOnCrew.length,
      href:     "/handover",
    });
  }

  // WARNING: Back to work interviews due (first shift back after sickness)
  const btw = btwQ.data?.interviews ?? [];
  if (btw.length > 0) {
    alerts.push({
      id:    "back-to-work",
      severity: "warning",
      Icon:  MessageSquare,
      label: btw.length === 1 ? "Back to work interview due" : "Back to work interviews due",
      count: btw.length,
      href:  btw.length === 1 ? `/people/${btw[0].user_id}` : "/people",
      people: btw.map((i) => ({ id: i.user_id, name: `${i.name ?? "Unknown"} (${i.shift_label})` })),
    });
  }

  // WARNING: Station checks missed in the last 7 days — on this watch's shifts,
  // plus weekly-and-longer ones (the station's, whoever was on).
  const missedMine = (missedQ.data?.checks ?? []).filter(
    (c) => c.watches.length === 0 || c.watches.some((w) => w.toLowerCase() === watch.toLowerCase())
  ).length;
  if (missedMine > 0) {
    alerts.push({
      id:    "missed-checks",
      severity: "warning",
      Icon:  ClipboardCheck,
      label: missedMine === 1 ? "Station check missed (7 days)" : "Station checks missed (7 days)",
      count: missedMine,
      href:  "/tasks",
    });
  }

  // WARNING: Hydrant faults not yet sent in a fault report
  const hydrantFaults = hydrantQ.data?.to_report ?? 0;
  if (hydrantFaults > 0) {
    alerts.push({
      id:    "hydrant-faults",
      severity: "warning",
      Icon:  Flame,
      label: hydrantFaults === 1 ? "Hydrant fault to report" : "Hydrant faults to report",
      count: hydrantFaults,
      href:  "/hydrants?show=faults",
    });
  }

  // WARNING: Overdue tasks
  const overdueTasks = statsQ.data?.overdue_tasks ?? 0;
  if (overdueTasks > 0) {
    alerts.push({
      id:    "overdue-tasks",
      severity: "warning",
      Icon:  ClipboardCheck,
      label: overdueTasks === 1 ? "Overdue task" : "Overdue tasks",
      count: overdueTasks,
      href:  "/tasks?overdue=1",
    });
  }



  // WARNING: Requests to sign (Kronos needs them in time)
  const requestsToReview = requestsQ.data?.to_review ?? 0;
  if (requestsToReview > 0) {
    alerts.push({
      id:    "shift-requests",
      severity: "warning",
      Icon:  ClipboardCheck,
      label: requestsToReview === 1 ? "Flexi or Head for Head request to review" : "Flexi or Head for Head requests to review",
      count: requestsToReview,
      href:  "/requests",
    });
  }

  // WARNING: Certifications expiring soon
  const expiringSoon = skillsQ.data?.warning_count ?? 0;
  if (expiringSoon > 0) {
    const who = certPeople((skillsQ.data?.skills ?? []).filter((s) => s.status === "warning"));
    alerts.push({
      id:    "expiring-skills",
      severity: "warning",
      Icon:  AlertTriangle,
      label: expiringSoon === 1 ? "Certification expiring soon" : "Certifications expiring soon",
      count: expiringSoon,
      href:  who.length === 1 ? who[0].href : "/people?certs=due",
      people: who.slice(0, MAX_NAMED),
      morePeople: Math.max(0, who.length - MAX_NAMED),
    });
  }



  // Nothing to surface: say so, so a WC/CC knows the list is live and empty.
  // Only once all of it has loaded, never on a blank first render and never
  // because something didn't arrive.
  if (alerts.length === 0) {
    if (failed) {
      return (
        <section aria-label="Needs you" className="rounded-2xl border border-border/70 bg-card px-4 py-3 shadow-card">
          <h2 className="text-sm font-semibold">Needs you</h2>
          <DidntLoad what="What needs you" of={asked} className="mt-1" />
        </section>
      );
    }
    if (asked.some((q) => q.isLoading)) return null;
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 text-sm shadow-card animate-in fade-in-0 duration-300">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-500/10 text-success">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        </span>
        <p>
          <span className="font-medium text-foreground">All caught up.</span>{" "}
          <span className="text-muted-foreground">Nothing needs you right now.</span>
        </p>
      </div>
    );
  }

  // Most urgent first.
  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => order[a.severity] - order[b.severity]);

  const urgent = alerts.filter((a) => a.severity === "critical").length;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <section
      aria-label="Needs you"
      className="rounded-2xl border border-border/70 bg-card overflow-hidden shadow-card animate-in fade-in-0 slide-in-from-top-2 duration-300"
    >
      {/* Summary / toggle header */}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
        aria-expanded={expanded}
      >
        {/* The lines are worst first and coloured, so only the urgent ones are counted apart. */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-foreground">Needs you</span>
          <span className="text-sm tabular-nums text-muted-foreground">{alerts.length}</span>
          {urgent > 0 && <Badge variant="danger">{urgent} urgent</Badge>}
        </div>
        {expanded
          ? <ChevronUp   className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        }
      </button>

      {/* One line each: how serious (the tile and the number), what it is, where to deal with it. */}
      {expanded && (
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {alerts.map((alert) => {
            const Icon = alert.Icon;
            const named = (alert.people?.length ?? 0) + (alert.morePeople ?? 0);
            const action = named === 1 ? "See profile" : named ? "See all" : "Open";
            return (
              <li key={alert.id} className={cn("flex items-center gap-3 py-3 pl-4 pr-3 transition-colors", rowHover[alert.severity])}>
                <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", tile[alert.severity])}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0 text-sm text-foreground">
                  <span className={cn("font-semibold tabular-nums mr-1.5", countText[alert.severity])}>{alert.count}</span>
                  {alert.label}
                  {alert.people?.length ? (
                    <>
                      {": "}
                      {alert.people.map((p, i) => (
                        <span key={p.id}>
                          {i > 0 && ", "}
                          <Link to={p.href ?? `/people/${p.id}`} className="font-medium underline-offset-2 hover:text-brand hover:underline">
                            {p.name}
                          </Link>
                        </span>
                      ))}
                      {alert.morePeople ? (
                        <>
                          {" and "}
                          <Link to={alert.href} className="font-medium underline-offset-2 hover:text-brand hover:underline">
                            {alert.morePeople} more
                          </Link>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </span>
                <Link
                  to={alert.href}
                  aria-label={`${action}: ${alert.label}`}
                  className="tap inline-flex shrink-0 items-center gap-1 rounded-lg border border-border-strong bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <span className="hidden sm:inline">{action}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {failed && <DidntLoad what="Some of this" of={asked} className="border-t border-border/60 px-4 py-3" />}
    </section>
  );
}
