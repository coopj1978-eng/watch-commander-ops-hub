import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue,
} from "@/components/ui/select";

const REASONS = ["Operational cover", "Mutual aid", "Training", "Secondment", "Special duty", "Other"];
const OUTSIDER = "_outsider";

export interface Detachment {
  /** Who was picked, when the box asked. */
  userId?: string;
  /** A name typed in: someone who isn't in the hub. */
  name?: string;
  toStation: string;
  reason: string;
  notes: string;
}

export interface CanGo {
  id: string;
  name: string;
  /** The pump they'd come off. */
  seat?: string;
  /** Why they aren't in to go: "Off sick", "TOIL". */
  off?: string;
}

const leavesSeat = (seat: string) => `This takes them off ${seat}.`;

/** Someone away to another station for this shift: who, where and why. */
export function DetachDialog({ open, who, seat, people, shiftDate, busy, onSave, onClose }: {
  open: boolean;
  /** The name dropped on the list. Without one, the box asks. */
  who?: string;
  /** The pump they were on, if they were. */
  seat?: string;
  /** Who can be picked when it asks. */
  people: CanGo[];
  shiftDate: string;
  busy: boolean;
  onSave: (d: Detachment) => void;
  onClose: () => void;
}) {
  // Kept while the box closes, so the name doesn't vanish as it fades.
  const [shown, setShown] = useState({ who, seat });
  if (open && (who !== shown.who || seat !== shown.seat)) setShown({ who, seat });
  const day = format(parseISO(shiftDate), "EEE d MMM yyyy");

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record a detachment</DialogTitle>
          <DialogDescription>
            {shown.who ? `${shown.who}, ${day}` : day}{shown.seat && `. ${leavesSeat(shown.seat)}`}
          </DialogDescription>
        </DialogHeader>
        <DetachForm known={!!shown.who} people={people} busy={busy} onSave={onSave} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function DetachForm({ known, people, busy, onSave, onClose }: {
  known: boolean;
  people: CanGo[];
  busy: boolean;
  onSave: (d: Detachment) => void;
  onClose: () => void;
}) {
  const [person, setPerson] = useState("");
  const [name, setName] = useState("");
  const [toStation, setToStation] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [notes, setNotes] = useState("");
  const outsider = !known && person === OUTSIDER;
  const seat = people.find((p) => p.id === person)?.seat;
  const valid = outsider ? !!name.trim() : (known || !!person) && !!toStation.trim();
  const save = () => onSave({
    userId: known || outsider ? undefined : person,
    name: outsider ? name.trim() : undefined,
    toStation: toStation.trim(), reason: outsider ? "" : reason, notes: outsider ? "" : notes.trim(),
  });

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) save(); }}>
      <DialogBody>
        {!known && (
          <Field label="Who" hint={seat && leavesSeat(seat)}>
            <Select value={person} onValueChange={setPerson}>
              <SelectTrigger><SelectValue placeholder="Pick a person" /></SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id} disabled={!!p.off}>
                    {[p.name, p.off || (p.seat && `on ${p.seat}`)].filter(Boolean).join(", ")}
                  </SelectItem>
                ))}
                {people.length > 0 && <SelectSeparator />}
                <SelectItem value={OUTSIDER}>Someone who isn't on the watch</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
        {outsider && (
          <Field label="Their name" hint="They go on the board, but the detachment rota only counts the watch.">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. FF Jones" autoComplete="off" />
          </Field>
        )}
        <Field label="Which station" optional={outsider}>
          <Input value={toStation} onChange={(e) => setToStation(e.target.value)} placeholder="e.g. Maryhill" autoComplete="off" />
        </Field>
        {!outsider && (
          <>
            <Field label="Reason">
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Notes" optional>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={!valid || busy}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Saving…" : outsider ? "Add to the list" : "Record it"}
        </Button>
      </DialogFooter>
    </form>
  );
}
