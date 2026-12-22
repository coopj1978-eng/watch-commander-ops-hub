import type { CrewPlan } from "@/lib/autoCrew";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { AlertTriangle, Loader2 } from "lucide-react";

// Review the auto-crew proposal before anything is saved: who goes where on
// each pump, and any seat nobody qualified is free for.

const PUMPS = [
  { key: "b10p1", label: "B10P1, 1st pump" },
  { key: "b10p2", label: "B10P2, 2nd pump" },
] as const;

export function AutoCrewDialog({
  open, plan, busy, onApply, onClose,
}: { open: boolean; plan: CrewPlan; busy: boolean; onApply: () => void; onClose: () => void }) {
  const short = plan.unfilled.some((s) => s.required);
  const seats = plan.picks.length;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Auto-crew</DialogTitle>
          <DialogDescription>
            The empty seats, filled with qualified people who are free. Nothing's saved yet, and you can swap anyone after.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {PUMPS.map((pump) => {
            const picks = plan.picks.filter((p) => p.seat.appliance === pump.key);
            const gaps = plan.unfilled.filter((s) => s.appliance === pump.key);
            if (!picks.length && !gaps.length) return null;
            return (
              <section key={pump.key}>
                <h3 className="mb-2 text-sm font-semibold">{pump.label}</h3>
                <dl className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70 text-sm">
                  {picks.map(({ seat, member }) => (
                    <div key={seat.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-2.5">
                      <dt className="text-muted-foreground">{seat.label.replace(" (Optional)", "")}</dt>
                      <dd className="font-medium">{member.name}</dd>
                    </div>
                  ))}
                  {gaps.map((seat) => (
                    <div key={seat.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-2.5">
                      <dt className="text-muted-foreground">{seat.label.replace(" (Optional)", "")}</dt>
                      <dd className={seat.required ? "flex items-center gap-1.5 font-medium text-warning" : "text-muted-foreground"}>
                        {seat.required && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                        Nobody free
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
          {short && (
            <p className="text-[13px] text-muted-foreground">
              Tap an empty seat to put someone from outside in it, or book a Head for Head.
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={onApply} disabled={busy || seats === 0}>
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Crewing…" : `Crew ${seats} ${seats === 1 ? "seat" : "seats"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
