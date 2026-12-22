import { useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { H4HSummary } from "@/components/FFH4HBalanceWidget";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import backend from "@/lib/backend";
import { toilNumber } from "@/lib/toil";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import {
  Clock, Plus, Check, X, Loader2, TrendingUp, TrendingDown, Hourglass,
} from "lucide-react";

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;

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
  // Earned/Used reset on 1 January; Available carries over until used.
  const year = new Date().getFullYear();

  const [earnOpen, setEarnOpen] = useState(false);
  const [earnHours, setEarnHours] = useState("1");
  const [earnReason, setEarnReason] = useState("");
  const [earnJobNumber, setEarnJobNumber] = useState("");
  const [earnDate, setEarnDate] = useState(new Date().toISOString().split("T")[0]);
  const [earnForAnother, setEarnForAnother] = useState(false);
  const [earnForWatch, setEarnForWatch] = useState("");
  const [earnForUserId, setEarnForUserId] = useState("");

  // Balance query
  const { data: balanceData } = useQuery({
    queryKey: ["toil-balance", user?.id, year],
    queryFn: () => backend.toil.balance({ user_id: user!.id, year }),
    enabled: !!user?.id,
  });
  const myBalance = balanceData?.balances?.[0];
  // Below zero: TOIL taken before its hours were added to the hub.
  const myHours = myBalance?.balance ?? 0;

  // Recent entries
  const { data: entriesData } = useQuery({
    queryKey: ["toil-entries", user?.id],
    queryFn: () => backend.toil.list({ user_id: user!.id }),
    enabled: !!user?.id,
  });
  const entries = entriesData?.entries ?? [];
  const recentEntries = entries.slice(0, 3);

  // Pending approvals (WC/CC only — for the whole watch)
  const { data: pendingData } = useQuery({
    queryKey: ["toil-pending", user?.watch_unit],
    queryFn: () => backend.toil.list({ watch_unit: user!.watch_unit!, status: "pending" }),
    enabled: !!user?.watch_unit && isManager,
  });
  const pending = pendingData?.entries ?? [];

  // Watch balances (WC/CC only)
  const { data: watchBalanceData } = useQuery({
    queryKey: ["toil-watch-balance", user?.watch_unit, year],
    queryFn: () => backend.toil.balance({ watch_unit: user!.watch_unit!, year }),
    enabled: !!user?.watch_unit && isManager,
  });
  const watchBalances = watchBalanceData?.balances ?? [];

  // Roster for "log for another"
  const { data: forRosterData } = useQuery({
    queryKey: ["crewing-roster", earnForWatch],
    queryFn: () => backend.crewing.roster({ watch: earnForWatch }),
    enabled: earnForAnother && !!earnForWatch,
  });
  const forRoster = forRosterData?.members ?? [];

  const earnMutation = useMutation({
    mutationFn: () => backend.toil.earn({
      hours: Number(earnHours),
      reason: earnReason.trim(),
      job_number: earnJobNumber.trim() || undefined,
      incident_date: `${earnDate}T00:00:00.000Z`,
      for_user_id: earnForAnother && earnForUserId ? earnForUserId : undefined,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
      queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
      queryClient.invalidateQueries({ queryKey: ["toil-pending"] });
      queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
      toast({
        title: "TOIL logged",
        description: "Submitted for approval — a WC or CC will be notified.",
      });
      setEarnOpen(false);
      setEarnHours("1");
      setEarnReason("");
      setEarnJobNumber("");
      setEarnForAnother(false);
      setEarnForWatch("");
      setEarnForUserId("");
    },
    onError: (err: any) => toast({ title: "Failed", description: err?.message ?? String(err), variant: "destructive" }),
  });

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
    onError: (err: any) => toast({ title: "Failed", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const fmt = (d: string) =>
    new Date(String(d).split("T")[0] + "T12:00:00").toLocaleDateString("en-GB", {
      day: "numeric", month: "short",
    });

  return (
    <>
      <Card className="@container">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <CardTitle className="text-sm font-semibold">
              {withH4H ? "My hours" : "TOIL"}
            </CardTitle>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEarnOpen(true)}
            className="h-7 text-xs gap-1"
          >
            <Plus className="h-3.5 w-3.5" /> Log TOIL
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Balance — neutral; colour is kept for things that need doing.
              With H4H: two even halves when the card is wide enough. */}
          <div className={cn(withH4H && "grid gap-4 @[22rem]:grid-cols-2 @[22rem]:gap-0 @[22rem]:divide-x @[22rem]:divide-border/60")}>
            <div className={cn(withH4H && "@[22rem]:pr-4")}>
              {withH4H && <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">TOIL</p>}
              <div className="flex items-baseline gap-2">
                <span className={cn("font-mono text-2xl font-semibold tabular-nums", myHours < 0 && "text-warning")}>{toilNumber(Math.abs(myHours))}h</span>
                <span className="text-sm text-muted-foreground">{myHours < 0 ? "short" : "available"}</span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {myBalance?.total_earned ?? 0}h earned · {myBalance?.total_spent ?? 0}h used in {year}
              </p>
              {(myBalance?.pending_earned ?? 0) > 0 && (
                <div className="mt-1 flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                  <Hourglass className="h-3.5 w-3.5" />
                  {myBalance!.pending_earned}h waiting for approval
                </div>
              )}
            </div>
            {withH4H && (
              <div className="@[22rem]:pl-4">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">H4H</p>
                <H4HSummary />
              </div>
            )}
          </div>

          {/* Pending approvals (WC/CC only). Any WC/CC can approve any
              pending entry, including ones they logged themselves —
              created_by + approved_by + activity log keep the audit
              trail. */}
          {isManager && pending.length > 0 && (
            <div className="border-t border-border pt-3 space-y-2">
              <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide">
                Awaiting Approval ({pending.length})
              </p>
              {pending.map(e => (
                <div key={e.id} className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/30 px-3 py-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-foreground">{e.user_name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {e.hours}hrs · {e.incident_date ? fmt(String(e.incident_date)) : "—"} · {e.reason}
                    </p>
                  </div>
                  <button
                    onClick={() => approveMutation.mutate({ id: e.id, action: "approved" })}
                    disabled={approveMutation.isPending}
                    className="shrink-0 h-7 w-7 rounded-lg flex items-center justify-center bg-emerald-100 text-emerald-600 hover:bg-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-400 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    title="Approve"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => approveMutation.mutate({ id: e.id, action: "rejected" })}
                    disabled={approveMutation.isPending}
                    className="shrink-0 h-7 w-7 rounded-lg flex items-center justify-center bg-red-100 text-red-500 hover:bg-red-200 dark:bg-red-900/50 dark:text-red-400 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    title="Reject"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Watch balances (WC/CC only): one line a person, names cut short
              rather than wrapping, numbers lined up on the right. */}
          {isManager && watchBalances.length > 0 && (
            <div className="border-t border-border pt-3">
              <table className="w-full text-xs">
                <caption className="mb-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Watch TOIL balances
                </caption>
                <thead>
                  <tr className="text-[11px] text-muted-foreground">
                    <th scope="col" className="pb-1 text-left font-medium">Name</th>
                    <th scope="col" className="pb-1 pl-3 text-right font-medium">Earned</th>
                    <th scope="col" className="pb-1 pl-3 text-right font-medium">Used</th>
                    <th scope="col" className="pb-1 pl-3 text-right font-medium">Left</th>
                  </tr>
                </thead>
                <tbody>
                  {watchBalances.map(b => (
                    <tr key={b.user_id} className="border-t border-border/50">
                      <td className="w-full max-w-0 truncate py-1.5 pr-2" title={b.user_name}>{b.user_name}</td>
                      <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums text-muted-foreground">{b.total_earned}h</td>
                      <td className="whitespace-nowrap py-1.5 pl-3 text-right font-mono tabular-nums text-muted-foreground">{b.total_spent}h</td>
                      <td className={cn("whitespace-nowrap py-1.5 pl-3 text-right font-mono font-semibold tabular-nums", b.balance < 0 ? "text-warning" : b.balance === 0 && "text-muted-foreground")}>{toilNumber(b.balance)}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Recent history */}
          {recentEntries.length > 0 && (
            <div className="border-t border-border pt-3 space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Recent
              </p>
              {recentEntries.map(e => (
                <div key={e.id} className="flex items-center justify-between text-xs px-1 py-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {e.type === "earned" ? (
                      <TrendingUp className="h-3 w-3 text-success shrink-0" />
                    ) : (
                      <TrendingDown className="h-3 w-3 text-blue-500 shrink-0" />
                    )}
                    <span className="text-muted-foreground truncate">{e.reason || (e.type === "spent" ? "Shift off" : "Hours earned")}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={e.type === "earned" ? "text-emerald-600 font-semibold" : "text-blue-600 font-semibold"}>
                      {e.type === "earned" ? "+" : "−"}{e.hours}h
                    </span>
                    {e.status === "pending" && <Badge variant="outline" className="text-[9px] px-1 py-0">pending</Badge>}
                    {e.status === "rejected" && <Badge variant="destructive" className="text-[9px] px-1 py-0">rejected</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!myBalance && recentEntries.length === 0 && (
            <div className="text-center py-3 text-muted-foreground">
              <Clock className="h-7 w-7 mx-auto mb-2 opacity-30" />
              <p className="text-xs">No TOIL recorded this year</p>
              <p className="text-xs text-muted-foreground/60 mt-0.5">Log hours earned from overtime or incident holdovers</p>
            </div>
          )}

          {withH4H && (
            <Link
              to="/profile"
              className="flex items-center justify-end border-t border-border/40 pt-3 text-xs text-muted-foreground transition-colors hover:text-brand pointer-coarse:min-h-11"
            >
              H4H ledger →
            </Link>
          )}
        </CardContent>
      </Card>

      {/* ── Earn TOIL dialog ── */}
      <Dialog open={earnOpen} onOpenChange={o => { if (!o) setEarnOpen(false); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-success" /> Log TOIL Hours
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Hours worked</Label>
              <Input aria-label="Hours worked"
                type="number"
                min="0.5"
                max="24"
                step="0.5"
                value={earnHours}
                onChange={e => setEarnHours(e.target.value)}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Date</Label>
              <Input aria-label="Date"
                type="date"
                value={earnDate}
                onChange={e => setEarnDate(e.target.value)}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Job Number</Label>
              <Input aria-label="Job number"
                placeholder="e.g. INC-2026-04821"
                value={earnJobNumber}
                onChange={e => setEarnJobNumber(e.target.value)}
                className="h-8 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Reason</Label>
              <Input aria-label="Reason"
                placeholder="e.g. Held up at incident — Maryhill Rd fire"
                value={earnReason}
                onChange={e => setEarnReason(e.target.value)}
                className="h-8 text-sm"
              />
            </div>

            {/* Log for another (WC/CC) */}
            {isManager && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={earnForAnother}
                    onChange={e => { setEarnForAnother(e.target.checked); setEarnForWatch(""); setEarnForUserId(""); }}
                    className="h-4 w-4 rounded border-border text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-medium text-muted-foreground">Log for another user</span>
                </label>

                {earnForAnother && (
                  <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                    <Select value={earnForWatch} onValueChange={v => { setEarnForWatch(v); setEarnForUserId(""); }}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Select watch…" />
                      </SelectTrigger>
                      <SelectContent>
                        {WATCHES.map(w => <SelectItem key={w} value={w}>{w} Watch</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {earnForWatch && (
                      <Select value={earnForUserId} onValueChange={setEarnForUserId}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Select person…" />
                        </SelectTrigger>
                        <SelectContent>
                          {forRoster.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}
              </div>
            )}

            <Button
              className="w-full bg-brand text-brand-foreground hover:bg-brand/90"
              disabled={!earnReason.trim() || !earnHours || Number(earnHours) <= 0 || earnMutation.isPending || (earnForAnother && !earnForUserId)}
              onClick={() => earnMutation.mutate()}
            >
              {earnMutation.isPending
                ? <><Loader2 className="h-4 w-4 animate-spin mr-2" /> Logging…</>
                : `Submit ${earnHours}hrs for Approval`
              }
            </Button>
            <p className="text-[11px] text-muted-foreground text-center">
              All TOIL entries need a WC or CC to authorise before they count.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
