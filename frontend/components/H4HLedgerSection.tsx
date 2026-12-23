import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle2 } from "lucide-react";
import { didntLoad } from "@/lib/loads";
import { ukDate } from "@/lib/ukDate";

// Head for head on a profile: who owes whom a shift. Nothing owed either way
// is one quiet line, so a colour or a count here always means something.

interface Props {
  userId: string;
  /** Own profile only: a swap is settled by one of the two people in it. */
  canSettle?: boolean;
}

export default function H4HLedgerSection({ userId, canSettle = false }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const ledgerQ = useQuery({
    queryKey: ["h4h-ledger", userId],
    queryFn: () => backend.h4h.list({ user_id: userId, status: "pending" }),
    enabled: !!userId,
  });

  const settleMutation = useMutation({
    mutationFn: (id: number) => backend.h4h.settle(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["h4h-ledger", userId] });
      queryClient.invalidateQueries({ queryKey: ["h4h-balance", userId] });
      toast({ title: "H4H marked as settled" });
    },
    onError: () => toast({ title: "Couldn't settle it", description: "Check your connection and try again.", variant: "destructive" }),
  });

  const data = ledgerQ.data;
  const groups = [
    { key: "owed", title: canSettle ? "Owed to you" : "Owed to them", entries: data?.owed_to_me ?? [], who: "debtor_name" as const },
    { key: "owe", title: canSettle ? "You owe" : "They owe", entries: data?.i_owe ?? [], who: "creditor_name" as const },
  ].filter((g) => g.entries.length > 0);

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="px-4 py-4 sm:px-5">
        <h2 className="text-sm font-semibold">Head for Head</h2>
        {didntLoad(ledgerQ) ? (
          <DidntLoad what="The H4H shifts" of={ledgerQ} className="mt-1" />
        ) : !data ? (
          <Skeleton className="mt-2 h-5 w-56" />
        ) : groups.length === 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            All square. No H4H shifts outstanding.
          </p>
        )}
      </header>

      {groups.map((g) => (
        <div key={g.key} className="border-t border-border/60">
          <h3 className="px-4 pb-1 pt-3 text-xs font-medium text-muted-foreground sm:px-5">
            {g.title} <span className="tabular-nums">{g.entries.length}</span>
          </h3>
          <ul className="divide-y divide-border/60">
            {g.entries.map((entry) => (
              <li key={entry.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{entry[g.who]}</p>
                  <p className="text-xs text-muted-foreground">For the shift on {ukDate(`${entry.shift_date}T12:00:00`)}</p>
                </div>
                {canSettle && (
                  <Button size="sm" variant="outline" className="shrink-0" disabled={settleMutation.isPending} onClick={() => settleMutation.mutate(entry.id)}>
                    Settled
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
