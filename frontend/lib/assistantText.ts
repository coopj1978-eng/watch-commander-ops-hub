// The Station Assistant's replies (Dec 2026) come back in light Markdown:
// headings, numbered steps, bullet points, simple tables, **bold**, links,
// and [1]-style marks that point at the SOP page a sentence came from. This
// turns a reply into blocks the page draws itself — never HTML — and a link is
// only a link if it's http(s) or mailto (guideMarkup's rules).
import { parseInline, type Inline } from "./guideMarkup";

export type ReplyInline = Inline | { kind: "cite"; n: number };

export type ReplyBlock =
  | { kind: "heading"; text: ReplyInline[] }
  | { kind: "steps"; items: ReplyInline[][]; start: number }
  | { kind: "bullets"; items: ReplyInline[][] }
  | { kind: "table"; head: ReplyInline[][]; rows: ReplyInline[][][] }
  | { kind: "quote"; lines: ReplyInline[][] }
  | { kind: "para"; lines: ReplyInline[][] };

const CITE = /\[(\d{1,2})\]/g;

/** One line's words: bold, links, and citation marks. Inline code loses its backticks. */
export function replyInline(text: string): ReplyInline[] {
  const out: ReplyInline[] = [];
  const clean = text.replace(/`([^`]+)`/g, "$1");
  let last = 0;
  for (const m of clean.matchAll(CITE)) {
    if (m.index! > last) out.push(...parseInline(clean.slice(last, m.index)));
    out.push({ kind: "cite", n: Number(m[1]) });
    last = m.index! + m[0].length;
  }
  if (last < clean.length) out.push(...parseInline(clean.slice(last)));
  // "**bold**" split by a citation mark leaves stray asterisks — tidy them.
  return out.map((x) => (x.kind === "text" ? { ...x, text: x.text.replace(/\*\*/g, "") } : x)).filter((x) => x.kind !== "text" || x.text !== "");
}

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isRule = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function parseReply(body: string): ReplyBlock[] {
  const lines = (body ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReplyBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", lines: para.map(replyInline) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); continue; }

    const h = /^#{1,6}\s+(.*)$/.exec(t);
    if (h) { flush(); blocks.push({ kind: "heading", text: replyInline(h[1].replace(/\*\*/g, "")) }); continue; }

    if (t.startsWith("|") && i + 1 < lines.length && isRule(lines[i + 1])) {
      flush();
      const head = cells(t).map(replyInline);
      const rows: ReplyInline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(cells(lines[i]).map(replyInline)); i++; }
      i--;
      blocks.push({ kind: "table", head, rows });
      continue;
    }

    const step = /^(\d{1,3})[.)]\s+(.*)$/.exec(t);
    if (step) {
      flush();
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "steps") prev.items.push(replyInline(step[2]));
      else blocks.push({ kind: "steps", items: [replyInline(step[2])], start: Number(step[1]) });
      continue;
    }

    const bullet = /^[-*•]\s+(.*)$/.exec(t);
    if (bullet) {
      flush();
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "bullets") prev.items.push(replyInline(bullet[1]));
      else blocks.push({ kind: "bullets", items: [replyInline(bullet[1])] });
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(t);
    if (quote) {
      flush();
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "quote") prev.lines.push(replyInline(quote[1]));
      else blocks.push({ kind: "quote", lines: [replyInline(quote[1])] });
      continue;
    }

    // An indented line straight after a list item carries on that item.
    const prev = blocks[blocks.length - 1];
    if (!para.length && /^\s{2,}/.test(line) && (prev?.kind === "steps" || prev?.kind === "bullets")) {
      prev.items[prev.items.length - 1].push({ kind: "text", text: " " }, ...replyInline(t));
      continue;
    }
    para.push(t);
  }
  flush();
  return blocks;
}

/** Where a source points: a document page, or a saved note. */
export function sourceTarget(source: string): { document: number; page: number | null } | { note: number } | null {
  const d = /^hub:document\/(\d+)(?:#page=(\d+))?$/.exec(source);
  if (d) return { document: Number(d[1]), page: d[2] ? Number(d[2]) : null };
  const n = /^hub:note\/(\d+)$/.exec(source);
  if (n) return { note: Number(n[1]) };
  return null;
}

/** A source's title without the "(document 12)" the assistant sees. */
export function sourceTitle(title: string): string {
  return title.replace(/\s*\((document|note) \d+\)\s*$/, "");
}
