import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Check } from "lucide-react";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import { tagLabel } from "@/lib/handoverLines";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";

const day = (iso: string) => format(parseISO(iso), "EEE d MMM");

/**
 * What the watch before wanted this one to know, on the Tasks page: there
 * until someone on the watch marks it read, or until the date a line is kept
 * up for. Nothing to say, nothing shown.
 */
export function NotesToRead({ watch }: { watch: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["handover-notes", watch],
    queryFn: () => backend.handover.boardNotes({ watch }),
    refetchInterval: 60_000,
  });
  const markRead = useMutation({
    mutationFn: (id: number) => backend.handover.markRead(id, { watch }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["handover-notes"] });
      queryClient.invalidateQueries({ queryKey: ["handovers"] });
    },
    onError: (e: Error) => toast({ title: "It wasn't marked as read", description: e.message, variant: "destructive" }),
  });
  const notes = q.data?.notes ?? [];

  if (q.isError && !q.data) {
    return (
      <p className="text-sm text-muted-foreground">
        The handover notes didn't load. <Button variant="link" className="h-auto p-0" onClick={() => q.refetch()}>Try again</Button>
      </p>
    );
  }
  if (notes.length === 0) return null;
  return (
    <section aria-label="Handover notes" className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      {notes.map((n) => (
        <div key={n.handover_id} className="flex gap-3 px-4 py-3.5 sm:px-5">
          <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.unread && "bg-brand")} />
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">Handover from {n.from_watch} Watch{n.unread && <span className="sr-only">, not read yet</span>}</h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {day(n.shift_date)}, {n.shift_type.toLowerCase()} shift{n.written_by_name && `, by ${n.written_by_name}`}
              </p>
            </div>
            <ul className="mt-2.5 basis-full space-y-2 sm:order-1">
              {n.items.map((i) => {
                const under = [tagLabel(i.tag), i.show_until && `Up until ${day(i.show_until)}`].filter(Boolean).join(". ");
                return (
                  <li key={i.id} className="text-sm">
                    {i.text}
                    {under && <span className="block text-[13px] text-muted-foreground">{under}</span>}
                  </li>
                );
              })}
            </ul>
            {/* After the lines on a phone; beside the heading on a computer. */}
            {n.unread && (
              <Button size="sm" variant="outline" className="max-sm:mt-3" disabled={markRead.isPending} onClick={() => markRead.mutate(n.handover_id)}>
                <Check />Mark as read
              </Button>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
