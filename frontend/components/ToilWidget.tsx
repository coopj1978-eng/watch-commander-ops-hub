import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, Plus, X } from "lucide-react";
import { useAuth } from "@/App";
import { H4HSummary } from "@/components/FFH4HBalanceWidget";
import { DidntLoad } from "@/components/DidntLoad";
import { LogToilDialog } from "@/components/LogToilDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { useUserRole } from "@/lib/rbac";
import { toilNumber } from "@/lib/toil";
import { cn } from "@/lib/utils";

const shortDate = (d: string | Date) =>
  new Date(`${String(d).split("T")[0]}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const hoursWord = (n: number) => `${toilNumber(n)} ${Number(n) === 1 ? "hour" : "hours"}`;

/**
 * TOIL on the WC home. With `withH4H` it becomes the "My hours" card: TOIL
 * and the H4H balance side by side in one card (Dec 2026 — the two narrow
 * cards next to each other wrapped every line and never lined up).
 */
export default function ToilWidget({ withH4H = false }: { withH4H?: boolean }) {
  const { user } = useAuth();
  const userRole = useUserRole();
  const isManager = ["WC", "CC"].includes(userRole);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // Earned and used start again on 1 January; what's left carries over until it's taken.
  const year = new Date().getFullYear();
  const [adding, setAdding] = useState(false);

  const balanceQ = useQuery({
    queryKey: ["toil-balance", user?.id, year],
    queryFn: () => backend.toil.balance({ user_id: user!.id, year }),
    enabled: !!user?.id,
  });
  const myBalance = balanceQ.data?.balances?.[0];
  // Below zero: TOIL taken before its hours were added to the hub.
  const myHours = myBalance?.balance ?? 0;

  const entriesQ = useQuery({
    queryKey: ["toil-entries", user?.id],
    queryFn: () => backend.toil.list({ user_id: user!.id }),
    enabled: !!user?.id,
  });
  const recentEntries = (entriesQ.data?.entries ?? []).slice(0, 3);

  // What's waiting for a WC or CC, for the whole watch.
  const pendingQ = useQuery({
    queryKey: ["toil-pending", user?.watch_unit],
    queryFn: () => backend.toil.list({ watch_unit: user!.watch_unit!, status: "pending" }),
    enabled: !!user?.watch_unit && isManager,
  });
  const pending = pendingQ.data?.entries ?? [];

  const watchQ = useQuery({
    queryKey: ["toil-watch-balance", user?.watch_unit, year],
    queryFn: () => backend.toil.balance({ watch_unit: user!.watch_unit!, year }),
    enabled: !!user?.watch_unit && isManager,
  });
  const watchBalances = watchQ.data?.balances ?? [];
  // The rest of the card: the last few, what's waiting, and the watch's hours.
  const parts = [entriesQ, pendingQ, watchQ];

  const approveMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "approved" | "rejected" }) =>
      backend.toil.approve(id, { action }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
      queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
      queryClient.invalidateQueries({ queryKey: ["toil-pending"] });
      queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
      toast({ title: vars.action === "approved" ? "TOIL approved" : "TOIL rejected" });
    },
    onError: (err: any) => toast({ title: "That didn't save", description: err?.message ?? "Please try again.", variant: "destructive" }),
  });

  return (
    <>
      <Card className="@container">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-muted-foreground" />
            {withH4H ? "My hours" : "TOIL"}
          </CardTitle>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus />Add TOIL</Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Neutral; colour is kept for things that need doing. With H4H: two
              even halves when the card is wide enough. */}
          <div className={cn(withH4H && "grid gap-4 @[22rem]:grid-cols-2 @[22rem]:gap-0 @[22rem]:divide-x @[22rem]:divide-border/60")}>
            <div className={cn(withH4H && "@[22rem]:pr-4")}>
              {withH4H && <p className="mb-1 text-xs font-medium text-muted-foreground">TOIL</p>}
              {didntLoad(balanceQ) ? <DidntLoad what="Your hours" of={balanceQ} />
                : !balanceQ.data ? <p className="text-sm text-muted-foreground">Loading…</p>
                : (
                  <>
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className={cn("text-2xl font-semibold tabular-nums tracking-tight", myHours < 0 && "text-warning")}>{toilNumber(myHours)}</span>
                      <span className="text-sm text-muted-foreground">{myHours < 0 ? "hours" : myHours === 1 ? "hour to take" : "hours to take"}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {toilNumber(myBalance?.total_earned ?? 0)} earned and {toilNumber(myBalance?.total_spent ?? 0)} used in {year}
                    </p>
                  </>
                )}
              {(myBalance?.pending_earned ?? 0) > 0 && (
                <p className="mt-0.5 text-xs font-medium text-warning">{hoursWord(myBalance!.pending_earned)} waiting for approval</p>
              )}
            </div>
            {withH4H && (
              <div className="@[22rem]:pl-4">
                <p className="mb-1 text-xs font-medium text-muted-foreground">H4H</p>
                <H4HSummary />
              </div>
            )}
          </div>

          {/* Any WC or CC can approve any of them, their own included; who
              logged it and who approved it are both kept. */}
          {isManager && pending.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/5">
              <h3 className="px-3 pt-2.5 text-xs font-medium text-warning">Waiting for approval</h3>
              <ul className="divide-y divide-border/60">
                {pending.map((e) => (
                  <li key={e.id} className="flex items-center gap-2 py-2 pl-3 pr-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.user_name}</p>
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {hoursWord(e.hours)}{e.incident_date ? ` on ${shortDate(e.incident_date)}` : ""}{e.reason ? `, ${e.reason}` : ""}
                      </p>
                    </div>
                    <Button size="icon" variant="ghost" className="text-destructive hover:bg-red-500/10 hover:text-destructive" disabled={approveMutation.isPending} aria-label={`Reject ${e.user_name}'s ${hoursWord(e.hours)}`} title="Reject" onClick={() => approveMutation.mutate({ id: e.id, action: "rejected" })}><X /></Button>
                    <Button size="icon" variant="outline" className="text-success hover:text-success" disabled={approveMutation.isPending} aria-label={`Approve ${e.user_name}'s ${hoursWord(e.hours)}`} title="Approve" onClick={() => approveMutation.mutate({ id: e.id, action: "approved" })}><Check /></Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* One line a person: names cut short rather than wrapping, figures
              lined up on the right. */}
          {isManager && watchBalances.length > 0 && (
            <table className="w-full border-t border-border/60 text-sm">
              <caption className="sr-only">{user?.watch_unit} Watch's TOIL hours</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="pb-1.5 pt-3 text-left font-medium">{user?.watch_unit} Watch's TOIL</th>
                  <th scope="col" className="pb-1.5 pl-3 pt-3 text-right font-medium">Earned</th>
                  <th scope="col" className="pb-1.5 pl-3 pt-3 text-right font-medium">Used</th>
                  <th scope="col" className="pb-1.5 pl-3 pt-3 text-right font-medium">Left</th>
                </tr>
              </thead>
              <tbody>
                {watchBalances.map((b) => (
                  <tr key={b.user_id} className="border-t border-border/60">
                    <td className="w-full max-w-0 truncate py-1.5 pr-2" title={b.user_name}>{b.user_name}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums text-muted-foreground">{toilNumber(b.total_earned)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular-nums text-muted-foreground">{toilNumber(b.total_spent)}</td>
                    <td className={cn("whitespace-nowrap py-1.5 pl-3 text-right font-semibold tabular-nums", b.balance < 0 ? "text-warning" : b.balance === 0 && "text-muted-foreground")}>{toilNumber(b.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {recentEntries.length > 0 ? (
            <div className="border-t border-border/60 pt-3">
              <h3 className="text-xs font-medium text-muted-foreground">Your last few</h3>
              <ul className="mt-1.5 space-y-1.5 text-sm">
                {recentEntries.map((e) => (
                  <li key={e.id} className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate">{e.reason || (e.type === "spent" ? "Shift off" : "Hours earned")}</span>
                    {e.status === "pending" && <Badge variant="warning">Waiting</Badge>}
                    {e.status === "rejected" && <Badge variant="danger">Rejected</Badge>}
                    <span className={cn("shrink-0 font-semibold tabular-nums", e.status === "rejected" && "font-normal text-muted-foreground")}>
                      {e.type === "earned" ? "+" : "−"}{toilNumber(e.hours)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : balanceQ.data && entriesQ.data && !myBalance && (
            <p className="border-t border-border/60 pt-3 text-sm text-muted-foreground">
              Hours you earn by being held on, or at an incident past your finish, go here.
            </p>
          )}

          {didntLoad(...parts) && <DidntLoad what={isManager ? "Some of the watch's TOIL" : "Some of your TOIL"} of={parts} className="border-t border-border/60 pt-3" />}

          <div className="flex justify-end border-t border-border/60 pt-3">
            <Link to="/profile?tab=hours" className="tap text-xs text-muted-foreground hover:text-foreground">
              {withH4H ? "Your TOIL and H4H →" : "Your TOIL →"}
            </Link>
          </div>
        </CardContent>
      </Card>

      <LogToilDialog open={adding} onOpenChange={setAdding} canPick={isManager} />
    </>
  );
}
