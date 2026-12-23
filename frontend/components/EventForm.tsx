import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import type { CalendarEvent, CalendarVisibility } from "~backend/calendar/types";
import { cn } from "@/lib/utils";
import { useKept } from "@/lib/useKept";
import { useConfirm } from "@/components/ConfirmBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DotLabel, Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export interface EventFormData {
  title: string;
  description: string;
  location: string;
  calendar_visibility: CalendarVisibility;
  event_type: string;
  start_time: Date;
  end_time: Date;
  all_day: boolean;
  is_watch_event: boolean;
  /** Why it was changed — asked for when the date moves. */
  change_note?: string;
  /** A bell alert for you: "day" (07:00 on the day), "day_before", "hour"; "" for none. */
  reminder: string;
}

/** What the form is open on: a new event at a time, or one that's there. */
export interface EventWriting {
  date: Date;
  event?: CalendarEvent;
  calendar: CalendarVisibility;
  /** On a computer it opens beside what was clicked. */
  beside?: CSSProperties;
}

/** "Remind me" (Dec 2026): a bell alert for whoever makes the entry. */
export const REMINDER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "No reminder" },
  { value: "day", label: "On the day (7am)" },
  { value: "hour", label: "1 hour before" },
  { value: "day_before", label: "The day before (7am)" },
];

// Yours first, then the watch's, then the station's (Nov 2026).
const calendars = (watch?: string): { value: CalendarVisibility; label: ReactNode }[] => [
  { value: "personal", label: <DotLabel color="var(--cal-personal-dot)">Personal</DotLabel> },
  { value: "watch", label: <DotLabel color="var(--cal-watch-dot)">{watch ? `${watch} Watch` : "Watch"}</DotLabel> },
  { value: "station", label: <DotLabel color="var(--cal-station-dot)">Station</DotLabel> },
];

/** Who it's for, in words. A new one on a shared calendar makes a card on the task board as well. */
const whoSees = (calendar: CalendarVisibility, watch: string | undefined, isNew: boolean) =>
  calendar === "personal" ? "Only you see it."
  : calendar === "watch" ? `Everyone on ${watch ? `${watch} Watch` : "the watch"} sees it${isNew ? ", and it goes on their task board" : ""}.`
  : `Everyone at the station sees it${isNew ? ", and it goes on the task board of the watch on duty then" : ""}.`;

const dateOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const timeOf = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const at = (date: string, time: string) => new Date(`${date}T${time}:00`);
const fmtDay = (d: string | Date) => format(new Date(d), "EEE d MMM yyyy");

/** A new event starts on the half hour nearest where you clicked, and lasts an hour. */
const newTimes = (date: Date) => {
  const start = new Date(date);
  start.setMinutes(Math.round(start.getMinutes() / 30) * 30, 0, 0);
  return { start, end: new Date(start.getTime() + 3_600_000) };
};

interface EventFormProps {
  /** Null while it's shut. */
  writing: EventWriting | null;
  /** The watch whose calendar is being viewed (a WC/CC can pick another). */
  watchName?: string;
  /** Something's being saved: no second tap. */
  busy: boolean;
  onSubmit: (data: EventFormData) => void;
  onClose: () => void;
  onDelete: () => void;
  /** Strike the event through with a reason — it stays on the calendar. */
  onStrike: (reason: string) => void;
  onReinstate: () => void;
  /** A new event's calendar was picked — remembered for the next new event. */
  onCalendarPick: (calendar: CalendarVisibility) => void;
}

/** Add an event to the calendar, or change one. */
export default function EventForm({ writing, onClose, ...rest }: EventFormProps) {
  const shown = useKept(writing);
  const confirm = useConfirm();
  const [written, setWritten] = useState(false);
  const leave = async () => {
    if (!written || (await confirm({ title: shown?.event ? "Leave without saving?" : "Leave this event?", body: "What you've written won't be kept.", yes: "Leave it" }))) onClose();
  };
  return (
    <Dialog open={!!writing} onOpenChange={(to) => { if (!to) void leave(); }}>
      {shown && (
        <DialogContent pinned className="sm:max-w-md" beside={shown.beside}>
          <Form {...rest} writing={shown} onWritten={setWritten} onLeave={leave} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function Form({ writing, watchName, busy, onSubmit, onDelete, onStrike, onReinstate, onCalendarPick, onWritten, onLeave }: Omit<EventFormProps, "writing" | "onClose"> & {
  writing: EventWriting;
  onWritten: (written: boolean) => void;
  onLeave: () => void;
}) {
  const event = writing.event;
  const [was] = useState(() => (event ? { start: new Date(event.start_time), end: new Date(event.end_time) } : newTimes(writing.date)));
  const [title, setTitle] = useState(event?.title ?? "");
  const [startDate, setStartDate] = useState(dateOf(was.start));
  const [startTime, setStartTime] = useState(timeOf(was.start));
  const [endDate, setEndDate] = useState(dateOf(was.end));
  const [endTime, setEndTime] = useState(timeOf(was.end));
  const [allDay, setAllDay] = useState(event?.all_day ?? false);
  const [calendar, setCalendar] = useState<CalendarVisibility>(event?.calendar_visibility ?? writing.calendar);
  const [location, setLocation] = useState(event?.location ?? "");
  const [notes, setNotes] = useState(event?.description ?? "");
  const [reminder, setReminder] = useState<string>((event as { reminder?: string | null } | undefined)?.reminder ?? "");
  const [changeNote, setChangeNote] = useState("");
  const [striking, setStriking] = useState(false);
  const [reason, setReason] = useState("");
  const cancelled = !!event?.cancelled_at;
  // Bookings (TOIL, H4H…) are changed from their booking form, not here.
  const canStrike = !!event && !cancelled && !(event as { shift_adjustment_id?: number | null }).shift_adjustment_id;

  // Is there anything to lose? In a new event that's words; in an old one, any change.
  const now = JSON.stringify([title, startDate, startTime, endDate, endTime, allDay, calendar, location, notes, reminder, changeNote]);
  const before = useRef(now);
  const written = event ? now !== before.current || !!reason.trim() : !!(title.trim() || location.trim() || notes.trim());
  useEffect(() => onWritten(written), [written]);

  // Keep the end at least an hour after the start when the start moves past it.
  const moveStart = (date: string, time: string) => {
    setStartDate(date);
    setStartTime(time);
    const start = at(date, time);
    if (at(endDate, endTime) <= start) {
      const end = new Date(start.getTime() + 3_600_000);
      setEndDate(dateOf(end));
      setEndTime(timeOf(end));
    }
  };
  const backwards = allDay ? endDate < startDate : at(endDate, endTime) < at(startDate, startTime);
  // Moved to another day from what's saved? Then ask why (optional).
  const moved = !!event && dateOf(was.start) !== startDate;
  const ready = !!title.trim() && !!startDate && !!endDate && !backwards;

  // Two quick taps are one save: "busy" comes back a moment after the first.
  const sent = useRef(false);
  useEffect(() => { if (!busy) sent.current = false; }, [busy]);
  const once = (send: () => void) => (e: FormEvent) => {
    e.preventDefault();
    if (busy || sent.current) return;
    sent.current = true;
    send();
  };

  const save = () => {
    // All-day events are anchored at noon UTC of the picked day (same as
    // shift adjustments). Local midnight is 23:00Z the day before in BST,
    // which made the server's rota lookup pick the wrong day's watch.
    onSubmit({
      change_note: moved && changeNote.trim() ? changeNote.trim() : undefined,
      title: title.trim(),
      description: notes,
      location,
      calendar_visibility: calendar,
      event_type: calendar === "watch" ? "watch" : calendar === "personal" ? "personal" : "meeting",
      start_time: allDay ? new Date(`${startDate}T12:00:00.000Z`) : at(startDate, startTime),
      end_time: allDay ? new Date(`${endDate}T12:00:00.000Z`) : at(endDate, endTime),
      all_day: allDay,
      is_watch_event: calendar !== "personal",
      reminder,
    });
  };

  // Struck through with a reason, like the line through it on the paper calendar.
  if (striking) {
    return (
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={once(() => onStrike(reason.trim()))}>
        <DialogHeader>
          <DialogTitle>Cancel this event</DialogTitle>
          <DialogDescription>{event?.title}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Why is it cancelled?" hint="It stays on the calendar with a line through it, and your reason.">
            <Textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => { setStriking(false); setReason(""); }}>Back</Button>
          <Button type="submit" variant="destructive" disabled={!reason.trim() || busy}>
            {busy && <Loader2 className="animate-spin" />}Strike through
          </Button>
        </DialogFooter>
      </form>
    );
  }

  // On the smallest phones the word goes above its boxes, so a date isn't cut.
  const row = cn("grid items-center gap-2 max-[359px]:[&>span]:col-span-full", allDay ? "grid-cols-[2.75rem_minmax(0,1fr)] max-[359px]:grid-cols-1" : "grid-cols-[2.75rem_minmax(0,1fr)_7rem] max-[359px]:grid-cols-[minmax(0,1fr)_7rem]");
  const more = event && (
    <>
      <Button type="button" variant="destructive-ghost" disabled={busy} onClick={onDelete}>Delete</Button>
      {canStrike && <Button type="button" variant="ghost" disabled={busy} onClick={() => setStriking(true)}>Cancel event…</Button>}
    </>
  );
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={once(save)}>
      <DialogHeader>
        <DialogTitle>{event ? "Change event" : "New event"}</DialogTitle>
        <DialogDescription className="sr-only">What it is, when, and whose calendar it goes on.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {cancelled && (
          <Said className="border-red-500/30 bg-red-500/10" title={`Cancelled${event?.cancelled_by_name ? ` by ${event.cancelled_by_name}` : ""}${event?.cancelled_at ? ` on ${fmtDay(event.cancelled_at)}` : ""}`} why={event?.cancel_reason}>
            <Button type="button" size="sm" variant="outline" className="mt-2.5" disabled={busy} onClick={onReinstate}>Reinstate event</Button>
          </Said>
        )}
        {event?.rescheduled_from && (
          <Said className="border-amber-500/30 bg-amber-500/10" title={`Moved from ${fmtDay(event.rescheduled_from)}${event.changed_by_name ? ` by ${event.changed_by_name}` : ""}`} why={event.change_note} />
        )}

        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Station open day" className={cn(cancelled && "line-through")} />
        </Field>

        <Field label="When" group error={backwards && "It ends before it starts."}>
          <div className={row}>
            <span className="text-sm text-muted-foreground">Starts</span>
            <Input type="date" aria-label="Start date" required value={startDate} onChange={(e) => moveStart(e.target.value, startTime)} />
            {!allDay && <Input type="time" aria-label="Start time" required value={startTime} onChange={(e) => moveStart(startDate, e.target.value)} />}
          </div>
          <div className={row}>
            <span className="text-sm text-muted-foreground">Ends</span>
            <Input type="date" aria-label="End date" required value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
            {!allDay && <Input type="time" aria-label="End time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} />}
          </div>
          <label className="flex min-h-9 cursor-pointer items-center justify-between text-sm pointer-coarse:min-h-11">
            All day
            <Switch checked={allDay} onCheckedChange={setAllDay} />
          </label>
        </Field>
        {moved && (
          <Field label="Why it's moving" optional hint="Shown on the event.">
            <Input value={changeNote} onChange={(e) => setChangeNote(e.target.value)} />
          </Field>
        )}

        <Field label="Whose calendar" group hint={whoSees(calendar, watchName, !event)}>
          <Segmented value={calendar} onChange={(c) => { setCalendar(c); if (!event) onCalendarPick(c); }} options={calendars(watchName)} />
        </Field>

        <Field label="Where" optional><Input value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        <Field label="Remind me">
          <Select value={reminder || "none"} onValueChange={(v) => setReminder(v === "none" ? "" : v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{REMINDER_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value || "none"}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Notes" optional><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {/* At the end on a phone, so Close and Save are all that's pinned under it. */}
        {more && <div className="flex gap-2 border-t border-border/60 pt-3 sm:hidden [&>*]:flex-1">{more}</div>}
      </DialogBody>
      <DialogFooter>
        {more && <div className="-ml-2 mr-auto flex gap-1 max-sm:hidden">{more}</div>}
        {/* Not "Cancel" beside "Cancel event…", which strikes it through. */}
        <Button type="button" variant="outline" onClick={onLeave}>{event ? "Close" : "Cancel"}</Button>
        <Button type="submit" disabled={!ready || busy}>
          {busy && <Loader2 className="animate-spin" />}{event ? "Save" : "Add event"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** What's happened to the event since it was put on. */
const Said = ({ title, why, className, children }: { title: string; why?: string | null; className: string; children?: ReactNode }) => (
  <div className={cn("rounded-xl border px-3.5 py-3 text-sm", className)}>
    <p className="font-medium">{title}</p>
    {why && <p className="mt-0.5 text-muted-foreground">{why}</p>}
    {children}
  </div>
);
