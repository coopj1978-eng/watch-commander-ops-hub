import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import log from "encore.dev/log";
import { extractText, getDocumentProxy } from "unpdf";
import db from "../db";
import { policyDocuments } from "../storage";
import { logActivity } from "../logging/logger";
import { requireAssistant } from "./access";
import { anyWordQuery, looksScanned, noteToChunks, pagesToChunks, partName, titleFromFileName, type IndexChunk } from "../lib/assistantRules";
import { readDocx } from "../lib/office/docx";
import { readXlsx } from "../lib/office/xlsx";
import { OfficeError, kindOf } from "../lib/office/zip";

// The knowledge base the assistant answers from (John, Dec 2026: "I have SFRS
// knowledge base on Claude … many SOPs and relative pieces of info … the idea
// is to keep updating so I can access the knowledge quickly"). Every PDF in
// Policies is read into text page by page, so a question finds the right
// page and the answer can name it; Word files are read a few paragraphs (a
// "section") at a time and Excel files a sheet at a time. Notes saved from
// the chat (a long email made short) are searched the same way, but only for
// whoever saved them: a note is theirs alone, the admin included (John, 23 Dec
// 2026: "should only be seen by the person that wrote those").

// ─── Reading the documents ───────────────────────────────────────────────────

const SCAN_NOTE = "No text could be read from this PDF — it looks like a scan. Save it from Word or Outlook as a PDF (not scanned) and upload it again.";
const OLD_DOC = "This is an old Word file (.doc), which can't be read or filled in. Open it in Word, choose File → Save As → Word Document (.docx), and upload that.";
const OLD_XLS = "This is an old Excel file (.xls), which can't be read or filled in. Open it in Excel, choose File → Save As → Excel Workbook (.xlsx), and upload that.";
const EMPTY = "No text was found in this file.";

/** The text of a document, one string per page (PDF), section (Word) or sheet (Excel). */
export async function documentText(file: Uint8Array, fileName: string): Promise<{ parts: string[]; total: number } | { problem: string; total?: number }> {
  let kind;
  try { kind = kindOf(file, fileName); } catch (e) { if (e instanceof OfficeError) return { problem: e.message }; throw e; }
  switch (kind) {
    case "pdf": {
      const pdf = await getDocumentProxy(file);
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text)];
      if (looksScanned(pages)) return { problem: SCAN_NOTE, total: totalPages };
      return { parts: pages, total: totalPages };
    }
    case "docx":
    case "xlsx": {
      try {
        const parts = kind === "docx" ? readDocx(file) : readXlsx(file);
        if (!parts.join("").trim()) return { problem: EMPTY, total: 0 };
        return { parts, total: parts.length };
      } catch (e) {
        if (e instanceof OfficeError) return { problem: e.message };
        throw e;
      }
    }
    case "doc": return { problem: OLD_DOC };
    case "xls": return { problem: OLD_XLS };
    default: return { problem: "This kind of file can't be read. Upload a PDF, Word (.docx) or Excel (.xlsx) file." };
  }
}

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

/** Puts a document's text (already read) into the knowledge base. */
async function saveIndex(id: number, title: string, read: { parts: string[]; total: number }) {
  await saveChunks({ policyId: id }, title, pagesToChunks(read.parts));
  await db.rawExec(
    `UPDATE policy_docs SET indexed_at = NOW(), index_pages = $2, index_error = NULL, total_pages = COALESCE(total_pages, $2) WHERE id = $1`,
    id, read.total
  );
}

/**
 * Keeps a file added in a chat in Documents, read into the knowledge base
 * straight away. The same file (name and size) already there is used, not
 * saved twice.
 */
export async function keepInDocuments(
  f: { fileName: string; bytes: Buffer; contentType: string; category: string | null; read: { parts: string[]; total: number } },
  userId: string
): Promise<{ id: number; title: string; alreadyThere: boolean }> {
  const same = await db.rawQueryRow<{ id: number; title: string; indexed: boolean }>(
    `SELECT id::int AS id, title, indexed_at IS NOT NULL AS indexed FROM policy_docs WHERE file_name = $1 AND file_size = $2 ORDER BY id DESC LIMIT 1`,
    f.fileName, f.bytes.length
  );
  if (same) {
    if (!same.indexed) await saveIndex(same.id, same.title, f.read);
    return { id: same.id, title: same.title, alreadyThere: true };
  }
  const title = titleFromFileName(f.fileName);
  const filePath = `policies/${Date.now()}-${f.fileName}`;
  await policyDocuments.upload(filePath, f.bytes, { contentType: f.contentType });
  const row = await db.rawQueryRow<{ id: number }>(
    `INSERT INTO policy_docs (title, file_name, file_path, file_size, category, tags, uploaded_by, total_pages)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::int AS id`,
    title, f.fileName, filePath, f.bytes.length, f.category, ["Added from the assistant"], userId, f.read.total
  );
  if (!row) throw APIError.internal("Couldn't save the file to Documents.");
  await saveIndex(row.id, title, f.read);
  await logActivity({
    user_id: userId, action: "upload_policy", entity_type: "policy", entity_id: String(row.id),
    details: { title, file_name: f.fileName, from: "assistant" },
  });
  return { id: row.id, title, alreadyThere: false };
}

/** Reads one document into the knowledge base. Never throws: a failure is kept on the document. */
export async function indexPolicy(id: number): Promise<ReadResult> {
  const doc = await db.rawQueryRow<{ id: number; title: string; file_path: string; file_name: string }>(
    `SELECT id::int AS id, title, file_path, file_name FROM policy_docs WHERE id = $1`, id
  );
  if (!doc) return { id, title: "", pages: 0, error: "Not found." };
  try {
    const file = new Uint8Array(await policyDocuments.download(doc.file_path));
    const read = await documentText(file, doc.file_name);
    if ("problem" in read) {
      await db.rawExec(`DELETE FROM knowledge_chunks WHERE policy_id = $1`, id);
      await db.rawExec(`UPDATE policy_docs SET indexed_at = NULL, index_pages = $2, index_error = $3 WHERE id = $1`, id, read.total ?? null, read.problem);
      return { id, title: doc.title, pages: read.total ?? 0, error: read.problem };
    }
    await saveIndex(id, doc.title, read);
    return { id, title: doc.title, pages: read.total };
  } catch (err) {
    log.error(err as Error, "couldn't read policy document", { policy_id: id });
    const msg = "Couldn't read this file. It may be damaged or password-protected.";
    await db.rawExec(`UPDATE policy_docs SET indexed_at = NULL, index_error = $2 WHERE id = $1`, id, msg).catch(() => {});
    return { id, title: doc.title, pages: 0, error: msg };
  }
}

/**
 * Documents not read yet, oldest first. (Not "changed since": opening a
 * document to download it touches updated_at, and a file is never replaced.)
 */
async function waiting(limit: number): Promise<number[]> {
  const rows = await db.rawQueryAll<{ id: number }>(
    `SELECT id::int AS id FROM policy_docs
     WHERE index_error IS NULL AND indexed_at IS NULL
     ORDER BY created_at LIMIT $1`,
    limit
  );
  return rows.map((r) => r.id);
}

async function waitingCount(): Promise<number> {
  const r = await db.rawQueryRow<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM policy_docs WHERE index_error IS NULL AND indexed_at IS NULL`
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
  /** Pages (PDF), sections (Word) or sheets (Excel). */
  pages?: number | null;
  /** "page", "section" or "sheet". */
  part_name: string;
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
}

/** The notes this person has saved, newest first. */
export async function savedNotes(userId: string): Promise<KnowledgeNote[]> {
  return db.rawQueryAll<KnowledgeNote>(
    `SELECT id::int AS id, title, body, source, tags, created_at FROM knowledge_notes WHERE created_by = $1 ORDER BY created_at DESC`,
    userId
  );
}

interface KnowledgeResponse {
  documents: KnowledgeDocument[];
  /** Your own: nobody else's are given. */
  notes: KnowledgeNote[];
  /** Documents not read yet. */
  waiting: number;
}

/** What's in the knowledge base. WC/CC. */
export const getKnowledge = api<void, KnowledgeResponse>(
  { auth: true, expose: true, method: "GET", path: "/assistant/knowledge" },
  async () => {
    const auth = requireAssistant();
    const rows = await db.rawQueryAll<Omit<KnowledgeDocument, "part_name"> & { file_name: string }>(
      `SELECT id::int AS id, title, category, file_name, COALESCE(index_pages, total_pages) AS pages, indexed_at AS read_at, index_error AS problem
       FROM policy_docs ORDER BY lower(title)`
    );
    const documents = rows.map(({ file_name, ...d }) => ({ ...d, part_name: partName(file_name) }));
    return { documents, notes: await savedNotes(auth.userID), waiting: await waitingCount() };
  }
);

/** Removes a note you saved. WC/CC. */
export const deleteNote = api<{ id: number }, { deleted: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/assistant/knowledge/notes/:id" },
  async ({ id }) => {
    const auth = requireAssistant();
    const row = await db.rawQueryRow<{ title: string }>(`DELETE FROM knowledge_notes WHERE id = $1 AND created_by = $2 RETURNING title`, id, auth.userID);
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
  /** The document's file name (its kind decides whether `page` is a page, section or sheet). */
  file_name?: string | null;
}

const PASSAGE_COLS = `policy_id::int AS policy_id, note_id::int AS note_id, title, page, text,
  (SELECT file_name FROM policy_docs pd WHERE pd.id = knowledge_chunks.policy_id) AS file_name`;

/** SQL: what this person may be given: any file, and the notes they saved. `me` is the placeholder holding their id. */
const forThem = (me: string) => `(note_id IS NULL OR note_id IN (SELECT id FROM knowledge_notes WHERE created_by = ${me}))`;

/** The best passages for a question: all the words first, then any of them. */
export async function searchPassages(query: string, limit: number, userId: string): Promise<Passage[]> {
  const strict = await db.rawQueryAll<Passage & { id: number }>(
    `SELECT id::int AS id, ${PASSAGE_COLS} FROM knowledge_chunks, websearch_to_tsquery('english', $1) q
     WHERE tsv @@ q AND ${forThem("$3")} ORDER BY ts_rank_cd(tsv, q, 32) DESC, id LIMIT $2`,
    query, limit, userId
  );
  if (strict.length >= limit) return strict;
  const loose = anyWordQuery(query);
  if (!loose) return strict;
  const more = await db.rawQueryAll<Passage & { id: number }>(
    `SELECT id::int AS id, ${PASSAGE_COLS} FROM knowledge_chunks, to_tsquery('english', $1) q
     WHERE tsv @@ q AND NOT (id = ANY($3::bigint[])) AND ${forThem("$4")}
     ORDER BY ts_rank_cd(tsv, q, 32) DESC, id LIMIT $2`,
    loose, limit - strict.length, strict.map((p) => p.id), userId
  );
  return [...strict, ...more];
}

/** Is there anything at all to search, for this person? */
export async function anyPassages(userId: string): Promise<boolean> {
  const row = await db.rawQueryRow<{ there: boolean }>(`SELECT EXISTS (SELECT 1 FROM knowledge_chunks WHERE ${forThem("$1")}) AS there`, userId);
  return row?.there ?? false;
}

/** Whole pages of one document. */
export async function readPages(policyId: number, from: number, to: number): Promise<Passage[]> {
  return db.rawQueryAll<Passage>(
    `SELECT policy_id::int AS policy_id, NULL::int AS note_id, MIN(title) AS title, page, string_agg(text, E'\n' ORDER BY part) AS text,
            (SELECT file_name FROM policy_docs WHERE id = $1) AS file_name
     FROM knowledge_chunks WHERE policy_id = $1 AND page BETWEEN $2 AND $3
     GROUP BY policy_id, page ORDER BY page`,
    policyId, from, to
  );
}

/** One of this person's notes in full. */
export async function readNote(noteId: number, userId: string): Promise<Passage | null> {
  return db.rawQueryRow<Passage>(
    `SELECT NULL::int AS policy_id, id::int AS note_id, title, NULL::int AS page,
            body || CASE WHEN source IS NULL THEN '' ELSE E'\n\nSource: ' || source END AS text
     FROM knowledge_notes WHERE id = $1 AND created_by = $2`,
    noteId, userId
  );
}
