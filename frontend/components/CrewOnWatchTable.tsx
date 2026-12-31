import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "@/App";
import { useIsCrewCommander } from "@/lib/rbac";
import backend from "@/lib/backend";
import { DidntLoad } from "@/components/DidntLoad";
import { PersonAvatar } from "@/components/PersonAvatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ConfirmBox";
import { LogSickDialog } from "@/components/LogSickDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HeartPulse, Stethoscope } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { fitQuestion, invalidateAbsenceViews, latestAbsencePerPerson, useTodaysAbsences } from "@/lib/absences";
import { didntLoad } from "@/lib/loads";
import { awayWord } from "@/lib/rollCall";
import { useTodaysCrewSheet } from "@/lib/useCrewSheet";

// ──────────────────────────────────────────────────────────────────────────────
// CrewOnWatchTable: the watch's crew on a WC's Home. Who's off comes first, one
// line each, then everyone else as names.
//
// Joins four things other cards on Home read too, so it asks for nothing new:
//
//   1. backend.crewing.roster({ watch })    → who's on the watch
//   2. backend.profile.list({ watch })      → absence triggers
//   3. backend.absence.list({ today })      → today's sickness and leave
//   4. backend.crewing.sheet(…)             → on a shift, who's booked off it or detached
//
// Never a stage for the triggers: that's the Station Commander's note on the
// attendance file. Crewing itself is done on the crewing board (/handover).
// ──────────────────────────────────────────────────────────────────────────────

type Status = {
  /** "away": leave, or booked off or detached for the shift. */
  kind: "stage3" | "sick" | "away" | "on_duty";
  label: string;
};

const TONE = { stage3: "danger", sick: "warning", away: "info", on_duty: "success" } as const;

const StatusBadge = ({ status }: { status: Status }) => <Badge variant={TONE[status.kind]}>{status.label}</Badge>;

/** Their rank, or the one their role implies. */
function rankOf(m: { rank?: string; system_role: string }): string {
  if (m.rank) return m.rank;
  if (m.system_role === "WC") return "Watch Commander";
  if (m.system_role === "CC") return "Crew Commander";
  return "Firefighter";
}

export function CrewOnWatchTable() {
  const { user } = useAuth();
  const watch = user?.watch_unit ?? "";
  const canLogSick = useIsCrewCommander(); // WC or CC

  const [logSickOpen, setLogSickOpen] = useState(false);
  const [logSickPerson, setLogSickPerson] = useState<{ id: string; name: string } | null>(null);

  const openLogSickFor = (id: string, name: string) => {
    setLogSickPerson({ id, name });
    setLogSickOpen(true);
  };

  // Marking someone fit closes their sickness, and every view of who's off
  // refreshes with it.
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const bookBackFit = useMutation({
    mutationFn: async (absenceId: number) =>
      backend.absence.bookBackFit({ absence_id: absenceId }),
    onSuccess: (res) => {
      invalidateAbsenceViews(queryClient);
      queryClient.invalidateQueries({ queryKey: ["back-to-work"] });
      toast({
        title: "Marked fit",
        description: `The WC and CC on their watch have been notified.${res.back_to_work_due ? ` Back to work interview due on their first shift back: ${res.back_to_work_due}.` : ""}`,
      });
    },
    onError: (err: any) =>
      toast({
        title: `Couldn't mark them fit`,
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      }),
  });

  // ── Shared caches ─────────────────────────────────────────────────────────
  const rosterQ = useQuery({
    queryKey: ["crewing-roster", watch],
    queryFn: async () => backend.crewing.roster({ watch }),
    enabled: !!watch,
  });

  const profilesQ = useQuery({
    queryKey: ["wc-profiles", watch],
    queryFn: async () => backend.profile.list({ watch: watch || undefined, limit: 200 }),
    enabled: !!watch,
  });

  const absencesQ = useTodaysAbsences();
  const sheetQ = useTodaysCrewSheet();

  // Without who's off, everyone would look on duty. (Without the profiles only the trigger marks go.)
  const failed = didntLoad(rosterQ, absencesQ, sheetQ);
  const isLoading = rosterQ.isLoading || profilesQ.isLoading || absencesQ.isLoading || sheetQ.isLoading;

  // ── Join and derive ───────────────────────────────────────────────────────
  const members = rosterQ.data?.members ?? [];
  const profiles = profilesQ.data?.profiles ?? [];
  const absences = absencesQ.data?.absences ?? [];

  const profileByUser = new Map(profiles.map((p) => [p.user_id, p]));
  const absenceByUser = latestAbsencePerPerson(absences);
  const awayOnShift = new Map((sheetQ.data?.why ?? []).map((w) => [w.id, w]));
  const detached = new Set((sheetQ.data?.detached ?? []).map((p) => p.id));

  const rows = members.map((m) => {
    const profile = profileByUser.get(m.id);
    const absence = absenceByUser.get(m.id);

    // Triggers hit isn't an absence — show it alongside the real status so
    // someone at work who has hit their triggers still counts as on duty.
    const why = awayOnShift.get(m.id);
    const status: Status =
      absence?.type === "sickness" || why?.why === "Sick" ? { kind: "sick", label: "Sick" }
      : absence ? { kind: "away", label: "Leave" }
      : why ? { kind: "away", label: awayWord(why) }
      : detached.has(m.id) ? { kind: "away", label: "Detached" }
      : { kind: "on_duty", label: "On duty" };

    return {
      id: m.id,
      name: m.name,
      rank: rankOf(m),
      status,
      stage3: !!profile?.trigger_stage && profile.trigger_stage !== "None", // absence triggers hit
      absence_id: absence?.id ?? null,
    };
  });

  // Sort: WC first → CC → FF, stage-3/sick/leave last inside each group so
  // the on-duty block is contiguous at the top — what a WC wants to scan.
  const rankOrder: Record<string, number> = { "Watch Commander": 0, "Crew Commander": 1, "Leading Firefighter": 2, "Firefighter": 3 };
  rows.sort((a, b) => {
    const statusOrder: Record<Status["kind"], number> = { on_duty: 0, stage3: 1, sick: 2, away: 3 };
    const sDiff = statusOrder[a.status.kind] - statusOrder[b.status.kind];
    if (sDiff !== 0) return sDiff;
    const rDiff = (rankOrder[a.rank] ?? 9) - (rankOrder[b.rank] ?? 9);
    if (rDiff !== 0) return rDiff;
    return a.name.localeCompare(b.name);
  });

  const onDutyCount = rows.filter((r) => r.status.kind === "on_duty").length;

  const off = rows.filter((r) => r.status.kind !== "on_duty");
  const here = rows.filter((r) => r.status.kind === "on_duty");

  return (
    <section aria-label="Crew" className="rounded-2xl border border-border/70 bg-card shadow-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{watch} Watch crew</h2>
        <Link to="/people" className="tap text-xs text-muted-foreground hover:text-foreground">
          {failed ? "People →" : isLoading ? "…" : <><span className="font-medium tabular-nums text-foreground">{onDutyCount} of {rows.length}</span> available →</>}
        </Link>
      </div>
      {failed ? (
        <DidntLoad what="The crew" of={[rosterQ, absencesQ, sheetQ]} className="mt-3" />
      ) : isLoading ? (
        <div className="mt-3 space-y-1.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No crew on {watch || "this"} watch.</p>
      ) : (
        <>
          {/* Who's off: the part a WC needs to act on. */}
          {off.length > 0 && (
            <ul className="mt-2 divide-y divide-border/50">
              {off.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-1.5">
                  <Link to={`/people/${r.id}`} className="group flex min-w-0 flex-1 items-center gap-2.5 pointer-coarse:min-h-11">
                    <PersonAvatar size="xs" name={r.name} />
                    {/* The tags drop under the name when the card is narrow. */}
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-0 truncate text-sm font-medium group-hover:underline">{r.name}</span>
                      <span className="flex gap-1.5">
                        {r.stage3 && <StatusBadge status={{ kind: "stage3", label: "Triggers hit" }} />}
                        <StatusBadge status={r.status} />
                      </span>
                    </span>
                  </Link>
                  {/* Nobody marks themselves fit: the server refuses it. */}
                  {canLogSick && r.status.kind === "sick" && r.absence_id && r.id !== user?.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="-mr-2 text-success hover:bg-emerald-500/10 hover:text-success"
                      disabled={bookBackFit.isPending}
                      aria-label={`Mark ${r.name} fit`}
                      onClick={async () => { if (await confirm(fitQuestion(r.name))) bookBackFit.mutate(r.absence_id!); }}
                    >
                      <HeartPulse /> Mark fit
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {/* Everyone else, as names. */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {here.map((r) => (
              <Link
                key={r.id}
                to={`/people/${r.id}`}
                className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-border/70 py-0.5 pl-0.5 pr-2.5 text-xs hover:bg-muted"
                title={`${r.name}${r.stage3 ? ", absence triggers hit" : ""}`}
              >
                <PersonAvatar size="xs" name={r.name} />
                {r.name.split(" ")[0]} {r.name.split(" ").slice(-1)[0]?.[0]}
                {r.stage3 && <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-label="Absence triggers hit" />}
              </Link>
            ))}
          </div>
          {canLogSick && here.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="mt-3"><Stethoscope /> Log sick…</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-[50vh] overflow-y-auto">
                {here.map((r) => (
                  <DropdownMenuItem key={r.id} onSelect={() => openLogSickFor(r.id, r.name)}>{r.name}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
      <LogSickDialog open={logSickOpen} onOpenChange={setLogSickOpen} person={logSickPerson} />
    </section>
  );
}
