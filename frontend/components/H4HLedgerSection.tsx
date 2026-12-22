import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeftRight, CheckCircle2, Clock, Users } from "lucide-react";

interface Props {
  userId: string;
  /** Own profile only — a swap is settled by one of the two people in it. */
  canSettle?: boolean;
}

const fmt = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });

export default function H4HLedgerSection({ userId, canSettle = false }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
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
    onError: () => toast({ title: "Failed to settle", variant: "destructive" }),
  });

  const owedToMe = data?.owed_to_me ?? [];
  const iOwe     = data?.i_owe     ?? [];
  const total    = owedToMe.length + iOwe.length;

  if (isLoading) {
    return (
      <div className="py-6 text-center text-sm text-muted-foreground">Loading H4H balance…</div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary badges */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowLeftRight className="h-4 w-4" />
          <span className="font-medium text-foreground">H4H Balance</span>
        </div>
        <Badge variant="success">
          {owedToMe.length} owed to {canSettle ? "you" : "them"}
        </Badge>
        <Badge variant="warning">
          {iOwe.length} outstanding
        </Badge>
      </div>

      {total === 0 ? (
        <div className="flex flex-col items-center py-8 text-muted-foreground gap-2">
          <CheckCircle2 className="h-8 w-8 text-success opacity-60" />
          <p className="text-sm font-medium">All square — no outstanding H4H shifts</p>
        </div>
      ) : (
        <div className="space-y-4">

          {/* Owed to this person */}
          {owedToMe.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                Owed to {canSettle ? "you" : "them"} ({owedToMe.length})
              </p>
              <div className="space-y-2">
                {owedToMe.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Users className="h-4 w-4 text-success shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{entry.debtor_name}</p>
                        <p className="text-xs text-muted-foreground">
                          Covered shift on {fmt(entry.shift_date)}
                        </p>
                      </div>
                    </div>
                    {canSettle && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs shrink-0 border-emerald-500/30 text-success hover:bg-emerald-500/10"
                        disabled={settleMutation.isPending}
                        onClick={() => settleMutation.mutate(entry.id)}
                      >
                        Settled
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* This person owes */}
          {iOwe.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-warning" />
                {canSettle ? "You owe" : "They owe"} ({iOwe.length})
              </p>
              <div className="space-y-2">
                {iOwe.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Users className="h-4 w-4 text-warning shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{entry.creditor_name}</p>
                        <p className="text-xs text-muted-foreground">
                          They covered on {fmt(entry.shift_date)}
                        </p>
                      </div>
                    </div>
                    {canSettle && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs shrink-0 border-amber-500/30 text-warning hover:bg-amber-500/10"
                        disabled={settleMutation.isPending}
                        onClick={() => settleMutation.mutate(entry.id)}
                      >
                        Settled
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
