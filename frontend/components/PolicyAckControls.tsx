import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import backend from "@/lib/backend";
import { docTitle } from "@/lib/docTitle";
import { didntLoad } from "@/lib/loads";
import { DidntLoad } from "@/components/DidntLoad";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCheck, CircleCheck, CircleDashed } from "lucide-react";
import type { policy } from "@/client";

// Some documents must be read by everyone: the crew confirm they have, and a
// WC or CC can see who. These are the pieces the Documents page uses for it.

/** The two things people do about it: confirm you've read it, or (WC) ask everyone to. */
export function usePolicyAck(doc: policy.PolicyDoc) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["policies"] });
    queryClient.invalidateQueries({ queryKey: ["policy-stats", doc.id] });
    queryClient.invalidateQueries({ queryKey: ["policy-acks-tile"] });
  };
  const failed = (e: unknown) =>
    toast({ title: "Couldn't save that", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });

  const confirmRead = useMutation({
    mutationFn: () => backend.policy.acknowledge(doc.id),
    onSuccess: () => { refresh(); toast({ title: "Marked as read", description: docTitle(doc.title) }); },
    onError: failed,
  });
  const setRequired = useMutation({
    mutationFn: (next: boolean) => backend.policy.setRequiresAck(doc.id, { requires_ack: next }),
    onSuccess: (_, next) => { refresh(); toast({ title: next ? "Everyone is asked to read it" : "No longer asking everyone to read it", description: docTitle(doc.title) }); },
    onError: failed,
  });
  return { confirmRead, setRequired };
}

/** "Read by you", or the button to say you have. Nothing for a document nobody is asked to read. */
export function PolicyReadStatus({ doc, onConfirm, busy }: { doc: policy.PolicyDoc; onConfirm: () => void; busy: boolean }) {
  if (doc.is_acknowledged) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />You've read this
      </span>
    );
  }
  if (!doc.requires_ack) return null;
  return (
    <Button size="sm" onClick={onConfirm} disabled={busy}>
      <CheckCheck />I've read and understood this
    </Button>
  );
}

/** Who has read it, name by name. */
export function PolicyAckReceipts({ id }: { id: number }) {
  const q = useQuery({
    queryKey: ["policy-stats", id],
    queryFn: () => backend.policy.getStats(id),
    staleTime: 30_000,
  });

  if (didntLoad(q)) return <DidntLoad what="Who has read it" of={q} className="text-xs" />;
  if (!q.data) {
    return (
      <div className="space-y-1.5">
        {[...Array(3)].map((_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }

  const { policy: p, audience } = q.data;

  const pct =
    p.audience_count && p.audience_count > 0
      ? Math.round(((p.acknowledged_count ?? 0) / p.audience_count) * 100)
      : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <h3 className="font-medium">Who has read it</h3>
        <span className="tabular-nums text-muted-foreground">
          {p.acknowledged_count ?? 0} of {p.audience_count ?? 0} ({pct}%)
        </span>
      </div>
      <ul className="divide-y divide-border/60 border rounded-lg overflow-hidden max-h-72 overflow-y-auto">
        {audience.map((a) => {
          const acked = !!a.acknowledged_at;
          return (
            <li
              key={a.user_id}
              className="flex items-center gap-3 px-3 py-1.5 text-xs"
            >
              {acked ? (
                <CircleCheck className="h-3.5 w-3.5 text-success shrink-0" />
              ) : (
                <CircleDashed className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="flex-1 min-w-0 truncate font-medium">
                {a.name}
              </span>
              {a.rank && (
                <span className="text-muted-foreground shrink-0">{a.rank}</span>
              )}
              {a.watch_unit && (
                <span className="text-muted-foreground shrink-0">
                  {a.watch_unit}
                </span>
              )}
              <span className="min-w-[92px] shrink-0 text-right tabular-nums text-muted-foreground">
                {acked
                  ? format(parseISO(a.acknowledged_at!), "d MMM, HH:mm")
                  : "Not yet"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
