-- Helper keys (John, Dec 2026: "so that you can carry out these head for
-- heads and delete things that I ask you to"). A key made in Settings now
-- works like its owner's login, but only in the areas ticked when it was
-- made (lib/keyScopes.ts: calendar, bookings) and only until it runs out.
-- Keys made before this were calendar-only; they keep that, for 30 days.
ALTER TABLE calendar_keys ADD COLUMN IF NOT EXISTS scopes TEXT[] NOT NULL DEFAULT '{calendar}';
ALTER TABLE calendar_keys ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
UPDATE calendar_keys SET expires_at = created_at + INTERVAL '30 days' WHERE expires_at IS NULL;
