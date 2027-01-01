import { api, APIError } from "encore.dev/api";
import { randomUUID } from "node:crypto";
import db from "../db";
import { logActivity } from "../logging/logger";
import { ATTACHED_TEXT_CHARS, attachedFileBlocks, chatTitle, cleanFileName, outcomeNote, ukDateTimeLabel, type AttachedText } from "../lib/assistantRules";
import { Permission, hasPermission } from "../auth/rbac";
import { OfficeError, kindOf, mimeFor, withExtension, type FileKind } from "../lib/office/zip";
import { requireAssistant } from "./access";
import { makeFilledForm } from "./forms";
import { documentText, keepInDocuments, saveNote } from "./knowledge";
import type { FormPayload } from "../lib/formProposal";
import { contextLine } from "./prompt";
import { offerShortcuts } from "./shortcuts";
import { confirmToilRecord } from "./toilRecord";
import { onDutyAt } from "./tools";
import { assistantSwitchedOn, assistantTurns } from "./turn";
import { chatItems, type ChatItem, type ProposalView } from "./view";

// The Station Assistant's chats (WC/CC/admin). Each person only ever sees
// their own. A message is saved and its reply made in the background
// (turn.ts); the page asks for the chat until it's no longer "working".

/** A reply still "working" after this long has gone wrong. */
const STALE_MS = 9 * 60_000;
const MAX_IMAGES = 4;
const MAX_IMAGE_CHARS = 6_800_000; // ~5 MB once decoded
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const KEEP_DAYS = 90;
const MAX_FILES = 3;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILE_CHARS = 14_000_000; // base64 of 10 MB
/** The categories in Documents (as on the Documents page). */
const DOC_CATEGORIES = ["Form", "Operational Guidance", "Policy", "Safety Bulletin", "SOP", "Training Material"];

export interface ChatSummary {
  id: number;
  title: string;
  status: string;
  updated_at: Date;
}

export interface ChatView {
  chat: ChatSummary & { error?: string | null };
  items: ChatItem[];
}

interface StatusResponse {
  /** The API key is set, so it can answer. */
  switched_on: boolean;
}

/** Whether the assistant can answer yet. WC/CC. */
export const status = api<void, StatusResponse>(
  { auth: true, expose: true, method: "GET", path: "/assistant/status" },
  async () => {
    requireAssistant();
    return { switched_on: assistantSwitchedOn() };
  }
);

interface ListChatsResponse {
  chats: ChatSummary[];
}

/** Your recent chats (kept for 90 days). */
export const listChats = api<void, ListChatsResponse>(
  { auth: true, expose: true, method: "GET", path: "/assistant/chats" },
  async () => {
    const auth = requireAssistant();
    await db.rawExec(`DELETE FROM assistant_chats WHERE user_id = $1 AND updated_at < NOW() - make_interval(days => $2)`, auth.userID, KEEP_DAYS);
    const chats = await db.rawQueryAll<ChatSummary>(
      `SELECT id::int AS id, title, status, updated_at FROM assistant_chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 40`,
      auth.userID
    );
    return { chats };
  }
);

async function loadView(chatId: number, userId: string): Promise<ChatView> {
  const row = await db.rawQueryRow<{ id: number; title: string; status: string; error: string | null; updated_at: Date; messages: any[] }>(
    `SELECT id::int AS id, title, status, error, updated_at, messages FROM assistant_chats WHERE id = $1 AND user_id = $2`,
    chatId, userId
  );
  if (!row) throw APIError.notFound("That chat isn't there.");
  if (row.status === "working" && Date.now() - new Date(row.updated_at).getTime() > STALE_MS) {
    await db.rawExec(`UPDATE assistant_chats SET status = 'failed', error = $2, turn_id = NULL WHERE id = $1 AND status = 'working'`, chatId, "That took too long and was stopped. Try again.");
    row.status = "failed";
    row.error = "That took too long and was stopped. Try again.";
  }
  const proposals = await db.rawQueryAll<ProposalView>(
    `SELECT id::int AS id, kind, summary, status, result, payload, tool_use_id FROM assistant_proposals WHERE chat_id = $1 ORDER BY id`,
    chatId
  );
  const { messages, ...chat } = row;
  return { chat, items: await offerShortcuts(chatItems(messages, proposals)) };
}

/** One chat, as the page shows it. */
export const getChat = api<{ id: number }, ChatView>(
  { auth: true, expose: true, method: "GET", path: "/assistant/chats/:id" },
  async ({ id }) => {
    const auth = requireAssistant();
    return loadView(id, auth.userID);
  }
);

export interface ImageInput {
  /** image/jpeg, image/png, image/gif or image/webp */
  media_type: string;
  /** The image, base64 (no data: prefix). */
  data: string;
}

export interface FileInput {
  /** The file's name, e.g. "Overtime claim.docx". */
  name: string;
  /** The file, base64 (no data: prefix): a PDF, Word (.docx) or Excel (.xlsx) file. */
  data: string;
  /** Also keep it in Documents, read into the knowledge base, for everyone to use (WC). */
  save?: boolean;
  /** Its Documents category when it's kept, e.g. "Form" or "SOP". */
  category?: string;
}

interface SendRequest {
  /** Leave out to start a new chat. */
  chat_id?: number;
  text: string;
  images?: ImageInput[];
  files?: FileInput[];
}

interface ReadFile {
  name: string;
  kind: FileKind;
  bytes: Buffer;
  read: { parts: string[]; total: number };
  save: boolean;
  category: string | null;
}

/** Checks and reads each attached file, before anything is saved. */
async function readFiles(files: FileInput[], canSave: boolean): Promise<ReadFile[]> {
  if (files.length > MAX_FILES) throw APIError.invalidArgument(`Up to ${MAX_FILES} files at a time.`);
  const out: ReadFile[] = [];
  for (const f of files) {
    const given = cleanFileName(f.name);
    const data = String(f.data ?? "").replace(/\s/g, "");
    if (!data || data.length > MAX_FILE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) {
      throw APIError.invalidArgument(`${given} is too big or unreadable. Files can be up to 10 MB.`);
    }
    const bytes = Buffer.from(data, "base64");
    if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw APIError.invalidArgument(`${given} is too big. Files can be up to 10 MB.`);
    let kind: FileKind | null;
    try {
      kind = kindOf(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), given);
    } catch (e) {
      if (e instanceof OfficeError) throw APIError.invalidArgument(`${given}: ${e.message}`);
      throw e;
    }
    if (!kind) throw APIError.invalidArgument(`${given} can't be read. Add a PDF, Word (.docx) or Excel (.xlsx) file, or a screenshot.`);
    const name = withExtension(given, kind);
    const read = await documentText(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), name).catch(() => ({
      problem: "It may be damaged or password-protected.",
    }));
    if ("problem" in read) throw APIError.invalidArgument(`Couldn't read ${name}. ${read.problem}`);
    if (f.save && !canSave) {
      throw APIError.permissionDenied("Only a Watch Commander can save files to Documents. Untick \"Save to Documents\" to just ask about it.");
    }
    const category = f.category && DOC_CATEGORIES.includes(f.category) ? f.category : null;
    out.push({ name, kind, bytes, read, save: !!f.save, category });
  }
  return out;
}

/** Sends a message; the reply follows in the background (poll getChat). */
export const send = api<SendRequest, ChatView>(
  { auth: true, expose: true, method: "POST", path: "/assistant/chats/send", bodyLimit: 31457280 },
  async ({ chat_id, text, images, files }) => {
    const auth = requireAssistant();
    const typed = (text ?? "").trim().slice(0, 30_000);
    const pics = images ?? [];
    if (!typed && !pics.length && !files?.length) throw APIError.invalidArgument("Type a message or add a screenshot or file.");
    if (pics.length > MAX_IMAGES) throw APIError.invalidArgument(`Up to ${MAX_IMAGES} screenshots at a time.`);
    for (const p of pics) {
      if (!IMAGE_TYPES.includes(p.media_type)) throw APIError.invalidArgument("Screenshots must be JPEG, PNG, GIF or WebP.");
      if (!p.data || p.data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=\s]+$/.test(p.data.slice(0, 200))) {
        throw APIError.invalidArgument("One of the screenshots is too big or unreadable — try a smaller one.");
      }
    }

    const me = await db.rawQueryRow<{ name: string; role: string; watch_unit: string | null }>(
      `SELECT name, role, watch_unit FROM users WHERE id = $1`, auth.userID
    );
    if (!me) throw APIError.notFound("You're not on the system.");
    // Read every file first, so one that can't be read stops the message before anything's saved.
    const docs = await readFiles(files ?? [], hasPermission(auth, Permission.CREATE_POLICIES));

    let chatId = chat_id;
    let messages: any[] = [];
    if (chatId) {
      const row = await db.rawQueryRow<{ status: string; updated_at: Date; messages: any[] }>(
        `SELECT status, updated_at, messages FROM assistant_chats WHERE id = $1 AND user_id = $2`, chatId, auth.userID
      );
      if (!row) throw APIError.notFound("That chat isn't there.");
      if (row.status === "working" && Date.now() - new Date(row.updated_at).getTime() < STALE_MS) {
        throw APIError.failedPrecondition("Wait for the reply before sending another message.");
      }
      messages = row.messages;
    }
    // Kept in Documents before the chat's made, so a failure here leaves no empty chat.
    const kept: AttachedText["document"][] = [];
    for (const d of docs) {
      kept.push(d.save
        ? await keepInDocuments({ fileName: d.name, bytes: d.bytes, contentType: mimeFor(d.kind, d.name), category: d.category, read: d.read }, auth.userID)
        : null);
    }
    if (!chatId) {
      const row = await db.rawQueryRow<{ id: number }>(
        `INSERT INTO assistant_chats (user_id, title) VALUES ($1, $2) RETURNING id::int AS id`,
        auth.userID, chatTitle(typed || (docs[0]?.name ?? ""), pics.length > 0)
      );
      chatId = row!.id;
    }

    // What happened to its earlier cards, so it doesn't think they were added (or weren't).
    const decided = await db.rawQueryAll<{ id: number; summary: string; status: string; result: string | null }>(
      `UPDATE assistant_proposals SET reported = TRUE
       WHERE chat_id = $1 AND reported = FALSE AND status <> 'pending'
       RETURNING id::int AS id, summary, status, result`,
      chatId
    );
    const now = new Date();
    const content: any[] = [{
      type: "text",
      text: contextLine({ name: me.name, role: me.role, watch: me.watch_unit, nowLabel: ukDateTimeLabel(now), onDuty: onDutyAt(now) }),
    }];
    const outcomes = outcomeNote(decided.sort((a, b) => a.id - b.id));
    if (outcomes) content.push({ type: "text", text: outcomes });
    for (const p of pics) content.push({ type: "image", source: { type: "base64", media_type: p.media_type, data: p.data.replace(/\s/g, "") } });
    let budget = ATTACHED_TEXT_CHARS;
    for (const [i, d] of docs.entries()) {
      const attached: AttachedText = { name: d.name, parts: d.read.parts, document: kept[i] };
      const { blocks, used } = attachedFileBlocks(attached, budget);
      budget = Math.max(0, budget - used);
      content.push(...blocks);
    }
    if (typed) content.push({ type: "text", text: typed });
    messages = [...messages, { role: "user", content }];

    const turnId = randomUUID();
    await db.rawExec(
      `UPDATE assistant_chats SET messages = $2::text::jsonb, status = 'working', error = NULL, turn_id = $3, updated_at = NOW() WHERE id = $1`,
      chatId, JSON.stringify(messages), turnId
    );
    await assistantTurns.publish({ chatId: chatId!, turnId });
    return loadView(chatId!, auth.userID);
  }
);

/** Tries the last message again after a failure. */
export const retry = api<{ id: number }, ChatView>(
  { auth: true, expose: true, method: "POST", path: "/assistant/chats/:id/retry" },
  async ({ id }) => {
    const auth = requireAssistant();
    const turnId = randomUUID();
    const row = await db.rawQueryRow<{ id: number }>(
      `UPDATE assistant_chats SET status = 'working', error = NULL, turn_id = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'failed' RETURNING id::int AS id`,
      id, auth.userID, turnId
    );
    if (!row) throw APIError.failedPrecondition("There's nothing to try again.");
    await assistantTurns.publish({ chatId: id, turnId });
    return loadView(id, auth.userID);
  }
);

/** Removes one of your chats. */
export const deleteChat = api<{ id: number }, { deleted: boolean }>(
  { auth: true, expose: true, method: "DELETE", path: "/assistant/chats/:id" },
  async ({ id }) => {
    const auth = requireAssistant();
    const row = await db.rawQueryRow<{ id: number }>(`DELETE FROM assistant_chats WHERE id = $1 AND user_id = $2 RETURNING id::int AS id`, id, auth.userID);
    if (!row) throw APIError.notFound("That chat isn't there.");
    return { deleted: true };
  }
);

interface DecideRequest {
  id: number;
  /**
   * "confirm" saves a note card, makes the filled copy of a form card
   * (checking it still fills), or does everything on a card that puts a TOIL
   * record right. For other cards the page sends the card's request to the
   * hub itself (as the person), then reports "done" or "failed" here; "skip"
   * dismisses a card.
   */
  action: "confirm" | "done" | "failed" | "skip";
  /** What happened, e.g. the hub's error message. */
  result?: string;
}

/** Confirm, skip, or record what happened to a card. */
export const decideProposal = api<DecideRequest, ProposalView>(
  { auth: true, expose: true, method: "POST", path: "/assistant/proposals/:id/decide" },
  async ({ id, action, result }) => {
    const auth = requireAssistant();
    const p = await db.rawQueryRow<ProposalView & { user_id: string }>(
      `SELECT id::int AS id, kind, summary, status, result, payload, tool_use_id, user_id FROM assistant_proposals WHERE id = $1`, id
    );
    if (!p || p.user_id !== auth.userID) throw APIError.notFound("That card isn't there.");
    // All of it or none of it, and pressing it again does nothing more.
    if (action === "confirm" && p.kind === "toil_record") return confirmToilRecord(id, auth.userID);
    if (p.status !== "pending" && !(p.status === "failed" && (action === "done" || action === "failed" || action === "confirm"))) {
      throw APIError.failedPrecondition(p.status === "done" ? "That's been done already." : "That card's been dealt with.");
    }

    let status: string, note: string | null = (result ?? "").trim().slice(0, 500) || null;
    if (action === "confirm" && p.kind === "form") {
      const made = await makeFilledForm(p.payload as FormPayload);
      status = "done";
      note = `Filled in as "${made.file_name}" — ready to download or email`;
    } else if (action === "confirm") {
      if (p.kind !== "note") throw APIError.invalidArgument("Only a note or form card is confirmed here.");
      const pl = p.payload as { title: string; body: string; source?: string; tags?: string[] };
      const saved = await saveNote(pl, auth.userID);
      status = "done";
      note = `Saved in Documents as note ${saved.id}`;
    } else if (action === "skip") {
      status = "skipped";
    } else if (action === "done" || action === "failed") {
      if (p.kind === "note" || p.kind === "form" || p.kind === "toil_record") throw APIError.invalidArgument("Confirm this card instead.");
      status = action;
    } else {
      throw APIError.invalidArgument("Unknown action.");
    }

    // A Confirm can be on its way through while it's being skipped: what's been done isn't skipped.
    const row = await db.rawQueryRow<ProposalView>(
      `UPDATE assistant_proposals SET status = $2, result = $3, decided_at = NOW(), reported = FALSE WHERE id = $1 ${action === "skip" ? "AND status = 'pending'" : ""}
       RETURNING id::int AS id, kind, summary, status, result, payload, tool_use_id`,
      id, status, note
    );
    if (!row) throw APIError.failedPrecondition("That card's been dealt with.");
    if (status === "done") {
      // One for their own calendar is only theirs in the log too (lib/logPrivacy.ts).
      const personal = p.kind === "calendar" && (p.payload as { calendar_visibility?: string }).calendar_visibility === "personal";
      await logActivity({ user_id: auth.userID, action: "assistant_card_confirmed", entity_type: "assistant_proposal", entity_id: String(id), details: { kind: p.kind, summary: p.summary, ...(personal && { personal }) } });
    }
    return row;
  }
);
