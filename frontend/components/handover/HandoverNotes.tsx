import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { Check, ChevronDown, ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { handover } from "@/client";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { useUserRole } from "@/lib/rbac";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { WatchDot } from "@/components/WatchBadge";
import { WATCHES } from "@/components/WatchPerson";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { tagLabel, type Item } from "@/lib/handoverLines";
import { useHandoverNews } from "@/lib/useHandoverNews";
import { OLD_BOXES, refreshHandovers, shiftWords, type Writing } from "./HandoverDialog";

const PAGE_SIZE = 20;

/**
 * The handover notes, newest first, and the only place they are (John, Dec
 * 2026: "on the handover only as a quick note for the next watch"). Each opens
 * in place. To start with the newest is open, and so is any your watch hasn't
 * read yet: they're what people come for.
 */
export function HandoverNotes({ canWrite, onWrite }: { canWrite: boolean; onWrite: (what: Writing) => void }) {
  const { user } = useAuth();
  const [watch, setWatch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  /** The ones you've opened or closed yourself. */
  const [turned, setTurned] = useState<Record<number, boolean>>({});
  const q = useQuery({
    queryKey: ["handovers", watch, limit],
    queryFn: () => backend.handover.list({ watch: watch || undefined, limit, offset: 0 }),
    // "Show more" adds to what's there; another watch starts again.
    placeholderData: (was, before) => (before?.queryKey[1] === watch ? was : undefined),
  });
  const newsQ = useHandoverNews(user?.watch_unit);
  const unread = newsQ.data?.unread ?? [];
  /** Those your watch hadn't read when you came. They stay open once they're read. */
  const [fresh, setFresh] = useState<number[]>([]);
  if (unread.some((id) => !fresh.includes(id))) setFresh([...new Set([...fresh, ...unread])]);

  const notes = q.data?.handovers ?? [];
  const total = q.data?.total ?? 0;
  const startsOpen = (id: number) => id === notes[0]?.id || fresh.includes(id);
  // Not the ones in a note that's open below anyway.
  const standing = watch ? [] : (newsQ.data?.standing ?? []).filter((l) => !startsOpen(l.handover_id));

  return (
    <div className="space-y-5">
      {canWrite && <Button className="w-full md:hidden print:hidden" onClick={() => onWrite("new")}><Plus />New handover</Button>}

      <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label="Whose handovers">
        {["", ...WATCHES].map((w) => (
          <Chip key={w} on={watch === w} onClick={() => { setWatch(w); setLimit(PAGE_SIZE); setTurned({}); }}>
            {w && <WatchDot watch={w} size="sm" />}
            {w || "All watches"}
          </Chip>
        ))}
      </div>

      {didntLoad(q) ? (
        <DidntLoad what="The handover notes" of={q} variant="card" />
      ) : !q.data || newsQ.isPending ? (
        <Skeleton className="h-72 w-full rounded-2xl" />
      ) : notes.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={watch ? `No handover notes from ${watch} Watch yet` : "No handover notes yet"}
          description="What needs doing and what the next watch should know, written before you go off."
        />
      ) : (
        <>
          {/* Paper has every note in full, these lines too. */}
          {standing.length > 0 && (
            <section aria-labelledby="handover-standing" className="rounded-2xl border border-border/70 bg-card px-4 py-4 shadow-card sm:px-5 print:hidden">
              <h2 id="handover-standing" className="text-sm font-semibold">For every watch</h2>
              <Lines items={standing} />
            </section>
          )}
          <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card print:border-0 print:shadow-none">
            {notes.map((n) => {
              const open = turned[n.id] ?? startsOpen(n.id);
              return (
                <NoteRow
                  key={n.id}
                  note={n}
                  open={open}
                  toRead={unread.includes(n.id)}
                  onToggle={() => setTurned((t) => ({ ...t, [n.id]: !open }))}
                  onEdit={() => onWrite(n)}
                />
              );
            })}
          </ul>
          {notes.length < total && (
            <div className="text-center print:hidden">
              <Button variant="outline" disabled={q.isFetching} onClick={() => setLimit((l) => l + PAGE_SIZE)}>
                {q.isFetching ? "Loading…" : `Show more (${total - notes.length} older)`}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function NoteRow({ note: n, open, toRead, onToggle, onEdit }: {
  note: handover.Handover;
  open: boolean;
  /** It's for your watch, and nobody on it has marked it read. */
  toRead: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const { user } = useAuth();
  const role = useUserRole();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const heading = useRef<HTMLButtonElement>(null);
  const canChange = role === "WC" || n.written_by_user_id === user?.id;
  const jobs = n.items.filter((i) => i.kind === "action");
  const info = n.items.filter((i) => i.kind === "info");
  const id = `handover-${n.id}`;
  // Saved again more than a minute after it was written.
  const edited = parseISO(n.updated_at).getTime() - parseISO(n.created_at).getTime() > 60_000;

  const markRead = useMutation({
    mutationFn: () => backend.handover.markRead(n.id),
    onSuccess: () => {
      refreshHandovers(queryClient);
      toast({ title: "Marked as read" });
      // Its button goes, so the keyboard goes back to the note.
      heading.current?.focus({ preventScroll: true });
    },
    onError: (e: Error) => toast({ title: "It wasn't marked as read", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => backend.handover.deleteHandover(n.id),
    onSuccess: () => { refreshHandovers(queryClient); toast({ title: "Handover deleted" }); },
    onError: (e: Error) => toast({ title: "It wasn't deleted", description: e.message, variant: "destructive" }),
  });

  return (
    <li className="break-inside-avoid">
      <button
        ref={heading}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5"
      >
        <WatchDot watch={n.watch} className="mt-1" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium">{shiftWords(n, "EEE d MMM yyyy")}</span>
            {toRead && <Badge variant="info" className="print:hidden">To read</Badge>}
          </span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {n.watch} Watch{n.next_watch && ` to ${n.next_watch} Watch`}{n.read_at ? `, read${n.read_by_name ? ` by ${n.read_by_name}` : ""}` : n.next_watch ? ", not read yet" : ""}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform print:hidden", open && "rotate-180")} />
      </button>

      {/* Closed ones are still here, out of sight: printing prints them all. */}
      <div id={id} className={cn("handover-card-body space-y-4 border-t border-border/60 bg-muted/30 px-4 py-4 sm:px-5 print:bg-transparent", !open && "hidden")}>
        {jobs.length > 0 && <Part title="Needs doing"><Lines items={jobs} /></Part>}
        {info.length > 0 && <Part title="For info"><Lines items={info} /></Part>}
        {n.general_notes && <Part title="Anything else"><Said>{n.general_notes}</Said></Part>}
        {OLD_BOXES.map(([box, label]) => n[box] && <Part key={box} title={label}><Said>{n[box]}</Said></Part>)}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[13px] text-muted-foreground">
            By {n.written_by_name ?? "someone who has left"}, {formatDistanceToNowStrict(parseISO(n.created_at), { addSuffix: true })}{edited && `, changed ${format(parseISO(n.updated_at), "d MMM 'at' HH:mm")}`}
          </p>
          {(toRead || canChange) && (
            <div className="handover-card-actions ml-auto flex flex-wrap justify-end gap-1">
              {canChange && (
                <>
                  <Button size="sm" variant="ghost" onClick={onEdit}><Pencil />Change</Button>
                  <Button
                    size="sm"
                    variant="destructive-ghost"
                    disabled={remove.isPending}
                    onClick={async () => {
                      if (await confirm({ title: "Delete this handover?", body: "It goes for every watch. It can't be brought back.", yes: "Delete" })) remove.mutate();
                    }}
                  >
                    <Trash2 />Delete
                  </Button>
                </>
              )}
              {toRead && <Button size="sm" variant="outline" disabled={markRead.isPending} onClick={() => markRead.mutate()}><Check />Mark as read</Button>}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** A handover's lines. Under each: what it's about, whose it is and how long it's up for, or who did it. */
const Lines = ({ items }: { items: (Item & { from_watch?: string })[] }) => (
  <ul className="mt-1.5 space-y-2">
    {items.map((i) => {
      const under = [
        tagLabel(i.tag),
        i.from_watch && `From ${i.from_watch} Watch`,
        i.show_until && `Kept up until ${format(parseISO(i.show_until), "EEE d MMM")}`,
        i.done && `Done${i.done_by_name ? ` by ${i.done_by_name}` : ""}`,
      ].filter(Boolean).join(". ");
      return (
        <li key={i.id} className="text-sm">
          {i.text}
          {under && <span className="block text-[13px] text-muted-foreground">{under}</span>}
        </li>
      );
    })}
  </ul>
);

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
    {children}
  </div>
);

const Said = ({ children }: { children: ReactNode }) => <p className="mt-1 whitespace-pre-wrap text-sm">{children}</p>;
