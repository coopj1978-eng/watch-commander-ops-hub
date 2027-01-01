// Turns a chat as sent to Claude (assistant_chats.messages) into what the
// page shows: each person's message, and each reply with its sources, what
// the assistant looked at, and its cards. Images are counted, not sent back.
// No Encore imports, so it can be unit-tested.
import { ATTACHED_PREFIX, parseAttachedNote } from "../lib/assistantRules";

export interface ProposalView {
  id: number;
  kind: string;
  summary: string;
  status: string;
  result?: string | null;
  payload: Record<string, any>;
  tool_use_id?: string | null;
}

export interface SourceView {
  n: number;
  title: string;
  /** hub:document/12#page=4 or hub:note/3 */
  source: string;
  quote: string;
}

export interface AttachedFileView {
  name: string;
  /** Its id in Documents, if it was saved there. */
  document?: number | null;
}

export interface ChatItem {
  role: "user" | "assistant";
  /** Assistant text has [n] after each cited part, matching `sources`. */
  text: string;
  images?: number;
  /** Files added to the message, with where they're kept in Documents. */
  files?: AttachedFileView[];
  /** A person's question put in a general form, for the box that saves it as a shortcut to start with. Only when there's one worth keeping that isn't there already. */
  shortcut?: string;
  sources?: SourceView[];
  activity?: string[];
  proposals?: ProposalView[];
  /** Answered by Claude's backup model after the main one declined. */
  backup_model?: boolean;
}

type Block = Record<string, any>;
type Message = { role: string; content: string | Block[] };

const blocks = (m: Message): Block[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content ?? []);

/** Lines added by the hub to a person's message, not typed by them. */
export const HUB_PREFIXES = ["[Context]", "[What happened to your earlier suggestions]", "[Tool limit]", ATTACHED_PREFIX];
const isHubText = (t: string) => HUB_PREFIXES.some((p) => t.startsWith(p));

const clip = (s: unknown, n = 60) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function activityLabel(name: string, input: Record<string, any> = {}): string | null {
  switch (name) {
    case "search_knowledge": return `Searched the documents and notes for “${clip(input.query)}”`;
    case "read_document": return input.note_id != null ? "Read a saved note" : `Read document ${input.document_id ?? ""} pages ${input.from_page ?? 1}–${input.to_page ?? (Number(input.from_page ?? 1) + 3)}`.trim();
    case "list_documents": return "Looked at what's in Documents";
    case "equipment_report": return `Checked the J4 and kit records${input.appliance ? ` for ${input.appliance}` : ""}${input.category ? ` (${input.category})` : ""}`;
    case "find_people": return input.name ? `Looked up “${clip(input.name, 30)}”`
      : input.qualification === "Driver" ? "Looked up who's a Driver"
      : input.qualification === "On the driver pathway" ? "Looked up who's on the driver pathway"
      : input.qualification ? `Looked up who has ${clip(input.qualification, 30)}`
      : input.skill ? `Looked up who has ${clip(input.skill, 30)}`
      : "Looked up people";
    case "calendar_entries": return `Checked the calendar ${input.from ?? ""} to ${input.to ?? ""}`.trim();
    case "shift_bookings": return `Checked bookings ${input.from ?? ""} to ${input.to ?? ""}`.trim();
    case "toil_record": return input.person ? `Checked the TOIL record for “${clip(input.person, 30)}”` : "Checked your TOIL record";
    case "training_sessions": return "Checked training sessions";
    case "watch_on_duty": return `Checked the rota for ${input.date ?? ""} ${input.time ?? ""}`.trim();
    case "read_form": return `Opened form ${input.document_id ?? ""} to see its boxes`.replace("  ", " ");
    default: return null;
  }
}

/** A person's message: just the parts they typed, how many images, and the files they added. */
function userItem(m: Message): ChatItem | null {
  const bs = blocks(m);
  if (bs.length && bs.every((b) => b.type === "tool_result")) return null;
  const text = bs.filter((b) => b.type === "text" && !isHubText(String(b.text ?? ""))).map((b) => b.text).join("\n\n").trim();
  const images = bs.filter((b) => b.type === "image").length;
  const files = bs.flatMap((b) => (b.type === "text" ? [parseAttachedNote(String(b.text ?? ""))] : [])).filter((f): f is AttachedFileView & { document: number | null } => f !== null);
  if (!text && !images && !files.length) return null;
  return { role: "user", text, ...(images ? { images } : {}), ...(files.length ? { files } : {}) };
}

export function chatItems(messages: Message[], proposals: ProposalView[]): ChatItem[] {
  const items: ChatItem[] = [];
  let cur: (ChatItem & { _src: Map<string, number> }) | null = null;
  const byTool = new Map(proposals.filter((p) => p.tool_use_id).map((p) => [p.tool_use_id!, p]));

  for (const m of messages) {
    if (m.role === "user") {
      const u = userItem(m);
      if (u) { cur = null; items.push(u); }
      continue;
    }
    if (m.role !== "assistant") continue;
    if (!cur) {
      cur = { role: "assistant", text: "", _src: new Map() };
      items.push(cur);
    }
    for (const b of blocks(m)) {
      if (b.type === "fallback") cur.backup_model = true;
      if (b.type === "tool_use") {
        const label = activityLabel(b.name, b.input);
        if (label) (cur.activity ??= []).push(label);
        const p = byTool.get(b.id);
        if (p) (cur.proposals ??= []).push(p);
      }
      if (b.type !== "text") continue;
      let text = String(b.text ?? "");
      const marks: number[] = [];
      for (const c of (b.citations ?? []) as Block[]) {
        if (!c?.source) continue;
        const key = `${c.source}|${c.title ?? ""}`;
        let n = cur._src.get(key);
        if (n == null) {
          n = cur._src.size + 1;
          cur._src.set(key, n);
          (cur.sources ??= []).push({ n, title: String(c.title ?? c.source), source: String(c.source), quote: clip(c.cited_text, 300) });
        }
        if (!marks.includes(n)) marks.push(n);
      }
      if (marks.length) text = text.replace(/(\s*)$/, `${marks.map((n) => `[${n}]`).join("")}$1`);
      cur.text += text;
    }
  }
  return items.map((it) => {
    const { _src, ...rest } = it as ChatItem & { _src?: unknown };
    void _src;
    return { ...rest, text: rest.text.trim() };
  });
}
