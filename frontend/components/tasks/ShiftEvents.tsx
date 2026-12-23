import { GraduationCap, MapPin, Search } from "lucide-react";
import { tagStyle } from "@/components/TaskCard";
import { CardLines, CardTick, CardTitle, DoneBy, GivenTo, Notes, fullCard, type CardDoes } from "@/components/tasks/ShiftCard";
import { calendarName, entryWhen } from "@/lib/shiftPlan";
import type { StripShift } from "@/lib/shiftStrip";
import { TRAINING_TYPE_LABELS } from "@/lib/trainingTypes";
import type { calendar, inspection, task, training } from "~backend/client";

// What's on the calendar for a shift, in full: when, what, where, the notes and
// whose calendar it's on. An entry the watch has a task for has that task's
// tick box on it, so it isn't there twice.

const line: React.CSSProperties = { margin: 0, display: "flex", alignItems: "flex-start", gap: 7, fontSize: 14, lineHeight: 1.45, color: "var(--cal-ink-2)", overflowWrap: "anywhere" };

/** The coloured top line: when it is, in its calendar's colour, and whose it is. */
function Top({ k, when, whose, icon }: { k: string; when: string; whose: string; icon?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span className="cal-mono tabular-nums" style={{ ...tagStyle(`var(--cal-${k}-bg)`, `var(--cal-${k}-fg)`), fontSize: 13, height: 26, padding: "0 9px" }}>
        {icon}
        {when}
      </span>
      <span style={{ fontSize: 13, color: "var(--cal-muted)" }}>{whose}</span>
    </div>
  );
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });

export function EventCard({ event, shift, job, does, me }: {
  event: calendar.CalendarEvent;
  shift: StripShift;
  /** The watch's task for this entry, and what can be done with it. */
  job?: task.ShiftTask;
  does?: CardDoes;
  me?: string;
}) {
  const k = event.event_type === "training" ? "training" : event.calendar_visibility === "station" || event.calendar_visibility === "watch" ? event.calendar_visibility : "personal";
  const done = job?.status === "Done";
  const lines = job?.checklist?.length ?? 0;
  const notes = event.description || job?.description;
  return (
    <article aria-label={event.title} className="relative" style={{ ...fullCard, ...(done ? { opacity: 0.85 } : {}) }}>
      <Top k={k} when={entryWhen(event, shift)} whose={calendarName(event, shift.watch)} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        {job && does && lines === 0 && <CardTick title={event.title} done={done} does={does} />}
        <CardTitle title={event.title} done={done} onOpen={job && does?.onOpen} />
      </div>
      {event.rescheduled_from && (
        <p style={line}>
          Moved from {shortDay(event.rescheduled_from)}
          {event.changed_by_name ? ` by ${event.changed_by_name}` : ""}
          {event.change_note ? `: ${event.change_note}` : ""}
        </p>
      )}
      {event.location && (
        <p style={line}>
          <MapPin aria-label="Where" className="h-4 w-4 flex-none" style={{ marginTop: 2 }} />
          {event.location}
        </p>
      )}
      {notes && <Notes text={notes} />}
      {job && does && lines > 0 && <CardLines card={job} does={does} />}
      {job && (done || job.assigned_to_user_id) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {done && <DoneBy card={job} />}
          <GivenTo card={job} me={me} />
        </div>
      )}
    </article>
  );
}

export function TrainingCard({ record }: { record: training.TrainingRecord }) {
  const hours = Number(record.duration_hours) || 0;
  return (
    <article aria-label={record.topic} style={fullCard}>
      <Top
        k="training"
        icon={<GraduationCap aria-hidden="true" className="h-4 w-4" />}
        when={TRAINING_TYPE_LABELS[record.training_type] ?? "Training"}
        whose={`${record.watch} Watch${hours ? `, ${hours} hour${hours === 1 ? "" : "s"}` : ""}`}
      />
      <CardTitle title={record.topic} done={record.status === "completed"} />
      {record.notes && <Notes text={record.notes} />}
    </article>
  );
}

export const INSPECTION_TYPE: Record<string, string> = { HighRise: "High rise", LocalProperty: "Local property", Hydrant: "Hydrant" };
const INSPECTION_STATUS: Record<string, string> = { Planned: "Planned", InProgress: "In progress", Complete: "Done" };

export function InspectionCard({ record }: { record: inspection.Inspection }) {
  return (
    <article aria-label={record.address} style={fullCard}>
      <Top
        k="insp"
        icon={<Search aria-hidden="true" className="h-3.5 w-3.5" />}
        when="Inspection"
        whose={[INSPECTION_TYPE[record.type], INSPECTION_STATUS[record.status]].filter(Boolean).join(", ")}
      />
      <CardTitle title={record.address} done={record.status === "Complete"} />
      {record.notes && <Notes text={record.notes} />}
    </article>
  );
}
