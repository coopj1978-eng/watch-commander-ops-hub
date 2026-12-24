import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";
import backend from "@/lib/backend";
import type { DriverPathwayStatus, UpdateProfileRequest } from "~backend/profile/types";
import { refreshCalendar } from "@/lib/calendarQueries";
import { didntLoad, useRefusal } from "@/lib/loads";
import { QUALIFICATIONS, type QualificationKey } from "@/lib/qualifications";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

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
  medical_due: "medical due",
  application_sent: "application sent",
  awaiting_theory: "awaiting theory",
  awaiting_course: "awaiting course",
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
  // Kept while the box closes, so the name doesn't vanish as it fades.
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const userId = shown?.userId ?? "";

  // The same query (and cache) as the profile page.
  const profileQ = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => backend.profile.getByUser(userId),
    enabled: !!target,
  });
  const profile = profileQ.data;
  const noProfile = useRefusal(profileQ);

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
      refreshCalendar(qc); // a skill taken off takes its reminder with it
      toast({ title: "Saved to their profile", description: `${shown?.name}: ${summary(driving, quals)}.` });
      onClose();
    },
    onError: (e: any) => toast({ title: "Couldn't save", description: e?.message ?? "Try again, or change it on their profile.", variant: "destructive" }),
  });

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{shown?.name}</DialogTitle>
          <DialogDescription>Their qualifications. Changes save to their profile.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (profile && changed && !save.isPending) save.mutate(); }}>
          <DialogBody>
            {shown?.reason && (
              <p className="flex items-start gap-2 rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {shown.reason}
              </p>
            )}

            {!profile && !noProfile ? (
              didntLoad(profileQ)
                ? <DidntLoad what="Their qualifications" of={profileQ} />
                : <div className="space-y-3" aria-busy="true">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
            ) : !profile ? (
              <p className="text-sm text-muted-foreground">
                There's no profile for {shown?.name} yet, so there's nothing to change here. Open their record in People to set one up.
              </p>
            ) : (
              <>
                <Field label="Driving" group>
                  <div role="radiogroup" aria-label="Driving" className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70">
                    {DRIVING_OPTIONS.map((o) => (
                      <label
                        key={o.value}
                        className="flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50 has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset"
                      >
                        <input
                          type="radio"
                          name="driving"
                          value={o.value}
                          checked={driving === o.value}
                          onChange={() => setDriving(o.value)}
                          className="mt-0.5 size-4 shrink-0 accent-brand outline-none" // web-design-ok: the whole line shows the focus ring
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{o.title}</span>
                          <span className="block text-[13px] text-muted-foreground">
                            {o.value === "none" && earlyStep ? `On the driver pathway: ${earlyStep}.` : o.sub}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </Field>
                {driving === "driver" && (
                  <Field label="ERD passed" optional hint="Their next ERD refresher is worked out from this date.">
                    <Input type="date" value={erdDate} onChange={(e) => setErdDate(e.target.value)} className="sm:w-48" />
                  </Field>
                )}
                <Field label="Qualifications" group>
                  <ul className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70">
                    {QUALIFICATIONS.map((q) => (
                      <li key={q.key}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 text-sm hover:bg-muted/50">
                          <Checkbox checked={quals[q.key]} onCheckedChange={(on) => setQuals((v) => ({ ...v, [q.key]: on === true }))} />
                          <span className="font-medium">{q.short}</span>
                          <span className="min-w-0 truncate text-muted-foreground">{q.label}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </Field>
              </>
            )}

            <Link to={`/people/${userId}`} className="tap inline-block text-xs text-muted-foreground hover:text-foreground">Their full profile →</Link>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={!profile || !changed || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function summary(driving: Driving, quals: Record<QualificationKey, boolean>): string {
  const parts = [driving === "driver" ? "Driver (passed ERD)" : driving === "lgv" ? "passed LGV, not a Driver yet" : "not a driver"];
  const held = QUALIFICATIONS.filter((q) => quals[q.key]).map((q) => q.short);
  return held.length ? `${parts[0]}, ${held.join(", ")}` : parts[0];
}
