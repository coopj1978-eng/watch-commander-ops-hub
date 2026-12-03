-- Links on a routine card itself (John, Nov 2026): set once in the weekly
-- routine and on the card every time it comes round, like the links on any
-- other card. Stored as the task cards keep theirs: the address, or a name
-- and the address on two lines. (A line's own link is kept on the line, in
-- the checklist — migration-free, see lib/routine.ts cleanLineUrl.)
ALTER TABLE task_templates ADD COLUMN IF NOT EXISTS card_links TEXT[] NOT NULL DEFAULT '{}';
