-- Calendar keys (John, Dec 2026): a key someone makes in Settings so a helper
-- (Claude) can put work entries in their personal calendar from a screenshot
-- or a date they send. A key can only add, list and remove that person's own
-- personal entries — nothing else in the hub. Only a hash is kept; the key is
-- shown once when it's made. Revoking stops it at once.
CREATE TABLE IF NOT EXISTS calendar_keys (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  -- The last few characters, so the person can tell their keys apart.
  key_hint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS calendar_keys_user ON calendar_keys (user_id);

-- Which key added an entry: a key may only remove entries a key added.
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS added_by_key BIGINT REFERENCES calendar_keys(id) ON DELETE SET NULL;
