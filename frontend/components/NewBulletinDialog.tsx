import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { bulletin } from "@/client";
import { useConfirm } from "@/components/ConfirmBox";
import { WATCHES } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

const LONGEST_TITLE = 160;

const SCOPES = [{ value: "watch", label: "One watch" }, { value: "station", label: "The whole station" }] as const;
const PRIORITIES = [{ value: "routine", label: "Routine" }, { value: "important", label: "Important" }, { value: "urgent", label: "Urgent" }] as const;

export function NewBulletinDialog({ open, onClose, onPosted }: { open: boolean; onClose: () => void; onPosted: () => void }) {
  const confirm = useConfirm();
  const [written, setWritten] = useState(false);
  // A tap beside the pop-up closes it, so ask before anything written goes.
  const leave = async () => {
    if (!written || (await confirm({ title: "Leave this bulletin?", body: "What you've written won't be kept.", yes: "Leave it" }))) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(to) => { if (!to) void leave(); }}>
      <DialogContent pinned className="sm:max-w-xl">
        <BulletinForm onWritten={setWritten} onLeave={leave} onPosted={onPosted} />
      </DialogContent>
    </Dialog>
  );
}

function BulletinForm({ onWritten, onLeave, onPosted }: { onWritten: (written: boolean) => void; onLeave: () => void; onPosted: () => void }) {
  const { user } = useAuth();
  // A Crew Commander posts to their own watch; a Watch Commander to any, or to everyone.
  const anyWatch = user?.role === "WC";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [scope, setScope] = useState<bulletin.BulletinScope>("watch");
  const [watch, setWatch] = useState(user?.watch_unit ?? "");
  const [priority, setPriority] = useState<bulletin.BulletinPriority>("routine");
  const [days, setDays] = useState("never");
  const [mustConfirm, setMustConfirm] = useState(false);

  const written = !!(title.trim() || body.trim());
  useEffect(() => onWritten(written), [written]);
  const left = LONGEST_TITLE - title.length;

  const post = useMutation({
    mutationFn: () => {
      const comesDown = new Date();
      comesDown.setDate(comesDown.getDate() + Number(days));
      return backend.bulletin.create({
        scope,
        watch_unit: scope === "watch" ? watch : undefined,
        title: title.trim(),
        body: body.trim(),
        priority,
        requires_ack: mustConfirm,
        expires_at: days === "never" ? undefined : comesDown.toISOString(),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bulletins"] });
      queryClient.invalidateQueries({ queryKey: ["bulletin-tile"] });
      toast({ title: "Bulletin posted", description: `${scope === "station" ? "Everyone at the station has" : `${watch} Watch have`} been told.` });
      onPosted();
    },
    onError: (e: Error) => toast({ title: "The bulletin wasn't posted", description: e.message, variant: "destructive" }),
  });
  const ready = !!title.trim() && !!body.trim() && (scope === "station" || !!watch);

  return (
    <>
      <DialogHeader>
        <DialogTitle>New bulletin</DialogTitle>
        <DialogDescription>Everyone it's for gets a notification.</DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ready && !post.isPending) post.mutate(); }}>
        <DialogBody>
          <Field label="Title" hint={left < 40 && `${left} letters left`}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LONGEST_TITLE} placeholder="e.g. New BA procedure from Monday" />
          </Field>
          <Field label="What it says">
            <Textarea rows={5} className="min-h-28" value={body} onChange={(e) => setBody(e.target.value)} placeholder="What's changed, from when, and what (if anything) crews need to do" />
          </Field>
          {anyWatch ? (
            <>
              <Field label="Who it's for" group><Segmented value={scope} onChange={setScope} options={SCOPES} /></Field>
              {scope === "watch" && (
                <Field label="Which watch" group><Segmented value={watch || null} onChange={setWatch} options={WATCHES.map((w) => ({ value: w as string, label: w }))} /></Field>
              )}
            </>
          ) : (
            <Field label="Who it's for" group hint="Only a Watch Commander can post to the whole station."><p className="text-sm">{watch ? `${watch} Watch` : "You're not on a watch"}</p></Field>
          )}
          <Field label="How important" group hint={priority === "urgent" ? "It stays at the top of the list." : undefined}>
            <Segmented value={priority} onChange={setPriority} options={PRIORITIES} />
          </Field>
          <Field label="Comes down">
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="never">Never</SelectItem>
                {[7, 14, 30, 90].map((n) => <SelectItem key={n} value={String(n)}>In {n} days</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 p-3.5">
            <Checkbox className="mt-0.5" checked={mustConfirm} onCheckedChange={(on) => setMustConfirm(on === true)} />
            <span className="text-sm">
              <span className="font-medium">Everyone has to confirm they've read it</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">For SOP changes and safety flashes. You can see who has and who hasn't.</span>
            </span>
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onLeave}>Cancel</Button>
          <Button type="submit" disabled={!ready || post.isPending}>
            {post.isPending && <Loader2 className="animate-spin" />}{post.isPending ? "Posting…" : "Post bulletin"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
