import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { Loader2 } from "lucide-react";
import { localTodayIso } from "@/lib/absences";
import { refreshCalendar } from "@/lib/calendarQueries";
import { TRAINING_TYPE_LABELS } from "@/lib/trainingTypes";

const SHIFT_TYPES = ["1st Day", "2nd Day", "1st Night", "2nd Night"];
/** Radix won't take an empty value, so "any shift" needs a name of its own. */
const ANY = "any";

interface ScheduleForm {
  training_date: string;
  training_type: string;
  topic: string;
  shift_type: string;
}

const emptyForm = (defaultDate?: string): ScheduleForm => ({
  training_date: defaultDate ?? localTodayIso(),
  training_type: "",
  topic: "",
  shift_type: ANY,
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Watch the training will be scheduled under. */
  watch: string;
  /** Optional date to pre-fill (YYYY-MM-DD). */
  defaultDate?: string;
  /** Called after a successful schedule so the parent can react (e.g. refresh). */
  onScheduled?: () => void;
}

export default function ScheduleTrainingDialog({ open, onOpenChange, watch, defaultDate, onScheduled }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ScheduleForm>(emptyForm(defaultDate));
  const set = (change: Partial<ScheduleForm>) => setForm((f) => ({ ...f, ...change }));

  // Reset form whenever the dialog opens so each scheduling starts clean.
  useEffect(() => {
    if (open) setForm(emptyForm(defaultDate));
  }, [open, defaultDate]);

  const createMutation = useMutation({
    mutationFn: (data: ScheduleForm) =>
      backend.training.create({
        watch,
        training_date: data.training_date,
        training_type: data.training_type,
        topic: data.topic.trim(),
        shift_type: data.shift_type === ANY ? undefined : data.shift_type,
      }),
    onSuccess: () => {
      toast({ title: "Training planned", description: "It's on the watch calendar." });
      // Invalidate both training lists and calendar queries so the new event
      // appears everywhere without a page reload.
      queryClient.invalidateQueries({ queryKey: ["training"] });
      refreshCalendar(queryClient);
      onOpenChange(false);
      onScheduled?.();
    },
    onError: (e: any) => {
      toast({ title: "Couldn't plan it", description: e?.message ?? "Please try again.", variant: "destructive" });
    },
  });

  const valid = !!watch && !!form.training_date && !!form.training_type && !!form.topic.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned>
        <DialogHeader>
          <DialogTitle>Plan training</DialogTitle>
          <DialogDescription>
            {watch ? `It goes on ${watch} Watch's calendar.` : "You need to be on a watch before you can plan training."}
          </DialogDescription>
        </DialogHeader>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !createMutation.isPending) createMutation.mutate(form); }}>
          <DialogBody>
            <Field label="Topic">
              <Input placeholder="e.g. Pump to open water" value={form.topic} onChange={(e) => set({ topic: e.target.value })} />
            </Field>
            <Field label="Type">
              <Select value={form.training_type} onValueChange={(v) => set({ training_type: v })}>
                <SelectTrigger><SelectValue placeholder="Pick a type" /></SelectTrigger>
                <SelectContent>
                  {Object.entries(TRAINING_TYPE_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date">
                <Input type="date" value={form.training_date} onChange={(e) => set({ training_date: e.target.value })} />
              </Field>
              <Field label="Shift">
                <Select value={form.shift_type} onValueChange={(v) => set({ shift_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY}>Any shift</SelectItem>
                    {SHIFT_TYPES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!valid || createMutation.isPending}>
              {createMutation.isPending && <Loader2 className="animate-spin" />}
              {createMutation.isPending ? "Adding…" : "Add to calendar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
