import { useMutation, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import type { shift_adjustments } from "@/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { refreshCalendar } from "@/lib/calendarQueries";
import { KIND_LABEL, kindMeaning } from "@/lib/rosterDays";
import { shiftTimesShort } from "~backend/lib/shiftHours";

// One of your own days on top of the watch rota (John, 25 Nov 2026), from the
// yearly schedule: open an orange day to say you're in (it goes from faint to
// dark orange), or take a day off your calendar. Either you or your WC/CC can
// do it — whoever didn't is told. Adding a day by hand went in Dec 2026: the
// schedule brings them, and an orange day you're working is logged with
// "Log shift" (which confirms the schedule's day too).

/** Every list that shows roster days. */
export const ROSTER_DAYS_KEY = "roster-days";

type RosterDay = shift_adjustments.RosterDay;
const niceDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export interface RosterDayDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The day being looked at. */
  day: RosterDay | null;
  /** The signed-in person — decides the wording ("you" or their name). */
  meId: string;
}

export default function RosterDayDialog({ open, onOpenChange, day, meId }: RosterDayDialogProps) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const ask = useConfirm();

  const done = (title: string, description?: string) => {
    qc.invalidateQueries({ queryKey: [ROSTER_DAYS_KEY] });
    refreshCalendar(qc);
    toast({ title, description });
    onOpenChange(false);
  };
  const failed = (e: unknown) =>
    toast({ title: "That didn't save", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });

  const own = !!day && day.user_id === meId;
  const told = own ? "Your WC and CC are told." : `${day?.user_name ?? "They"} will be told.`;

  const confirm = useMutation({
    mutationFn: (confirmed: boolean) => backend.shift_adjustments.confirmRosterDay(day!.id, { confirmed }),
    onSuccess: (_r, confirmed) =>
      done(confirmed ? "Orange day confirmed" : "Back to “might be called in”", told),
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => backend.shift_adjustments.deleteRosterDay(day!.id),
    onSuccess: () => done("Taken off the calendar", told),
    onError: failed,
  });
  const busy = confirm.isPending || remove.isPending;
  const takeOff = async () => {
    const yes = await ask({
      title: `Take this ${KIND_LABEL[day!.kind].toLowerCase()} off the calendar?`,
      body: "It only comes back if the schedule is loaded again.",
      yes: "Take it off",
    });
    if (yes) remove.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        {day && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {KIND_LABEL[day.kind]}
                {day.kind === "orange" && (
                  <span
                    className="rounded-full px-2 py-0.5 text-xs font-semibold tracking-normal"
                    style={day.confirmed
                      ? { background: "var(--cal-orange-bg)", color: "var(--cal-orange-fg)" }
                      : { background: "var(--cal-maybe-bg)", color: "var(--cal-maybe-fg)", border: "1px dashed var(--cal-orange-dot)" }}
                  >
                    {day.confirmed ? "Confirmed" : "Might be called in"}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription>
                {[!own && day.user_name, niceDay(day.day), day.day_night && `${day.day_night} ${shiftTimesShort(day.day, day.day_night)}`].filter(Boolean).join(", ")}
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm">
              {own ? kindMeaning(day.kind, day.confirmed) : kindMeaning(day.kind, day.confirmed).replace(/^You're/, "They're").replace(/\byou\b/g, "they")}
              <span className="mt-1.5 block text-[13px] text-muted-foreground">If you change it, {own ? "your WC and CC are told" : `${day.user_name} is told`}.</span>
            </p>
            <DialogFooter>
              <Button variant="destructive-ghost" className="sm:mr-auto" disabled={busy} onClick={takeOff}>
                Take off the calendar
              </Button>
              {day.kind === "orange" && (
                day.confirmed
                  ? <Button variant="outline" disabled={busy} onClick={() => confirm.mutate(false)}>Not confirmed after all</Button>
                  : <Button disabled={busy} onClick={() => confirm.mutate(true)}>{own ? "Confirm I'm in" : "Confirm they're in"}</Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
