import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import backend from "@/lib/backend";
import { toilNumber } from "@/lib/toil";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Check, Clock, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { ukDate } from "@/lib/ukDate";
import { refreshCalendar } from "@/lib/calendarQueries";
import { cn } from "@/lib/utils";

// ──────────────────────────────────────────────────────────────────────────────
// ProfileToilSection
//
// Renders inside the /people/:userId profile page (and /profile for "me").
// Visibility + edit are gated to: the profile owner OR any WC/CC.
//
// Header summary (earned / used / available / pending) wraps the existing
// /toil/balance endpoint; full ledger uses /toil. Both already accept a
// `user_id` filter so no backend changes are needed.
//
// "Add hours" button:
//   • Owner viewing their own profile → posts WITHOUT for_user_id (FF logs
//     go pending, WC/CC self-logs auto-approve — same as the dashboard
//     widget behaviour).
//   • WC/CC viewing someone else's profile → posts with for_user_id, which
//     the backend auto-approves because the caller is a manager.
//
// WC/CC also see inline approve / reject buttons on any pending entries
// for this user — keeps the approval flow available without bouncing the
// WC back to the dashboard widget.
// ──────────────────────────────────────────────────────────────────────────────

export interface ProfileToilSectionProps {
  /** The user_id whose profile is being shown — NOT necessarily the caller. */
  profileUserId: string;
  /** Display name — shown in the dialog as "Logging X hrs for Jane". */
  profileName?: string;
}

export function ProfileToilSection({
  profileUserId,
  profileName,
}: ProfileToilSectionProps) {
  const { user } = useAuth();
  const role = useUserRole();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  // Available carries over until used; earned/used this year reset 1 January.
  const year = new Date().getFullYear();

  const isOwn = user?.id === profileUserId;
  const isManager = role === "WC" || role === "CC";
  // The component itself shouldn't render if neither true — the parent
  // already guards on this, but belt-and-braces in case of misuse.
  const canView = isOwn || isManager;
  const canAdd = isOwn || isManager;

  const balanceQ = useQuery({
    queryKey: ["toil-balance", profileUserId, year],
    queryFn: () =>
      backend.toil.balance({ user_id: profileUserId, year }),
    enabled: canView,
  });
  const balance = balanceQ.data?.balances?.[0];
  const left = balance?.balance ?? 0;

  const entriesQ = useQuery({
    // Every year, so the ledger's running balance matches "Available".
    queryKey: ["toil-entries", profileUserId],
    queryFn: () =>
      backend.toil.list({ user_id: profileUserId }),
    enabled: canView,
  });
  const entries = entriesQ.data?.entries ?? [];

  const [addOpen, setAddOpen] = useState(false);

  const approveMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: "approved" | "rejected";
    }) => backend.toil.approve(id, { action }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
      queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
      queryClient.invalidateQueries({ queryKey: ["toil-pending"] });
      queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
      toast({
        title: vars.action === "approved" ? "TOIL approved" : "TOIL rejected",
      });
    },
    onError: (err: any) =>
      toast({
        title: "Failed",
        description: err?.message ?? String(err),
        variant: "destructive",
      }),
  });

  // Edit + delete invalidate the same caches as approve so balances + ledgers
  // refresh wherever they're shown (profile + dashboard widget).
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
    queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
    queryClient.invalidateQueries({ queryKey: ["toil-pending"] });
    queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
    // Deleting a booked TOIL shift also removes its adjustment + calendar
    // events, so the rota-facing views need refreshing too.
    queryClient.invalidateQueries({ queryKey: ["shift-adjustments"] });
    queryClient.invalidateQueries({ queryKey: ["shift-adjustments-mine"] });
    queryClient.invalidateQueries({ queryKey: ["shift-adjustments-for-profile"] });
    queryClient.invalidateQueries({ queryKey: ["crewing-roster"] });
    refreshCalendar(queryClient);
  };

  const updateMutation = useMutation({
    mutationFn: (vars: {
      id: number;
      hours?: number;
      reason?: string;
      job_number?: string | null;
      incident_date?: string | null;
    }) => (backend.toil as any).update(vars.id, {
      hours: vars.hours,
      reason: vars.reason,
      job_number: vars.job_number,
      incident_date: vars.incident_date,
    }),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "TOIL entry updated" });
    },
    onError: (err: any) =>
      toast({
        title: "Failed to update",
        description: err?.message ?? String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => (backend.toil as any).deleteEntry(id),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "TOIL entry deleted" });
    },
    onError: (err: any) =>
      toast({
        title: "Failed to delete",
        description: err?.message ?? String(err),
        variant: "destructive",
      }),
  });

  if (!canView) {
    // Guard for misuse — parent should already hide the tab. Render a
    // permission-denied placeholder rather than empty space.
    return (
      <p className="rounded-2xl border border-border/70 bg-card px-4 py-6 text-center text-sm text-muted-foreground shadow-card">
        Only they and a Watch or Crew Commander can see this.
      </p>
    );
  }

  // ── Build the running-balance ledger ───────────────────────────────────────
  // The "Available" headline = approved earned − spent. We compute a running
  // balance per row by walking the chronologically-ordered list of effective
  // transactions (approved earned + spent), then display newest-first with
  // each row's stored balance attached. Pending earned + rejected entries
  // don't affect the running total — pending sits in its own section above
  // the ledger; rejected rows are shown but flagged as not counted.
  const sortedAsc = [...entries].sort((a, b) => {
    const aDate = a.incident_date ? new Date(a.incident_date) : new Date(a.created_at);
    const bDate = b.incident_date ? new Date(b.incident_date) : new Date(b.created_at);
    if (aDate.getTime() !== bDate.getTime()) {
      return aDate.getTime() - bDate.getTime();
    }
    // Stable secondary sort by id so two same-day entries always show in
    // creation order.
    return a.id - b.id;
  });

  let running = 0;
  const balancesById = new Map<number, number>();
  for (const e of sortedAsc) {
    if (e.status === "approved" && e.type === "earned") {
      running += Number(e.hours);
    } else if (e.type === "spent") {
      // Spent entries don't have a "status" — they're recorded once the
      // shift adjustment commits — but treat any non-rejected spent row
      // as a real movement. We sum all of them.
      running -= Number(e.hours);
    }
    // Round away float drift (16.15 - 8 = 8.149999… in JS).
    running = Math.round(running * 100) / 100;
    balancesById.set(e.id, running);
  }

  const ledgerRows = [...entries].sort((a, b) => {
    const aDate = a.incident_date ? new Date(a.incident_date) : new Date(a.created_at);
    const bDate = b.incident_date ? new Date(b.incident_date) : new Date(b.created_at);
    if (aDate.getTime() !== bDate.getTime()) {
      return bDate.getTime() - aDate.getTime();
    }
    return b.id - a.id;
  });

  const pendingEntries = entries.filter((e) => e.status === "pending");

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        {/* ── What they have to take ──────────────────────────────────────
              The one figure people come here for. */}
        <header className="flex items-start justify-between gap-3 px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold">TOIL</h2>
            {balanceQ.isLoading ? (
              <Skeleton className="mt-2 h-8 w-32" />
            ) : (
              <p className="mt-1 flex items-baseline gap-2">
                <span className={cn("text-3xl font-semibold tabular-nums tracking-tight", left < 0 && "text-warning")}>{toilNumber(left)}</span>
                <span className="text-sm text-muted-foreground">{left < 0 ? "hours" : "hours to take"}</span>
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {balance?.total_earned ?? 0} earned and {balance?.total_spent ?? 0} used in {year}
              {(balance?.pending_earned ?? 0) > 0 && <span className="font-medium text-warning">, {balance!.pending_earned} waiting for approval</span>}
            </p>
            {left < 0 && <p className="mt-1 max-w-prose text-xs text-warning">More TOIL has been taken than there are hours on the hub. Add the hours earned to put it right.</p>}
          </div>
          {canAdd && <Button size="sm" onClick={() => setAddOpen(true)}><Plus />Add hours</Button>}
        </header>

        {/* ── Waiting for approval ───────────────────────────────────────
              Any WC/CC can approve or reject, including what they logged
              themselves. Who logged and who approved it are both kept. */}
        {pendingEntries.length > 0 && (
          <div className="border-t border-border/60 bg-amber-500/5">
            <h3 className="px-4 pb-1 pt-3 text-xs font-medium text-warning sm:px-5">Waiting for approval</h3>
            <ul className="divide-y divide-border/60">
              {pendingEntries.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm"><span className="font-medium tabular-nums">{e.hours} hours</span>{e.reason && `, ${e.reason}`}</p>
                    <p className="text-xs text-muted-foreground">
                      {e.incident_date ? `Incident ${ukDate(e.incident_date)}` : `Logged ${ukDate(e.created_at)}`}
                      {e.job_number ? `, job ${e.job_number}` : ""}
                    </p>
                  </div>
                  {isManager && (
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" variant="outline" disabled={approveMutation.isPending} onClick={() => approveMutation.mutate({ id: e.id, action: "rejected" })}>Reject</Button>
                      <Button size="sm" disabled={approveMutation.isPending} onClick={() => approveMutation.mutate({ id: e.id, action: "approved" })}><Check />Approve</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ── The record ─────────────────────────────────────────────────
              Like a bank statement: what, when, who approved it, and what
              was left after it. Rejected and waiting rows are listed but
              don't count. On a phone each line stacks, so nothing runs off
              the side. */}
        {entriesQ.isLoading ? (
          <div className="space-y-2 border-t border-border/60 p-4">
            {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : ledgerRows.length === 0 ? (
          <EmptyState variant="plain" icon={Clock} title="No TOIL recorded yet" className="border-t border-border/60" />
        ) : (
          <table className="w-full border-t border-border/60 text-sm max-sm:block">
            <thead className="max-sm:sr-only">
              <tr className="border-b border-border/60 text-xs text-muted-foreground">
                <th scope="col" className="py-2 pl-5 pr-3 text-left font-medium">Date</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Reason</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Job number</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Approved by</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Hours</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Left after</th>
                <th scope="col" className="w-24 py-2 pl-3 pr-3"><span className="sr-only">Change</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 max-sm:block">
              {ledgerRows.map((e) => (
                <LedgerRow
                  key={e.id}
                  entry={e}
                  balanceAfter={balancesById.get(e.id)}
                  // Whoever logged it, or a WC/CC.
                  canManage={e.created_by === user?.id || isManager}
                  onUpdate={(payload) => updateMutation.mutate({ id: e.id, ...payload })}
                  onDelete={async () => {
                    const isBooking = e.type === "spent" && !!e.shift_adjustment_id;
                    if (await confirm({
                      title: isBooking ? "Delete this TOIL shift?" : `Delete these ${e.hours} hours?`,
                      body: isBooking
                        ? `It's a booked shift off. The ${e.hours} hours are given back, and the booking comes off the calendar and the crewing board.`
                        : "They come off the record and can't be brought back.",
                      yes: "Delete",
                    })) deleteMutation.mutate(e.id);
                  }}
                  saving={updateMutation.isPending || deleteMutation.isPending}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>

      <AddHoursDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        profileUserId={profileUserId}
        profileName={profileName}
        isOwn={isOwn}
        isManager={isManager}
      />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LedgerRow: one line of the record. Earned is +, used is −; a rejected or
// waiting line says so and doesn't change what's left. Whoever may change it
// gets Edit (which opens a small form in the row) and Delete.
// ─────────────────────────────────────────────────────────────────────────────
function LedgerRow({
  entry,
  balanceAfter,
  canManage,
  onUpdate,
  onDelete,
  saving,
}: {
  entry: any;
  balanceAfter: number | undefined;
  canManage: boolean;
  onUpdate: (payload: {
    hours?: number;
    reason?: string;
    job_number?: string | null;
    incident_date?: string | null;
  }) => void;
  onDelete: () => void;
  saving: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [editHours, setEditHours] = useState<string>(String(entry.hours));
  const [editReason, setEditReason] = useState<string>(entry.reason ?? "");
  const [editJob, setEditJob] = useState<string>(entry.job_number ?? "");
  const [editDate, setEditDate] = useState<string>(
    entry.incident_date
      ? String(entry.incident_date).split("T")[0]
      : String(entry.created_at).split("T")[0]
  );

  const isEarned = entry.type === "earned";
  // Hours/date of a booked TOIL shift belong to the shift adjustment.
  const isBooking = entry.type === "spent" && !!entry.shift_adjustment_id;
  const isPending = entry.status === "pending";
  const isRejected = entry.status === "rejected";
  const counts = (isEarned && entry.status === "approved") || entry.type === "spent";

  const dateStr = ukDate(entry.incident_date ?? entry.created_at);
  const approvedOn = entry.status === "approved" && entry.approved_at ? ukDate(entry.approved_at) : null;
  const approved = [entry.approved_by_name, approvedOn].filter(Boolean).join(", ");

  const startEdit = () => {
    setEditHours(String(entry.hours));
    setEditReason(entry.reason ?? "");
    setEditJob(entry.job_number ?? "");
    setEditDate(
      entry.incident_date
        ? String(entry.incident_date).split("T")[0]
        : String(entry.created_at).split("T")[0]
    );
    setEditing(true);
  };

  const saveEdit = () => {
    const hoursNum = Number(editHours);
    if (!Number.isFinite(hoursNum) || hoursNum <= 0) return;
    onUpdate({
      hours: hoursNum,
      reason: editReason.trim() || undefined,
      job_number: editJob.trim() || null,
      incident_date: editDate || null,
    });
    setEditing(false);
  };

  const id = `toil-${entry.id}`;
  if (editing) {
    return (
      <tr className="bg-brand-soft/50 max-sm:block">
        <td colSpan={7} className="px-4 py-4 max-sm:block sm:px-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_10rem_6rem]">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-date`}>Date</Label>
              <Input id={`${id}-date`} type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
            </div>
            <div className="space-y-1.5 max-sm:order-first max-sm:col-span-2">
              <Label htmlFor={`${id}-reason`}>Reason</Label>
              <Input id={`${id}-reason`} value={editReason} onChange={(e) => setEditReason(e.target.value)} />
            </div>
            <div className="space-y-1.5 max-sm:order-last max-sm:col-span-2">
              <Label htmlFor={`${id}-job`}>Job number <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id={`${id}-job`} value={editJob} onChange={(e) => setEditJob(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-hours`}>Hours</Label>
              <Input id={`${id}-hours`} type="number" inputMode="decimal" min="0.5" step="0.5" value={editHours} onChange={(e) => setEditHours(e.target.value)} />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <p className="mr-auto text-xs text-muted-foreground">Who approved it, and when, stays as it is.</p>
            <Button size="sm" variant="outline" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={saveEdit}><Check />Save</Button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="align-top max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-4 max-sm:py-3">
      <td className="whitespace-nowrap py-3 pl-5 pr-3 text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:p-0 max-sm:text-xs">{dateStr}</td>
      <td className="px-3 py-3 max-sm:col-start-1 max-sm:row-start-1 max-sm:p-0 max-sm:font-medium">
        <span className={isRejected ? "text-muted-foreground" : ""}>{entry.reason || (isEarned ? "Hours earned" : "Shift off")}</span>
        {isPending && <Badge variant="warning" className="ml-2">Waiting</Badge>}
        {isRejected && <Badge variant="danger" className="ml-2">Rejected</Badge>}
      </td>
      <td className={cn("whitespace-nowrap px-3 py-3 text-muted-foreground max-sm:col-start-1 max-sm:p-0 max-sm:text-xs", !entry.job_number && "max-sm:hidden")}>
        <span className="sm:hidden">Job </span>{entry.job_number}
      </td>
      <td className={cn("px-3 py-3 text-muted-foreground max-sm:col-start-1 max-sm:p-0 max-sm:text-xs", !approved && "max-sm:hidden")}>
        <span className="sm:hidden">Approved by </span>{approved}
      </td>
      <td className={cn("whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums max-sm:col-start-2 max-sm:row-start-1 max-sm:p-0", isRejected && "font-normal text-muted-foreground")}>
        {isEarned ? "+" : "−"}{entry.hours}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums max-sm:col-start-2 max-sm:row-start-2 max-sm:p-0 max-sm:text-xs max-sm:text-muted-foreground">
        {counts && <><span className={cn((balanceAfter ?? 0) < 0 && "text-warning")}>{toilNumber(balanceAfter ?? 0)}</span><span className="sm:hidden"> left</span></>}
      </td>
      <td className="py-1.5 pl-3 pr-3 max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-3 max-sm:-mr-2 max-sm:self-end max-sm:p-0">
        {canManage && (
          <span className="flex justify-end">
            {/* A booked shift's hours and date belong to the booking. */}
            {!isBooking && (
              <Button variant="ghost" size="icon" className="text-muted-foreground" disabled={saving} onClick={startEdit} aria-label={`Edit ${entry.hours} hours on ${dateStr}`}><Pencil /></Button>
            )}
            <Button variant="ghost" size="icon" className="text-muted-foreground hover:bg-red-500/10 hover:text-destructive" disabled={saving} onClick={onDelete} aria-label={`Delete ${entry.hours} hours on ${dateStr}`}><Trash2 /></Button>
          </span>
        )}
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Add Hours dialog
// ─────────────────────────────────────────────────────────────────────────────
function AddHoursDialog({
  open,
  onOpenChange,
  profileUserId,
  profileName,
  isOwn,
  isManager,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileUserId: string;
  profileName?: string;
  isOwn: boolean;
  isManager: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [hours, setHours] = useState("1");
  const [reason, setReason] = useState("");
  const [jobNumber, setJobNumber] = useState("");
  const [incidentDate, setIncidentDate] = useState(
    new Date().toISOString().split("T")[0]
  );

  const mutation = useMutation({
    mutationFn: () =>
      backend.toil.earn({
        hours: Number(hours),
        reason: reason.trim(),
        job_number: jobNumber.trim() || undefined,
        incident_date: `${incidentDate}T00:00:00.000Z`,
        // Only set for_user_id when logging for someone else. WC/CC
        // logging on their OWN profile leaves this undefined; the
        // backend handles it identically.
        for_user_id: !isOwn ? profileUserId : undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
      queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
      queryClient.invalidateQueries({ queryKey: ["toil-pending"] });
      queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
      toast({
        title: "TOIL logged",
        description:
          "Sent for approval. A WC or CC will be told.",
      });
      // Reset and close
      setHours("1");
      setReason("");
      setJobNumber("");
      setIncidentDate(new Date().toISOString().split("T")[0]);
      onOpenChange(false);
    },
    onError: (err: any) =>
      toast({
        title: "Failed to log TOIL",
        description: err?.message ?? String(err),
        variant: "destructive",
      }),
  });

  const valid =
    Number(hours) > 0 && reason.trim().length > 0 && incidentDate.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add TOIL hours{profileName && !isOwn ? ` for ${profileName}` : ""}</DialogTitle>
          <DialogDescription>A Watch or Crew Commander approves them before they count.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">

          <div>
            <Label htmlFor="toil-hours" >
              Hours worked
            </Label>
            <Input
              id="toil-hours"
              type="number"
              min="0.5"
              max="24"
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="toil-date" >
              Incident date
            </Label>
            <Input
              id="toil-date"
              type="date"
              value={incidentDate}
              onChange={(e) => setIncidentDate(e.target.value)}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="toil-job" >
              Job number{" "}
              <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Input
              id="toil-job"
              placeholder="e.g. INC-2026-04821"
              value={jobNumber}
              onChange={(e) => setJobNumber(e.target.value)}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="toil-reason" >
              Reason
            </Label>
            <Input
              id="toil-reason"
              placeholder="e.g. Held up at an incident, Maryhill Road fire"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!valid || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                Logging…
              </>
            ) : (
              `Send ${Number(hours) || 0} ${Number(hours) === 1 ? "hour" : "hours"} for approval`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
