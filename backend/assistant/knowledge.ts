import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import log from "encore.dev/log";
import { extractText, getDocumentProxy } from "unpdf";
import db from "../db";
import { policyDocuments } from "../storage";
import { logActivity } from "../logging/logger";
import { requireAssistant } from "./access";
import { anyWordQuery, looksScanned, noteToChunks, pagesToChunks, type IndexChunk } from "../lib/assistantRules";

// The knowledge base the assistant answers from (John, Dec 2026: "I have SFRS
// knowledge base on Claude … many SOPs and relative pieces of info … the idea
// is to keep updating so I can access the knowledge quickly"). Every PDF in
// Policies is read into text page by page, so a question finds the right
// page and the answer can name it. Notes saved from the chat (a long email
// made short) are searched the same way.

// ─── Reading the PDFs ────────────────────────────────────────────────────────

const SCAN_NOTE = "No text could be read from this PDF — it looks like a scan. Save it from Word or Outlook as a PDF (not scanned) and upload it again.";

async function saveChunks(owner: { policyId?: number; noteId?: number }, title: string, chunks: IndexChunk[]) {
  const tx = await db.begin();
  try {
    if (owner.policyId) await tx.rawExec(`DELETE FROM knowledge_chunks WHERE policy_id = $1`, owner.policyId);
    if (owner.noteId) await tx.rawExec(`DELETE FROM knowledge_chunks WHERE note_id = $1`, owner.noteId);
    for (const c of chunks) {
      await tx.rawExec(
        `INSERT INTO knowledge_chunks (policy_id, note_id, page, part, title, text) VALUES ($1, $2, $3, $4, $5, $6)`,
        owner.policyId ?? null, owner.noteId ?? null, c.page, c.part, title, c.text
      );
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

/** Reads one policy PDF into the knowledge base. Never throws: a failure is kept on the document. */
export async function indexPolicy(id: number): Promise<ReadResult> {
  const doc = await db.rawQueryRow<{ id: number; title: string; file_path: string }>(
    `SELECT id::int AS id, title, file_path FROM policy_docs WHERE id = $1`, id
  );
  if (!doc) return { id, title: "", pages: 0, error: "Not found." };
  try {
    const file = await policyDocuments.download(doc.file_path);
    const pdf = await getDocumentProxy(new Uint8Array(file));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text)];
    if (looksScanned(pages)) {
      await db.rawExec(`DELETE FROM knowledge_chunks WHERE policy_id = $1`, id);
      await db.rawExec(`UPDATE policy_docs SET indexed_at = NULL, index_pages = $2, index_error = $3 WHERE id = $1`, id, totalPages, SCAN_NOTE);
      return { id, title: doc.title, pages: totalPages, error: SCAN_NOTE };
    }
    await saveChunks({ policyId: id }, doc.title, pagesToChunks(pages));
    await db.rawExec(
      `UPDATE policy_docs SET indexed_at = NOW(), index_pages = $2, index_error = NULL, total_pages = COALESCE(total_pages, $2) WHERE id = $1`,
      id, totalPages
    );
    return { id, title: doc.title, pages: totalPages };
  } catch (err) {
    log.error(err as Error, "couldn't read policy PDF", { policy_id: id });
    const msg = "Couldn't read this PDF. It may be damaged or password-protected.";
    await db.rawExec(`UPDATE policy_docs SET indexed_at = NULL, index_error = $2 WHERE id = $1`, id, msg).catch(() => {});
    return { id, title: doc.title, pages: 0, error: msg };
  }
}

/** Documents not read yet (or changed since), oldest first. */
async function waiting(limit: number): Promise<number[]> {
  const rows = await db.rawQueryAll<{ id: number }>(
    `SELECT id::int AS id FROM policy_docs
     WHERE index_error IS NULL AND (indexed_at IS NULL OR indexed_at < updated_at)
     ORDER BY created_at LIMIT $1`,
    limit
  );
  return rows.map((r) => r.id);
}

async function waitingCount(): Promise<number> {
  const r = await db.rawQueryRow<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM policy_docs WHERE index_error IS NULL AND (indexed_at IS NULL OR indexed_at < updated_at)`
  );
  return r?.n ?? 0;
}

/** One document read (or not, with why). */
export interface ReadResult {
  id: number;
  title: string;
  pages: number;
  error?: string;
}

interface ReadNewResponse {
  read: ReadResult[];
  /** Still to read — call again until it's 0. */
  remaining: number;
}

/** Reads a few new documents (keep calling while `remaining` > 0). WC/CC. */
export const readNewDocuments = api<void, ReadNewResponse>(
  { auth: true, expose: true, method: "POST", path: "/assistant/knowledge/read-new" },
  async () => {
    requireAssistant();
    const read = [];
    for (const id of await waiting(3)) read.push(await indexPolicy(id));
    return { read, remaining: await waitingCount() };
  }
);

/** Reads one document again (e.g. after fixing a scan). WC/CC. */
export const rereadDocument = api<{ id: number }, ReadResult>(
  { auth: true, expose: true, method: "POST", path: "/assistant/knowledge/documents/:id/read" },
  async ({ id }) => {
    requireAssistant();
    return indexPolicy(id);
  }
);

// Catches anything uploaded while nobody had the assistant open.
export const readWaitingDocuments = api<void, { read: number }>(
  { expose: false, method: "POST", path: "/assistant/knowledge/read-waiting" },
  async () => {
    const ids = await waiting(10);
    for (const id of ids) await indexPolicy(id);
    return { read: ids.length };
  }
);
const _readCron = new CronJob("assistant-read-sops", {
  title: "Read new SOPs into the Station Assistant's knowledge base",
  every: "1h",
  endpoint: readWaitingDocuments,
});

// ─── Notes ───────────────────────────────────────────────────────────────────

export async function saveNote(n: { title: string; body: string; source?: string | null; tags?: string[] }, userId: string): Promise<{ id: number; title: string }> {
  const row = await db.rawQueryRow<{ id: number; title: string }>(
    `INSERT INTO knowledge_notes (title, body, source, tags, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id, title`,
    n.title, n.body, n.source ?? null, n.tags ?? [], userId
  );
  if (!row) throw APIError.internal("Couldn't save the note.");
  await saveChunks({ noteId: row.id }, n.title, noteToChunks(`${n.body}${n.source ? `\n\nSource: ${n.source}` : ""}`));
  await logActivity({ user_id: userId, action: "knowledge_note_saved", entity_type: "knowledge_note", entity_id: String(row.id), details: { title: n.title } });
  return row;
}

export interface KnowledgeDocument {
  id: number;
  title: string;
  category?: string | null;
  pages?: number | null;
  read_at?: Date | null;
  problem?: string | null;
}

export interface KnowledgeNote {
  id: number;
  title: string;
  body: string;
  source?: string | null;
  tags: string[];
  created_at: Date;
  created_by_name?: string | null;
}

interface KnowledgeResponse {
  documents: KnowledgeDocument[];
  notes: KnowledgeNote[];
  /** Documents not read yet. */
  waiting: number;
}

/** What's in the knowledge base. WC/CC. */
export const getKnowledge = api<void, KnowledgeResponse>(
  { auth: true, expose: true, method: "GET", path: "/assistant/knowledge" },
  async () => {
    requireAssistant();
    const documents = await db.rawQueryAll<KnowledgeDocument>(
      `SELECT id::int AS id, title, category, COALESCE(index_pages, total_pages) AS pages, indexed_at AS read_at, index_error AS problem
       FROM policy_docs ORDER BY lower(title)`
    );
    const notes = await db.rawQueryAll<KnowledgeNote>(
      `SELECT n.id::int AS id, n.title, n.body, n.source, n.tags, n.created_at, u.name AS created_by_name
       FROM knowledge_notes n LEFT JOIN users u ON u.id = n.created_by
       ORDER BY n.created_at DESC`
    );
    return { documents, notes, waiting: await waitingCount() };
  }
);

/** Removes a saved note. WC/CC. */
export const deleteNote = api<{ id: number }, { deleted: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/assistant/knowledge/notes/:id" },
  async ({ id }) => {
    const auth = requireAssistant();
    const row = await db.rawQueryRow<{ title: string }>(`DELETE FROM knowledge_notes WHERE id = $1 RETURNING title`, id);
    if (!row) throw APIError.notFound("That note isn't there.");
    await logActivity({ user_id: auth.userID, action: "knowledge_note_deleted", entity_type: "knowledge_note", entity_id: String(id), details: { title: row.title } });
    return { deleted: true };
  }
);

// ─── Searching (used by the assistant's tools) ───────────────────────────────

export interface Passage {
  policy_id: number | null;
  note_id: number | null;
  title: string;
  page: number | null;
  text: string;
}

const PASSAGE_COLS = `policy_id::int AS policy_id, note_id::int AS note_id, title, page, text`;

/** The best passages for a question: all the words first, then any of them. */
export async function searchPassages(query: string, limit: number): Promise<Passage[]> {
  const strict = await db.rawQueryAll<Passage & { id: number }>(
    `SELECT id::int AS id, ${PASSAGE_COLS} FROM knowledge_chunks, websearch_to_tsquery('english', $1) q
     WHERE tsv @@ q ORDER BY ts_rank_cd(tsv, q, 32) DESC, id LIMIT $2`,
    query, limit
  );
  if (strict.length >= limit) return strict;
  const loose = anyWordQuery(query);
  if (!loose) return strict;
  const more = await db.rawQueryAll<Passage & { id: number }>(
    `SELECT id::int AS id, ${PASSAGE_COLS} FROM knowledge_chunks, to_tsquery('english', $1) q
     WHERE tsv @@ q AND NOT (id = ANY($3::bigint[]))
     ORDER BY ts_rank_cd(tsv, q, 32) DESC, id LIMIT $2`,
    loose, limit - strict.length, strict.map((p) => p.id)
  );
  return [...strict, ...more];
}

/** Whole pages of one document. */
export async function readPages(policyId: number, from: number, to: number): Promise<Passage[]> {
  return db.rawQueryAll<Passage>(
    `SELECT policy_id::int AS policy_id, NULL::int AS note_id, MIN(title) AS title, page, string_agg(text, E'\n' ORDER BY part) AS text
     FROM knowledge_chunks WHERE policy_id = $1 AND page BETWEEN $2 AND $3
     GROUP BY policy_id, page ORDER BY page`,
    policyId, from, to
  );
}

/** A note in full. */
export async function readNote(noteId: number): Promise<Passage | null> {
  return db.rawQueryRow<Passage>(
    `SELECT NULL::int AS policy_id, id::int AS note_id, title, NULL::int AS page,
            body || CASE WHEN source IS NULL THEN '' ELSE E'\n\nSource: ' || source END AS text
     FROM knowledge_notes WHERE id = $1`,
    noteId
  );
}
