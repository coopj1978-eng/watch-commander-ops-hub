import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { Check, ChevronDown, Circle, ClipboardList, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import type { handover } from "@/client";
import { cn } from "@/lib/utils";
import { useUserRole } from "@/lib/rbac";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { WatchDot } from "@/components/WatchBadge";
import { WATCHES } from "@/components/WatchPerson";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { jobsOn, tagLabel, type Item } from "@/lib/handoverLines";
import { OLD_BOXES, refreshHandovers, shiftWords, type Writing } from "./HandoverDialog";

const PAGE_SIZE = 20;

/** The handover notes, newest first. Each opens in place, and the newest is open to start with: it's what people come for. */
export function HandoverNotes({ canWrite, onWrite }: { canWrite: boolean; onWrite: (what: Writing) => void }) {
  const [watch, setWatch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  /** The one that's open. Until something's been tapped, the newest. */
  const [picked, setPicked] = useState<number | null>();
  const q = useQuery({
    queryKey: ["handovers", watch, limit],
    queryFn: () => backend.handover.list({ watch: watch || undefined, limit, offset: 0 }),
    // "Show more" adds to what's there; another watch starts again.
    placeholderData: (was, before) => (before?.queryKey[1] === watch ? was : undefined),
  });
  const notes = q.data?.handovers ?? [];
  const total = q.data?.total ?? 0;
  const open = picked === undefined ? notes[0]?.id : picked;

  return (
    <div className="space-y-5">
      {canWrite && <Button className="w-full md:hidden print:hidden" onClick={() => onWrite("new")}><Plus />New handover</Button>}

      <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label="Whose handovers">
        {["", ...WATCHES].map((w) => (
          <Chip key={w} on={watch === w} onClick={() => { setWatch(w); setLimit(PAGE_SIZE); setPicked(undefined); }}>
            {w && <WatchDot watch={w} size="sm" />}
            {w || "All watches"}
          </Chip>
        ))}
      </div>

      {q.isLoading ? (
        <Skeleton className="h-72 w-full rounded-2xl" />
      ) : q.isError ? (
        <p className="text-sm text-muted-foreground">
          The handover notes didn't load. <Button variant="link" className="h-auto p-0" onClick={() => q.refetch()}>Try again</Button>
        </p>
      ) : notes.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={watch ? `No handover notes from ${watch} Watch yet` : "No handover notes yet"}
          description="What needs doing and what the next watch should know, written before you go off."
        />
      ) : (
        <>
          <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card print:border-0 print:shadow-none">
            {notes.map((n) => (
              <NoteRow key={n.id} note={n} open={open === n.id} onToggle={() => setPicked(open === n.id ? null : n.id)} onEdit={() => onWrite(n)} />
            ))}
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

function NoteRow({ note: n, open, onToggle, onEdit }: { note: handover.Handover; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const { user } = useAuth();
  const role = useUserRole();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const canChange = role === "WC" || n.written_by_user_id === user?.id;
  const { jobs, done, left } = jobsOn(n.items);
  const info = n.items.filter((i) => i.kind === "info");
  const id = `handover-${n.id}`;
  // Saved again more than a minute after it was written.
  const edited = parseISO(n.updated_at).getTime() - parseISO(n.created_at).getTime() > 60_000;

  const remove = useMutation({
    mutationFn: () => backend.handover.deleteHandover(n.id),
    onSuccess: () => { refreshHandovers(queryClient); toast({ title: "Handover deleted" }); },
    onError: (e: Error) => toast({ title: "It wasn't deleted", description: e.message, variant: "destructive" }),
  });

  return (
    <li className="break-inside-avoid">
      <button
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
            {left > 0 ? <Badge variant="warning">{left} still to do</Badge> : done > 0 && <Badge variant="success">{done === 1 ? "Done" : `All ${done} done`}</Badge>}
          </span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {n.watch} Watch{n.next_watch && ` to ${n.next_watch} Watch`}{n.read_at ? `, read${n.read_by_name ? ` by ${n.read_by_name}` : ""}` : info.length > 0 && n.next_watch ? ", not read yet" : ""}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform print:hidden", open && "rotate-180")} />
      </button>

      {/* Closed ones are still here, out of sight: printing prints them all. */}
      <div id={id} className={cn("handover-card-body space-y-4 border-t border-border/60 bg-muted/30 px-4 py-4 sm:px-5 print:bg-transparent", !open && "hidden")}>
        {jobs.length > 0 && <Part title="Needs doing"><ul className="mt-1.5 space-y-2">{jobs.map((i) => <JobLine key={i.id} item={i} />)}</ul></Part>}
        {info.length > 0 && (
          <Part title="For info">
            <ul className="mt-1.5 space-y-2">
              {info.map((i) => (
                <li key={i.id} className="text-sm">
                  {i.text}
                  <Under words={[tagLabel(i.tag), i.show_until && `Every watch sees it until ${format(parseISO(i.show_until), "EEE d MMM")}`]} />
                </li>
              ))}
            </ul>
          </Part>
        )}
        {n.general_notes && <Part title="Anything else"><Said>{n.general_notes}</Said></Part>}
        {OLD_BOXES.map(([box, label]) => n[box] && <Part key={box} title={label}><Said>{n[box]}</Said></Part>)}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[13px] text-muted-foreground">
            By {n.written_by_name ?? "someone who has left"}, {formatDistanceToNowStrict(parseISO(n.created_at), { addSuffix: true })}{edited && `, changed ${format(parseISO(n.updated_at), "d MMM 'at' HH:mm")}`}
          </p>
          {canChange && (
            <div className="handover-card-actions ml-auto flex gap-1">
              <Button size="sm" variant="ghost" onClick={onEdit}><Pencil />Change</Button>
              <Button
                size="sm"
                variant="destructive-ghost"
                disabled={remove.isPending}
                onClick={async () => {
                  if (await confirm({ title: "Delete this handover?", body: `It goes for every watch${left > 0 ? `, and ${left === 1 ? "the job" : `the ${left} jobs`} still to do ${left === 1 ? "comes" : "come"} off the board` : ""}. It can't be brought back.`, yes: "Delete" })) remove.mutate();
                }}
              >
                <Trash2 />Delete
              </Button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** A job, and where its card on the board has got to. */
function JobLine({ item }: { item: Item }) {
  const done = item.task_status === "Done";
  const Mark = done ? Check : item.task_id ? Circle : Minus;
  return (
    <li className="flex items-start gap-2.5 text-sm">
      <Mark aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0", done ? "text-success" : "text-muted-foreground")} />
      <span className="min-w-0">
        {item.text}
        <Under words={[tagLabel(item.tag), done ? `Done${item.done_by_name ? ` by ${item.done_by_name}` : ""}` : item.task_id ? "On the board" : "Taken off the board"]} />
      </span>
    </li>
  );
}

const Under = ({ words }: { words: (string | false | undefined)[] }) => {
  const said = words.filter(Boolean).join(". ");
  return said ? <span className="block text-[13px] text-muted-foreground">{said}</span> : null;
};

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
    {children}
  </div>
);

const Said = ({ children }: { children: ReactNode }) => <p className="mt-1 whitespace-pre-wrap text-sm">{children}</p>;
