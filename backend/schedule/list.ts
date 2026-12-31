import { api } from "encore.dev/api";
import { Query } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { isPrivateEntry, onYourCalendar } from "../calendar/visibility";
import { trainingTitle } from "../lib/assistantRules";

// ─────────────────────────────────────────────────────────────────────────────
// GET /schedule?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// What's coming up, for Home: the shift panel's list and "Coming up". Puts
// inspections, training, one-to-ones and calendar entries in one list, so
// Home asks once.
//
// Watch scoping:
//   • Inspections — station-level; shown to everyone regardless of watch.
//     Rationale: HFSV / High-Rise / Hydrant work is typically attended by
//     whichever crew is on shift, not owned by a specific watch.
//   • Training — scoped to the caller's watch.
//   • One-to-Ones — a WC/CC's watch; anyone else only sees their own.
//   • Calendar entries — the station's, the caller's watch's and their own.
//
// Returns events sorted ascending by `when`. The frontend groups by day.
// ─────────────────────────────────────────────────────────────────────────────

export type ScheduleEventType =
  | "hfsv"
  | "high_rise"
  | "hydrant"
  | "drill"
  | "one_to_one"
  | "meeting"
  | "maintenance"
  | "reminder"
  | "other";

export interface ScheduleCrewMember {
  id: string;
  name: string;
  initials: string;
}

export interface ScheduleEvent {
  /** Stable id — prefixed by source table so the frontend can key on it
   *  and link through without ambiguity (e.g. `insp-42`, `train-17`). */
  id: string;
  type: ScheduleEventType;
  when: string; // ISO datetime
  end_when?: string;
  /** On that day, at no set time (the time of day in `when` means nothing). */
  all_day?: boolean;
  /** Someone's day off, cover or overtime: worth knowing, nothing to do. */
  booking?: boolean;
  /** Theirs alone: on their own calendar, their reminder or their 1:1. Never on a list that's read out. */
  personal?: boolean;
  /** Only this watch's. Left out: the whole station's. */
  watch?: string;
  what: string;
  /** Display prefix before `what` — usually the event's category label. */
  location?: string;
  is_critical?: boolean;
  crew: ScheduleCrewMember[];
  /** Relative frontend route for the "Open ›" action. */
  link: string;
}

interface ListScheduleRequest {
  from?: Query<string>;
  to?: Query<string>;
  /** A WC or CC working an extra shift with another watch: that watch's training and calendar in place of their own. */
  watch?: Query<string>;
}

interface ListScheduleResponse {
  events: ScheduleEvent[];
}

/** A plain date as YYYY-MM-DD. The database hands these over as text, a Date or either. */
const isoDay = (d: Date | string) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
/** A plain date has no time: midday, so it's that day in the UK all year. */
const dayOnly = (d: Date | string) => ({ when: `${isoDay(d)}T12:00:00.000Z`, all_day: true });

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const list = api<ListScheduleRequest, ListScheduleResponse>(
  { auth: true, expose: true, method: "GET", path: "/schedule" },
  async (req) => {
    const auth = getAuthData()!;

    // Default range: today 00:00 → day-after-tomorrow 00:00 (48h window).
    const from = req.from
      ? new Date(req.from + "T00:00:00")
      : new Date(new Date().setHours(0, 0, 0, 0));
    const to = req.to
      ? new Date(req.to + "T23:59:59")
      : new Date(from.getTime() + 48 * 60 * 60 * 1000);

    const caller = await db.queryRow<{ watch_unit: string | null }>`
      SELECT LOWER(u.watch_unit) AS watch_unit
      FROM users u
      LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
      WHERE u.id = ${auth.userID}
    `;
    const callerWatch = caller?.watch_unit ?? null;
    const isManager = auth.role === "WC" || auth.role === "CC";
    // Their 1:1s stay with their own watch's WC and CC, whoever's day it is.
    const dayOf = isManager && req.watch ? req.watch.toLowerCase() : callerWatch;

    const events: ScheduleEvent[] = [];

    // ── 1. Inspections ───────────────────────────────────────────────────────
    // LocalProperty → HFSV, HighRise → high_rise, Hydrant → hydrant.
    // Crew resolved via assigned_crew_ids[] ↔ users.
    const inspections = await db.rawQueryAll<{
      id: number;
      type: string;
      address: string;
      priority: string;
      scheduled_for: Date;
      assigned_crew_ids: string[] | null;
      status: string;
    }>(
      `SELECT id, type, address, priority, scheduled_for, assigned_crew_ids, status
       FROM inspections
       WHERE scheduled_for >= $1
         AND scheduled_for < $2
         AND status != 'Complete'
       ORDER BY scheduled_for ASC`,
      from,
      to
    );

    if (inspections.length > 0) {
      // Flatten all referenced crew ids in one pass so we only hit users once.
      const crewIds = Array.from(
        new Set(inspections.flatMap((i) => i.assigned_crew_ids ?? []))
      );
      const crewLookup = new Map<string, { name: string }>();
      if (crewIds.length > 0) {
        const crewRows = await db.rawQueryAll<{ id: string; name: string }>(
          `SELECT id, name FROM users WHERE id = ANY($1)`,
          crewIds
        );
        for (const r of crewRows) crewLookup.set(r.id, { name: r.name });
      }

      for (const ins of inspections) {
        const type: ScheduleEventType =
          ins.type === "HighRise"
            ? "high_rise"
            : ins.type === "Hydrant"
            ? "hydrant"
            : ins.type === "LocalProperty"
            ? "hfsv"
            : "other";

        const crew: ScheduleCrewMember[] = (ins.assigned_crew_ids ?? [])
          .map((id) => {
            const found = crewLookup.get(id);
            if (!found) return null;
            return { id, name: found.name, initials: initialsFromName(found.name) };
          })
          .filter((c): c is ScheduleCrewMember => c !== null);

        events.push({
          id: `insp-${ins.id}`,
          type,
          when: ins.scheduled_for.toISOString(),
          what: ins.address,
          is_critical: ins.priority === "critical",
          crew,
          link: "/inspections",
        });
      }
    }

    // ── 2. Training / drills ────────────────────────────────────────────────
    // Only the one watch's. Attendees pulled from training_attendance.
    if (dayOf) {
      const trainings = await db.rawQueryAll<{
        id: number;
        watch: string;
        training_date: Date | string;
        training_type: string;
        topic: string;
        status: string;
      }>(
        `SELECT id, watch, training_date, training_type, topic, status
         FROM training_records
         WHERE LOWER(watch) = $1
           AND training_date >= $2::date
           AND training_date <= $3::date
           AND status = 'planned'
         ORDER BY training_date ASC`,
        dayOf,
        from,
        to
      );

      if (trainings.length > 0) {
        const attendanceRows = await db.rawQueryAll<{
          training_id: number;
          user_id: string;
          name: string | null;
        }>(
          `SELECT ta.training_id, ta.user_id, u.name
           FROM training_attendance ta
           JOIN training_records tr ON tr.id = ta.training_id
           LEFT JOIN users u ON u.id = ta.user_id
           WHERE LOWER(tr.watch) = $1
             AND tr.training_date >= $2::date
             AND tr.training_date <= $3::date
             AND tr.status = 'planned'`,
          dayOf,
          from,
          to
        );
        const attendeesByTraining = new Map<number, ScheduleCrewMember[]>();
        for (const row of attendanceRows) {
          const list = attendeesByTraining.get(row.training_id) ?? [];
          if (row.name) {
            list.push({
              id: row.user_id,
              name: row.name,
              initials: initialsFromName(row.name),
            });
          }
          attendeesByTraining.set(row.training_id, list);
        }

        for (const t of trainings) {
          events.push({
            id: `train-${t.id}`,
            type: "drill",
            ...dayOnly(t.training_date),
            watch: t.watch,
            what: trainingTitle(t.training_type, t.topic),
            crew: attendeesByTraining.get(t.id) ?? [],
            link: `/training?watch=${encodeURIComponent(t.watch)}`,
          });
        }
      }
    }

    // ── 3. One-to-Ones ──────────────────────────────────────────────────────
    // The "crew" for a 1:1 is the firefighter whose review it is. Who's due one,
    // and who has reached the absence triggers, is for their WC/CC only.
    if (callerWatch) {
      const oneToOnes = await db.rawQueryAll<{
        user_id: string;
        name: string;
        next_one_to_one_date: Date | string;
        trigger_stage: string | null;
      }>(
        `SELECT fp.user_id, u.name, fp.next_one_to_one_date, fp.trigger_stage
         FROM firefighter_profiles fp
         JOIN users u ON u.id = fp.user_id
         WHERE fp.next_one_to_one_date IS NOT NULL
           AND fp.next_one_to_one_date >= $1::date
           AND fp.next_one_to_one_date <= $2::date
           AND (LOWER(u.watch_unit) = $3 OR LOWER(fp.watch) = $3)
           AND ($4::boolean OR fp.user_id = $5)
           AND u.left_at IS NULL
         ORDER BY fp.next_one_to_one_date ASC`,
        from,
        to,
        callerWatch,
        isManager,
        auth.userID
      );

      for (const o of oneToOnes) {
        // Someone who has reached the absence triggers needs an Attendance
        // Support Meeting — mark their 1:1 critical so the UI shows the red dot.
        const mine = o.user_id === auth.userID;
        const stage3 = !mine && o.trigger_stage === "Hit";
        const what = mine
          ? "Your 1:1"
          : `1:1 with ${o.name}${stage3 ? " (absence triggers reached)" : ""}`;

        events.push({
          id: `oto-${o.user_id}`,
          type: "one_to_one",
          ...dayOnly(o.next_one_to_one_date),
          ...(mine ? { personal: true } : { watch: callerWatch }),
          what,
          is_critical: stage3,
          crew: [
            {
              id: o.user_id,
              name: o.name,
              initials: initialsFromName(o.name),
            },
          ],
          link: mine ? "/profile" : `/people/${encodeURIComponent(o.user_id)}`,
        });
      }
    }

    // ── 4. Calendar events (meetings / maintenance / reminders) ──────────────
    // Leave out inspection / training events made from an inspection plan or
    // a training record (source_type set) — those rows are listed above. Ones
    // typed straight into the calendar (a care home visit, a course) stay.
    const calEvents = await db.rawQueryAll<{
      id: number;
      title: string;
      event_type: string;
      start_time: Date;
      end_time: Date | null;
      attendees: string[] | null;
      all_day: boolean | null;
      shift_adjustment_id: number | null;
      calendar_visibility: string;
      watch: string | null;
    }>(
      `SELECT ce.id, ce.title, ce.event_type, ce.start_time, ce.end_time, ce.attendees, ce.all_day, ce.shift_adjustment_id,
              ce.calendar_visibility, COALESCE(ce.watch, creator.watch_unit) AS watch
       FROM calendar_events ce
       LEFT JOIN users creator ON creator.id = ce.created_by
       WHERE ce.start_time >= $1
         AND ce.start_time < $2
         AND NOT (ce.event_type IN ('inspection', 'training') AND ce.source_type IS NOT NULL)
         AND ce.cancelled_at IS NULL
         -- As on the Calendar page: station events, their own watch's
         -- calendar, and their own personal entries and reminders. Not one they
         -- made on someone else's calendar, and a booking of their own just once
         -- (it's on their calendar and on the watch's).
         AND (ce.event_type <> 'reminder' OR ce.created_by = $4)
         AND (ce.calendar_visibility <> 'watch' OR LOWER(COALESCE(ce.watch, creator.watch_unit, '')) = $3)
         AND ${onYourCalendar("$4")}
         AND NOT (ce.calendar_visibility = 'watch' AND EXISTS (
           SELECT 1 FROM calendar_events own
           WHERE own.shift_adjustment_id = ce.shift_adjustment_id
             AND own.calendar_visibility = 'personal' AND own.user_id = $4
         ))
       ORDER BY ce.start_time ASC`,
      from,
      to,
      dayOf ?? "",
      auth.userID
    );

    if (calEvents.length > 0) {
      // Resolve attendee names from the attendees TEXT[] if it contains user ids.
      const attendeeIds = Array.from(
        new Set(calEvents.flatMap((e) => e.attendees ?? []))
      );
      const attendeeLookup = new Map<string, string>();
      if (attendeeIds.length > 0) {
        const rows = await db.rawQueryAll<{ id: string; name: string }>(
          `SELECT id, name FROM users WHERE id = ANY($1)`,
          attendeeIds
        );
        for (const r of rows) attendeeLookup.set(r.id, r.name);
      }

      for (const c of calEvents) {
        const type: ScheduleEventType =
          c.event_type === "meeting"
            ? "meeting"
            : c.event_type === "maintenance"
            ? "maintenance"
            : c.event_type === "reminder"
            ? "reminder"
            : "other";

        const crew: ScheduleCrewMember[] = (c.attendees ?? [])
          .map((idOrName) => {
            const mappedName = attendeeLookup.get(idOrName);
            // If it's not a user id, treat it as a free-text name.
            const name = mappedName ?? idOrName;
            return {
              id: idOrName,
              name,
              initials: initialsFromName(name),
            };
          })
          .slice(0, 6); // cap in the API so massive attendee lists don't bloat

        events.push({
          id: `cal-${c.id}`,
          type,
          when: c.start_time.toISOString(),
          end_when: c.end_time?.toISOString(),
          ...(c.all_day ? { all_day: true } : {}),
          ...(c.shift_adjustment_id ? { booking: true } : {}),
          ...(isPrivateEntry(c) ? { personal: true } : c.calendar_visibility === "watch" && c.watch ? { watch: c.watch } : {}),
          what: c.title,
          crew,
          link: "/calendar",
        });
      }
    }

    // Final sort — merged sources need to be chronological for the frontend.
    events.sort(
      (a, b) => new Date(a.when).getTime() - new Date(b.when).getTime()
    );

    return { events };
  }
);
