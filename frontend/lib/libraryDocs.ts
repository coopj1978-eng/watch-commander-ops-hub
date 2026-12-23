import type { assistant, policy } from "@/client";
import { docTitle } from "./docTitle";

// Library → Documents is the one place for what the station keeps (John, 23 Dec
// 2026: "where I would put all the info for the assistant to scan and for users
// to read"). The files, and the notes saved from the Station Assistant's chats,
// are one list there. This is the list's own rules; the page is pages/Policies.tsx.

type Doc = policy.PolicyDoc;
type Note = assistant.KnowledgeNote;

/** A line of the list. */
export type Item = { kind: "file"; doc: Doc } | { kind: "note"; note: Note };

/** Files and notes together, newest first. */
export function libraryItems(docs: Doc[], notes: Note[]): Item[] {
  const added = (i: Item) => Date.parse(i.kind === "file" ? i.doc.uploaded_at : i.note.created_at) || 0;
  return [
    ...docs.map((doc): Item => ({ kind: "file", doc })),
    ...notes.map((note): Item => ({ kind: "note", note })),
  ].sort((a, b) => added(b) - added(a));
}

/** What the drop-down can ask for besides a category by its name. */
export const EVERYTHING = "~all";
export const NO_CATEGORY = "~none";
export const NOTES = "~notes";
export const UNREADABLE = "~unreadable";

/** Is every word typed in there somewhere, in any order? */
function hasWords(typed: string, ...fields: (string | null | undefined)[]): boolean {
  const all = fields.filter(Boolean).join("\n").toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((w) => all.includes(w));
}

/** Does it belong with what's picked and typed? A file goes by its name, category and tags; a note by anything in it. */
export function isShown(item: Item, picked: string, typed: string): boolean {
  if (item.kind === "note") {
    const { title, body, source, tags } = item.note;
    return (picked === EVERYTHING || picked === NOTES) && hasWords(typed, title, body, source, ...tags);
  }
  const { doc } = item;
  const wanted = picked === EVERYTHING
    || (picked === NO_CATEGORY ? !doc.category : picked === UNREADABLE ? !!doc.index_error : doc.category === picked);
  return wanted && hasWords(typed, doc.title, docTitle(doc.title), doc.file_name, doc.category, ...(doc.tags ?? []));
}

/** How far the assistant has got with the files. (A note is read as it's saved.) */
export interface ReadingState { total: number; read: number; waiting: number; unreadable: number }

export function readingState(docs: Doc[]): ReadingState {
  const unreadable = docs.filter((d) => d.index_error).length;
  const waiting = docs.filter((d) => !d.index_error && !d.indexed_at).length;
  return { total: docs.length, read: docs.length - unreadable - waiting, waiting, unreadable };
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "16 documents and 5 notes. The assistant has read them all.", or what's still to read and what can't be. */
export function readingWords({ total, read, waiting, unreadable }: ReadingState, notes: number): string {
  if (!waiting && !unreadable) {
    const there = [total > 0 && count(total, "document"), notes > 0 && count(notes, "note")].filter(Boolean).join(" and ");
    return `${there}. The assistant has read ${total + notes === 1 ? "it" : "them all"}.`;
  }
  // New ones are read ten an hour, so a big pile takes longer.
  const soon = waiting <= 10 ? ", which happens within the hour" : "";
  if (total === 1) return waiting ? `The assistant hasn't read it yet${soon}.` : "The assistant can't read it.";
  return [
    `The assistant has read ${read || "none"} of the ${total} documents.`,
    waiting > 0 && `${waiting} ${waiting === 1 ? "is" : "are"} still to read${soon}.`,
    unreadable > 0 && `${unreadable} can't be read.`,
  ].filter(Boolean).join(" ");
}
