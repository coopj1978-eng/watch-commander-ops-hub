import { useState, useEffect, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import backend from "@/lib/backend";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { invalidateAbsenceViews, localTodayIso } from "@/lib/absences";
import { useToast } from "@/components/ui/use-toast";

// ──────────────────────────────────────────────────────────────────────────────
// LogSickDialog
//
// Shared WC/CC "log this firefighter as sick" dialog. Used from People.tsx
// and CrewOnWatchTable.tsx.
//
// Supports retrospective entries (backdating): WCs frequently learn about
// a sickness after the fact — a FF didn't turn up to a 6am parade and
// the WC only logs it after first sit-down at 9. Both start and end
// dates default to today but can be moved earlier; future dates are
// disallowed because sickness is reactive, not predictive.
//
// eForm confirmation checkbox is mandatory regardless of when the
// sickness happened — the central-staffing form has to be submitted
// before any digital record goes in.
// ──────────────────────────────────────────────────────────────────────────────

export interface LogSickDialogProps {
  open: boolean;
  /** Controlled: invoked with `false` to request close from within. */
  onOpenChange: (open: boolean) => void;
  /** The person being booked off sick. `null` disables the submit button. */
  person: { id: string; name: string } | null;
}

/** Convert a YYYY-MM-DD picker value to the full ISO datetime that
 *  Encore's body parser requires for `Date` fields. Anchor to midnight
 *  UTC so the date portion survives the DATE-column truncation
 *  regardless of the WC's local timezone. */
function dateToIso(yyyy_mm_dd: string): string {
  const d = new Date(yyyy_mm_dd + "T00:00:00.000Z");
  return d.toISOString();
}

export function LogSickDialog({ open, onOpenChange, person }: LogSickDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const today = useMemo(() => localTodayIso(), []);

  const [startDate, setStartDate] = useState<string>(today);
  const [endDate, setEndDate] = useState<string>(today);
  const [reason, setReason] = useState("");
  const [eformConfirmed, setEformConfirmed] = useState(false);

  const mutation = useMutation({
    mutationFn: async ({ userId }: { userId: string }) => {
      return await backend.absence.create({
        user_id: userId,
        type: "sickness",
        start_date: dateToIso(startDate),
        end_date: dateToIso(endDate),
        reason: reason || "Sick booking logged via The Station Hub",
        evidence_urls: [],
      });
    },
    onSuccess: () => {
      // Union of every cache key any caller depends on.
      invalidateAbsenceViews(queryClient);
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      // Whoever takes the call books it; the server tells the person's own WC and CC.
      toast({
        title: person ? `${person.name} is booked off sick` : "Booked off sick",
        description: "The WC and CC on their watch have been notified.",
      });
      onOpenChange(false);
    },
    onError: (err) => {
      console.error("LogSickDialog: backend.absence.create failed", err);
    },
  });

  // Reset form + mutation when closed.
  useEffect(() => {
    if (!open) {
      setStartDate(today);
      setEndDate(today);
      setReason("");
      setEformConfirmed(false);
      mutation.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, today]);

  // If the user picks an earlier end date than start, snap end to start
  // so the range is always valid. (No future dates allowed for either —
  // enforced by the `max` attribute on each picker.)
  useEffect(() => {
    if (endDate < startDate) setEndDate(startDate);
  }, [startDate, endDate]);

  // Days-off summary, inclusive of both endpoints. e.g. start=end → 1 day.
  const daysOff = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const a = new Date(startDate + "T00:00:00").getTime();
    const b = new Date(endDate + "T00:00:00").getTime();
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
    return Math.round((b - a) / 86_400_000) + 1;
  }, [startDate, endDate]);

  const isBackdated = startDate !== today;
  const formIsValid = !!person && !!startDate && !!endDate && eformConfirmed;

  const why = (mutation.error as { message?: string } | null)?.message;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Book {person?.name ?? "someone"} off sick</DialogTitle>
          <DialogDescription>They stay off sick until someone marks them fit.</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <Field label="First day off">
                <Input type="date" value={startDate} max={today} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="Last day off">
                <Input type="date" value={endDate} min={startDate} max={today} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
            </div>
            {daysOff > 0 ? (
              <p className="text-[13px] leading-snug text-muted-foreground">
                {daysOff} {daysOff === 1 ? "day" : "days"} so far{isBackdated && ", backdated"}. If they're still off, leave the last day as today.
              </p>
            ) : (
              <p role="alert" className="text-[13px] leading-snug text-destructive">Pick both dates.</p>
            )}
          </div>

          <Field label="Notes" optional>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5 has-[[data-state=checked]]:border-brand/50 has-[[data-state=checked]]:bg-brand-soft/50">
            <Checkbox checked={eformConfirmed} onCheckedChange={(checked) => setEformConfirmed(!!checked)} className="mt-0.5" />
            <span className="text-sm leading-snug">
              <span className="font-medium">The eForm has gone to central staffing</span>
              <span className="mt-0.5 block text-[13px] text-muted-foreground">Send the sickness eForm first, even for days gone by.</span>
            </span>
          </label>

          {mutation.isError && (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-destructive">
              <span className="font-medium">That didn't save.</span> {why || "Please try again."}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!formIsValid || mutation.isPending} onClick={() => { if (person) mutation.mutate({ userId: person.id }); }}>
            {mutation.isPending && <Loader2 className="animate-spin" />}
            {mutation.isPending ? "Booking…" : "Book off sick"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
