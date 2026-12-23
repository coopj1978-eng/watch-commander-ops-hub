import { api, APIError } from "encore.dev/api";
import db from "../db";
import { logActivity } from "../logging/logger";
import { cleanShortcut, generalForm, mayChangeShortcut } from "../lib/shortcutRules";
import { requireAssistant } from "./access";
import type { ChatItem } from "./view";

// Shortcuts: questions worth asking again, as buttons on the new-chat screen
// for everyone who uses the assistant (John, 23 Dec 2026). A chat is only ever
// its own person's. When a question in it is useful, they can keep "a similar
// question" for the others: it starts in a general form (lib/shortcutRules.ts),
// they put it as they like, and only those words are kept. The page doesn't say
// who saved it; the activity log does, as for anything that's shared.

export interface Shortcut {
  id: number;
  /** May have blanks in it to fill in, like [name] or [date]. */
  question: string;
  /** You saved it, or you're the admin. */
  can_change: boolean;
}

const COLS = `id::int AS id, question, created_by`;
interface Row { id: number; question: string; created_by: string | null }

const THERE = "That one's a shortcut already.";
const names = async () => (await db.rawQueryAll<{ name: string | null }>(`SELECT name FROM users`)).map((u) => u.name ?? "");

/** The words to keep, checked. `id` is the shortcut they're for, when it's there already. */
async function checked(raw: string, id: number | null): Promise<string> {
  const r = cleanShortcut(raw, await names());
  if ("error" in r) throw APIError.invalidArgument(r.error);
  const same = await db.rawQueryRow<{ id: number }>(`SELECT id::int AS id FROM assistant_shortcuts WHERE LOWER(question) = LOWER($1)`, r.question);
  if (same && same.id !== id) throw APIError.alreadyExists(THERE);
  return r.question;
}

/** One you may change. */
async function yours(id: number, auth: { userID: string; isAdmin?: boolean }): Promise<Row> {
  const row = await db.rawQueryRow<Row>(`SELECT ${COLS} FROM assistant_shortcuts WHERE id = $1`, id);
  if (!row) throw APIError.notFound("That shortcut isn't there any more.");
  if (!mayChangeShortcut(auth, row.created_by)) throw APIError.permissionDenied("Only whoever saved it, or the admin, can change this.");
  return row;
}

/** Everyone's shortcuts, in the order they were added so each stays where it was. WC/CC. */
export const listShortcuts = api<void, { shortcuts: Shortcut[] }>(
  { auth: true, expose: true, method: "GET", path: "/assistant/shortcuts" },
  async () => {
    const auth = requireAssistant();
    const rows = await db.rawQueryAll<Row>(`SELECT ${COLS} FROM assistant_shortcuts ORDER BY id`);
    return { shortcuts: rows.map((r) => ({ id: r.id, question: r.question, can_change: mayChangeShortcut(auth, r.created_by) })) };
  },
);

/** Keeps a question for every WC and CC to use. */
export const addShortcut = api<{ question: string }, Shortcut>(
  { auth: true, expose: true, method: "POST", path: "/assistant/shortcuts" },
  async (req) => {
    const auth = requireAssistant();
    const question = await checked(req.question, null);
    const row = await db.rawQueryRow<{ id: number }>(
      `INSERT INTO assistant_shortcuts (question, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id::int AS id`, question, auth.userID,
    );
    if (!row) throw APIError.alreadyExists(THERE); // someone else, a moment ago
    await logActivity({ user_id: auth.userID, action: "add_shortcut", entity_type: "assistant_shortcut", entity_id: String(row.id), details: { title: question } });
    return { id: row.id, question, can_change: true };
  },
);

/** Puts one another way. */
export const updateShortcut = api<{ id: number; question: string }, Shortcut>(
  { auth: true, expose: true, method: "PATCH", path: "/assistant/shortcuts/:id" },
  async (req) => {
    const auth = requireAssistant();
    const was = await yours(req.id, auth);
    const question = await checked(req.question, req.id);
    if (question !== was.question) {
      await db.rawExec(`UPDATE assistant_shortcuts SET question = $2, updated_at = NOW() WHERE id = $1`, req.id, question);
      await logActivity({ user_id: auth.userID, action: "update_shortcut", entity_type: "assistant_shortcut", entity_id: String(req.id), details: { title: question, was: was.question } });
    }
    return { id: req.id, question, can_change: true };
  },
);

/** Takes one off, for everyone. */
export const removeShortcut = api<{ id: number }, void>(
  { auth: true, expose: true, method: "DELETE", path: "/assistant/shortcuts/:id" },
  async ({ id }) => {
    const auth = requireAssistant();
    const was = await yours(id, auth);
    await db.rawExec(`DELETE FROM assistant_shortcuts WHERE id = $1`, id);
    await logActivity({ user_id: auth.userID, action: "delete_shortcut", entity_type: "assistant_shortcut", entity_id: String(id), details: { title: was.question } });
  },
);

/** A chat's items, each question that could be a shortcut with the words to start it from. One that's there already isn't offered again. */
export async function offerShortcuts(items: ChatItem[]): Promise<ChatItem[]> {
  const [people, kept] = await Promise.all([names(), db.rawQueryAll<{ question: string }>(`SELECT question FROM assistant_shortcuts`)]);
  const there = new Set(kept.map((k) => k.question.toLowerCase()));
  return items.map((it) => {
    const shortcut = it.role === "user" ? generalForm(it.text, people) : null;
    return shortcut && !there.has(shortcut.toLowerCase()) ? { ...it, shortcut } : it;
  });
}
