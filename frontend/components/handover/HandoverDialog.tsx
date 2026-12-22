import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { handover } from "@/client";
import { useConfirm } from "@/components/ConfirmBox";
import { WATCHES } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DAY_NIGHT, Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { localTodayIso } from "@/lib/absences";
import { savedLines, startLines } from "@/lib/handoverLines";
import { handoverShiftFor, watchOnNext } from "@/lib/shiftRota";
import { onTouchScreen } from "@/lib/touchPopupFocus";
import { useKept } from "@/lib/useKept";
import { HandoverLines } from "./HandoverLines";

/** "new", the note being changed, or nothing open. */
export type Writing = "new" | handover.Handover | null;

/** The boxes of the first handover form. A note that has them keeps them. */
export const OLD_BOXES = [
  ["incidents", "Incidents"],
  ["outstanding_tasks", "Outstanding tasks"],
  ["equipment_notes", "Equipment and defects"],
  ["staff_notes", "Staff notes"],
] as const;

/** A handover's jobs are cards on the board, and its notes are on Home and Tasks too. */
export function refreshHandovers(queryClient: QueryClient) {
  for (const key of ["handovers", "handover-notes", "tasks"]) queryClient.invalidateQueries({ queryKey: [key] });
}

export const shiftWords = (h: { shift_date: string; shift_type: string }, day = "EEE d MMM") =>
  `${format(parseISO(h.shift_date), day)}, ${h.shift_type.toLowerCase()} shift`;

/**
 * The shift your watch is on, or has just finished. From the rota, not the
 * clock: a night belongs to the day it started, so a handover written at 07:45
 * is for last night, and one finished at 18:10 is still the day shift's.
 */
function shiftToHandOver(watch: string | undefined) {
  const rota = watch ? handoverShiftFor(watch) : null;
  const hour = new Date().getHours();
  return {
    watch: watch ?? "",
    shift_type: rota?.type ?? (hour >= 8 && hour < 18 ? "Day" : "Night"),
    shift_date: rota?.date ?? localTodayIso(),
  } as const;
}

export function HandoverDialog({ writing, onClose }: { writing: Writing; onClose: () => void }) {
  const confirm = useConfirm();
  const shown = useKept(writing);
  const [changed, setChanged] = useState(false);
  // A tap beside the pop-up closes it, so ask before anything written goes.
  const leave = async () => {
    if (!changed || (await confirm({ title: "Leave this handover?", body: shown === "new" ? "What you've written won't be kept." : "Your changes won't be kept.", yes: "Leave it" }))) onClose();
  };
  return (
    <Dialog open={!!writing} onOpenChange={(to) => { if (!to) void leave(); }}>
      <DialogContent
        pinned
        className="sm:max-w-xl"
        // A new one is opened to be written in; a phone's keyboard waits to be asked.
        onOpenAutoFocus={(e) => {
          const line = writing === "new" && !onTouchScreen() && (e.currentTarget as HTMLElement).querySelector("textarea");
          if (line) { e.preventDefault(); line.focus(); }
        }}
      >
        {shown && <HandoverForm note={shown === "new" ? null : shown} onChanged={setChanged} onLeave={leave} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function HandoverForm({ note, onChanged, onLeave, onDone }: {
  note: handover.Handover | null;
  /** Whether there's anything to lose by leaving. */
  onChanged: (changed: boolean) => void;
  onLeave: () => void;
  onDone: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [shift, setShift] = useState<Pick<handover.Handover, "watch" | "shift_type" | "shift_date">>(() => note ?? shiftToHandOver(user?.watch_unit));
  const [picking, setPicking] = useState(!shift.watch);
  const [lines, setLines] = useState(() => startLines(note?.items ?? []));
  const [notes, setNotes] = useState(() => ({
    incidents: note?.incidents ?? "",
    outstanding_tasks: note?.outstanding_tasks ?? "",
    equipment_notes: note?.equipment_notes ?? "",
    staff_notes: note?.staff_notes ?? "",
    general_notes: note?.general_notes ?? "",
  }));
  const write = (box: keyof typeof notes) => (e: { target: { value: string } }) => setNotes((n) => ({ ...n, [box]: e.target.value }));

  const items = savedLines(lines);
  const now = JSON.stringify([items, notes]);
  const asItWas = useRef(now);
  const changed = now !== asItWas.current;
  useEffect(() => onChanged(changed), [changed]);

  const forWatch = note ? note.next_watch ?? null : watchOnNext(shift.shift_date, shift.shift_type);

  const save = useMutation({
    mutationFn: () => note
      // An emptied box is sent empty, which clears it; left out, the old words would stay.
      ? backend.handover.update(note.id, { ...notes, items })
      : backend.handover.create({ watch: shift.watch, shift_type: shift.shift_type, shift_date: shift.shift_date, general_notes: notes.general_notes || undefined, items }),
    onSuccess: () => {
      refreshHandovers(queryClient);
      toast({ title: "Handover saved", description: items.some((i) => i.kind === "action" && i.task_status !== "Done") ? "What needs doing is on the board." : undefined });
      onDone();
    },
    onError: (e: Error) => toast({ title: "The handover wasn't saved", description: e.message, variant: "destructive" }),
  });
  const ready = !!shift.watch && !!shift.shift_date && (note ? changed : items.length > 0 || !!notes.general_notes.trim());

  return (
    <>
      <DialogHeader>
        <DialogTitle>{note ? "Change this handover" : "New handover"}</DialogTitle>
        <DialogDescription>
          {shift.watch && shift.shift_date
            ? `${shift.watch} Watch, ${shiftWords(shift)}${forWatch ? `. For ${forWatch} Watch.` : "."}`
            : "What the next watch needs to know."}
          {!note && !picking && <> <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => setPicking(true)}>Another shift</button></>}
        </DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}>
        <DialogBody>
          {picking && (
            <>
              <Field label="Watch" group>
                <Segmented value={shift.watch || null} onChange={(watch) => setShift((s) => ({ ...s, watch }))} options={WATCHES.map((w) => ({ value: w as string, label: w }))} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Date"><Input type="date" value={shift.shift_date} onChange={(e) => setShift((s) => ({ ...s, shift_date: e.target.value }))} /></Field>
                <Field label="Shift" group><Segmented value={shift.shift_type} onChange={(shift_type) => setShift((s) => ({ ...s, shift_type }))} options={DAY_NIGHT} /></Field>
              </div>
            </>
          )}
          <HandoverLines lines={lines} onChange={setLines} forWatch={forWatch} />
          <Field label="Anything else" optional>
            <Textarea rows={2} placeholder="A longer note, if one's needed" value={notes.general_notes} onChange={write("general_notes")} />
          </Field>
          {OLD_BOXES.filter(([box]) => note?.[box]).map(([box, label]) => (
            <Field key={box} label={label}><Textarea rows={2} value={notes[box]} onChange={write(box)} /></Field>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onLeave}>Cancel</Button>
          <Button type="submit" disabled={!ready || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />}{save.isPending ? "Saving…" : note ? "Save changes" : "Save handover"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
