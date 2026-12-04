// Reading and filling Word (.docx) forms. A Word form's boxes can be any of:
//   - content controls ("Click or tap here to enter text", tick boxes, drop-downs, dates)
//   - old-style form fields (grey boxes, from Word's Legacy Tools)
//   - an empty table cell next to (or under) its label
//   - a line of underscores or dots after a label ("Name: __________")
//   - a ☐ typed in, or a Wingdings box symbol
//   - a label ending in ":" with room after it ("Signature:")
// Filling changes only those spots in word/document.xml; everything else in
// the file stays byte for byte as it was.
import { OfficeError, OfficePackage } from "./zip";
import {
  XML_NS, attr, insertAfter, is, kid, kids, make, ownText, parseXml, remove, serializeXml, setAttr, setOwnText, under,
  type Document, type Element,
} from "./xml";
import { checkValues, cleanLabel, formatDate, type CheckedValue, type FillRequest, type FormBox, type FormScan } from "./forms";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const W14 = "http://schemas.microsoft.com/office/word/2010/wordml";
const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";

type How = "sdt" | "legacy" | "cell" | "line" | "glyph" | "sym" | "after";

interface DocxBox extends FormBox {
  how: How;
  /** The w:sdt / begin w:fldChar / w:tc / w:t / w:sym / w:p it lives in. */
  el: Element;
  /** For a line or a ☐ inside some text: where in the text. */
  at?: [number, number];
  sdtKind?: "text" | "rich" | "date" | "list" | "combo" | "check";
  dateFormat?: string;
  /** Drop-down item values, in the same order as `options`. */
  itemValues?: string[];
  field?: { begin: Element; sep: Element | null; end: Element; ff: Element };
  symFont?: string;
  /** The form's own name for the box (content control title, field help text). */
  hint?: string;
  /** Labels taken from the table around it. */
  rowLabel?: string;
}

type Seg = { text: string } | { box: DocxBox };
interface Para { kind: "p"; segs: Seg[]; el: Element; heading: number; list: boolean }
interface Cell { el: Element; blocks: Block[]; col: number; span: number; covered: boolean; narrow: boolean; origin?: Cell; box?: DocxBox }
interface Table { kind: "table"; rows: Cell[][]; el: Element }
type Block = Para | Table;

interface Field { begin: Element; ff: Element | null; sep: Element | null; result: string }

const EN_SPACES = /[\u2002\u2003\u00a0]/g;
const LINE_OR_GLYPH = /_{3,}|\.{6,}|…{2,}|[☐☑☒]/g;

/** Wingdings box symbols: which characters are an empty box and which a ticked one. */
const SYM_BOXES: Record<string, { empty: string[]; ticked: string[] }> = {
  "wingdings": { empty: ["F0A8", "F06F", "F071"], ticked: ["F0FE", "F0FD", "F078"] },
  "wingdings 2": { empty: ["F0A3", "F02A"], ticked: ["F052", "F053", "F054"] },
};
const symChar = (c: string | null) => {
  const u = (c ?? "").toUpperCase();
  return u.length === 2 ? `F0${u}` : u;
};

const NOT_BOXES = ["docPartObj", "docPartList", "group", "picture", "citation", "bibliography", "equation"];
const WRAPPERS = ["hyperlink", "ins", "smartTag", "customXml", "fldSimple", "dir", "bdo", "moveTo"];

const isGeneric = (name: string) => /^(text|check|dropdown|checkbox|date)\s*\d*$/i.test(name.trim());

class DocxReader {
  boxes: DocxBox[] = [];
  private fields: Field[] = [];
  private style = "";
  constructor(private readonly formsOnly: boolean) {}

  // ─── Blocks ──────────────────────────────────────────────────────────────

  blocks(container: Element, noBoxes = false): Block[] {
    const out: Block[] = [];
    for (const el of kids(container)) {
      if (is(el, W, "p")) out.push(this.para(el, noBoxes));
      else if (is(el, W, "tbl")) out.push(this.table(el, noBoxes));
      else if (is(el, W, "sdt")) {
        const content = kid(el, W, "sdtContent");
        if (!content) continue;
        const box = noBoxes ? null : this.sdtBox(el, true);
        if (box) {
          const p = this.para(kid(content, W, "p")!, true);
          out.push({ kind: "p", segs: [{ box }], el: p.el, heading: p.heading, list: p.list });
        } else out.push(...this.blocks(content, noBoxes));
      } else if (is(el, W, "customXml") || is(el, W, "ins") || is(el, W, "moveTo")) out.push(...this.blocks(el, noBoxes));
    }
    return out;
  }

  private para(p: Element, noBoxes: boolean): Para {
    const pPr = kid(p, W, "pPr");
    this.style = attr(kid(pPr ?? p, W, "pStyle"), W, "val") ?? "";
    const hm = this.style.match(/^heading\s?(\d)$/i);
    const heading = hm ? Number(hm[1]) : /^title$/i.test(this.style) ? 1 : 0;
    const list = !!(pPr && kid(pPr, W, "numPr"));
    const segs: Seg[] = [];
    this.inline(p, segs, noBoxes);
    labelInParagraph(segs);
    return { kind: "p", segs, el: p, heading, list };
  }

  private inline(el: Element, segs: Seg[], noBoxes: boolean) {
    for (const c of kids(el)) {
      const wrapper = c.namespaceURI === W && WRAPPERS.includes(c.localName ?? "");
      if (is(c, W, "r")) this.run(c, segs, noBoxes);
      else if (is(c, W, "sdt")) {
        const box = noBoxes ? null : this.sdtBox(c, false);
        if (box) segs.push({ box });
        else {
          const content = kid(c, W, "sdtContent");
          if (content) this.inline(content, segs, noBoxes);
        }
      } else if (wrapper) this.inline(c, segs, noBoxes);
    }
  }

  /** "show" the text, "hide" it (a field's code), or the form field collecting it. */
  private mode(): "show" | "hide" | Field {
    let form: Field | null = null;
    for (const f of this.fields) {
      if (!f.sep && !f.ff) return "hide";
      if (f.ff) form = f;
    }
    return form ?? "show";
  }

  private run(r: Element, segs: Seg[], noBoxes: boolean) {
    for (const c of kids(r)) {
      if (is(c, W, "fldChar")) { this.fldChar(c, segs, noBoxes); continue; }
      if (is(c, W, "instrText")) continue;
      const m = this.mode();
      if (m === "hide") continue;
      if (m !== "show") {
        if (is(c, W, "t")) m.result += ownText(c);
        continue;
      }
      if (is(c, W, "t")) this.text(c, segs, noBoxes);
      else if (is(c, W, "tab") || is(c, W, "ptab")) segs.push({ text: "\t" });
      else if (is(c, W, "br") || is(c, W, "cr")) segs.push({ text: "\n" });
      else if (is(c, W, "noBreakHyphen")) segs.push({ text: "-" });
      else if (is(c, W, "sym")) this.sym(c, segs, noBoxes);
      else if (is(c, MC, "AlternateContent") || is(c, W, "drawing") || is(c, W, "pict") || is(c, W, "object")) this.textBoxes(c, segs);
    }
  }

  private fldChar(c: Element, segs: Seg[], noBoxes: boolean) {
    const type = attr(c, W, "fldCharType");
    if (type === "begin") this.fields.push({ begin: c, ff: kid(c, W, "ffData"), sep: null, result: "" });
    else if (type === "separate") {
      const f = this.fields[this.fields.length - 1];
      if (f) f.sep = c;
    } else if (type === "end") {
      const f = this.fields.pop();
      if (!f?.ff) return;
      const box = noBoxes || this.mode() !== "show" ? null : this.legacyBox(f, c);
      if (box) segs.push({ box });
      else if (f.result.replace(EN_SPACES, "").trim()) segs.push({ text: f.result });
    }
  }

  private text(t: Element, segs: Seg[], noBoxes: boolean) {
    const s = ownText(t);
    if (noBoxes || this.formsOnly || /^toc/i.test(this.style)) { segs.push({ text: s }); return; }
    let last = 0;
    for (const m of s.matchAll(LINE_OR_GLYPH)) {
      const i = m.index!;
      if (i > last) segs.push({ text: s.slice(last, i) });
      const glyph = /[☐☑☒]/.test(m[0]);
      segs.push({
        box: this.add({
          how: glyph ? "glyph" : "line", el: t, at: [i, i + m[0].length],
          type: glyph ? "checkbox" : "text", value: glyph ? (m[0] === "☐" ? "no" : "yes") : "", single_line: true,
        }),
      });
      last = i + m[0].length;
    }
    if (last < s.length) segs.push({ text: s.slice(last) });
  }

  private sym(c: Element, segs: Seg[], noBoxes: boolean) {
    const font = (attr(c, W, "font") ?? "").toLowerCase();
    const set = SYM_BOXES[font];
    const ch = symChar(attr(c, W, "char"));
    if (!set || (!set.empty.includes(ch) && !set.ticked.includes(ch))) return;
    const ticked = set.ticked.includes(ch);
    if (noBoxes || this.formsOnly) { segs.push({ text: ticked ? "☒" : "☐" }); return; }
    segs.push({ box: this.add({ how: "sym", el: c, type: "checkbox", value: ticked ? "yes" : "no", symFont: font }) });
  }

  /** Words in text boxes and shapes: read, but nothing in them is filled. */
  private textBoxes(c: Element, segs: Seg[]) {
    const root = is(c, MC, "AlternateContent") ? kid(c, MC, "Choice") : c;
    if (!root) return;
    const saved = this.fields, style = this.style;
    this.fields = [];
    for (const tx of under(root, W, "txbxContent")) {
      const text = renderBlocks(this.blocks(tx, true), "plain").join(" / ").trim();
      if (text) segs.push({ text: ` [${text}] ` });
    }
    this.fields = saved;
    this.style = style;
  }

  // ─── Content controls and old form fields ────────────────────────────────

  private sdtBox(sdt: Element, block: boolean): DocxBox | null {
    const pr = kid(sdt, W, "sdtPr");
    const content = kid(sdt, W, "sdtContent");
    if (!pr || !content) return null;
    if (kids(pr).some((k) => (k.namespaceURI === W && NOT_BOXES.includes(k.localName!)) || /repeatingSection/.test(k.localName ?? ""))) return null;
    const lock = attr(kid(pr, W, "lock"), W, "val") ?? "";
    if (/contentLocked/i.test(lock)) return null;
    if (block) {
      const inside = kids(content).filter((k) => !/^(bookmarkStart|bookmarkEnd|proofErr|permStart|permEnd)$/.test(k.localName ?? ""));
      if (inside.length !== 1 || !is(inside[0], W, "p")) return null;
    }
    const alias = attr(kid(pr, W, "alias"), W, "val") ?? "";
    const tag = attr(kid(pr, W, "tag"), W, "val") ?? "";
    const hint = alias || (/[a-z]{3}/i.test(tag) && !/^[0-9a-f-]{8,}$/i.test(tag) ? tag.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ") : "");
    const placeholder = !!kid(pr, W, "showingPlcHdr");
    const current = placeholder ? "" : sdtText(content).replace(EN_SPACES, " ").trim();

    const check = kid(pr, W14, "checkbox");
    if (check) {
      const v = attr(kid(check, W14, "checked"), W14, "val");
      return this.add({ how: "sdt", el: sdt, sdtKind: "check", type: "checkbox", value: v === "1" || v === "true" ? "yes" : "no", hint });
    }
    const list = kid(pr, W, "dropDownList") ?? kid(pr, W, "comboBox");
    if (list) {
      const items = kids(list, W, "listItem").map((li) => ({
        shown: attr(li, W, "displayText") ?? attr(li, W, "value") ?? "",
        value: attr(li, W, "value") ?? attr(li, W, "displayText") ?? "",
      })).filter((i) => i.shown.trim() && !/^choose an item\.?$/i.test(i.shown.trim()));
      const combo = is(list, W, "comboBox");
      return this.add({
        how: "sdt", el: sdt, sdtKind: combo ? "combo" : "list", type: combo ? "text" : "choice", single_line: true,
        options: items.map((i) => i.shown), itemValues: items.map((i) => i.value), value: current, hint,
      });
    }
    const date = kid(pr, W, "date");
    if (date) {
      return this.add({
        how: "sdt", el: sdt, sdtKind: "date", type: "date", value: current, hint,
        dateFormat: attr(kid(date, W, "dateFormat"), W, "val") ?? "dd/MM/yyyy",
      });
    }
    const plain = kid(pr, W, "text");
    const multi = plain ? ["1", "true", "on"].includes(attr(plain, W, "multiLine") ?? "") : true;
    return this.add({ how: "sdt", el: sdt, sdtKind: plain ? "text" : "rich", type: "text", value: current, hint, single_line: !multi });
  }

  private legacyBox(f: Field, endChar: Element): DocxBox | null {
    const ff = f.ff!;
    const enabled = kid(ff, W, "enabled");
    if (enabled && ["0", "false", "off"].includes(attr(enabled, W, "val") ?? "")) return null;
    const name = attr(kid(ff, W, "name"), W, "val") ?? "";
    const help = attr(kid(ff, W, "statusText"), W, "val") ?? attr(kid(ff, W, "helpText"), W, "val") ?? "";
    const hint = help || (name && !isGeneric(name) ? name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_+/g, " ") : "");
    const field = { begin: f.begin, sep: f.sep, end: endChar, ff };

    const checkBox = kid(ff, W, "checkBox");
    if (checkBox) {
      const on = (el: Element | null) => !!el && !["0", "false", "off"].includes(attr(el, W, "val") ?? "1");
      const checked = kid(checkBox, W, "checked");
      return this.add({ how: "legacy", el: f.begin, field, type: "checkbox", value: (checked ? on(checked) : on(kid(checkBox, W, "default"))) ? "yes" : "no", hint });
    }
    const dd = kid(ff, W, "ddList");
    if (dd) {
      const options = kids(dd, W, "listEntry").map((e) => attr(e, W, "val") ?? "");
      const idx = Number(attr(kid(dd, W, "result"), W, "val") ?? attr(kid(dd, W, "default"), W, "val") ?? 0);
      return this.add({ how: "legacy", el: f.begin, field, type: "choice", options, value: options[idx] ?? "", hint });
    }
    const input = kid(ff, W, "textInput");
    if (!input) return null;
    const kind = attr(kid(input, W, "type"), W, "val") ?? "regular";
    if (["calculated", "currentDate", "currentTime"].includes(kind)) return null;
    // The result has to sit in runs beside the field's own runs to be replaced safely.
    const beginRun = f.begin.parentNode, endRun = endChar.parentNode, sepRun = f.sep?.parentNode;
    if (!beginRun || !endRun || beginRun.parentNode !== endRun.parentNode || (sepRun && sepRun.parentNode !== endRun.parentNode)) return null;
    const max = Number(attr(kid(input, W, "maxLength"), W, "val") ?? 0);
    return this.add({
      how: "legacy", el: f.begin, field, hint, single_line: true,
      type: kind === "date" ? "date" : kind === "number" ? "number" : "text",
      dateFormat: kind === "date" ? attr(kid(input, W, "format"), W, "val") || "dd/MM/yyyy" : undefined,
      max_length: max > 0 ? max : undefined,
      value: f.result.replace(EN_SPACES, " ").trim(),
    });
  }

  // ─── Tables ──────────────────────────────────────────────────────────────

  private table(tbl: Element, noBoxes: boolean): Table {
    const rows: Cell[][] = [];
    const above = new Map<number, Cell>();
    for (const tr of unwrap(tbl, "tr")) {
      const trPr = kid(tr, W, "trPr");
      let col = Number(attr(kid(trPr ?? tr, W, "gridBefore"), W, "val") ?? 0) || 0;
      const cells: Cell[] = [];
      for (const tc of unwrap(tr, "tc")) {
        const tcPr = kid(tc, W, "tcPr");
        const span = Number(attr(kid(tcPr ?? tc, W, "gridSpan"), W, "val") ?? 1) || 1;
        const vm = kid(tcPr ?? tc, W, "vMerge");
        const hm = kid(tcPr ?? tc, W, "hMerge");
        const covered = (!!vm && (attr(vm, W, "val") ?? "continue") !== "restart") || (!!hm && attr(hm, W, "val") !== "restart");
        const w = kid(tcPr ?? tc, W, "tcW");
        const narrow = attr(w, W, "type") === "dxa" && Number(attr(w, W, "w")) > 0 && Number(attr(w, W, "w")) < 250;
        const cell: Cell = { el: tc, blocks: this.blocks(tc, noBoxes), col, span, covered, narrow };
        if (covered) cell.origin = above.get(col)?.origin ?? above.get(col);
        above.set(col, cell);
        cells.push(cell);
        col += span;
      }
      rows.push(cells);
    }
    if (!noBoxes) labelTable(rows, this);
    return { kind: "table", rows, el: tbl };
  }

  /** Makes a box for an empty cell or a "Label:" cell. */
  cellBox(cell: Cell, how: "cell" | "after", label: string): DocxBox {
    const el = how === "cell" ? cell.el : lastParagraph(cell.el);
    const box = this.add({ how, el, type: "text", value: "", label: cleanLabel(label) });
    cell.box = box;
    return box;
  }

  add(b: Omit<DocxBox, "id" | "label"> & { label?: string }): DocxBox {
    const box = { id: "", label: b.hint ?? "", ...b } as DocxBox;
    this.boxes.push(box);
    return box;
  }
  get onlyFormFields() { return this.formsOnly; }
}

function unwrap(el: Element, local: "tr" | "tc"): Element[] {
  const out: Element[] = [];
  for (const k of kids(el)) {
    if (is(k, W, local)) out.push(k);
    else if (is(k, W, "sdt")) { const c = kid(k, W, "sdtContent"); if (c) out.push(...unwrap(c, local)); }
    else if (is(k, W, "customXml") || is(k, W, "ins")) out.push(...unwrap(k, local));
  }
  return out;
}

function lastParagraph(tc: Element): Element {
  const ps = kids(tc, W, "p");
  return ps[ps.length - 1] ?? tc;
}

/** The text a content control shows. */
function sdtText(content: Element): string {
  let s = "";
  const walk = (el: Element) => {
    for (const k of kids(el)) {
      if (is(k, W, "t")) s += ownText(k);
      else if (is(k, W, "tab")) s += "\t";
      else if (is(k, W, "br") || is(k, W, "cr")) s += "\n";
      else if (is(k, W, "p") && s) { s += "\n"; walk(k); }
      else if (!is(k, W, "del") && !is(k, W, "instrText") && !is(k, W, "rPr") && !is(k, W, "pPr")) walk(k);
    }
  };
  walk(content);
  return s;
}

// ─── Labels ────────────────────────────────────────────────────────────────

const isBox = (s: Seg): s is { box: DocxBox } => "box" in s;

/** Labels each box in a paragraph from the words beside it. */
function labelInParagraph(segs: Seg[]) {
  const boxAt = segs.map((s, i) => (isBox(s) ? i : -1)).filter((i) => i >= 0);
  if (!boxAt.length) return;
  const textBetween = (a: number, b: number) => segs.slice(a, b).map((s) => (isBox(s) ? "" : s.text)).join("");
  let question = "";
  // "Done ☐  Checked ☐": the words come before each box, not after.
  const wordsFirst = !cleanLabel(textBetween(boxAt[boxAt.length - 1] + 1, segs.length)) && !!cleanLabel(textBetween(0, boxAt[0]));
  boxAt.forEach((i, k) => {
    const box = (segs[i] as { box: DocxBox }).box;
    const prev = k ? (segs[boxAt[k - 1]] as { box: DocxBox }).box : null;
    let beforeRaw = textBetween(k ? boxAt[k - 1] + 1 : 0, i);
    // After a tick box, its own word ("Yes") comes first: what's left is this box's.
    if (prev?.type === "checkbox" && !wordsFirst) beforeRaw = pieces(beforeRaw).slice(1).join("\t");
    const before = cleanLabel(lastPiece(beforeRaw));
    const after = cleanLabel(firstPiece(textBetween(i + 1, k + 1 < boxAt.length ? boxAt[k + 1] : segs.length)));
    let label: string;
    if (box.type === "checkbox" && wordsFirst) label = before;
    else if (box.type === "checkbox") {
      if (before && after) question = before;
      label = after ? (question && question !== after ? `${question} — ${after}` : after) : before;
    } else label = before || after;
    if (!box.hint) box.label = label;
    else if (label && !label.toLowerCase().includes(box.hint.toLowerCase()) && box.hint.length < 25) box.label = `${label} (${box.hint})`;
  });
}

const pieces = (s: string) => s.split(/\t| {2,}/).filter((x) => x.trim());
const lastPiece = (s: string) => pieces(s.split("\n").pop()!).pop() ?? "";
const firstPiece = (s: string) => pieces(s.split("\n")[0])[0] ?? "";

function cellText(c: Cell): string {
  return renderBlocks(c.blocks, "plain").join(" ").replace(/\s+/g, " ").trim();
}
function cellBoxes(c: Cell): DocxBox[] {
  const out: DocxBox[] = [];
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      if (b.kind === "p") for (const s of b.segs) { if (isBox(s)) out.push(s.box); }
      else for (const r of b.rows) for (const cc of r) { if (cc.box) out.push(cc.box); walk(cc.blocks); }
    }
  };
  walk(c.blocks);
  return out;
}
const hasTable = (c: Cell) => c.blocks.some((b) => b.kind === "table");
const hasPicture = (c: Cell) => under(c.el, W, "drawing").length > 0 || under(c.el, W, "pict").length > 0;
const isEmptyCell = (c: Cell) => !c.covered && !cellText(c) && !cellBoxes(c).length && !hasTable(c) && !hasPicture(c);

/** Boxes from a table's layout: empty cells, "Label:" cells, and labels for boxes inside cells. */
function labelTable(rows: Cell[][], reader: DocxReader) {
  const at = (row: Cell[], col: number) => row.find((c) => c.col <= col && col < c.col + c.span);
  const textOf = (c: Cell) => cellText(c.covered && c.origin ? c.origin : c);
  const labelCell = (c: Cell | undefined) => {
    if (!c) return null;
    const src = c.covered && c.origin ? c.origin : c;
    if (cellBoxes(src).length || hasTable(src)) return null;
    return cellText(src) || null;
  };
  /** The nearest label to the left, and whether it's the cell right next to it. */
  const leftOf = (row: Cell[], i: number) => {
    for (let j = i - 1; j >= 0; j--) {
      const o = row[j];
      const src = o.covered && o.origin ? o.origin : o;
      if (!o.covered && isEmptyCell(o)) continue;
      const t = labelCell(src);
      return t ? { text: t, adjacent: j === i - 1 } : null;
    }
    return null;
  };
  /** The column heading above, if it lines up with this cell. */
  const headerOf = (r: number, c: Cell) => {
    for (let k = r - 1; k >= 0; k--) {
      const o = at(rows[k], c.col);
      if (!o || o.covered) continue;
      if (isEmptyCell(o) || o.box) continue;
      if (o.col !== c.col || o.span > c.span) return null;
      const t = labelCell(o);
      return t ? { text: t, row: k } : null;
    }
    return null;
  };

  const headed: { box: DocxBox; key: string; n: number }[] = [];
  rows.forEach((row, r) => {
    row.forEach((cell, i) => {
      // An empty cell with a label beside or above it.
      if (!reader.onlyFormFields && isEmptyCell(cell) && !cell.narrow) {
        const left = leftOf(row, i);
        const head = headerOf(r, cell);
        if (!left && !head) return;
        const label = [left?.text, head?.text].map((x) => cleanLabel(x ?? "")).filter(Boolean).join(" — ");
        const box = reader.cellBox(cell, "cell", label);
        if (!left && head) headed.push({ box, key: `${head.row}:${cell.col}`, n: r - head.row });
        return;
      }
      const boxes = cellBoxes(cell);
      // "Signature:" with nothing after it, and no box beside or under it.
      if (!reader.onlyFormFields && !boxes.length && !cell.covered && !hasTable(cell)) {
        const t = cellText(cell);
        const next = row[i + 1];
        const below = rows[r + 1] ? at(rows[r + 1], cell.col) : undefined;
        // (Beside it there's nothing, or another "Label:" — not the answer.)
        if (/:$/.test(t) && t.length <= 80 && (!next || /:$/.test(cellText(next))) && !(below && isEmptyCell(below))) {
          reader.cellBox(cell, "after", t);
        }
        return;
      }
      // Boxes inside the cell with no words of their own: use the row and column labels.
      for (const b of boxes) {
        if (b.how === "cell" || b.how === "after") continue;
        const left = leftOf(row, i);
        const head = headerOf(r, cell);
        if (!b.label) b.label = [left?.text, head?.text].map((x) => cleanLabel(x ?? "")).filter(Boolean).join(" — ");
        else if (b.type === "checkbox" && left && !b.label.includes(cleanLabel(left.text))) b.label = `${cleanLabel(left.text)} — ${b.label}`;
      }
    });
  });
  // "Name (row 2)" when a heading has several boxes under it.
  const counts = new Map<string, number>();
  for (const h of headed) counts.set(h.key, (counts.get(h.key) ?? 0) + 1);
  for (const h of headed) if ((counts.get(h.key) ?? 0) > 1) h.box.label = `${h.box.label} (row ${h.n})`;
}

// ─── Showing the form as text ────────────────────────────────────────────────

function marker(b: DocxBox): string {
  switch (b.type) {
    case "checkbox": return `⟦${b.id} ${b.value === "yes" ? "☒" : "☐"}⟧`;
    default: return b.value ? `⟦${b.id}: "${b.value.replace(/\s+/g, " ").slice(0, 60)}"⟧` : `⟦${b.id}⟧`;
  }
}

function plainBox(b: DocxBox): string {
  if (b.type === "checkbox") return b.value === "yes" ? "☒" : "☐";
  return b.value || "____";
}

function renderBlocks(blocks: Block[], mode: "plain" | "layout", tableNo = { n: 0 }): string[] {
  const lines: string[] = [];
  const seg = (s: Seg) => (isBox(s) ? `${s.box.how === "after" ? " " : ""}${mode === "layout" && s.box.id ? marker(s.box) : plainBox(s.box)}` : s.text);
  for (const b of blocks) {
    if (b.kind === "p") {
      const text = b.segs.map(seg).join("").replace(/[ \t\u2002\u00a0]+/g, " ").replace(/ *\n */g, "\n").trim();
      if (!text) continue;
      lines.push(b.heading ? `${"#".repeat(Math.min(b.heading + 1, 4))} ${text}` : b.list ? `- ${text}` : text);
      continue;
    }
    tableNo.n++;
    if (mode === "layout") lines.push(`[Table ${tableNo.n}]`);
    b.rows.forEach((row, r) => {
      const cells = row.map((c) => {
        if (c.covered) return mode === "layout" ? "↑" : "";
        if (c.box && c.box.how === "cell") return mode === "layout" && c.box.id ? marker(c.box) : plainBox(c.box);
        let t = renderBlocks(c.blocks, mode, tableNo).join(" / ");
        if (c.box && c.box.how === "after") t = `${t} ${mode === "layout" && c.box.id ? marker(c.box) : plainBox(c.box)}`;
        return t;
      });
      if (mode === "plain" && !cells.some((c) => c.trim() && c !== "____")) return;
      lines.push(mode === "layout" ? `Row ${r + 1}: ${cells.join(" | ")}` : cells.filter((c) => c.trim()).join(" | "));
    });
  }
  return lines;
}

// ─── Opening a Word file ───────────────────────────────────────────────────

interface OpenDocx {
  pkg: OfficePackage;
  doc: Document;
  reader: DocxReader;
  blocks: Block[];
  formsOnly: boolean;
}

function openDocx(bytes: Uint8Array): OpenDocx {
  const pkg = OfficePackage.open(bytes);
  const xml = pkg.text("word/document.xml");
  if (!xml) throw new OfficeError("This isn't a Word document.");
  let doc: Document;
  try { doc = parseXml(xml); } catch { throw new OfficeError("This Word document is damaged."); }
  const body = under(doc, W, "body")[0];
  if (!body) throw new OfficeError("This Word document is empty.");
  const settings = pkg.text("word/settings.xml");
  let formsOnly = false;
  if (settings) {
    try {
      const prot = under(parseXml(settings), W, "documentProtection")[0];
      formsOnly = !!prot && attr(prot, W, "edit") === "forms" && ["1", "true", "on"].includes(attr(prot, W, "enforcement") ?? "");
    } catch { /* settings we can't read don't matter */ }
  }
  const reader = new DocxReader(formsOnly);
  const blocks = reader.blocks(body);
  // Boxes with no words in their own paragraph or row: the paragraph before.
  let prev = "";
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      if (b.kind === "table") { for (const r of b.rows) for (const c of r) walk(c.blocks); prev = ""; continue; }
      for (const s of b.segs) if (isBox(s) && !s.box.label) s.box.label = cleanLabel(prev);
      const own = b.segs.map((s) => (isBox(s) ? "" : s.text)).join("").trim();
      if (own) prev = own;
    }
  };
  walk(blocks);
  // "Signature:" on its own line, with room after it.
  if (!formsOnly) {
    blocks.forEach((b, i) => {
      if (b.kind !== "p" || b.heading || b.list || b.segs.some(isBox)) return;
      const t = b.segs.map((s) => (isBox(s) ? "" : s.text)).join("").replace(/[\s\u2002\u00a0]+$/, "").trim();
      if (!t.endsWith(":") || t.length > 60) return;
      const next = blocks[i + 1];
      const onlyBoxes = (p: Para) => p.segs.some(isBox) && !p.segs.some((s) => !isBox(s) && s.text.trim());
      if (next && (next.kind === "table" || next.list || onlyBoxes(next))) return;
      b.segs.push({ box: reader.add({ how: "after", el: b.el, type: "text", value: "", label: cleanLabel(t) }) });
    });
  }
  // Numbered in the order they appear.
  let n = 0;
  const number = (bs: Block[]) => {
    for (const b of bs) {
      if (b.kind === "p") { for (const s of b.segs) if (isBox(s) && !s.box.id) s.box.id = `b${++n}`; continue; }
      for (const r of b.rows) for (const c of r) {
        if (c.box?.how === "cell") c.box.id = `b${++n}`;
        number(c.blocks);
        if (c.box?.how === "after") c.box.id = `b${++n}`;
      }
    }
  };
  number(blocks);
  reader.boxes = reader.boxes.filter((b) => b.id).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { pkg, doc, reader, blocks, formsOnly };
}

const publicBox = (b: DocxBox): FormBox => {
  const out: FormBox = { id: b.id, label: b.label || "(no label — see where it sits)", type: b.type, value: b.value };
  if (b.options) out.options = b.options;
  if (b.max_length) out.max_length = b.max_length;
  if (b.single_line) out.single_line = true;
  return out;
};

/** The form's boxes, and the form as text with the boxes marked where they sit. */
export function scanDocx(bytes: Uint8Array): FormScan {
  const { reader, blocks, formsOnly } = openDocx(bytes);
  const notes: string[] = [];
  if (formsOnly) notes.push("This form is protected so only its form fields can be filled; nothing else on it can change.");
  if (!reader.boxes.length) notes.push("No boxes to fill were found on this form. Tell the person what to write where, from the layout.");
  return { kind: "docx", boxes: reader.boxes.map(publicBox), layout: renderBlocks(blocks, "layout").join("\n"), notes };
}

/** The document's text for searching, in sections of a few paragraphs (split at headings). */
export function readDocx(bytes: Uint8Array): string[] {
  const { blocks } = openDocx(bytes);
  const lines = renderBlocks(blocks, "plain");
  const sections: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const line of lines) {
    const heading = line.startsWith("#");
    if (cur.length && ((heading && len > 1200) || len + line.length > 3000)) {
      sections.push(cur.join("\n"));
      cur = []; len = 0;
    }
    cur.push(line);
    len += line.length + 1;
  }
  if (cur.length) sections.push(cur.join("\n"));
  return sections;
}

// ─── Filling ─────────────────────────────────────────────────────────────────

/** Run properties for new text: copied, without tracked-change marks (and without bold/underline for "after" text). */
function runProps(doc: Document, from: Element | null, plain = false): Element | null {
  if (!from) return null;
  const rPr = from.cloneNode(true) as Element;
  for (const k of kids(rPr)) {
    const n = k.localName ?? "";
    if (k.namespaceURI === W && (["ins", "del", "moveFrom", "moveTo", "rPrChange"].includes(n) || (plain && ["b", "bCs", "u", "caps", "i", "iCs"].includes(n)))) remove(k);
    if (k.namespaceURI === W && n === "rStyle" && /placeholder/i.test(attr(k, W, "val") ?? "")) remove(k);
    if (k.namespaceURI === W && n === "vanish") remove(k);
  }
  void doc;
  return rPr;
}

/** A run of text; new lines become line breaks and tabs become tabs. */
function newRun(doc: Document, near: Element, rPr: Element | null, text: string): Element {
  const r = make(doc, near, W, "r");
  if (rPr) r.appendChild(rPr);
  text.split("\n").forEach((line, i) => {
    if (i) r.appendChild(make(doc, near, W, "br"));
    line.split("\t").forEach((piece, j) => {
      if (j) r.appendChild(make(doc, near, W, "tab"));
      if (!piece) return;
      const t = make(doc, near, W, "t");
      setAttr(t, XML_NS, "space", "preserve");
      t.appendChild(doc.createTextNode(piece));
      r.appendChild(t);
    });
  });
  return r;
}

const firstRunProps = (el: Element) => {
  for (const r of under(el, W, "r")) { const p = kid(r, W, "rPr"); if (p) return p; }
  return null;
};

function fillSdt(doc: Document, box: DocxBox, v: CheckedValue) {
  const sdt = box.el;
  const pr = kid(sdt, W, "sdtPr")!;
  const content = kid(sdt, W, "sdtContent")!;
  if (box.sdtKind === "check") {
    const cb = kid(pr, W14, "checkbox")!;
    const on = v.value === "yes";
    let checked = kid(cb, W14, "checked");
    if (!checked) { checked = make(doc, cb, W14, "checked"); cb.insertBefore(checked, cb.firstChild); }
    setAttr(checked, W14, "val", on ? "1" : "0");
    const state = kid(cb, W14, on ? "checkedState" : "uncheckedState");
    const ch = state ? String.fromCharCode(parseInt(attr(state, W14, "val") ?? "", 16) || (on ? 0x2612 : 0x2610)) : on ? "☒" : "☐";
    const t = under(content, W, "t")[0];
    if (t) setOwnText(t, ch);
    return;
  }
  let text = v.value;
  if (box.sdtKind === "date" && v.value) {
    text = formatDate(v.value, box.dateFormat);
    const date = kid(pr, W, "date")!;
    setAttr(date, W, "fullDate", `${v.value}T00:00:00Z`);
  }
  if (box.sdtKind === "list" && box.itemValues) {
    const i = box.options!.indexOf(v.value);
    const list = kid(pr, W, "dropDownList");
    if (list && i >= 0) setAttr(list, W, "lastValue", box.itemValues[i]);
  }
  const placeholder = kid(pr, W, "showingPlcHdr");
  if (placeholder) remove(placeholder);
  const p = kid(content, W, "p");
  const holder = p ?? content;
  const rPr = runProps(doc, firstRunProps(holder));
  for (const k of kids(holder)) if (!is(k, W, "pPr")) remove(k);
  if (text) holder.appendChild(newRun(doc, holder, rPr, text));
}

function fillLegacy(doc: Document, box: DocxBox, v: CheckedValue) {
  const { ff, sep, end } = box.field!;
  if (box.type === "checkbox") {
    const cb = kid(ff, W, "checkBox")!;
    let checked = kid(cb, W, "checked");
    if (!checked) { checked = make(doc, cb, W, "checked"); cb.appendChild(checked); }
    setAttr(checked, W, "val", v.value === "yes" ? "1" : "0");
    return;
  }
  if (box.type === "choice") {
    const dd = kid(ff, W, "ddList")!;
    let result = kid(dd, W, "result");
    if (!result) { result = make(doc, dd, W, "result"); dd.insertBefore(result, dd.firstChild); }
    setAttr(result, W, "val", String(Math.max(0, box.options!.indexOf(v.value))));
    return;
  }
  const text = box.type === "date" && v.value ? formatDate(v.value, box.dateFormat) : v.value;
  const endRun = end.parentNode as Element;
  let sepRun = sep?.parentNode as Element | undefined;
  if (!sepRun) {
    sepRun = make(doc, endRun, W, "r");
    const s = make(doc, endRun, W, "fldChar");
    setAttr(s, W, "fldCharType", "separate");
    sepRun.appendChild(s);
    endRun.parentNode!.insertBefore(sepRun, endRun);
  }
  let rPr: Element | null = null;
  for (let n = sepRun.nextSibling; n && n !== endRun;) {
    const next = n.nextSibling;
    if (is(n, W, "r")) { rPr = rPr ?? kid(n, W, "rPr"); remove(n); }
    n = next;
  }
  endRun.parentNode!.insertBefore(newRun(doc, endRun, runProps(doc, rPr ?? kid(sepRun, W, "rPr")), text || "\u2002\u2002\u2002\u2002\u2002"), endRun);
}

function fillCell(doc: Document, box: DocxBox, v: CheckedValue) {
  const tc = box.el;
  let p = kids(tc, W, "p")[0];
  if (!p) { p = make(doc, tc, W, "p"); tc.appendChild(p); }
  const markProps = kid(kid(p, W, "pPr") ?? p, W, "rPr");
  if (v.value) p.appendChild(newRun(doc, p, runProps(doc, markProps), v.value));
}

function fillAfter(doc: Document, box: DocxBox, v: CheckedValue) {
  const p = box.el;
  if (!v.value) return;
  const runs = under(p, W, "r").filter((r) => under(r, W, "t").length);
  const last = runs[runs.length - 1];
  const endsWithTab = !!last && is(last.lastChild, W, "tab");
  p.appendChild(newRun(doc, p, runProps(doc, last ? kid(last, W, "rPr") : null, true), `${endsWithTab ? "" : " "}${v.value}`));
}

/** Lines and ☐s inside one piece of text, all changed together. */
function fillText(doc: Document, t: Element, edits: { at: [number, number]; text: string; underline: boolean }[]) {
  const s = ownText(t);
  edits.sort((a, b) => a.at[0] - b.at[0]);
  const parts: { text: string; underline: boolean }[] = [];
  let last = 0;
  for (const e of edits) {
    parts.push({ text: s.slice(last, e.at[0]), underline: false });
    parts.push({ text: e.text, underline: e.underline });
    last = e.at[1];
  }
  parts.push({ text: s.slice(last), underline: false });
  const run = t.parentNode as Element;
  const simple = is(run, W, "r") && kids(run).every((k) => k === t || is(k, W, "rPr"));
  if (!simple || !parts.some((p) => p.underline)) {
    setOwnText(t, parts.map((p) => p.text).join(""));
    setAttr(t, XML_NS, "space", "preserve");
    return;
  }
  // Split the run so the filled-in words sit underlined on the line.
  const rPr = kid(run, W, "rPr");
  let after: Element = run;
  for (const piece of parts) {
    if (!piece.text) continue;
    let props = rPr ? (rPr.cloneNode(true) as Element) : null;
    if (piece.underline) {
      if (!props) props = make(doc, run, W, "rPr");
      if (!kid(props, W, "u")) {
        const u = make(doc, run, W, "u");
        setAttr(u, W, "val", "single");
        props.appendChild(u);
      }
    }
    const r = newRun(doc, run, props, piece.text);
    insertAfter(r, after);
    after = r;
  }
  remove(run);
}

/**
 * Fills a Word form. Every value is checked first; if any is wrong nothing
 * is filled and an OfficeError lists the problems.
 */
export function fillDocx(bytes: Uint8Array, requests: FillRequest[]): { file: Uint8Array; values: CheckedValue[] } {
  const { pkg, doc, reader } = openDocx(bytes);
  const byId = new Map(reader.boxes.map((b) => [b.id, b] as const));
  const { values, problems } = checkValues(new Map(reader.boxes.map((b) => [b.id, publicBox(b)] as const)), requests);
  if (problems.length) throw new OfficeError(problems.join("\n"));

  const textEdits = new Map<Element, { at: [number, number]; text: string; underline: boolean }[]>();
  for (const v of values) {
    const box = byId.get(v.box)!;
    switch (box.how) {
      case "sdt": fillSdt(doc, box, v); break;
      case "legacy": fillLegacy(doc, box, v); break;
      case "cell": fillCell(doc, box, v); break;
      case "after": fillAfter(doc, box, v); break;
      case "sym": {
        const set = SYM_BOXES[box.symFont!];
        setAttr(box.el, W, "char", v.value === "yes" ? set.ticked[0] : set.empty[0]);
        break;
      }
      case "glyph":
      case "line": {
        const list = textEdits.get(box.el) ?? [];
        const text = box.how === "glyph" ? (v.value === "yes" ? "☒" : "☐") : v.value ? ` ${v.value} ` : ownText(box.el).slice(box.at![0], box.at![1]);
        list.push({ at: box.at!, text, underline: box.how === "line" && !!v.value });
        textEdits.set(box.el, list);
        break;
      }
    }
  }
  for (const [t, edits] of textEdits) fillText(doc, t, edits);
  pkg.setText("word/document.xml", serializeXml(doc));
  return { file: pkg.save(), values };
}
