-- Station Assistant (John, Dec 2026): a chat for WCs and CCs that answers from
-- the SOPs (with the SOP and page), reads screenshots and emails, and reports
-- from the hub — J4 lines, BA sets, who was on. Anything it would add (a
-- calendar entry, a Head for Head, a flexi, a training session, a note) is
-- only a suggestion until the person presses Confirm.

-- The SOP PDFs in Policies, read into text one page at a time so they can be
-- searched; and notes saved from the chat (a long email made short).
ALTER TABLE policy_docs
  ADD COLUMN IF NOT EXISTS indexed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS index_pages INTEGER,
  ADD COLUMN IF NOT EXISTS index_error TEXT;

CREATE TABLE IF NOT EXISTS knowledge_notes (
  id          BIGSERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  -- The short version, as it should be read back.
  body        TEXT NOT NULL,
  -- Where it came from, e.g. "Email from GM Area Office, 2 Dec 2026".
  source      TEXT,
  tags        TEXT[] NOT NULL DEFAULT '{}',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id           BIGSERIAL PRIMARY KEY,
  policy_id    BIGINT REFERENCES policy_docs(id) ON DELETE CASCADE,
  note_id      BIGINT REFERENCES knowledge_notes(id) ON DELETE CASCADE,
  page         INTEGER,
  part         INTEGER NOT NULL DEFAULT 1,
  title        TEXT NOT NULL,
  text         TEXT NOT NULL,
  tsv          TSVECTOR GENERATED ALWAYS AS (
                 setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
                 setweight(to_tsvector('english', coalesce(text, '')), 'B')
               ) STORED,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((policy_id IS NOT NULL) <> (note_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_tsv ON knowledge_chunks USING GIN (tsv);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_policy ON knowledge_chunks (policy_id, page);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_note ON knowledge_chunks (note_id);

-- Chats. `messages` is the conversation exactly as sent to Claude (it must
-- only ever be added to). `status` is 'working' while a reply is being made.
CREATE TABLE IF NOT EXISTS assistant_chats (
  id          BIGSERIAL PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT 'New chat',
  messages    JSONB NOT NULL DEFAULT '[]'::jsonb,
  status      TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'working', 'failed')),
  error       TEXT,
  -- A turn waiting to run (so a repeated delivery doesn't run it twice).
  turn_id     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assistant_chats_user ON assistant_chats (user_id, updated_at DESC);

-- What the assistant has suggested adding, and what the person did with it.
CREATE TABLE IF NOT EXISTS assistant_proposals (
  id          BIGSERIAL PRIMARY KEY,
  chat_id     BIGINT NOT NULL REFERENCES assistant_chats(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The assistant's tool call that made it, so the card shows by its reply.
  tool_use_id TEXT,
  kind        TEXT NOT NULL CHECK (kind IN ('calendar', 'h4h', 'flexi', 'training', 'note')),
  payload     JSONB NOT NULL,
  summary     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'skipped', 'failed')),
  result      TEXT,
  -- Told to the assistant at the start of the next message.
  reported    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_assistant_proposals_chat ON assistant_proposals (chat_id, id);
