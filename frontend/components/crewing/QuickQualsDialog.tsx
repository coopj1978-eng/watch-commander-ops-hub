import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, Check, Loader2 } from "lucide-react";
import backend from "@/lib/backend";
import type { DriverPathwayStatus, UpdateProfileRequest } from "~backend/profile/types";
import { QUALIFICATIONS, type QualificationKey } from "@/lib/qualifications";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";

// Update someone's qualifications without leaving the crewing board (John,
// Dec 2026): put a firefighter in the Driver seat, see "Not a Driver", fix
// their record here and carry on. It saves to their profile exactly as the
// People page does — driving goes through the driver pathway on the server,
// so the LGV / ERD skills and every other screen follow.

export interface QuickQualsTarget {
  userId: string;
  name: string;
  /** Why it was opened, e.g. the seat's warning — shown at the top. */
  reason?: string | null;
}

type Driving = "none" | "lgv" | "driver";

const EARLY_STEPS: Partial<Record<DriverPathwayStatus, string>> = {
  medical_due: "Medical due",
  application_sent: "Application sent",
  awaiting_theory: "Awaiting theory",
  awaiting_course: "Awaiting course",
};

const DRIVING_OPTIONS: { value: Driving; title: string; sub: string }[] = [
  { value: "driver", title: "Driver", sub: "Passed ERD (blue lights). Can take a pump's Driver seat and drive the prime mover." },
  { value: "lgv", title: "Passed LGV", sub: "On the driver pathway, waiting on ERD. Not a Driver yet." },
  { value: "none", title: "Not a driver", sub: "Hasn't passed LGV." },
];

const NO_QUALS = { oic: false, ba: false, prps: false, mass_decon: false, hooklift_operator: false } as Record<QualificationKey, boolean>;

export function QuickQualsDialog({ target, onClose }: { target: QuickQualsTarget | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const userId = target?.userId ?? "";

  // The same query (and cache) as the profile page.
  const { data: profile, isLoading, isError } = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => backend.profile.getByUser(userId),
    enabled: !!target,
    retry: false,
  });

  const savedDriving: Driving = profile?.driver?.lgv ? (profile.driver.erd ? "driver" : "lgv") : "none";
  const savedErd = profile?.driverPathway?.erdPassedDate ?? "";
  const savedQuals = profile
    ? (Object.fromEntries(QUALIFICATIONS.map((q) => [q.key, !!profile[q.key]])) as Record<QualificationKey, boolean>)
    : NO_QUALS;

  const [driving, setDriving] = useState<Driving>("none");
  const [erdDate, setErdDate] = useState("");
  const [quals, setQuals] = useState<Record<QualificationKey, boolean>>(NO_QUALS);

  // Start from what's saved each time a person (or their loaded profile) opens.
  useEffect(() => {
    setDriving(savedDriving);
    setErdDate(savedErd);
    setQuals(savedQuals);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, profile?.id, profile?.updated_at]);

  const pathway = profile?.driverPathway;
  const earlyStep = pathway ? EARLY_STEPS[pathway.status] : undefined;

  const patch: UpdateProfileRequest = {};
  for (const q of QUALIFICATIONS) if (quals[q.key] !== savedQuals[q.key]) patch[q.key] = quals[q.key];
  if (driving === "driver" && (savedDriving !== "driver" || erdDate !== savedErd)) {
    // Kept LGV date; ERD date as given ("" clears it).
    patch.driverPathway = { status: "passed", lgvPassedDate: pathway?.lgvPassedDate, erdPassedDate: erdDate };
  } else if (driving !== "driver" && driving !== savedDriving) {
    // The server works out the pathway step (keeping an earlier one).
    patch.driver = { lgv: driving === "lgv", erd: false };
  }
  const changed = Object.keys(patch).length > 0;

  const save = useMutation({
    mutationFn: () => backend.profile.update(profile!.id, patch as any),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crewing-roster"] });
      qc.invalidateQueries({ queryKey: ["profile", userId] });
      qc.invalidateQueries({ queryKey: ["people"] });
      qc.invalidateQueries({ queryKey: ["skill-renewals"] });
      qc.invalidateQueries({ queryKey: ["profile-history"] });
      toast({ title: "Saved to their profile", description: `${target?.name}: ${summary(driving, quals)}.` });
      onClose();
    },
    onError: (e: any) => toast({ title: "Couldn't save", description: e?.message ?? "Try again, or change it on their profile.", variant: "destructive" }),
  });

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{target?.name}</DialogTitle>
          <DialogDescription>Update their qualifications here. It saves to their profile.</DialogDescription>
        </DialogHeader>

        {target?.reason && (
          <p className="flex items-start gap-1.5 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            {target.reason}
          </p>
        )}

        {isLoading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading their record…</div>
        ) : isError || !profile ? (
          <p className="py-4 text-sm text-muted-foreground">
            There's no profile for {target?.name} yet, so there's nothing to update here. Open their record in People to set one up.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Driving</legend>
              {DRIVING_OPTIONS.map((o) => {
                const on = driving === o.value;
                const sub = o.value === "none" && earlyStep ? `On the driver pathway: ${earlyStep}.` : o.sub;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setDriving(o.value)}
                    className={cn(
                      "tap flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                      on ? "border-foreground/80 bg-foreground/[0.03]" : "border-border hover:border-foreground/40"
                    )}
                  >
                    <span className={cn("mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border", on ? "border-foreground bg-foreground text-background" : "border-muted-foreground/40")}>
                      {on && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{o.title}</span>
                      <span className="block text-xs text-muted-foreground">{sub}</span>
                    </span>
                  </button>
                );
              })}
              {driving === "driver" && (
                <div className="mt-1 flex flex-col gap-1">
                  <Label htmlFor="quick-erd-date" className="text-xs">ERD passed (optional)</Label>
                  <Input id="quick-erd-date" type="date" value={erdDate} onChange={(e) => setErdDate(e.target.value)} className="h-9 w-44" />
                  <p className="text-[11px] text-muted-foreground">The ERD refresher is worked out from this date.</p>
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Qualifications</legend>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {QUALIFICATIONS.map((q) => {
                  const on = quals[q.key];
                  return (
                    <button
                      key={q.key}
                      type="button"
                      aria-pressed={on}
                      title={q.label}
                      onClick={() => setQuals((v) => ({ ...v, [q.key]: !v[q.key] }))}
                      className={cn(
                        "tap flex min-h-[52px] flex-col justify-between rounded-xl border p-2 text-left transition-colors",
                        on ? "border-foreground/80 bg-foreground/[0.03]" : "border-dashed border-border text-muted-foreground hover:border-foreground/40"
                      )}
                    >
                      <span className="flex items-center justify-between gap-1">
                        <span className={cn("text-sm font-semibold", on && "text-foreground")}>{q.short}</span>
                        {on && (
                          <span aria-hidden className="grid h-4 w-4 place-items-center rounded-full bg-foreground text-background">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] leading-tight">{on ? q.label : "Not held"}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
        )}

        <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 flex-row items-center justify-between gap-2 border-t bg-background px-6 py-3 sm:justify-between">
          <Link
            to={`/people/${userId}`}
            className="tap inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Full profile <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={!profile || !changed || save.isPending}>
              {save.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function summary(driving: Driving, quals: Record<QualificationKey, boolean>): string {
  const parts = [driving === "driver" ? "Driver (passed ERD)" : driving === "lgv" ? "passed LGV, not a Driver yet" : "not a driver"];
  const held = QUALIFICATIONS.filter((q) => quals[q.key]).map((q) => q.short);
  return held.length ? `${parts[0]}, ${held.join(", ")}` : parts[0];
}
