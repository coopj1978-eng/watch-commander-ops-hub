import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { DidntLoad } from "@/components/DidntLoad";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeftRight, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";

// Your H4H (hour for hour) balance: shifts owed to you and shifts you owe.
// H4HSummary is the body on its own, so the Home "My hours" card can sit it
// beside the TOIL balance (Dec 2026: the two narrow cards side by side wrapped
// "All square — no H4H shifts outstanding" over three lines).

export function H4HSummary() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["h4h-balance", user?.id],
    queryFn: () => backend.h4h.list({ user_id: user!.id, status: "pending" }),
    enabled: !!user?.id,
  });
  const { data } = q;

  const owedToMe = data?.owed_to_me ?? [];
  const iOwe = data?.i_owe ?? [];

  if (didntLoad(q)) return <DidntLoad what="Your swaps" of={q} />;
  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>;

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

  const names = (list: string[]) => list.slice(0, 3).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
  const rows = [
    { count: iOwe.length, words: "you owe", who: `To ${names(iOwe.map((e) => e.creditor_name))}` },
    { count: owedToMe.length, words: "owed to you", who: `By ${names(owedToMe.map((e) => e.debtor_name))}` },
  ].filter((r) => r.count > 0);

  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.words}>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl font-semibold tabular-nums tracking-tight">{r.count}</span>
            <span className="text-sm text-muted-foreground">{r.count === 1 ? "shift" : "shifts"} {r.words}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{r.who}</p>
        </li>
      ))}
    </ul>
  );
}

/** H4H on its own, for a Home with the TOIL card switched off. */
export default function FFH4HBalanceWidget() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <ArrowLeftRight className="h-4 w-4 text-muted-foreground" />
          H4H
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <H4HSummary />
        <Link to="/profile?tab=hours" className="tap text-xs text-muted-foreground hover:text-foreground">All your swaps →</Link>
      </CardContent>
    </Card>
  );
}
