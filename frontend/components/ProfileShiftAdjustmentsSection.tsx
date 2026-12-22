import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ShiftAdjustmentModal from "@/components/ShiftAdjustmentModal";
import type { shift_adjustments } from "@/client";
import {
  CalendarDays,
  ArrowLeftRight,
  GraduationCap,
  Pencil,
  Trash2,
  RefreshCw,
  Sun,
  Clock,
  Timer,
} from "lucide-react";
import { hoursText, monthName, overtimeByMonth, thisMonth } from "@/lib/overtime";
import { refreshCalendar } from "@/lib/calendarQueries";
import { cn } from "@/lib/utils";

// ──────────────────────────────────────────────────────────────────────────────
// ProfileShiftAdjustmentsSection
//
// Lists all shift adjustments (Flexi / Training / H4H / TOIL / Flexi Payback
// / Orange Day) for the profile owner, with edit and delete buttons gated to
// the owner or any WC/CC — so a WC can correct a booking made for someone
// else. Delete backs out an erroneous adjustment so it can be
// recreated cleanly — particularly useful for legacy TOIL/H4H entries
// created before the Day/Night picker shipped (those entries have
// shift_day_night = NULL and spread across two calendar dates for night
// shifts; deleting + recreating fixes the calendar display + properly
// debits the TOIL ledger).
//
// View permission matches the parent gate on the ProfileDetail tab —
// owner OR any WC/CC.
// ──────────────────────────────────────────────────────────────────────────────

/** Each kind keeps its calendar colour, on its icon only. */
const TYPE_STYLE: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; tile: string }> = {
  flexi:         { label: "Flexi Day",     icon: CalendarDays,   tile: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  training:      { label: "Training",      icon: GraduationCap,  tile: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  h4h:           { label: "Head for Head", icon: ArrowLeftRight, tile: "bg-purple-500/10 text-purple-700 dark:text-purple-400" },
  flexi_payback: { label: "Flexi Payback", icon: RefreshCw,      tile: "bg-teal-500/10 text-teal-700 dark:text-teal-400" },
  orange_day:    { label: "Orange Day",    icon: Sun,            tile: "bg-orange-500/10 text-orange-700 dark:text-orange-400" },
  toil:          { label: "TOIL",          icon: Clock,          tile: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  overtime:      { label: "Overtime",      icon: Timer,          tile: "bg-sky-500/10 text-sky-700 dark:text-sky-400" },
};

const fmtDate = (d: string) =>
  format(parseISO(String(d).split("T")[0]), "d MMM yyyy");

export interface ProfileShiftAdjustmentsSectionProps {
  profileUserId: string;
}

export function ProfileShiftAdjustmentsSection({
  profileUserId,
}: ProfileShiftAdjustmentsSectionProps) {
  const { user } = useAuth();
  const role = useUserRole();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const isOwn = user?.id === profileUserId;
  const isManager = role === "WC" || role === "CC";
  const canManage = isOwn || isManager;

  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<shift_adjustments.ShiftAdjustment | null>(null);

  const adjustmentsQ = useQuery({
    queryKey: ["shift-adjustments-for-profile", profileUserId],
    queryFn: () =>
      backend.shift_adjustments.list({
        user_id: profileUserId,
        // No date filter — return everything so legacy entries are
        // visible and can be cleaned up.
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => backend.shift_adjustments.deleteAdjustment(id),
    onSuccess: () => {
      // Invalidate every cache that touches shift adjustments + their
      // downstream effects (TOIL balance, calendar events, crewing).
      queryClient.invalidateQueries({ queryKey: ["shift-adjustments-for-profile"] });
      queryClient.invalidateQueries({ queryKey: ["shift-adjustments"] });
      queryClient.invalidateQueries({ queryKey: ["shift-adjustments-mine"] });
      queryClient.invalidateQueries({ queryKey: ["toil-balance"] });
      queryClient.invalidateQueries({ queryKey: ["toil-entries"] });
      queryClient.invalidateQueries({ queryKey: ["toil-watch-balance"] });
      refreshCalendar(queryClient);
      queryClient.invalidateQueries({ queryKey: ["crewing-roster"] });
      toast({
        title: "Shift adjustment deleted",
        description: "It's off the calendar, and any TOIL hours have been given back.",
      });
    },
    onError: (err: any) =>
      toast({
        title: "Couldn't delete it",
        description: err?.message ?? String(err),
        variant: "destructive",
      }),
  });

  const adjustments = (adjustmentsQ.data?.adjustments ?? []) as any[];
  // Newest first; filter to most recent + future by default to keep the
  // list short, with a "Show older" toggle if the WC needs to clean up
  // historical entries.
  const sorted = adjustments
    .slice()
    .sort(
      (a, b) =>
        new Date(b.start_date).getTime() - new Date(a.start_date).getTime()
    );

  // Overtime hours added up per month (John, Nov 2026): this month always
  // shows, then every earlier or later month that has any.
  const overtimeMonths = overtimeByMonth(adjustments);
  const current = thisMonth();
  const overtimeNow = overtimeMonths.find((m) => m.month === current) ?? { month: current, hours: 0, shifts: 0 };
  const overtimeOther = overtimeMonths.filter((m) => m.month !== current);

  // "Recent" cutoff: anything within the last 30 days or in the future.
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const recent = sorted.filter(
    (a) => new Date(a.start_date) >= cutoff
  );
  const visible = showAll ? sorted : recent;
  const hasMore = !showAll && sorted.length > recent.length;

  return (
    <div className="flex flex-col gap-4">
      {/* ── Overtime, month by month ── */}
      {(overtimeMonths.length > 0 || canManage) && !adjustmentsQ.isLoading && (
        <section aria-label="Overtime by month" className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
          <h2 className="text-sm font-semibold">Overtime</h2>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-semibold tabular-nums tracking-tight">{hoursText(overtimeNow.hours)}</span>
            <span className="text-sm text-muted-foreground">
              hours in {monthName(current)}{overtimeNow.shifts > 0 && `, ${overtimeNow.shifts} ${overtimeNow.shifts === 1 ? "entry" : "entries"}`}
            </span>
          </p>
          {overtimeOther.length > 0 && (
            <ul className="mt-3 divide-y divide-border/60 border-t border-border/60 text-sm">
              {overtimeOther.map((m) => (
                <li key={m.month} className="flex items-center justify-between gap-3 py-2 last:pb-0">
                  <span className="text-muted-foreground">{monthName(m.month)}</span>
                  <span className="tabular-nums">
                    <span className="font-medium">{hoursText(m.hours)} hours</span>
                    <span className="text-muted-foreground">, {m.shifts} {m.shifts === 1 ? "entry" : "entries"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {overtimeMonths.length === 0 && (
            <p className="mt-1 text-xs text-muted-foreground">None logged. Add it from the calendar: New, Log shift, Overtime.</p>
          )}
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        <header className="px-4 py-4 sm:px-5">
          <h2 className="text-sm font-semibold">
            Shift adjustments{sorted.length > 0 && <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{sorted.length}</span>}
          </h2>
          {canManage && sorted.length > 0 && (
            <p className="mt-0.5 text-xs text-muted-foreground">Change or delete one here and the calendar and any TOIL hours follow.</p>
          )}
        </header>

        {adjustmentsQ.isLoading ? (
          <div className="space-y-2 border-t border-border/60 p-4">
            {[...Array(2)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={CalendarDays}
            title={sorted.length > 0 ? "None in the last 30 days" : "No shift adjustments"}
            description={sorted.length > 0 ? undefined : "Flexi, H4H, TOIL, training and overtime logged on the calendar show here."}
            className="border-t border-border/60"
          />
        ) : (
          <ul className="divide-y divide-border/60 border-t border-border/60">
            {visible.map((a) => {
              const cfg = TYPE_STYLE[a.type] ?? TYPE_STYLE.flexi;
              const Icon = cfg.icon;
              const startStr = String(a.start_date).split("T")[0];
              const endStr = String(a.end_date).split("T")[0];
              const dateStr =
                startStr === endStr || a.shift_day_night === "Night"
                  ? fmtDate(startStr)
                  : `${fmtDate(startStr)} – ${fmtDate(endStr)}`;
              const isLegacy =
                (a.type === "h4h" || a.type === "toil" || a.type === "flexi") &&
                !a.shift_day_night;
              // TOIL as it was logged; overtime to the half hour, as on the Overtime page.
              const hours = a.toil_hours ? String(Number(a.toil_hours)) : a.type === "overtime" && a.overtime_hours ? hoursText(Number(a.overtime_hours)) : null;
              const about = [
                a.shift_day_night && `${String(a.shift_day_night).toLowerCase()} shift`,
                hours && `${hours} hours`,
              ].filter(Boolean).join(", ");
              const who = [
                a.covering_name && `covered by ${a.covering_name}`,
                a.covering_watch && `${a.type === "overtime" ? "with" : "covers"} ${a.covering_watch} Watch`,
              ].filter(Boolean).join(", ");

              return (
                <li key={a.id} className="flex items-start gap-3 py-3 pl-4 pr-2 sm:pl-5 sm:pr-3">
                  <span aria-hidden="true" className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", cfg.tile)}><Icon className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <span className="font-medium">{cfg.label}</span>
                      {about && <span className="text-muted-foreground">, {about}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">{dateStr}{who && `, ${who}`}</p>
                    {a.notes && <p className="mt-0.5 text-xs text-muted-foreground">{a.notes}</p>}
                    {isLegacy && (
                      <p className="mt-1 text-xs font-medium text-warning">
                        Old entry, no day or night set.{canManage && " Edit it and pick one to put it right."}
                      </p>
                    )}
                  </div>
                  {canManage && (
                    <div className="flex shrink-0">
                      <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={() => setEditing(a)} aria-label={`Edit ${cfg.label} on ${dateStr}`}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost" size="icon" className="text-muted-foreground hover:bg-red-500/10 hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        aria-label={`Delete ${cfg.label} on ${dateStr}`}
                        onClick={async () => {
                          if (await confirm({
                            title: `Delete this ${cfg.label} booking?`,
                            body: "It comes off the calendar, and any TOIL hours spent on it are given back.",
                            yes: "Delete",
                          })) deleteMutation.mutate(a.id);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {hasMore && (
          <div className="border-t border-border/60 p-2">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>
              Show {sorted.length - recent.length} older
            </Button>
          </div>
        )}
      </section>

      <ShiftAdjustmentModal
        open={!!editing}
        onClose={() => setEditing(null)}
        editAdjustment={editing}
      />
    </div>
  );
}
