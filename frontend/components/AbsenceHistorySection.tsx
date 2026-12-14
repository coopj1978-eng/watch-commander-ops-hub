import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { AlertTriangle, CheckCircle2, FileImage, Heart, MessageSquare, Pencil, Trash2 } from "lucide-react";
import type { AbsenceType } from "~backend/absence/types";
import { invalidateAbsenceViews, localTodayIso } from "@/lib/absences";
import { HANDBOOK_TRIGGERS, checkSickness, countDays } from "~backend/lib/sicknessMath";
import { getShiftForDate, hasRotaConfig } from "@/lib/shiftRota";
import { ukDate } from "@/lib/ukDate";

// ──────────────────────────────────────────────────────────────────────────────
// AbsenceHistorySection
//
// Drop-in replacement for the inline Absence History card on the profile
// page. Adds three things the original was missing:
//
//   1. Rolling 6-month totals computed live from the absences themselves,
//      so it never disagrees with what's visible in the table. The
//      profile's `rolling_sick_episodes` / `rolling_sick_days` fields are
//      maintained by a nightly rollup and are stale until that runs —
//      hence the "0 episodes, 0 days" the user was seeing while the
//      table clearly listed four sickness episodes.
//
//   2. Per-row Edit / Mark fit / Delete actions for WC/CC. Edit reuses
//      the existing PATCH /absences/:id/update endpoint (date corrections).
//      Mark fit closes an open sickness via the new
//      POST /absences/:id/book-back-fit endpoint. Delete is irreversible
//      and gated to WC/CC only.
//
//   3. Visible "Open" pill on any sickness whose `returned_to_work_at`
//      is still NULL — gives the WC an obvious cue for which row needs
//      a back-fit action.
// ──────────────────────────────────────────────────────────────────────────────

const absenceTypeLabels: Record<AbsenceType, string> = {
  sickness: "Sickness",
  AL: "Annual Leave",
  TOIL: "TOIL",
  parental: "Parental",
  other: "Other",
};

const statusBadgeClass: Record<string, string> = {
  approved: "bg-green-100 text-green-700 border-green-300 dark:bg-green-950/40 dark:text-green-300 dark:border-green-900",
  pending:  "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900",
  rejected: "bg-red-100 text-red-700 border-red-300 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900",
};

/** Inclusive day-count between two YYYY-MM-DD-ish dates. */
function inclusiveDays(start: string | Date, end: string | Date): number {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Today as YYYY-MM-DD (for the date-picker max attribute). */
function todayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Coerce an Absence date field to YYYY-MM-DD for date-picker binding. */
function toIsoDate(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function AbsenceHistorySection({
  userId,
  canManage,
  watch,
}: {
  userId: string;
  /** A WC/CC on this person's watch — the only people who can change records. */
  canManage: boolean;
  /** Their watch — sickness counts the rostered shifts they missed (duty days). */
  watch?: string;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["absences", userId],
    queryFn: async () => backend.absence.list({ user_id: userId, limit: 200 }),
    enabled: !!userId,
  });

  const absences = data?.absences ?? [];

  // Duty days: the shifts their watch's rota had them on (as the backend counts).
  const isDutyDay = useMemo(() => {
    const w = watch ? watch[0].toUpperCase() + watch.slice(1).toLowerCase() : "";
    if (!w || !hasRotaConfig(w)) return undefined;
    return (iso: string) => {
      const s = getShiftForDate(w, new Date(`${iso}T12:00:00`))?.shiftType;
      return s === "1st Day" || s === "2nd Day" || s === "1st Night" || s === "2nd Night";
    };
  }, [watch]);

  // Back to work interviews, one per sickness booked back fit.
  const { data: interviewsData } = useQuery({
    queryKey: ["back-to-work", userId],
    queryFn: () => backend.absence.listBackToWork({ user_id: userId }),
    enabled: !!userId,
  });
  const interviewFor = (absenceId: number) => interviewsData?.interviews.find((i) => i.absence_id === absenceId);
  const interviewDoneMutation = useMutation({
    mutationFn: (absenceId: number) => backend.absence.backToWorkDone(absenceId),
    onSuccess: () => {
      toast({ title: "Back to work interview recorded" });
      queryClient.invalidateQueries({ queryKey: ["back-to-work"] });
    },
    onError: (err: any) => toast({ title: "Couldn't record the interview", description: err?.message, variant: "destructive" }),
  });

  // The absence triggers in force (Admin → Absence; the Attendance
  // Management Handbook's unless changed).
  const { data: settings } = useQuery({
    queryKey: ["system-settings"],
    queryFn: () => backend.settings.get(),
    staleTime: 5 * 60 * 1000,
  });

  // Rolling 6- and 12-month totals and the triggers they reach — the same
  // calculation the backend uses, so this always agrees with the dashboard.
  const check = useMemo(
    () =>
      checkSickness(
        absences
          .filter((a) => a.type === "sickness" && a.status === "approved")
          .map((a) => ({
            start_date: a.start_date,
            end_date: a.end_date,
            returned_to_work_at: a.returned_to_work_at ?? null,
          })),
        localTodayIso(),
        isDutyDay,
        settings?.trigger_6m_instances
          ? {
              trigger_6m_instances: settings.trigger_6m_instances,
              trigger_6m_days: settings.trigger_6m_days,
              trigger_12m_instances: settings.trigger_12m_instances,
              trigger_12m_days: settings.trigger_12m_days,
            }
          : HANDBOOK_TRIGGERS
      ),
    [absences, isDutyDay, settings]
  );
  const dayWord = isDutyDay ? "working day" : "day";
  const summary = (t: { episodes: number; days: number }) =>
    `${t.episodes} sickness absence${t.episodes === 1 ? "" : "s"}, ${t.days} ${dayWord}${t.days === 1 ? "" : "s"} lost`;

  // ── Sick line photo ───────────────────────────────────────────────────────
  // The firefighter uploads it from their Home; this is where it's looked at.
  // Opened on request only, so it isn't left showing on a shared screen.
  const [sickLine, setSickLine] = useState<null | { src: string; label: string }>(null);

  // ── Edit dialog state ─────────────────────────────────────────────────────
  const [editing, setEditing] = useState<null | {
    id: number;
    start_date: string;
    end_date: string;
    reason: string;
  }>(null);

  const updateMutation = useMutation({
    mutationFn: async (vars: { id: number; start_date: string; end_date: string }) => {
      // Send ISO datetimes — Encore expects Date-typed fields.
      return backend.absence.updateAbsence(vars.id, {
        start_date: new Date(vars.start_date + "T00:00:00.000Z").toISOString(),
        end_date: new Date(vars.end_date + "T00:00:00.000Z").toISOString(),
      });
    },
    onSuccess: () => {
      toast({ title: "Absence updated" });
      invalidateAbsenceViews(queryClient);
      setEditing(null);
    },
    onError: (err: any) => {
      toast({
        title: "Could not update absence",
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => backend.absence.deleteAbsence(id),
    onSuccess: () => {
      toast({ title: "Absence deleted" });
      invalidateAbsenceViews(queryClient);
    },
    onError: (err: any) => {
      toast({
        title: "Could not delete absence",
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      });
    },
  });

  const bookFitMutation = useMutation({
    mutationFn: async (id: number) => backend.absence.bookBackFit({ absence_id: id }),
    onSuccess: (res) => {
      toast({
        title: "Booked back fit",
        description: res.back_to_work_due ? `Back to work interview due on their first shift back: ${res.back_to_work_due}.` : undefined,
      });
      invalidateAbsenceViews(queryClient);
      queryClient.invalidateQueries({ queryKey: ["back-to-work"] });
    },
    onError: (err: any) => {
      toast({
        title: "Could not book back fit",
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      });
    },
  });

  const today = todayLocalIso();

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Absence History</CardTitle>
            <CardDescription>
              Last 6 months: <strong>{summary(check.six)}</strong>
              <br />
              Last 12 months: <strong>{summary(check.twelve)}</strong>
              {isDutyDay ? <span className="block text-xs">Working days are the rostered shifts they missed.</span> : null}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {check.met.length > 0 && (
          <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Absence triggers reached — Attendance Support Meeting due</h3>
              <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
                {check.met.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">
                The Attendance Management Handbook says to arrange an ASM as soon as possible. Pregnancy-related sickness
                doesn't count towards the triggers. Any Capability stage is the manager's decision.
              </p>
            </div>
          </div>
        )}
        {/* On a phone each absence is a few stacked lines (same cells, laid
            out as a wrapping row) so nothing scrolls sideways. */}
        <div className="overflow-x-auto">
          <Table className="max-sm:block">
            <TableHeader className="max-sm:hidden">
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Start Date</TableHead>
                <TableHead>End Date</TableHead>
                <TableHead>{isDutyDay ? "Duty days" : "Days"}</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody className="max-sm:block">
              {isLoading ? (
                <TableRow className="max-sm:flex max-sm:justify-center">
                  <TableCell colSpan={canManage ? 7 : 6} className="text-center py-8 max-sm:w-full">
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ) : absences.length > 0 ? (
                absences.map((absence) => {
                  const days = countDays(toIsoDate(absence.start_date), toIsoDate(absence.end_date), isDutyDay);
                  const interview = interviewFor(absence.id);
                  const isOpenSickness =
                    absence.type === "sickness" &&
                    absence.status === "approved" &&
                    !absence.returned_to_work_at;
                  return (
                    <TableRow key={absence.id} className="max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-1.5 max-sm:gap-y-1 max-sm:py-3">
                      <TableCell className="max-sm:w-full max-sm:whitespace-normal max-sm:p-0">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{absenceTypeLabels[absence.type]}</Badge>
                          {isOpenSickness && (
                            <Badge className="bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900">
                              Open
                            </Badge>
                          )}
                        </div>
                        {absence.type === "sickness" && (
                          absence.sick_line_document ? (
                            <button
                              type="button"
                              className="mt-1 flex min-h-7 items-center gap-1 rounded text-xs font-medium text-brand underline-offset-2 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                              onClick={() =>
                                setSickLine({
                                  src: absence.sick_line_document!,
                                  // Still off: the end date is only a guess, so don't quote it.
                                  label: isOpenSickness
                                    ? `from ${new Date(absence.start_date).toLocaleDateString("en-GB")}`
                                    : `${new Date(absence.start_date).toLocaleDateString("en-GB")} to ${new Date(absence.end_date).toLocaleDateString("en-GB")}`,
                                })
                              }
                            >
                              <FileImage className="h-3.5 w-3.5" />
                              View sick line
                            </button>
                          ) : (
                            <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                              <FileImage className="h-3.5 w-3.5 opacity-60" />
                              No sick line uploaded
                            </div>
                          )
                        )}
                        {interview && (
                          interview.done_at ? (
                            <div className="mt-1 flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                              <CheckCircle2 className="h-3 w-3" />
                              Back to work interview done {new Date(interview.done_at).toLocaleDateString("en-GB")}
                              {interview.done_by_name ? ` · ${interview.done_by_name}` : ""}
                            </div>
                          ) : (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                              <MessageSquare className="h-3 w-3" />
                              Back to work interview due · {interview.shift_label}
                              {canManage && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[11px]"
                                  disabled={interviewDoneMutation.isPending}
                                  onClick={() => interviewDoneMutation.mutate(absence.id)}
                                >
                                  Interview done
                                </Button>
                              )}
                            </div>
                          )
                        )}
                      </TableCell>
                      <TableCell className="max-sm:p-0 max-sm:text-muted-foreground max-sm:after:content-['_–']">{ukDate(absence.start_date)}</TableCell>
                      <TableCell className="max-sm:p-0 max-sm:text-muted-foreground">{ukDate(absence.end_date)}</TableCell>
                      <TableCell className={`max-sm:p-0 max-sm:text-muted-foreground ${isDutyDay ? "max-sm:before:content-['·_Duty_days:_']" : "max-sm:before:content-['·_Days:_']"}`}>
                        {isOpenSickness
                          ? `${countDays(toIsoDate(absence.start_date), localTodayIso(), isDutyDay)} so far`
                          : days}
                      </TableCell>
                      <TableCell className="max-w-xs truncate empty:hidden max-sm:w-full max-sm:max-w-none max-sm:whitespace-normal max-sm:p-0 max-sm:text-muted-foreground">{absence.reason}</TableCell>
                      <TableCell className="max-sm:p-0">
                        <Badge className={statusBadgeClass[absence.status] ?? ""}>
                          {absence.status}
                        </Badge>
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right max-sm:ml-auto max-sm:p-0">
                          <div className="flex items-center justify-end gap-1">
                            {isOpenSickness && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-green-700 hover:text-green-800 hover:bg-green-50 dark:hover:bg-green-950/20"
                                disabled={bookFitMutation.isPending}
                                onClick={() => bookFitMutation.mutate(absence.id)}
                                title="Book this firefighter back fit and close the sickness"
                              >
                                <Heart className="h-3 w-3 mr-1" />
                                Mark fit
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                setEditing({
                                  id: absence.id,
                                  start_date: toIsoDate(absence.start_date),
                                  end_date: toIsoDate(absence.end_date),
                                  reason: absence.reason ?? "",
                                })
                              }
                              title="Edit dates"
                              aria-label="Edit absence dates"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                if (
                                  confirm(
                                    `Delete this ${absenceTypeLabels[absence.type]} record? This cannot be undone.`
                                  )
                                ) {
                                  deleteMutation.mutate(absence.id);
                                }
                              }}
                              title="Delete this absence record"
                              aria-label="Delete absence record"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })
              ) : (
                <TableRow className="max-sm:flex max-sm:justify-center">
                  <TableCell colSpan={canManage ? 7 : 6} className="text-center py-8 text-muted-foreground max-sm:w-full">
                    No absences recorded
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {/* Sick line photo */}
      <Dialog open={!!sickLine} onOpenChange={(open) => !open && setSickLine(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Sick line</DialogTitle>
            <DialogDescription>Sickness {sickLine?.label}</DialogDescription>
          </DialogHeader>
          {sickLine && (
            <div className="min-h-0 overflow-auto">
              <img
                src={sickLine.src}
                alt="Sick line"
                className="mx-auto max-h-[70vh] w-auto rounded border bg-background object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit dialog — date-only edit. The reason field is left untouched
          because the existing updateAbsence endpoint doesn't accept it,
          and date corrections cover the actual "I logged the wrong day"
          case. If notes need amending, the WC can delete + re-create. */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit absence dates</DialogTitle>
            <DialogDescription>
              Adjust the start or end date if the record was logged incorrectly.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-3 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="edit-absence-start">First day off</Label>
                  <Input
                    id="edit-absence-start"
                    type="date"
                    max={today}
                    value={editing.start_date}
                    onChange={(e) =>
                      setEditing((prev) => prev && { ...prev, start_date: e.target.value })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="edit-absence-end">Last day off</Label>
                  <Input
                    id="edit-absence-end"
                    type="date"
                    min={editing.start_date}
                    max={today}
                    value={editing.end_date}
                    onChange={(e) =>
                      setEditing((prev) => prev && { ...prev, end_date: e.target.value })
                    }
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                <strong>{inclusiveDays(editing.start_date, editing.end_date)}</strong>{" "}
                day{inclusiveDays(editing.start_date, editing.end_date) === 1 ? "" : "s"} off
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              disabled={
                !editing ||
                !editing.start_date ||
                !editing.end_date ||
                editing.end_date < editing.start_date ||
                updateMutation.isPending
              }
              onClick={() =>
                editing &&
                updateMutation.mutate({
                  id: editing.id,
                  start_date: editing.start_date,
                  end_date: editing.end_date,
                })
              }
            >
              {updateMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
