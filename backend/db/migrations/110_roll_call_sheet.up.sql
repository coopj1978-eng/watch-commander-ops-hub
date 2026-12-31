-- For the roll call sheet on Home (John, 31 Dec 2026).

-- Where somebody detached has gone, kept with them on the crewing board so the
-- sheet can be read out ("… to Maryhill"). It was only on their detachment
-- record, which goes by the date and has no name typed in by hand.
ALTER TABLE shift_crewing ADD COLUMN IF NOT EXISTS to_station TEXT;

UPDATE shift_crewing sc
SET to_station = (
  SELECT d.to_station FROM detachments d
  WHERE d.firefighter_id = sc.user_id AND d.detachment_date = sc.shift_date
  ORDER BY d.id DESC LIMIT 1
)
WHERE sc.appliance = 'detached' AND sc.user_id IS NOT NULL AND sc.to_station IS NULL;

-- Whose list a routine card is on: the crew's, or the office's (what the Watch
-- and Crew Commanders do). Set from the card's menu in Routines, so renaming a
-- card never moves it to the other list.
ALTER TABLE task_templates ADD COLUMN IF NOT EXISTS for_office BOOLEAN NOT NULL DEFAULT false;

-- To start with: the office staff's start of shift list and the report to the SC.
UPDATE task_templates SET for_office = true
WHERE reference_no = 0 OR (routine_slot = 'every' AND name ILIKE '%office%');
