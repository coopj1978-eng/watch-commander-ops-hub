import { VISIBILITY_JOINS, notSomebodyElses } from "../calendar/visibility";
import { taskLogVisibleSql } from "./taskPrivacy";

/**
 * What of the activity log somebody may see. A WC reads it in Admin, and a WC
 * or CC can download it from Reports: both go by this one rule. What people
 * keep for themselves is theirs in the log too, whoever's asking (the admin
 * included): not what it said, nor that it was there.
 * No Encore imports, so it can be unit-tested directly.
 */

/**
 * SQL: personal calendar entries only for whoever they belong to (John, 23 Dec
 * 2026). It goes by how the entry is now, as the Calendar page does. Once it's
 * deleted, by what was logged as it went: a line from before that was recorded
 * can't be told from a personal one, so it's kept back as well.
 * A visit booked from an inspection plan is always the watch's own work.
 */
export function calendarLogVisibleSql(me: string, al = "al"): string {
  return `(${al}.entity_type IS DISTINCT FROM 'calendar_event' OR ${al}.user_id = ${me}
    OR ${al}.action = 'create_inspection_event'
    OR ${al}.entity_id IN (
      SELECT ce.id::text FROM calendar_events ce ${VISIBILITY_JOINS} WHERE ${notSomebodyElses(me).join(" AND ")}
      UNION ALL
      SELECT gone.entity_id FROM activity_log gone
       WHERE gone.entity_type = 'calendar_event' AND gone.action = 'delete_calendar_event' AND gone.details->>'personal' = 'false'
    ))`;
}

/**
 * SQL: the assistant's cards somebody confirmed. One that saved a note, or went
 * on their own calendar, is only for them. (Before the calendar was recorded,
 * only the card's own words said so.)
 */
export function cardLogVisibleSql(me: string, al = "al"): string {
  return `(${al}.entity_type IS DISTINCT FROM 'assistant_proposal' OR ${al}.user_id = ${me}
    OR NOT COALESCE(${al}.details->>'kind' = 'note' OR ${al}.details->>'personal' = 'true' OR ${al}.details->>'summary' LIKE '%, in your calendar%', FALSE))`;
}

/** SQL: activity-log rows this person may see. `me` is the placeholder holding their id. */
export function logVisibleSql(me: string, al = "al"): string {
  return [
    // Notes & 1:1s are private to whoever wrote them — even that one was
    // written, and about whom. So are the notes saved from the assistant.
    `(COALESCE(${al}.entity_type, '') NOT IN ('note', 'knowledge_note') OR ${al}.user_id = ${me})`,
    // So are the tasks people give themselves.
    taskLogVisibleSql(me, al),
    calendarLogVisibleSql(me, al),
    cardLogVisibleSql(me, al),
  ].join(" AND ");
}
