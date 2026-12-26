import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import backend from "@/lib/backend";
import { localTodayIso } from "@/lib/absences";
import { WatchPerson } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { HoursMinutesInput } from "@/components/ui/hours-minutes-input";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/use-toast";
import { TOIL_ENTRY } from "@/lib/toil";
import { hoursWords } from "~backend/lib/hoursMinutes";

const WHO = [{ value: "me", label: "Me" }, { value: "other", label: "Someone else" }] as const;

/**
 * Add TOIL hours someone has earned: from the hours card on Home and from a
 * profile (Dec 2026: each had its own box). They wait for a WC or CC, whoever
 * logs them, then count.
 */
export function LogToilDialog({ open, onOpenChange, person, canPick = false }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whose hours they are, when it's somebody else's profile. */
  person?: { id: string; name?: string };
  /** A WC or CC on Home can log them for anyone. */
  canPick?: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [who, setWho] = useState<"me" | "other">("me");
  const [watch, setWatch] = useState("");
  const [otherId, setOtherId] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(localTodayIso());
  const [hours, setHours] = useState(1);
  const [jobNumber, setJobNumber] = useState("");

  // Every time it opens, a fresh form.
  useEffect(() => {
    if (!open) return;
    setWho("me"); setWatch(""); setOtherId(""); setReason(""); setDate(localTodayIso()); setHours(1); setJobNumber("");
  }, [open]);

  const forOther = canPick && who === "other";
  const forUserId = person?.id ?? (forOther ? otherId : undefined);

  const save = useMutation({
    mutationFn: () => backend.toil.earn({
      hours,
      reason: reason.trim(),
      job_number: jobNumber.trim() || undefined,
      incident_date: `${date}T00:00:00.000Z`,
      for_user_id: forUserId || undefined,
    }),
    onSuccess: () => {
      for (const key of ["toil-balance", "toil-entries", "toil-pending", "toil-watch-balance"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast({
        title: `${hoursWords(hours)} sent for approval`,
        description: "The watch's WC and CC have been told.",
      });
      onOpenChange(false);
    },
    onError: (err: unknown) => toast({
      title: "That didn't save",
      description: err instanceof Error ? err.message : "Please try again.",
      variant: "destructive",
    }),
  });

  const ready = !!reason.trim() && !!date && hours >= TOIL_ENTRY.min && hours <= TOIL_ENTRY.max && (!forOther || !!otherId);

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{person?.name ? `Add TOIL hours for ${person.name}` : "Add TOIL hours"}</DialogTitle>
          <DialogDescription>They count once a Watch or Crew Commander has approved them.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}
        >
          <DialogBody>
            {canPick && (
              <Field label="Whose hours are they?" group>
                <Segmented value={who} onChange={setWho} options={WHO} />
                {who === "other" && (
                  <WatchPerson label="Whose hours" watch={watch} onWatch={setWatch} person={otherId} onPerson={setOtherId} />
                )}
              </Field>
            )}
            <Field label="What they were for">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Held up at an incident" />
            </Field>
            <div className="grid gap-5 sm:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] sm:gap-4">
              <Field label="Date worked">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Hours earned">
                <HoursMinutesInput {...TOIL_ENTRY} value={hours} onChange={setHours} />
              </Field>
            </div>
            <Field label="Job number" optional>
              <Input value={jobNumber} onChange={(e) => setJobNumber(e.target.value)} placeholder="e.g. INC-2026-04821" />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!ready || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}Send for approval
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
