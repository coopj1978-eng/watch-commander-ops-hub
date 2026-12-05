import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import type { CreateEventRequest, CalendarEvent } from "./types";
import { cleanReminder } from "../lib/calendarReminders";
import { callerWatch, createLinkedTask, isManager, notifyIfOtherWatch, ukDay } from "./watchEvents";

// Event source types that come from shift adjustments — never auto-create tasks for these
const SHIFT_ADJUSTMENT_SOURCES = new Set(["shift_adjustment"]);

export const create = api<CreateEventRequest, CalendarEvent>(
  { auth: true, expose: true, method: "POST", path: "/calendar/events" },
  async (req) => {
    const auth = getAuthData()!;
    let reminder: string | null;
    try { reminder = cleanReminder(req.reminder) ?? null; }
    catch (e) { throw APIError.invalidArgument((e as Error).message); }

    // Watch events belong to a watch so calendar/list can scope them: the
    // creator's own, or — for a WC/CC — whichever watch's calendar they're
    // adding to. created_by comes from the token (it drives edit rights).
    let watch: string | null = null;
    if ((req.calendar_visibility || "station") === "watch") {
      watch = (isManager() && req.watch) ? req.watch : await callerWatch();
    }

    const event = await db.queryRow<CalendarEvent>`
      INSERT INTO calendar_events (
        title, description, event_type, calendar_visibility, start_time, end_time, all_day,
        user_id, is_watch_event, location, attendees, color, created_by, watch, reminder
      )
      VALUES (
        ${req.title}, ${req.description}, ${req.event_type},
        ${req.calendar_visibility || 'station'}, ${req.start_time},
        ${req.end_time}, ${req.all_day || false}, ${req.user_id},
        ${req.is_watch_event || false}, ${req.location}, ${req.attendees},
        ${req.color}, ${auth.userID}, ${watch}, ${reminder}
      )
      RETURNING *
    `;

    if (!event) throw new Error("Failed to create calendar event");

    // ── Auto-create a watch task for station/watch events ──────────────────────
    // Conditions: station or watch visibility, not from a shift adjustment, not personal
    const visibility = req.calendar_visibility ?? "station";
    const isSharedEvent = visibility === "station" || visibility === "watch";
    const isShiftAdjustment = req.source_type && SHIFT_ADJUSTMENT_SOURCES.has(req.source_type);
    const isPersonalEvent = visibility === "personal";

    if (isSharedEvent && !isShiftAdjustment && !isPersonalEvent) {
      await createLinkedTask(event, auth.userID);
    }

    if (watch) {
      await notifyIfOtherWatch(watch, event.id, "Added to your watch calendar",
        (by) => `${by} added "${event.title}" (${ukDay(event.start_time)}) to the ${watch} Watch calendar.`);
    }

    await logActivity({
      user_id: auth.userID,
      action: "create_calendar_event",
      entity_type: "calendar_event",
      entity_id: event.id.toString(),
      details: { title: event.title, start_time: event.start_time },
    });

    return event;
  }
);
