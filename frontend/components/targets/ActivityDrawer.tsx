import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Loader2, Plus } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { activity } from "@/client";
import { didntLoad } from "@/lib/loads";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { COMMUNITY_TAP_MIN, COMMUNITY_TARGET_Q, HFSV_TARGET_Q, needsName } from "@/lib/targets";
import { fyLabel } from "@/lib/quarters";
import { ukDate } from "@/lib/ukDate";
import { cn } from "@/lib/utils";
import { DidntLoad } from "@/components/DidntLoad";
import { useConfirm } from "@/components/ConfirmBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

// One watch's home fire safety visits, or its community engagements, for a
// quarter. WCs and CCs change them, and visits can be filled in by anyone on
// that watch (John, 9 Nov 2026; the card passes canEdit). Opened from the
// Targets page's cards, and shares its query with them, so a change shows
// everywhere. Engagements are a list you open one at a time (Dec 2026): every
// one used to show all four of its boxes, one and a half to a phone's screen.

type ActivityRecord = activity.ActivityRecord;

export function ActivityDrawer({ type, watch, financial_year, quarter, open, onClose, canEdit }: {
  type: "hfsv" | "community";
  watch: string;
  financial_year: number;
  quarter: number;
  open: boolean;
  onClose: () => void;
  /** Visits: anyone on the watch fills these in. Otherwise a WC or CC. */
  canEdit?: boolean;
}) {
  const { user } = useAuth();
  const manager = user?.role === "WC" || user?.role === "CC";
  const mayEdit = type === "hfsv" ? canEdit ?? manager : manager;
  const listQ = useQuery({
    queryKey: ["activities", type, watch, financial_year, quarter],
    queryFn: () => backend.activity.list({ type, watch: watch || undefined, financial_year, quarter }),
    enabled: open,
  });
  const data = listQ.data;
  const items = data?.items ?? [];
  const done = items.filter((i) => i.completed).length;
  const tap = items.filter((i) => i.completed && i.is_tap).length;
  const needed = Math.max(type === "hfsv" ? HFSV_TARGET_Q : COMMUNITY_TARGET_Q, items.length);
  const period = `${watch} Watch, Q${quarter} ${fyLabel(financial_year)}`;

  // The engagement being changed, or "new". Its form takes the list's place.
  const [editing, setEditing] = useState<ActivityRecord | "new" | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const back = () => { setLast(editing && editing !== "new" ? editing.id : null); setEditing(null); };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-xl" onEscapeKeyDown={(e) => { if (editing) { e.preventDefault(); back(); } }}>
        {editing ? (
          <>
            <DialogHeader>
              <DialogTitle>{editing === "new" ? "Add an engagement" : "Change an engagement"}</DialogTitle>
              <DialogDescription>{period}</DialogDescription>
            </DialogHeader>
            <EngagementForm item={editing === "new" ? null : editing} period={{ watch, financial_year, quarter }} onDone={back} />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{type === "hfsv" ? "Home fire safety visits" : "Community engagement"}</DialogTitle>
              <DialogDescription>
                {period}
                {data && `: ${done} of ${needed} done`}
                {data && type === "community" && `, ${tap} of them TAP (at least ${COMMUNITY_TAP_MIN} needed)`}.
              </DialogDescription>
              {data && <Progress value={(done / needed) * 100} className="-mr-7 mt-1.5 h-1.5 w-auto" aria-label={`${done} of ${needed} done`} />}
            </DialogHeader>
            <DialogBody className="p-0">
              {didntLoad(listQ) ? (
                <DidntLoad what={type === "hfsv" ? "The visits" : "The engagements"} of={listQ} variant="plain" />
              ) : !data ? (
                <div className="divide-y divide-border/60" aria-busy="true">
                  {[...Array(6)].map((_, i) => <div key={i} className="flex items-center gap-3 px-5 py-3.5"><Skeleton className="h-4 w-4" /><Skeleton className="h-4 flex-1" /></div>)}
                </div>
              ) : type === "hfsv" ? (
                items.length > 0 ? (
                  <ul className="divide-y divide-border/60">
                    {items.map((v) => <Visit key={v.id} visit={v} canEdit={mayEdit} />)}
                  </ul>
                ) : (
                  <NoVisits canEdit={mayEdit} period={{ watch, financial_year, quarter }} />
                )
              ) : items.length > 0 ? (
                <ul className="divide-y divide-border/60">
                  {items.map((e) => (
                    <Engagement key={e.id} item={e} canEdit={mayEdit} focus={e.id === last} onOpen={() => setEditing(e)} />
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing added for this quarter yet.</p>
              )}
            </DialogBody>
            {type === "community" && mayEdit && (
              <DialogFooter>
                <Button onClick={() => setEditing("new")}><Plus />Add an engagement</Button>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Ticking and changing one line. Each line has its own, so one can be saving while the next is ticked. */
function useLine(what: string) {
  const qc = useQueryClient();
  const { toast } = useToast();
  // Returned, so the line stays busy until the fresh list is in and the tick doesn't jump back.
  const onSuccess = () => invalidateTargetViews(qc);
  const onError = (e: Error) => toast({ title: `Couldn't save the ${what}`, description: e.message, variant: "destructive" });
  const toggle = useMutation({ mutationFn: (id: number) => backend.activity.toggle(id), onSuccess, onError });
  const change = useMutation({
    mutationFn: ({ id, ...fields }: { id: number; address?: string }) => backend.activity.update(id, fields),
    onSuccess,
    onError,
  });
  return { toggle, change };
}

function Visit({ visit, canEdit }: { visit: ActivityRecord; canEdit: boolean }) {
  const { toggle, change } = useLine("visit");
  const done = visit.completed !== toggle.isPending;
  if (!canEdit) {
    return (
      <li className="flex items-center gap-3 px-5 py-2.5 text-sm">
        <Check className={cn("h-4 w-4 shrink-0 text-success", !visit.completed && "invisible")} strokeWidth={2.5} aria-hidden="true" />
        <span className="w-6 shrink-0 font-mono tabular-nums text-muted-foreground">{visit.item_number}</span>
        <span className={cn("min-w-0 flex-1", !visit.address && "text-muted-foreground")}>
          {visit.address || (visit.completed ? "Done, no address given" : "Not done yet")}
        </span>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2 py-1.5 pl-5 pr-4">
      <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2.5 pr-1 pointer-coarse:min-h-11">
        <Checkbox checked={done} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(visit.id)} aria-label={`Visit ${visit.item_number} done`} />
        <span className="w-6 font-mono text-sm tabular-nums text-muted-foreground" aria-hidden="true">{visit.item_number}</span>
      </label>
      <Input
        aria-label={`Visit ${visit.item_number}: address`}
        placeholder="Address"
        autoComplete="off"
        defaultValue={visit.address ?? ""}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={(e) => {
          const address = e.target.value.trim();
          if (address !== (visit.address ?? "")) change.mutate({ id: visit.id, address });
        }}
      />
    </li>
  );
}

function NoVisits({ canEdit, period }: { canEdit: boolean; period: { watch: string; financial_year: number; quarter: number } }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const setUp = useMutation({
    mutationFn: () => backend.activity.seedHfsv(period),
    onSuccess: () => invalidateTargetViews(qc),
    onError: (e: Error) => toast({ title: "Couldn't set them up", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="flex flex-col items-center gap-4 px-5 py-10 text-center">
      <p className="text-sm text-muted-foreground">No visits have been set up for this quarter yet.</p>
      {canEdit && (
        <Button onClick={() => setUp.mutate()} disabled={setUp.isPending}>
          {setUp.isPending && <Loader2 className="animate-spin" />}
          Set up {HFSV_TARGET_Q} to fill in
        </Button>
      )}
    </div>
  );
}

function Engagement({ item, canEdit, focus, onOpen }: { item: ActivityRecord; canEdit: boolean; focus: boolean; onOpen: () => void }) {
  const { toggle } = useLine("engagement");
  const done = item.completed !== toggle.isPending;
  const unnamed = needsName(item.title);
  // Back from changing this one: the keyboard goes back to where it was.
  useEffect(() => { if (focus) document.getElementById(`engagement-${item.id}`)?.focus(); }, [focus, item.id]);

  const words = (
    <span className="min-w-0 flex-1 py-3">
      <span className="flex items-center gap-2">
        <span className={cn("min-w-0 truncate text-sm font-medium", unnamed && "font-normal italic text-muted-foreground")}>
          {unnamed ? "No name yet" : item.title}
        </span>
        {item.is_tap && <Badge variant="success">TAP</Badge>}
      </span>
      <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">
        {[item.engagement_date && ukDate(item.engagement_date), item.details].filter(Boolean).join(". ")
          || (item.completed ? "Done, no date given" : "Not done yet")}
      </span>
    </span>
  );
  if (!canEdit) {
    return (
      <li className="flex items-center gap-3 px-5">
        <Check className={cn("h-4 w-4 shrink-0 text-success", !item.completed && "invisible")} strokeWidth={2.5} aria-hidden="true" />
        {words}
      </li>
    );
  }
  return (
    <li className="flex items-center pr-2">
      <label className="flex cursor-pointer items-center self-stretch pl-5 pr-3">
        <Checkbox checked={done} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(item.id)} aria-label={`${unnamed ? "Engagement with no name" : item.title}: done`} />
      </label>
      <button
        id={`engagement-${item.id}`}
        type="button"
        onClick={onOpen}
        className="group flex min-w-0 flex-1 items-center gap-2 rounded-md pr-2 text-left"
      >
        {words}
        {unnamed && <span className="shrink-0 text-xs font-medium text-brand">Name it</span>}
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}

const day = (d: string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");

function EngagementForm({ item, period, onDone }: {
  item: ActivityRecord | null;
  period: { watch: string; financial_year: number; quarter: number };
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const unnamed = !!item && needsName(item.title);
  const [name, setName] = useState(item && !unnamed ? item.title : "");
  const [date, setDate] = useState(day(item?.engagement_date));
  const [tap, setTap] = useState(!!item?.is_tap);
  const [details, setDetails] = useState(item?.details ?? "");
  const typed = name.trim();
  // One that never had a name can be changed without giving it one; a name is never wiped.
  const ok = typed ? !needsName(typed) : unnamed;

  const onError = (e: Error) => toast({ title: "It didn't save", description: e.message, variant: "destructive" });
  const save = useMutation({
    mutationFn: async () => {
      if (!item) {
        const added = await backend.activity.create({
          type: "community", ...period, title: typed,
          engagement_date: date || undefined, details: details.trim() || undefined,
        });
        if (tap) await backend.activity.update(added.id, { is_tap: true });
        return;
      }
      const changes = {
        ...(typed && typed !== item.title && { title: typed }),
        ...(date !== day(item.engagement_date) && { engagement_date: date || null }),
        ...(tap !== item.is_tap && { is_tap: tap }),
        ...(details.trim() !== (item.details ?? "") && { details: details.trim() }),
      };
      if (Object.keys(changes).length) await backend.activity.update(item.id, changes);
    },
    onSuccess: () => { invalidateTargetViews(qc); onDone(); },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => backend.activity.remove(item!.id),
    onSuccess: () => { invalidateTargetViews(qc); onDone(); },
    onError: (e: Error) => toast({ title: "Couldn't delete it", description: e.message, variant: "destructive" }),
  });
  const busy = save.isPending || remove.isPending;

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) save.mutate(); }}>
      <DialogBody>
        <Field label="What was it?" error={typed && !ok ? "Give it a name people will recognise, not just a number." : undefined}>
          <Input autoFocus={!item} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Talk at the library" autoComplete="off" />
        </Field>
        <Field label="Date" optional className="sm:w-1/2">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-no-hint />
        </Field>
        <Field label="Details" optional>
          <Textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} placeholder="Who it was for, and how many came" />
        </Field>
        <label className="flex w-fit cursor-pointer items-start gap-2.5 text-sm pointer-coarse:min-h-11">
          <Checkbox className="mt-0.5" checked={tap} onCheckedChange={(on) => setTap(on === true)} />
          <span>
            TAP engagement
            <span className="block text-[13px] text-muted-foreground">At least {COMMUNITY_TAP_MIN} a quarter have to be.</span>
          </span>
        </label>
      </DialogBody>
      <DialogFooter>
        {item && (
          <Button
            type="button" variant="destructive-ghost" className="sm:mr-auto" disabled={busy}
            onClick={async () => {
              if (await confirm({ title: "Delete this engagement?", body: unnamed ? "It has no name yet." : item.title, yes: "Delete" })) remove.mutate();
            }}
          >
            Delete
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={!ok || busy}>
          {save.isPending && <Loader2 className="animate-spin" />}
          {item ? "Save" : "Add it"}
        </Button>
      </DialogFooter>
    </form>
  );
}
