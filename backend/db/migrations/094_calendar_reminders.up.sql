-- Reminders on calendar entries (John, Dec 2026: "it should flag up or alert
-- me on the day as a reminder"). The person who made the entry (for a
-- personal one, its owner) gets a bell alert: on the day (07:00), the day
-- before (07:00) or an hour before. reminded_at marks it sent, so it goes
-- once; moving the entry or changing the reminder sends it again.
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS reminder TEXT;
ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_reminder_check;
ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_reminder_check
  CHECK (reminder IS NULL OR reminder IN ('day', 'day_before', 'hour'));
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS calendar_events_reminder_due
  ON calendar_events (start_time) WHERE reminder IS NOT NULL AND reminded_at IS NULL;
