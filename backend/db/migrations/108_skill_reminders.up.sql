-- A skill's reminder goes on the calendar of the person whose skill it is
-- (John, 24 Dec 2026), with an alert to them and their Watch Commander. The
-- entry follows the skill: lib/skillReminders.ts puts it on, moves it and
-- takes it off. source_id is the skill, and each has one entry at most.
ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_source_type_check;
ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_source_type_check
  CHECK (source_type IS NULL OR source_type IN ('hfsv','hydrant','multistory','operational','care_home','training','skill'));
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_one_per_skill
  ON calendar_events (source_id) WHERE source_type = 'skill';

-- The reminders already set, which never reached a calendar.
INSERT INTO calendar_events (
  title, description, event_type, calendar_visibility, start_time, end_time, all_day,
  user_id, is_watch_event, created_by, source_type, source_id, reminder
)
SELECT 'Renew ' || TRIM(sr.skill_name),
       'Expires ' || to_char(sr.expiry_date, 'FMDD Mon YYYY'),
       'personal', 'personal',
       (sr.reminder_date + TIME '12:00') AT TIME ZONE 'UTC', (sr.reminder_date + TIME '12:00') AT TIME ZONE 'UTC', true,
       fp.user_id, false, fp.user_id, 'skill', sr.id, 'day'
FROM skill_renewals sr
JOIN firefighter_profiles fp ON fp.id = sr.profile_id
JOIN users u ON u.id = fp.user_id
WHERE sr.reminder_date >= CURRENT_DATE
ON CONFLICT DO NOTHING;
