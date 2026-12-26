import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2, Plus, X } from "lucide-react";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import type { training } from "@/client";
import { refreshCalendar } from "@/lib/calendarQueries";
import { PersonAvatar } from "@/components/PersonAvatar";
import { useWatchRoster } from "@/components/WatchPerson";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Chip } from "@/components/ui/chip";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { HoursInput } from "@/components/ui/hours-input";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

const COMPETENCIES = ["BA", "PRPS", "Driver LGV", "Driver ERD", "First Aid", "Water", "HAZMAT", "RTC"];
/** As long as the longest shift, a Saturday's night. */
const MAX_HOURS = 16;

interface Visitor { key: number; name: string; rank: string; from: string }

/** A planned session that's been done: who was there, how long it took and what it covered. */
export function LogTrainingDialog({ session, onClose }: { session: training.TrainingRecord | null; onClose: () => void }) {
  // Kept while the box closes, so its words don't vanish as it fades.
  const [shown, setShown] = useState(session);
  if (session && session !== shown) setShown(session);

  return (
    <Dialog open={!!session} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-xl">
        {shown && (
          <>
            <DialogHeader>
              <DialogTitle>Log training</DialogTitle>
              <DialogDescription>{shown.topic}, {format(parseISO(shown.training_date), "EEE d MMM yyyy")}</DialogDescription>
            </DialogHeader>
            <LogForm key={shown.id} session={shown} onClose={onClose} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LogForm({ session, onClose }: { session: training.TrainingRecord; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const roster = useWatchRoster(session.watch);
  const crew = roster.data?.members ?? [];
  const [there, setThere] = useState<string[]>([]);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [hours, setHours] = useState(session.duration_hours ?? 0);
  const [covered, setCovered] = useState<string[]>([]);
  const [notes, setNotes] = useState(session.notes ?? "");

  const flip = (list: string[], one: string) => (list.includes(one) ? list.filter((x) => x !== one) : [...list, one]);
  const everyone = crew.length > 0 && crew.every((m) => there.includes(m.id));
  const setVisitor = (key: number, change: Partial<Visitor>) =>
    setVisitors((v) => v.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const nameless = visitors.some((v) => !v.name.trim() && (v.rank.trim() || v.from.trim()));
  // What it covered is kept against each person, so with nobody ticked there's nowhere to put it.
  const nobody = covered.length > 0 && there.length === 0 && !visitors.some((v) => v.name.trim());
  const valid = !nameless && !nobody && hours <= MAX_HOURS;

  const save = useMutation({
    mutationFn: async () => {
      const said = notes.trim();
      await backend.training.update(session.id, {
        status: "completed",
        duration_hours: hours || undefined,
        notes: said || (session.notes ? "" : undefined),
      });
      const externals = visitors
        .filter((v) => v.name.trim())
        .map((v) => ({ name: v.name.trim(), rank: v.rank.trim() || undefined, station: v.from.trim() || undefined }));
      if (there.length || externals.length) {
        await backend.training.addAttendance(session.id, {
          user_ids: there,
          externals: externals.length ? externals : undefined,
          competencies_covered: covered.length ? covered : undefined,
          notes: said || undefined,
        });
      }
    },
    onSuccess: () => {
      toast({ title: "Training logged", description: "It's under Done." });
      onClose();
    },
    // Done even when it half worked: the session may be marked and the names not saved.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["training"] });
      qc.invalidateQueries({ queryKey: ["training-detail", session.id] });
      refreshCalendar(qc);
    },
    onError: (e: Error) => toast({ title: "It didn't save", description: e.message || "Check your connection and try again.", variant: "destructive" }),
  });

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
      <DialogBody>
        <Field label="Who was there" group>
          <div className="overflow-clip rounded-xl border border-border/70">
            {didntLoad(roster) ? (
              <DidntLoad what={`${session.watch} Watch`} of={roster} className="px-4 py-5" />
            ) : !roster.data ? (
              <div className="space-y-3 p-4" aria-busy="true">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}</div>
            ) : crew.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted-foreground">Nobody is on {session.watch} Watch in the hub.</p>
            ) : (
              <>
                <label className="flex min-h-10 cursor-pointer items-center gap-3 border-b border-border/60 bg-muted/50 px-4 text-sm font-medium pointer-coarse:min-h-11">
                  <Checkbox checked={everyone} onCheckedChange={() => setThere(everyone ? [] : crew.map((m) => m.id))} />
                  <span className="flex-1">Everyone on {session.watch} Watch</span>
                  <span className="font-normal tabular-nums text-muted-foreground">{there.length} of {crew.length}</span>
                </label>
                <ul className="divide-y divide-border/60">
                  {crew.map((m) => (
                    <li key={m.id}>
                      <label className="flex min-h-10 cursor-pointer items-center gap-3 px-4 py-1.5 text-sm hover:bg-muted/50 pointer-coarse:min-h-11">
                        <Checkbox checked={there.includes(m.id)} onCheckedChange={() => setThere((t) => flip(t, m.id))} />
                        <PersonAvatar name={m.name} size="xs" />
                        <span className="min-w-0 flex-1 truncate">{m.name}</span>
                        {m.system_role !== "FF" && <span className="shrink-0 text-xs text-muted-foreground">{m.system_role}</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Field>

        <Field label="Anyone from another watch or station" group optional error={nameless ? "Give each of them a name, or take them off." : undefined}>
          {visitors.map((v, i) => (
            <div key={v.key} className="flex items-start gap-1.5">
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.4fr)_5.5rem_minmax(0,1fr)]">
                <Input autoFocus className="max-sm:col-span-2" value={v.name} onChange={(e) => setVisitor(v.key, { name: e.target.value })} aria-label={`Visitor ${i + 1}: name`} placeholder="Name" autoComplete="off" />
                <Input value={v.rank} onChange={(e) => setVisitor(v.key, { rank: e.target.value })} aria-label={`Visitor ${i + 1}: rank`} placeholder="Rank" autoComplete="off" />
                <Input value={v.from} onChange={(e) => setVisitor(v.key, { from: e.target.value })} aria-label={`Visitor ${i + 1}: watch or station`} placeholder="Where from" autoComplete="off" />
              </div>
              <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground" aria-label={`Take off visitor ${i + 1}`} onClick={() => setVisitors((all) => all.filter((x) => x.key !== v.key))}>
                <X />
              </Button>
            </div>
          ))}
          <Button
            type="button" variant="outline" size="sm" className="self-start"
            onClick={() => setVisitors((all) => [...all, { key: (all.at(-1)?.key ?? 0) + 1, name: "", rank: "", from: "" }])}
          >
            <Plus />Add someone
          </Button>
        </Field>

        <Field label="What it covered" group optional error={nobody ? "It goes on the record of whoever was there, so tick them first." : undefined}>
          <div className="flex flex-wrap gap-2">
            {COMPETENCIES.map((c) => (
              <Chip key={c} on={covered.includes(c)} onClick={() => setCovered((all) => flip(all, c))}>{c}</Chip>
            ))}
          </div>
        </Field>

        <Field label="How long it took" optional>
          <HoursInput value={hours} onChange={setHours} min={0} max={MAX_HOURS} />
        </Field>

        <Field label="Notes" optional>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How it went, and anything to pick up next time" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" disabled={!valid || save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" />}
          {save.isPending ? "Saving…" : "Save as done"}
        </Button>
      </DialogFooter>
    </form>
  );
}
