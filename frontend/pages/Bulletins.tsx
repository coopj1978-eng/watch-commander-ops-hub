import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict, isPast, parseISO } from "date-fns";
import { AlertTriangle, CheckCheck, ChevronDown, Eye, Megaphone, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/App";
import type { bulletin } from "@/client";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { NewBulletinDialog } from "@/components/NewBulletinDialog";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { WatchDot } from "@/components/WatchBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

type Tab = "open" | "history";

/**
 * Notices for a watch or the whole station, and who has read each one. A Watch
 * Commander posts to anyone, a Crew Commander to their own watch. One that has
 * to be confirmed stays under "To read", and on Home, until it is.
 */
export default function Bulletins() {
  const { user } = useAuth();
  const canPost = user?.role === "WC" || user?.role === "CC";
  const [tab, setTab] = useState<Tab>("open");
  const [writing, setWriting] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bulletins"
        actions={canPost && <Button onClick={() => setWriting(true)}><Plus />New bulletin</Button>}
      >
        Notices for the watch or the whole station. Each one shows who has read it.
      </PageHeader>

      <PageTabs
        label="Bulletins"
        value={tab}
        onChange={setTab}
        tabs={[{ key: "open", label: "To read" }, { key: "history", label: "All" }]}
      />
      <BulletinList tab={tab} openId={openId} onToggle={(id) => setOpenId((was) => (was === id ? null : id))} />
      <NewBulletinDialog open={writing} onClose={() => setWriting(false)} onPosted={() => { setWriting(false); setTab("open"); }} />
    </div>
  );
}

/** "To read" is what's still up and not yet read (or not yet confirmed). "All" is everything, old ones too. */
function BulletinList({ tab, openId, onToggle }: { tab: Tab; openId: number | null; onToggle: (id: number) => void }) {
  const all = tab === "history";
  const q = useQuery({
    queryKey: ["bulletins", all],
    queryFn: () => backend.bulletin.list({ include_read: all, limit: 100 }),
  });

  if (q.isLoading) return <Skeleton className="h-56 w-full rounded-2xl" />;
  if (q.isError) {
    return (
      <p className="text-sm text-muted-foreground">
        The bulletins didn't load. <Button variant="link" className="h-auto p-0" onClick={() => q.refetch()}>Try again</Button>
      </p>
    );
  }
  const bulletins = q.data?.bulletins ?? [];
  if (bulletins.length === 0) {
    return all
      ? <EmptyState icon={Megaphone} title="No bulletins posted yet" />
      : <EmptyState icon={Megaphone} title="You're all caught up" description="Nothing new to read." />;
  }
  return (
    <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      {bulletins.map((b) => <BulletinRow key={b.id} bulletin={b} open={openId === b.id} onToggle={() => onToggle(b.id)} />)}
    </ul>
  );
}

function BulletinRow({ bulletin: b, open, onToggle }: { bulletin: bulletin.Bulletin; open: boolean; onToggle: () => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const isManager = user?.role === "WC" || user?.role === "CC";
  const canDelete = user?.role === "WC" || user?.id === b.posted_by;
  const id = `bulletin-${b.id}`;

  const refresh = () => {
    for (const key of ["bulletins", "bulletin-tile", "bulletin-stats", "notifications"]) queryClient.invalidateQueries({ queryKey: [key] });
  };
  const failed = (title: string) => (e: Error) => toast({ title, description: e.message, variant: "destructive" });

  const read = useMutation({
    mutationFn: async () => { await (b.requires_ack ? backend.bulletin.acknowledge(b.id) : backend.bulletin.markRead(b.id)); },
    onSuccess: () => { refresh(); if (b.requires_ack) toast({ title: "Confirmed", description: b.title }); },
    onError: failed("That wasn't saved"),
  });
  const remove = useMutation({
    mutationFn: () => backend.bulletin.deleteBulletin(b.id),
    onSuccess: () => { refresh(); toast({ title: "Bulletin deleted" }); },
    onError: failed("It wasn't deleted"),
  });

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5"
      >
        <span aria-hidden="true" className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", !b.is_read && "bg-brand")} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* Opened, a long title shows in full. */}
            <span className={cn("min-w-0 text-sm", b.is_read ? "font-medium" : "font-semibold", !open && "line-clamp-2")}>{b.title}</span>
            {!b.is_read && <span className="sr-only">Not read yet.</span>}
            {b.priority === "urgent" && <Badge variant="danger"><AlertTriangle />Urgent</Badge>}
            {b.priority === "important" && <Badge variant="warning">Important</Badge>}
            {b.requires_ack && (b.is_acknowledged ? <Badge variant="success"><CheckCheck />Confirmed</Badge> : <Badge variant="outline">Confirm you've read it</Badge>)}
          </span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {b.scope === "station" ? "Whole station" : `${b.watch_unit} Watch`}, from {b.posted_by_name ?? "someone who has left"}, {formatDistanceToNowStrict(parseISO(b.created_at), { addSuffix: true })}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div id={id} className="space-y-4 border-t border-border/60 bg-muted/30 px-4 py-4 sm:px-5">
          <p className="max-w-prose whitespace-pre-wrap text-sm leading-relaxed">{b.body}</p>
          {b.expires_at && (
            <p className="text-[13px] text-muted-foreground">{isPast(parseISO(b.expires_at)) ? "Came down" : "Comes down"} {format(parseISO(b.expires_at), "EEE d MMM yyyy")}</p>
          )}
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {(b.requires_ack ? !b.is_acknowledged : !b.is_read) && (
              <Button size="sm" disabled={read.isPending} onClick={() => read.mutate()}>
                {b.requires_ack ? <><CheckCheck />I've read and understood this</> : <><Eye />Mark as read</>}
              </Button>
            )}
            {canDelete && (
              <Button
                size="sm"
                variant="destructive-ghost"
                className="ml-auto"
                disabled={remove.isPending}
                onClick={async () => {
                  if (await confirm({ title: "Delete this bulletin?", body: "It goes for everyone, with the record of who's read it. It can't be brought back.", yes: "Delete" })) remove.mutate();
                }}
              >
                <Trash2 />Delete
              </Button>
            )}
          </div>
          {isManager && <Readers id={b.id} />}
        </div>
      )}
    </li>
  );
}

/** Who still has to read it, then who has. Asked for only once a bulletin is opened. */
function Readers({ id }: { id: number }) {
  const q = useQuery({
    queryKey: ["bulletin-stats", id],
    queryFn: () => backend.bulletin.getStats(id),
    staleTime: 30_000,
  });
  if (q.isLoading) return <Skeleton className="h-24 w-full max-w-md" />;
  if (!q.data) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Who has read it didn't load. <Button variant="link" className="h-auto p-0 text-[13px]" onClick={() => q.refetch()}>Try again</Button>
      </p>
    );
  }
  const { bulletin: b, audience } = q.data;
  const at = (when?: string) => (when ? format(parseISO(when), "d MMM, HH:mm") : "");
  const groups = [
    { title: "Not read yet", people: audience.filter((a) => !a.read_at && !a.acknowledged_at) },
    ...(b.requires_ack
      ? [
          { title: "Read, not confirmed", people: audience.filter((a) => a.read_at && !a.acknowledged_at) },
          { title: "Confirmed", people: audience.filter((a) => a.acknowledged_at) },
        ]
      : [{ title: "Read", people: audience.filter((a) => a.read_at || a.acknowledged_at) }]),
  ].filter((g) => g.people.length > 0);

  return (
    <div className="space-y-4 border-t border-border/60 pt-4">
      {groups.map((g) => (
        <div key={g.title}>
          <h3 className="text-[13px] font-medium text-muted-foreground">{g.title} <span className="tabular-nums">({g.people.length} of {audience.length})</span></h3>
          <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {g.people.map((a) => (
              <li key={a.user_id} className="flex min-w-0 items-baseline gap-2">
                {/* Across the station it helps to see whose crew they are. */}
                {b.scope === "station" && a.watch_unit && <WatchDot watch={a.watch_unit} size="sm" />}
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{at(a.acknowledged_at ?? a.read_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
