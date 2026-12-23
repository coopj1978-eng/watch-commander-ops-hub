-- How someone last left a page (People's filters and columns), kept on their
-- account so it's the same on any computer or phone (John, 23 Dec 2026: "it
-- should auto save to your preference"). The names allowed are in
-- lib/pageSettings.ts; the page tidies what's inside when it reads it back.
CREATE TABLE IF NOT EXISTS user_page_settings (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  value      TEXT NOT NULL,  -- JSON, as the page wrote it
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, name)
);
