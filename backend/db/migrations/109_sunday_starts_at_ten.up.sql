-- Sunday's day shift starts at 10:00, and Saturday's night works on until then
-- (John, 26 Dec 2026; lib/shiftHours.ts). What was made before this still has
-- the old 08:00: put it right, or a Saturday night's checks would be marked
-- Missed two hours before the shift is over. Only times the hub works out for
-- itself are moved, and nothing that's over.

-- Station checks due when that night ends.
UPDATE tasks
SET due_at = due_at + INTERVAL '2 hours'
WHERE source_type = 'template'
  AND status NOT IN ('Done', 'Missed')
  AND EXTRACT(DOW FROM due_at AT TIME ZONE 'Europe/London') = 0
  AND (due_at AT TIME ZONE 'Europe/London')::time = TIME '08:00';

-- Sunday's own checks, if they've been made ahead and that shift hasn't
-- started: they come up when it does.
UPDATE tasks
SET available_at = available_at + INTERVAL '2 hours'
WHERE source_type = 'template'
  AND available_at > NOW() - INTERVAL '2 hours'
  AND EXTRACT(DOW FROM available_at AT TIME ZONE 'Europe/London') = 0
  AND (available_at AT TIME ZONE 'Europe/London')::time = TIME '08:00';

-- Back to work interviews on a Sunday day shift, not reminded about yet.
UPDATE back_to_work_interviews
SET due_at = due_at + INTERVAL '2 hours'
WHERE done_at IS NULL
  AND reminded_at IS NULL
  AND EXTRACT(DOW FROM due_at AT TIME ZONE 'Europe/London') = 0
  AND (due_at AT TIME ZONE 'Europe/London')::time = TIME '08:00';
