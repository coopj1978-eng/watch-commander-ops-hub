import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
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
import { AlertTriangle, CalendarOff, CheckCircle2, FileImage, HeartPulse, MessageSquare, Pencil, Trash2 } from "lucide-react";
import type { AbsenceType } from "~backend/absence/types";
import { invalidateAbsenceViews, localTodayIso } from "@/lib/absences";
import { HANDBOOK_TRIGGERS, checkSickness, countDays } from "~backend/lib/sicknessMath";
import { getShiftForDate, hasRotaConfig } from "@/lib/shiftRota";
import { ukDate } from "@/lib/ukDate";

// Absences on a profile: the last 6 and 12 months in one line each, then a line
// per absence. The totals are worked out from the absences themselves, so they
// always agree with the list (the profile's own rolling figures are only
// refreshed overnight). A WC/CC on the person's watch can correct the dates,
// mark someone still off as fit, or delete a record.

const absenceTypeLabels: Record<AbsenceType, string> = {
  sickness: "Sickness",
  AL: "Annual leave",
  TOIL: "TOIL",
  parental: "Parental",
  other: "Other",
};

/** "12 Nov to 15 Nov 2026", or the one date. */
function dateRange(start: string | Date, end: string | Date): string {
  const from = ukDate(start), to = ukDate(end);
  if (from === to) return from;
  const year = to.slice(-5);
  return `${from.endsWith(year) ? from.slice(0, -5) : from} to ${to}`;
}

/** Inclusive day-count between two YYYY-MM-DD-ish dates. */
function inclusiveDays(start: string | Date, end: string | Date): number {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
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
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery({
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
    t.episodes === 0 ? "No sickness" : `${t.episodes} sickness absence${t.episodes === 1 ? "" : "s"}, ${t.days} ${dayWord}${t.days === 1 ? "" : "s"} lost`;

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
        title: "Couldn't change the absence",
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
        title: "Couldn't delete the absence",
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
        title: "Couldn't book them back fit",
        description: err?.message ?? "Please try again.",
        variant: "destructive",
      });
    },
  });

  const today = localTodayIso();

  return (
    <>
      {check.met.length > 0 && (
        <section role="status" className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Absence trigger reached: an Attendance Support Meeting is due</h2>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
              {check.met.map((m) => <li key={m}>{m}</li>)}
            </ul>
            <p className="mt-1.5 text-xs text-muted-foreground">
              The Attendance Management Handbook says to arrange an ASM as soon as possible. Pregnancy-related sickness
              doesn't count towards the triggers. Any Capability stage is the manager's decision.
            </p>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        <header className="px-4 py-4 sm:px-5">
          <h2 className="text-sm font-semibold">Absences</h2>
          {isLoading ? (
            <Skeleton className="mt-2 h-10 w-64 max-w-full" />
          ) : !isError && (
            <>
              <dl className="mt-1.5 grid gap-x-8 gap-y-1 text-sm sm:flex">
                <div className="flex gap-2"><dt className="shrink-0 text-muted-foreground">Last 6 months</dt><dd className="font-medium">{summary(check.six)}</dd></div>
                <div className="flex gap-2"><dt className="shrink-0 text-muted-foreground">Last 12 months</dt><dd className="font-medium">{summary(check.twelve)}</dd></div>
              </dl>
              {isDutyDay && check.twelve.episodes > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Working days are the rostered shifts they missed.</p>
              )}
            </>
          )}
        </header>

        {isLoading ? (
          <div className="space-y-2 border-t border-border/60 p-4" aria-label="Loading absences">
            {[0, 1].map((i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : isError ? (
          <p className="border-t border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">Couldn't load the absences. Check your connection and try again.</p>
        ) : absences.length === 0 ? (
          <EmptyState variant="plain" icon={CalendarOff} title="No absences recorded" className="border-t border-border/60" />
        ) : (
          <ul className="divide-y divide-border/60 border-t border-border/60">
            {absences.map((absence) => {
              const interview = interviewFor(absence.id);
              const isOpenSickness =
                absence.type === "sickness" &&
                absence.status === "approved" &&
                !absence.returned_to_work_at;
              const counted = countDays(toIsoDate(absence.start_date), isOpenSickness ? today : toIsoDate(absence.end_date), isDutyDay);
              const dayCount = `${counted} ${isDutyDay ? "duty " : ""}day${counted === 1 ? "" : "s"}`;
              const type = absenceTypeLabels[absence.type];
              return (
                <li key={absence.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3 pl-4 pr-2 sm:pl-5 sm:pr-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                      {type}
                      {isOpenSickness && <Badge variant="warning">Still off</Badge>}
                      {absence.status === "pending" && <Badge variant="warning">Waiting for approval</Badge>}
                      {absence.status === "rejected" && <Badge variant="danger">Rejected</Badge>}
                    </p>
                    {/* Still off: the end date is only a guess, so it's said as one. */}
                    <p className="text-sm text-muted-foreground">
                      {isOpenSickness
                        ? `From ${ukDate(absence.start_date)}, ${dayCount} so far. Expected to last until ${ukDate(absence.end_date)}.`
                        : `${dateRange(absence.start_date, absence.end_date)}, ${dayCount}`}
                    </p>
                    {absence.reason && <p className="mt-0.5 text-sm text-muted-foreground">{absence.reason}</p>}

                    {absence.type === "sickness" && (
                      absence.sick_line_document ? (
                        <button
                          type="button"
                          className="tap mt-1 flex items-center gap-1.5 rounded text-xs font-medium text-brand underline-offset-2 hover:underline"
                          onClick={() => setSickLine({
                            src: absence.sick_line_document!,
                            label: isOpenSickness ? `from ${ukDate(absence.start_date)}` : dateRange(absence.start_date, absence.end_date),
                          })}
                        >
                          <FileImage className="h-3.5 w-3.5" aria-hidden />
                          View sick line
                        </button>
                      ) : (
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <FileImage className="h-3.5 w-3.5" aria-hidden />
                          No sick line uploaded
                        </p>
                      )
                    )}
                    {interview && (interview.done_at ? (
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                        Back to work interview done on {ukDate(interview.done_at)}{interview.done_by_name && ` by ${interview.done_by_name}`}
                      </p>
                    ) : (
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
                          <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          Back to work interview due on {interview.shift_label}
                        </p>
                        {canManage && (
                          <Button size="sm" variant="outline" disabled={interviewDoneMutation.isPending} onClick={() => interviewDoneMutation.mutate(absence.id)}>
                            Interview done
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>

                  {canManage && (
                    <div className="ml-auto flex shrink-0 items-center">
                      {isOpenSickness && (
                        <Button
                          size="sm" variant="outline" className="mr-1" disabled={bookFitMutation.isPending}
                          onClick={async () => {
                            if (await confirm({
                              title: "Mark them fit for duty?",
                              body: "This books them back from today and closes the sickness.",
                              yes: "Mark fit",
                              danger: false,
                            })) bookFitMutation.mutate(absence.id);
                          }}
                        >
                          <HeartPulse />Mark fit
                        </Button>
                      )}
                      <Button
                        variant="ghost" size="icon" className="text-muted-foreground"
                        aria-label={`Change the dates of the ${type.toLowerCase()} from ${ukDate(absence.start_date)}`}
                        onClick={() => setEditing({
                          id: absence.id,
                          start_date: toIsoDate(absence.start_date),
                          end_date: toIsoDate(absence.end_date),
                          reason: absence.reason ?? "",
                        })}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost" size="icon" className="text-muted-foreground hover:bg-red-500/10 hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        aria-label={`Delete the ${type.toLowerCase()} from ${ukDate(absence.start_date)}`}
                        onClick={async () => {
                          if (await confirm({
                            title: `Delete this ${absence.type === "TOIL" ? type : type.toLowerCase()} record?`,
                            body: "It can't be brought back.",
                            yes: "Delete",
                          })) deleteMutation.mutate(absence.id);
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
      </section>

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
                className="mx-auto max-h-[70dvh] w-auto rounded-lg border bg-background object-contain"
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
            <DialogTitle>Change the dates</DialogTitle>
            <DialogDescription>For when the wrong day was put in.</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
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
                <div className="space-y-1.5">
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
              <p className="text-sm text-muted-foreground">
                <strong className="text-foreground">{inclusiveDays(editing.start_date, editing.end_date)}</strong>{" "}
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
    </>
  );
}
