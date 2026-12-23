import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { useState } from "react";
import { WatchBadge } from "@/components/WatchBadge";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { CALENDAR_QUARTER_MONTHS } from "@/lib/quarters";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Building2, Check, Flame, Home, Wrench, RefreshCw, ChevronDown, ChevronRight,
} from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { useIsWC } from "@/lib/rbac";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { inspection_plans } from "@/client";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { didntLoad } from "@/lib/loads";

type WatchName = "Red" | "White" | "Green" | "Blue" | "Amber";
type PlanType = "multistory" | "care_home" | "hydrant" | "operational";

const ALL_WATCHES: WatchName[] = ["Red", "White", "Green", "Blue", "Amber"];

const SECTION_CONFIG: Array<{
  type: PlanType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  isQuarterly: boolean;
  /** The station reference that runs this programme. */
  reference: number;
}> = [
  { type: "multistory",  label: "Multi-storey inspections", icon: Building2, description: "Premises requiring quarterly inspection",    isQuarterly: true,  reference: 3 },
  { type: "care_home",   label: "Care home validations",   icon: Home,      description: "Annual validation visits by all watches",   isQuarterly: false, reference: 2 },
  { type: "hydrant",     label: "Hydrant register",        icon: Flame,     description: "Annual hydrant inspections by watch",       isQuarterly: false, reference: 2 },
  { type: "operational", label: "Operational inspections", icon: Wrench,    description: "Annual operational inspection programme",   isQuarterly: false, reference: 3 },
];

function SectionCard({
  config,
  items,
  canComplete,
  onToggle,
  isToggling,
  showQuarterCol,
}: {
  config: typeof SECTION_CONFIG[number];
  items: inspection_plans.InspectionAssignment[];
  canComplete: boolean;
  onToggle: (id: number, current: "pending" | "complete") => void;
  isToggling: number | null;
  showQuarterCol: boolean;
}) {
  const Icon = config.icon;
  const total    = items.length;
  const complete = items.filter(i => i.status === "complete").length;
  const pct      = total > 0 ? Math.round((complete / total) * 100) : 0;
  // A finished list starts folded to its header ("11 / 11 · all done"); one
  // finished while it's open stays open until it's closed.
  const finished = total > 0 && complete === total;
  const [expanded, setExpanded] = useState(!finished);

  return (
    <Card>
      <CardHeader
        className="cursor-pointer select-none"
        onClick={() => setExpanded(e => !e)}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground/80">
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0">
              <CardTitle className="text-[15px] leading-tight">{config.label}</CardTitle>
              <CardDescription className="mt-0.5 text-xs">{config.description}</CardDescription>
              <ReferenceHolder refNo={config.reference} className="mt-1.5" />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="text-right">
              <div className="text-sm font-semibold tabular-nums">{complete} of {total}</div>
              {finished ? (
                <div className="flex items-center justify-end gap-1 text-xs font-medium text-success">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} /> All done
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">done</div>
              )}
            </div>
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Hide" : "Show"} ${config.label}`}
              onClick={(e) => { e.stopPropagation(); setExpanded(x => !x); }}
              className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-muted pointer-coarse:h-11 pointer-coarse:w-11"
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {total > 0 && !finished && (
          <Progress value={pct} aria-label={`${complete} of ${total} done`} className="mt-3 h-1.5 bg-track [&>[data-slot=progress-indicator]]:bg-brand" />
        )}
      </CardHeader>

      {expanded && (
        <CardContent>
          {items.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">None made yet. "Generate" makes them from the inspection plans.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    {canComplete && <th className="pb-2 w-8" />}
                    <th className="pb-2 text-left font-medium">Location</th>
                    <th className="px-3 pb-2 text-left font-medium">Watch</th>
                    {config.isQuarterly && showQuarterCol && (
                      <th className="pb-2 text-center font-medium px-3">Quarter</th>
                    )}
                    <th className="pb-2 pl-3 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => (
                    <tr
                      key={item.id}
                      className={`border-b border-border last:border-0 transition-colors ${
                        item.status === "complete" ? "" : "hover:bg-muted/30"
                      }`}
                    >
                      {canComplete && (
                        <td className="py-2 pr-2">
                          <Checkbox
                            aria-label={`${item.label}, ${item.watch} Watch: done`}
                            checked={item.status === "complete"}
                            disabled={isToggling === item.id}
                            onCheckedChange={() => onToggle(item.id, item.status)}
                            className="cursor-pointer"
                          />
                        </td>
                      )}
                      <td className={`py-2 ${item.status === "complete" ? "text-muted-foreground" : ""}`}>
                        {item.label}
                      </td>
                      <td className="px-3 py-2">
                        <WatchBadge watch={item.watch} />
                      </td>
                      {config.isQuarterly && showQuarterCol && (
                        <td className="py-2 px-3 text-center text-xs text-muted-foreground">
                          {item.quarter ? CALENDAR_QUARTER_MONTHS[item.quarter - 1] : "—"}
                        </td>
                      )}
                      <td className="py-2 pl-3 text-right">
                        {item.status === "complete" ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                            <Check className="h-3.5 w-3.5 text-success" strokeWidth={3} />
                            {item.completed_at
                              ? `Done ${new Date(item.completed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
                              : "Done"}
                          </span>
                        ) : (
                          <span className="text-xs font-medium">To do</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}

interface Props {
  /** Calendar year, for multi-storey and the annual items (care homes, hydrant route, operational). */
  year: number;
  /** Calendar quarter for multi-storey (Q1 = Jan–Mar); null = the whole year. */
  quarter: number | null;
  /** Plan types shown elsewhere — the Targets page lists multi-storey in its own card. */
  exclude?: PlanType[];
}

export default function InspectionAssignments({ year, quarter, exclude = [] }: Props) {
  const sections = SECTION_CONFIG.filter((c) => !exclude.includes(c.type));
  const annualOnly = exclude.includes("multistory");
  const { toast } = useToast();
  const confirm = useConfirm();
  const qc        = useQueryClient();
  const isWC      = useIsWC();
  const { user }  = useAuth();
  const canManage = isWC || user?.role === "CC";

  // The user's own watch from their profile (e.g. "Red", "Blue", etc.)
  const userWatch = user?.watch_unit ?? null;

  // Managers (WC/CC) can switch between watches to review any watch's workload.
  // Everyone else is locked to their own watch.
  const [watchFilter, setWatchFilter] = useState<string>(userWatch ?? "all");
  const [togglingId, setTogglingId]   = useState<number | null>(null);

  // Non-managers always see their own watch regardless of the dropdown state.
  const effectiveWatch = canManage ? watchFilter : (userWatch ?? "all");

  // Multi-storey quarters are calendar quarters: "Q4 2026 (Oct–Dec)".
  const periodLabel = quarter ? `Q${quarter} ${year} (${CALENDAR_QUARTER_MONTHS[quarter - 1]})` : String(year);

  // Watch label for display
  const watchLabel = effectiveWatch === "all" ? "All watches" : `${effectiveWatch} Watch`;

  // Multi-storey for the year (quarter filtered client-side), then the annual items.
  const watchParam = effectiveWatch !== "all" ? effectiveWatch : undefined;
  const msQ = useQuery({
    queryKey: ["inspection-assignments", "multistory", year, effectiveWatch],
    queryFn: () => backend.inspection_plans.listAssignments({ year, plan_type: "multistory", watch: watchParam }),
    enabled: !annualOnly,
  });
  const annualQ = useQuery({
    queryKey: ["inspection-assignments", "annual", year, effectiveWatch],
    queryFn: () => backend.inspection_plans.listAssignments({ year, quarter: 0, watch: watchParam }),
  });
  const asked = annualOnly ? [annualQ] : [msQ, annualQ];
  const failed = didntLoad(...asked);
  const isLoading = asked.some((q) => q.data === undefined);
  const data = { items: [...(msQ.data?.items ?? []), ...(annualQ.data?.items ?? [])] };

  const generateMutation = useMutation({
    mutationFn: () => backend.inspection_plans.generateAssignments({ year }),
    onSuccess: (res) => {
      toast({
        title: "Assignments generated",
        description: `${res.created} created, ${res.skipped} already existed.`,
      });
      invalidateTargetViews(qc);
    },
    onError: () => toast({ title: "Error", description: "Failed to generate assignments", variant: "destructive" }),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: "pending" | "complete" }) =>
      backend.inspection_plans.updateAssignment(id, {
        status: status === "complete" ? "pending" : "complete",
      }),
    onSuccess: () => {
      invalidateTargetViews(qc);
    },
    onError: () => toast({ title: "Error", description: "Failed to update assignment", variant: "destructive" }),
    onSettled: () => setTogglingId(null),
  });

  const handleToggle = (id: number, current: "pending" | "complete") => {
    setTogglingId(id);
    toggleMutation.mutate({ id, status: current });
  };

  const allItems = data?.items ?? [];

  // Multi-storey: filter to the active quarter if one is selected.
  // Annual sections: always show items with quarter = null.
  const getItemsForSection = (type: PlanType) => {
    if (type === "multistory") {
      return allItems.filter(i =>
        i.plan_type === "multistory" &&
        (quarter === null || i.quarter === quarter)
      );
    }
    return allItems.filter(i => i.plan_type === type);
  };

  // Overall totals are based on what's currently visible
  const visibleItems = sections.flatMap(cfg => getItemsForSection(cfg.type));
  const totalComplete = visibleItems.filter(i => i.status === "complete").length;
  const totalAll      = visibleItems.length;
  const overallPct    = totalAll > 0 ? Math.round((totalComplete / totalAll) * 100) : 0;

  // When viewing a specific quarter, hide the Quarter column from multi-storey
  // (they're all the same quarter so it's redundant).
  const showQuarterCol = quarter === null;

  const hasAnyAssignments = allItems.length > 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{annualOnly ? "Annual inspections" : "Inspection workload"}</h2>
          <p className="text-sm text-muted-foreground">
            {annualOnly
              ? "Care homes, the hydrant route and operational inspections"
              : quarter
              ? `Multi-storey for ${periodLabel}, and the annual inspections`
              : `Every inspection for ${year}`}
          </p>
        </div>

        {/* Watch filter (managers only) + Generate */}
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <Select value={watchFilter} onValueChange={setWatchFilter}>
              <SelectTrigger aria-label="Whose inspections" className="w-36">
                <SelectValue placeholder="Select watch" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All watches</SelectItem>
                {ALL_WATCHES.map(w => (
                  <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {canManage && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              disabled={generateMutation.isPending}
              onClick={async () => {
                if (await confirm({ title: `Generate the inspections for ${year}?`, body: "Any already there are kept as they are, not doubled up.", yes: "Generate", danger: false })) {
                  generateMutation.mutate();
                }
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${generateMutation.isPending ? "animate-spin" : ""}`} />
              Generate {year}
            </Button>
          )}
        </div>
      </div>

      {/* Overall summary */}
      {hasAnyAssignments && totalAll > 0 && (
        <Card>
          <CardContent className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium">{watchLabel}, {annualOnly ? year : periodLabel}</span>
                <span className="text-muted-foreground">{totalComplete} of {totalAll} done</span>
              </div>
              <Progress
                value={overallPct}
                aria-label={`${totalComplete} of ${totalAll} done`}
                className={`h-2 bg-track ${overallPct === 100 ? "[&>[data-slot=progress-indicator]]:bg-emerald-500" : "[&>[data-slot=progress-indicator]]:bg-brand"}`}
              />
            </div>
            <div className="text-right text-2xl font-semibold tabular-nums">{overallPct}%</div>
          </CardContent>
        </Card>
      )}

      {failed && <DidntLoad what="The annual inspections" of={asked} variant="card" />}
      {isLoading && !failed && (
        <Skeleton className="h-40 w-full rounded-2xl" />
      )}

      {/* No data yet */}
      {!isLoading && !hasAnyAssignments && (
        <EmptyState
          icon={Building2}
          title={`No assignments for ${year}`}
          description={year > new Date().getFullYear()
            ? `These appear by themselves on 1 January ${year}.`
            : canManage
            ? `Use "Generate ${year}" to create assignments from the Inspection Plans.`
            : "No inspection assignments have been generated for this period yet."}
        />
      )}

      {/* Section cards */}
      {!isLoading && hasAnyAssignments && sections.map(config => {
        const sectionItems = getItemsForSection(config.type);
        // Hide sections with no items when a specific watch is active
        if (sectionItems.length === 0 && effectiveWatch !== "all") return null;
        return (
          <SectionCard
            key={config.type}
            config={config}
            items={sectionItems}
            canComplete={canManage}
            onToggle={handleToggle}
            isToggling={togglingId}
            showQuarterCol={showQuarterCol}
          />
        );
      })}
    </div>
  );
}
