import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeftRight, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";

// Your H4H (hour for hour) balance: shifts owed to you and shifts you owe.
// H4HSummary is the body on its own, so the Home "My hours" card can sit it
// beside the TOIL balance (Dec 2026: the two narrow cards side by side wrapped
// "All square — no H4H shifts outstanding" over three lines).

export function H4HSummary() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["h4h-balance", user?.id],
    queryFn: () => backend.h4h.list({ user_id: user!.id, status: "pending" }),
    enabled: !!user?.id,
  });

  const owedToMe = data?.owed_to_me ?? [];
  const iOwe = data?.i_owe ?? [];

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (owedToMe.length + iOwe.length === 0) {
    return (
      <div className="flex items-start gap-2">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-sm font-medium">All square</p>
          <p className="text-xs text-muted-foreground">No H4H shifts outstanding</p>
        </div>
      </div>
    );
  }

  const names = (list: typeof iOwe, pick: (e: (typeof iOwe)[number]) => string) =>
    list.slice(0, 3).map(pick).join(", ") + (list.length > 3 ? ` +${list.length - 3} more` : "");

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-2 dark:border-green-800 dark:bg-green-950/40">
          <p className="font-mono text-2xl font-semibold tabular-nums text-green-700 dark:text-green-400">{owedToMe.length}</p>
          <p className="text-xs font-medium text-green-700 dark:text-green-400">Owed to you</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-950/40">
          <p className="font-mono text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">{iOwe.length}</p>
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">You owe</p>
        </div>
      </div>
      {owedToMe.length > 0 && (
        <p className="truncate text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Owes you:</span> {names(owedToMe, (e) => e.debtor_name)}
        </p>
      )}
      {iOwe.length > 0 && (
        <p className="truncate text-xs text-muted-foreground">
          <span className="font-medium text-foreground">You owe:</span> {names(iOwe, (e) => e.creditor_name)}
        </p>
      )}
    </div>
  );
}

export default function FFH4HBalanceWidget() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <ArrowLeftRight className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            H4H Balance
          </CardTitle>
        </div>
      </CardHeader>

      <CardContent>
        <H4HSummary />
        <Link
          to="/profile"
          className="flex items-center justify-end gap-1 mt-3 pt-3 pointer-coarse:min-h-11 border-t border-border/40 text-xs text-muted-foreground hover:text-brand transition-colors"
        >
          View full ledger →
        </Link>
      </CardContent>
    </Card>
  );
}
