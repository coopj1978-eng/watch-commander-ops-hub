-- A station check is now made ahead of its shift (John, Dec 2026: "I need it
-- to appear at least 1hr before the new shift starts"), so a card records
-- when it comes up on the board: its shift's start. The watch coming on sees
-- it before then; the watch on duty doesn't see the next shift's cards.
-- Cards made before this have none, and count from when they were made.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ;
