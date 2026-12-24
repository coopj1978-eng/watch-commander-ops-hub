import db from "../db";
import { createNotification } from "../notification/helpers";
import { reminderIsDue, reminderNote } from "./calendarReminders";

/**
 * Sends the calendar reminders that are due (lib/calendarReminders.ts): a
 * bell alert to whoever made the entry — the owner of a personal one. Each
 * is claimed before it's sent, so the 15-minute job and a bell refresh
 * running together never send it twice. `onlyUser` limits it to one person
 * (their bell refresh). Never throws; returns how many went. A skill's
 * reminder goes to more than one person: lib/skillReminders.ts sends those.
 */
export async function sendDueReminders(now: Date = new Date(), onlyUser?: string): Promise<number> {
  let sent = 0;
  try {
    const rows = await db.rawQueryAll<{
      id: number; title: string; location: string | null; start_time: Date; end_time: Date; all_day: boolean;
      reminder: string | null; reminded_at: Date | null; cancelled_at: Date | null; recipient: string;
    }>(
      `SELECT id, title, location, start_time, end_time, all_day, reminder, reminded_at, cancelled_at,
              CASE WHEN calendar_visibility = 'personal' AND user_id IS NOT NULL THEN user_id ELSE created_by END AS recipient
       FROM calendar_events
       WHERE reminder IS NOT NULL AND reminded_at IS NULL AND cancelled_at IS NULL
         AND source_type IS DISTINCT FROM 'skill'
         AND start_time < $1::timestamptz + INTERVAL '2 days'
         AND end_time > $1::timestamptz - INTERVAL '2 days'`,
      now
    );
    for (const e of rows) {
      if (onlyUser && e.recipient !== onlyUser) continue;
      if (!reminderIsDue(e, now)) continue;
      const claimed = await db.rawQueryRow<{ id: number }>(
        `UPDATE calendar_events SET reminded_at = NOW() WHERE id = $1 AND reminded_at IS NULL RETURNING id`, e.id
      );
      if (!claimed) continue;
      const note = reminderNote(e, now);
      const day = new Date(e.start_time).toISOString().slice(0, 10);
      await createNotification({
        user_id: e.recipient,
        type: "calendar_reminder",
        title: note.title,
        message: note.message,
        entity_type: "calendar_event",
        entity_id: String(e.id),
        link: `/calendar?date=${day}`,
      });
      sent++;
    }
  } catch (err) {
    console.error("Calendar reminders failed:", err);
  }
  return sent;
}
