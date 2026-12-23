-- Shortcuts: questions worth asking again, as buttons on the Station
-- Assistant's new-chat screen for every WC and CC (John, 23 Dec 2026: nobody
-- else should see "the exact messages", but "a similar question can be saved …
-- and used as a short cut"). Only the words the person agreed to are kept.
-- Nothing here says which message or chat they came from.
CREATE TABLE IF NOT EXISTS assistant_shortcuts (
  id          BIGSERIAL PRIMARY KEY,
  question    TEXT NOT NULL,
  -- Who may change it or take it off, besides the admin.
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The same question isn't kept twice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_assistant_shortcuts_question ON assistant_shortcuts (LOWER(question));
