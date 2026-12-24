import db from "../db";
import { watchManagers } from "../notification/helpers";
import { reminderDueAt } from "./calendarReminders";
import { ukInstant, ukParts } from "./shiftRota";
import { onWatchHereSql } from "./station";

// A skill's reminder (John, 24 Dec 2026): on the calendar of the person whose
// skill it is and nobody else's, and at 07:00 that day an alert to them and to
// their Watch Commander. The day is the reminder date on their Skills tab, and
// the entry only ever follows it: everything that adds, changes or removes a
// skill calls syncSkillReminders, and the calendar won't change it by hand
// (calendar/permissions.ts).

// An all-day entry is stored at midday UTC, as the calendar's own form does.
const DAY = `(sr.reminder_date + TIME '12:00') AT TIME ZONE 'UTC'`;

/** Makes a person's calendar match the reminder dates on their skills. */
export async function syncSkillReminders(profileId: number, now: Date = new Date()): Promise<void> {
  const today = ukParts(now).date;
  // Off: the skill has gone, or has no reminder now, or one on a day that's passed.
  await db.rawExec(
    `DELETE FROM calendar_events ce
     USING firefighter_profiles fp
     WHERE fp.id = $1 AND ce.source_type = 'skill' AND ce.user_id = fp.user_id
       AND NOT EXISTS (
         SELECT 1 FROM skill_renewals sr
         WHERE sr.id = ce.source_id AND sr.profile_id = fp.id
           AND (sr.reminder_date >= $2::date OR ${DAY} = ce.start_time)
       )`,
    profileId, today
  );
  // On, moved or renamed. Moved to another day, it's sent again on that day.
  await db.rawExec(
    `INSERT INTO calendar_events (
       title, description, event_type, calendar_visibility, start_time, end_time, all_day,
       user_id, is_watch_event, created_by, source_type, source_id, reminder
     )
     SELECT 'Renew ' || TRIM(sr.skill_name), 'Expires ' || to_char(sr.expiry_date, 'FMDD Mon YYYY'),
            'personal', 'personal', ${DAY}, ${DAY}, true,
            fp.user_id, false, fp.user_id, 'skill', sr.id, 'day'
     FROM skill_renewals sr
     JOIN firefighter_profiles fp ON fp.id = sr.profile_id
     WHERE sr.profile_id = $1 AND sr.reminder_date IS NOT NULL
       AND (sr.reminder_date >= $2::date
            OR EXISTS (SELECT 1 FROM calendar_events had WHERE had.source_type = 'skill' AND had.source_id = sr.id))
     ON CONFLICT (source_id) WHERE source_type = 'skill' DO UPDATE SET
       title = EXCLUDED.title, description = EXCLUDED.description,
       start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
       reminded_at = CASE WHEN calendar_events.start_time = EXCLUDED.start_time THEN calendar_events.reminded_at END,
       updated_at = NOW()`,
    profileId, today
  );
}

/**
 * Who hears: the person, and the Watch Commander of their watch. A watch with
 * no Watch Commander has its Crew Commanders stand in. A Watch Commander's own
 * goes to them alone.
 */
export function skillReminderGoesTo(
  person: { id: string; role: string },
  managers: { id: string; role: string }[],
): string[] {
  if (person.role === "WC") return [person.id];
  const others = managers.filter((m) => m.id !== person.id);
  const wcs = others.filter((m) => m.role === "WC");
  return [person.id, ...(wcs.length > 0 ? wcs : others).map((m) => m.id)];
}

/**
 * Up to this many days before it expires, the title is the bell's usual one
 * ("X expiring soon", from 30 days out: notification/refresh.ts). That one
 * isn't repeated within a week, so nobody hears the same thing twice.
 */
const SOON = 37;

const DATE: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" };

/** What the alert says: to the person ("Your …"), or about them to their Watch Commander. */
export function skillAlert(
  skill: { name: string; /** YYYY-MM-DD */ expires: string | null },
  about: string | null,
  today: string,
): { title: string; message: string } {
  if (!skill.expires) {
    return {
      title: `${skill.name} needs renewing`,
      message: `The reminder set for ${about ? `${about}'s` : "your"} ${skill.name} is due. No expiry date is recorded.`,
    };
  }
  const expires = new Date(`${skill.expires}T00:00:00Z`);
  const left = Math.round((expires.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const when = expires.toLocaleDateString("en-GB", DATE);
  return {
    title: `${skill.name} ${left < 0 ? "expired" : left <= SOON ? "expiring soon" : "needs renewing"}`,
    message: `${about ? `${about}'s` : "Your"} ${skill.name} ${
      left < 0 ? `expired on ${when}` : left === 0 ? "expires today" : left === 1 ? "expires tomorrow" : `expires on ${when}, in ${left} days`
    }.`,
  };
}

interface Due {
  id: number; start_time: Date; end_time: Date; all_day: boolean;
  skill_id: number; skill: string; expires: string | null;
  user_id: string; name: string; role: string; watch: string | null;
}

/**
 * Sends the skill reminders that are due, each once: the 15-minute job and
 * anyone's bell refresh both ask. One missed on its day still goes afterwards,
 * because the skill still needs renewing. Never throws; returns how many
 * people were told.
 */
export async function sendSkillReminders(now: Date = new Date()): Promise<number> {
  let told = 0;
  try {
    const waiting = await db.rawQueryAll<Due>(
      `SELECT ce.id, ce.start_time, ce.end_time, ce.all_day,
              sr.id AS skill_id, TRIM(sr.skill_name) AS skill, to_char(sr.expiry_date, 'YYYY-MM-DD') AS expires,
              u.id AS user_id, u.name, u.role,
              CASE WHEN ${onWatchHereSql("fp")} THEN COALESCE(u.watch_unit, fp.watch) END AS watch
       FROM calendar_events ce
       JOIN skill_renewals sr ON sr.id = ce.source_id
       JOIN firefighter_profiles fp ON fp.id = sr.profile_id
       JOIN users u ON u.id = fp.user_id
       WHERE ce.source_type = 'skill' AND ce.reminder IS NOT NULL AND ce.reminded_at IS NULL
         AND ce.start_time < $1::timestamptz + INTERVAL '1 day'
         AND u.left_at IS NULL
       ORDER BY ce.start_time`,
      now
    );
    for (const due of waiting) {
      if (reminderDueAt(due, "day") > now) continue;
      try {
        told += await sendOne(due, now);
      } catch (err) {
        console.error(`Skill reminder ${due.id} failed:`, err);
      }
    }
  } catch (err) {
    console.error("Skill reminders failed:", err);
  }
  return told;
}

/** One reminder to everyone it's for, or to nobody and it's tried again. */
async function sendOne(due: Due, now: Date): Promise<number> {
  const today = ukParts(now).date;
  const people = skillReminderGoesTo({ id: due.user_id, role: due.role }, due.watch ? await watchManagers(due.watch) : []);
  const tx = await db.begin();
  try {
    const mine = await tx.rawQueryRow<{ id: number }>(
      `UPDATE calendar_events SET reminded_at = NOW() WHERE id = $1 AND reminded_at IS NULL RETURNING id`, due.id
    );
    let told = 0;
    for (const to of mine ? people : []) {
      const own = to === due.user_id;
      const { title, message } = skillAlert({ name: due.skill, expires: due.expires }, own ? null : due.name, today);
      // Not on top of one about the same skill that's still unread, or came today.
      const sent = await tx.rawQueryRow<{ id: number }>(
        `INSERT INTO notifications (user_id, type, title, message, entity_type, entity_id, link)
         SELECT $1::text, 'cert_expiry', $2::text, $3::text, 'skill_renewal', $4::text, $5::text
         WHERE NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_id = $1::text AND n.type = 'cert_expiry' AND n.entity_type = 'skill_renewal' AND n.entity_id = $4::text
             AND (n.created_at >= $6::timestamptz OR (n.read = false AND n.created_at > $7::timestamptz - INTERVAL '7 days'))
         )
         RETURNING id`,
        to, title, message, String(due.skill_id),
        own ? "/profile?tab=skills" : `/people/${encodeURIComponent(due.user_id)}?tab=skills`,
        ukInstant(today, 0), now
      );
      if (sent) told++;
    }
    await tx.commit();
    return told;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}
