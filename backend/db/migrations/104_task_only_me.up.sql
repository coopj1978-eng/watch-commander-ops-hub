-- A task you give yourself is only for you (John, Dec 2026: "when a user I
-- assign a task to myself I would like it only to appear to me, but if don't
-- assign it to anyone then it appears for all to see"). The rules are in
-- lib/taskPrivacy.ts; this is where a task remembers it.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS only_me BOOLEAN NOT NULL DEFAULT FALSE;

-- The ones already on the board: made by the person who has them, and not the
-- watch's own work (station checks, handover lines, calendar and inspection
-- tasks all have a source or an event).
UPDATE tasks
   SET only_me = TRUE
 WHERE assigned_to_user_id IS NOT NULL
   AND assigned_to_user_id = assigned_by
   AND source_type IS NULL
   AND calendar_event_id IS NULL;
