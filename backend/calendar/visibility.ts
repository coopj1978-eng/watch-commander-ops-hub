// Who may see a calendar event — one set of rules for the calendar list, the
// .ics export and the activity log (lib/logPrivacy.ts), so neither a download
// nor the log shows more than the page does.

/**
 * The joins the conditions below read: a reminder's note, and the creator
 * (legacy watch events have no `watch` stored, so fall back to the
 * creator's watch).
 */
export const VISIBILITY_JOINS = `
  LEFT JOIN notes n ON ce.id = n.calendar_event_id
  LEFT JOIN users creator ON creator.id = ce.created_by
`;

/**
 * SQL conditions on `ce` (with VISIBILITY_JOINS) that leave out what's private
 * to somebody else. `me` is a placeholder ("$1").
 */
export const notSomebodyElses = (me: string): string[] => [
  // Reminders (e.g. a note's follow-up, which carries part of the note)
  // are private to whoever wrote them.
  `(ce.event_type <> 'reminder' OR COALESCE(n.created_by_user_id, ce.created_by) = ${me})`,
  // Personal calendars are private: only the owner (or whoever created
  // the entry for them, e.g. a booking logged by their WC).
  `(ce.calendar_visibility <> 'personal' OR ce.user_id = ${me} OR ce.created_by = ${me})`,
];

/** Is it private to somebody: on their own calendar, or a reminder? */
export const isPrivateEntry = (e: { calendar_visibility: string; event_type: string }): boolean =>
  e.calendar_visibility === "personal" || e.event_type === "reminder";

/**
 * SQL conditions on `ce` (with VISIBILITY_JOINS) for what `callerId` may see,
 * with `watch` as the watch calendar shown. Placeholders start at
 * `$firstParam` (the caller); `nextParam` is the next free one.
 */
export function eventVisibility(callerId: string, watch: string | null | undefined, firstParam: number) {
  const conditions = notSomebodyElses(`$${firstParam}`);
  const params = [callerId];

  // Watch-calendar events are only visible to that watch. Station-wide and
  // personal events are unaffected. Callers with no watch see all (admin).
  if (watch) {
    conditions.push(
      `(ce.calendar_visibility <> 'watch' OR LOWER(COALESCE(ce.watch, creator.watch_unit, '')) = LOWER($${firstParam + 1}))`
    );
    params.push(watch);
  }

  return { conditions, params, nextParam: firstParam + params.length };
}

/**
 * For a list of what's *yours*: your own personal entries and no one else's.
 * `eventVisibility` also lets through one you made on somebody's calendar (a
 * day off you booked for them), and its title names nobody ("TOIL – Off
 * 10hrs"), so it would read as your own. An entry with nobody's name on it (a
 * note's reminder) belongs to whoever made it. `me` is a placeholder ("$1").
 */
export const onYourCalendar = (me: string) =>
  `(ce.calendar_visibility <> 'personal' OR ce.user_id = ${me} OR (ce.user_id IS NULL AND ce.created_by = ${me}))`;
