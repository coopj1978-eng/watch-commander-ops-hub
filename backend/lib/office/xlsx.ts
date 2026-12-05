// Reading and filling Excel (.xlsx) forms. A box is a cell: one the form
// leaves unlocked on a protected sheet, one with a drop-down or other
// validation, or an empty bordered/merged cell beside (or under) its label.
// The assistant can also name any other empty cell ("Claim!B12"). Filling
// writes only those cells; styles, formulas, drop-downs and macros are kept,
// and Excel is told to recalculate totals when the file opens.
import { OfficeError, OfficePackage, resolvePart } from "./zip";
import { XML_NS, attr, kid, kids, make, ownText, parseXml, remove, serializeXml, setAttr, under, type Document, type Element } from "./xml";
import { checkValue, cleanLabel, dayLabel, formatDate, type CheckedValue, type FillRequest, type FormBox, type FormScan } from "./forms";

const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PR = "http://schemas.openxmlformats.org/package/2006/relationships";
const X14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main";
const XM = "http://schemas.microsoft.com/office/excel/2006/main";

const MAX_BOXES = 400;
const MAX_LAYOUT = 40_000;

// ─── Cell references ─────────────────────────────────────────────────────────

export function colName(c: number): string {
  let s = "";
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colNumber(s: string): number {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
const cellRef = (row: number, col: number) => `${colName(col)}${row}`;
function parseRef(ref: string): { row: number; col: number } | null {
  const m = ref.match(/^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/);
  if (!m) return null;
  const col = colNumber(m[1]), row = Number(m[2]);
  if (col < 1 || col > 16384 || row < 1 || row > 1048576) return null;
  return { row, col };
}
interface Range { r1: number; c1: number; r2: number; c2: number }
function parseRange(ref: string): Range | null {
  const [a, b] = ref.split(":");
  const p = parseRef(a), q = b ? parseRef(b) : p;
  if (!p || !q) return null;
  return { r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col), r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col) };
}
const sheetRef = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

// ─── Number formats ──────────────────────────────────────────────────────────

const BUILTIN_FORMATS: Record<number, string> = {
  0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00",
  14: "dd/mm/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM",
  20: "h:mm", 21: "h:mm:ss", 22: "dd/mm/yyyy h:mm", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mmss.0", 49: "@",
};
function formatKind(code: string): "date" | "time" | "percent" | "text" | "number" {
  if (code === "@") return "text";
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "");
  if (/[dy]/i.test(bare)) return "date";
  if (/[hs]/i.test(bare) || /\[h\]/i.test(code)) return "time";
  if (bare.includes("%")) return "percent";
  return "number";
}

// ─── The workbook ────────────────────────────────────────────────────────────

interface Style { fmt: string; kind: ReturnType<typeof formatKind>; locked: boolean; boxed: boolean }

interface XCell {
  row: number;
  col: number;
  el: Element | null;
  style: number;
  formula: string | null;
  /** As shown: text, number, or a date as dd/mm/yyyy. "" when empty. */
  shown: string;
}

interface Validation {
  type: string;
  operator: string;
  f1: string | null;
  f2: string | null;
  stop: boolean;
  ranges: Range[];
}

interface Sheet {
  name: string;
  part: string;
  hidden: boolean;
  doc: Document;
  data: Element;
  cells: Map<string, XCell>;
  merges: Range[];
  validations: Validation[];
  protected: boolean;
  maxRow: number;
  maxCol: number;
  tickBoxes: number;
}

interface XBox extends FormBox {
  sheet: Sheet;
  row: number;
  col: number;
  /** For a whole-number validation. */
  whole?: boolean;
  /** For a time-formatted cell. */
  timeCell?: boolean;
  dateCell?: boolean;
  textCell?: boolean;
  numericOptions?: boolean;
  /** The label beside it and the heading above it, before they were joined. */
  left?: string;
  head?: string;
}

const key = (row: number, col: number) => `${row}:${col}`;
const bkey = (sh: { name: string }, row: number, col: number) => `${sh.name}|${row}:${col}`;

class Workbook {
  sheets: Sheet[] = [];
  styles: Style[] = [];
  strings: string[] = [];
  names = new Map<string, string>();
  date1904 = false;
  workbookDoc: Document;

  constructor(readonly pkg: OfficePackage) {
    const wbXml = pkg.text("xl/workbook.xml");
    if (!wbXml) throw new OfficeError("This isn't an Excel workbook.");
    this.workbookDoc = this.parse(wbXml);
    const wb = this.workbookDoc;
    this.date1904 = ["1", "true"].includes(attr(under(wb, S, "workbookPr")[0], S, "date1904") ?? "");
    for (const dn of under(wb, S, "definedName")) {
      if (attr(dn, S, "localSheetId") === null) this.names.set((attr(dn, S, "name") ?? "").toLowerCase(), ownText(dn));
    }
    this.readStrings();
    this.readStyles();
    const rels = new Map<string, string>();
    const relXml = pkg.text("xl/_rels/workbook.xml.rels");
    if (relXml) for (const r of under(this.parse(relXml), PR, "Relationship")) rels.set(r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? "");
    for (const s of under(wb, S, "sheet")) {
      const target = rels.get(s.getAttributeNS(R, "id") ?? "");
      if (!target) continue;
      const part = resolvePart("xl/workbook.xml", target);
      const xml = pkg.text(part);
      if (!xml) continue;
      const doc = this.parse(xml);
      if (!under(doc, S, "sheetData")[0]) continue; // a chart sheet or dialog sheet
      this.sheets.push(this.readSheet(s.getAttribute("name") ?? "Sheet", part, (s.getAttribute("state") ?? "visible") !== "visible", doc));
    }
    if (!this.sheets.length) throw new OfficeError("This workbook has no sheets that can be read.");
  }

  private parse(xml: string): Document {
    try { return parseXml(xml); } catch { throw new OfficeError("This Excel file is damaged."); }
  }

  private readStrings() {
    const xml = this.pkg.text("xl/sharedStrings.xml");
    if (!xml) return;
    for (const si of kids(this.parse(xml).documentElement!, S, "si")) this.strings.push(richText(si));
  }

  private readStyles() {
    const xml = this.pkg.text("xl/styles.xml");
    if (!xml) return;
    const doc = this.parse(xml);
    const fmts = new Map<number, string>();
    for (const f of under(doc, S, "numFmt")) fmts.set(Number(f.getAttribute("numFmtId")), f.getAttribute("formatCode") ?? "General");
    const borders = under(doc, S, "borders")[0];
    const hasBorder = borders ? kids(borders, S, "border").map((b) => kids(b).some((side) => !!side.getAttribute("style") && side.getAttribute("style") !== "none")) : [];
    const fills = under(doc, S, "fills")[0];
    const hasFill = fills ? kids(fills, S, "fill").map((f) => {
      const p = kid(f, S, "patternFill");
      return !!kid(f, S, "gradientFill") || (!!p && !!p.getAttribute("patternType") && !["none", "gray125"].includes(p.getAttribute("patternType")!));
    }) : [];
    const xfs = under(doc, S, "cellXfs")[0];
    for (const xf of xfs ? kids(xfs, S, "xf") : []) {
      const id = Number(xf.getAttribute("numFmtId") ?? 0);
      const fmt = fmts.get(id) ?? BUILTIN_FORMATS[id] ?? (id >= 14 && id <= 22 ? "dd/mm/yyyy" : "General");
      const prot = kid(xf, S, "protection");
      this.styles.push({
        fmt, kind: formatKind(fmt),
        locked: !prot || !["0", "false"].includes(prot.getAttribute("locked") ?? "1"),
        boxed: !!hasBorder[Number(xf.getAttribute("borderId") ?? 0)] || !!hasFill[Number(xf.getAttribute("fillId") ?? 0)],
      });
    }
  }

  style(i: number): Style {
    return this.styles[i] ?? { fmt: "General", kind: "number", locked: true, boxed: false };
  }

  /** A serial number as a date (and time), the way it reads on the sheet. */
  serialToDate(n: number, withTime: boolean): string {
    const base = this.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const d = new Date(base + Math.round(n * 86_400_000));
    const date = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
    return withTime && n % 1 ? `${date} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` : date;
  }

  dateToSerial(iso: string): number {
    const [y, m, d] = iso.split("-").map(Number);
    const base = this.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    return Math.round((Date.UTC(y, m - 1, d) - base) / 86_400_000);
  }

  private shown(c: Element, style: number): string {
    const t = c.getAttribute("t") ?? "n";
    const v = kid(c, S, "v");
    const raw = v ? ownText(v) : "";
    switch (t) {
      case "s": return this.strings[Number(raw)] ?? "";
      case "inlineStr": { const is = kid(c, S, "is"); return is ? richText(is) : ""; }
      case "str": case "e": case "d": return raw;
      case "b": return raw === "1" ? "TRUE" : raw ? "FALSE" : "";
      default: {
        if (raw === "") return "";
        const n = Number(raw);
        if (!Number.isFinite(n)) return raw;
        const st = this.style(style);
        if (st.kind === "date") return this.serialToDate(n, /h/i.test(st.fmt));
        if (st.kind === "time") {
          const mins = Math.round((n % 1) * 1440);
          return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
        }
        if (st.kind === "percent") return `${parseFloat((n * 100).toPrecision(10))}%`;
        return String(parseFloat(n.toPrecision(12)));
      }
    }
  }

  private readSheet(name: string, part: string, hidden: boolean, doc: Document): Sheet {
    const data = under(doc, S, "sheetData")[0];
    const cells = new Map<string, XCell>();
    let maxRow = 0, maxCol = 0, rowNo = 0;
    for (const row of kids(data, S, "row")) {
      rowNo = Number(row.getAttribute("r") ?? rowNo + 1);
      let colNo = 0;
      for (const c of kids(row, S, "c")) {
        const p = parseRef(c.getAttribute("r") ?? "");
        colNo = p ? p.col : colNo + 1;
        const style = Number(c.getAttribute("s") ?? 0);
        const f = kid(c, S, "f");
        const cell: XCell = { row: rowNo, col: colNo, el: c, style, formula: f ? ownText(f) || "(shared formula)" : null, shown: this.shown(c, style) };
        cells.set(key(rowNo, colNo), cell);
        if (cell.shown || this.style(style).boxed) { maxRow = Math.max(maxRow, rowNo); maxCol = Math.max(maxCol, colNo); }
      }
    }
    const merges = under(doc, S, "mergeCell").map((m) => parseRange(m.getAttribute("ref") ?? "")).filter((r): r is Range => !!r);
    for (const m of merges) { maxRow = Math.max(maxRow, m.r1); maxCol = Math.max(maxCol, m.c1); }
    const validations: Validation[] = [];
    for (const dv of under(doc, S, "dataValidation")) {
      const f = (n: string) => { const e = kid(dv, S, n); return e ? ownText(e) : null; };
      validations.push(this.validation(dv, dv.getAttribute("sqref") ?? "", f("formula1"), f("formula2")));
    }
    for (const dv of under(doc, X14, "dataValidation")) {
      const f = (n: string) => { const e = kid(dv, X14, n); const fx = e ? kid(e, XM, "f") : null; return fx ? ownText(fx) : null; };
      const sq = kid(dv, XM, "sqref");
      validations.push(this.validation(dv, sq ? ownText(sq) : "", f("formula1"), f("formula2")));
    }
    const prot = under(doc, S, "sheetProtection")[0];
    const isProtected = !!prot && ["1", "true"].includes(prot.getAttribute("sheet") ?? "");
    return {
      name, part, hidden, doc, data, cells, merges, validations, protected: isProtected,
      maxRow, maxCol, tickBoxes: this.countTickBoxes(part),
    };
  }

  private validation(dv: Element, sqref: string, f1: string | null, f2: string | null): Validation {
    return {
      type: dv.getAttribute("type") ?? "none",
      operator: dv.getAttribute("operator") ?? "between",
      f1, f2,
      stop: (dv.getAttribute("errorStyle") ?? "stop") === "stop",
      ranges: sqref.split(/\s+/).map(parseRange).filter((r): r is Range => !!r),
    };
  }

  /** Tick boxes drawn with Excel's form controls (the hub can't tick those). */
  private countTickBoxes(part: string): number {
    const relPart = part.replace(/([^/]+)$/, "_rels/$1.rels");
    const xml = this.pkg.text(relPart);
    if (!xml) return 0;
    let n = 0;
    for (const r of under(this.parse(xml), PR, "Relationship")) {
      if (!/ctrlProp$/.test(r.getAttribute("Type") ?? "")) continue;
      const cp = this.pkg.text(resolvePart(part, r.getAttribute("Target") ?? ""));
      if (cp && /objectType="CheckBox"/i.test(cp)) n++;
    }
    return n;
  }

  sheetByName(name: string): Sheet | undefined {
    return this.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  }

  /** The values a list validation offers, or null when they can't be worked out. */
  listOptions(sheet: Sheet, formula: string): string[] | null {
    const f = formula.trim().replace(/^=/, "");
    if (f.startsWith('"')) return f.replace(/^"|"$/g, "").split(",").map((x) => x.trim()).filter(Boolean);
    const named = this.names.get(f.toLowerCase());
    const ref = (named ?? f).replace(/^=/, "");
    const m = ref.match(/^(?:(?:'((?:[^']|'')+)'|([^!'"]+))!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)$/);
    if (!m) return null;
    const src = m[1] || m[2] ? this.sheetByName((m[1] ?? m[2]).replace(/''/g, "'")) : sheet;
    const range = parseRange(m[3].replace(/\$/g, ""));
    if (!src || !range || (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1) > 2000) return null;
    const out: string[] = [];
    for (let r = range.r1; r <= range.r2; r++) for (let c = range.c1; c <= range.c2; c++) {
      const v = src.cells.get(key(r, c))?.shown;
      if (v) out.push(v);
    }
    return out;
  }
}

/** Text of a shared or inline string (plain or with formatting runs, without phonetic hints). */
function richText(si: Element): string {
  const t = kid(si, S, "t");
  if (t) return ownText(t);
  return kids(si, S, "r").map((r) => { const rt = kid(r, S, "t"); return rt ? ownText(rt) : ""; }).join("");
}

// ─── Finding the boxes ───────────────────────────────────────────────────────

const mergeAt = (sh: Sheet, row: number, col: number) => sh.merges.find((m) => row >= m.r1 && row <= m.r2 && col >= m.c1 && col <= m.c2);
const isCovered = (sh: Sheet, row: number, col: number) => { const m = mergeAt(sh, row, col); return !!m && (m.r1 !== row || m.c1 !== col); };
const validationAt = (sh: Sheet, row: number, col: number) =>
  sh.validations.find((v) => v.type !== "none" && v.ranges.some((r) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2));
const isLabelText = (s: string) => /[A-Za-z]/.test(s) && s.length <= 120;

class XlsxForm {
  boxes = new Map<string, XBox>();
  constructor(readonly wb: Workbook) {
    for (const sh of wb.sheets) if (!sh.hidden) this.find(sh);
  }

  private textAt(sh: Sheet, row: number, col: number): string {
    const m = mergeAt(sh, row, col);
    const c = m ? sh.cells.get(key(m.r1, m.c1)) : sh.cells.get(key(row, col));
    return c?.shown ?? "";
  }

  /** The label beside a cell (to the left) or above it (a column heading). */
  label(sh: Sheet, row: number, col: number): { left: string; head: string; headRow: number } {
    let left = "";
    for (let c = col - 1; c >= 1 && col - c <= 6; c--) {
      if (isCovered(sh, row, c) && mergeAt(sh, row, c)!.c1 < c) continue;
      const t = this.textAt(sh, row, c);
      if (!t) continue;
      if (this.boxes.has(bkey(sh, row, c)) || sh.cells.get(key(row, c))?.formula) break;
      if (isLabelText(t)) left = t;
      break;
    }
    let head = "", headRow = 0;
    for (let r = row - 1; r >= 1 && row - r <= 40; r--) {
      const m = mergeAt(sh, r, col);
      if (m && m.c1 !== col) break;
      const t = this.textAt(sh, r, col);
      if (!t || this.boxes.has(bkey(sh, r, col))) continue;
      if (isLabelText(t) && !sh.cells.get(key(r, col))?.formula) { head = t; headRow = r; }
      break;
    }
    return { left, head, headRow };
  }

  private add(sh: Sheet, row: number, col: number, labelHint?: string): XBox | null {
    const k = bkey(sh, row, col);
    if (this.boxes.has(k)) return this.boxes.get(k)!;
    if (this.boxes.size >= MAX_BOXES) return null;
    const box = this.makeBox(sh, row, col, labelHint);
    if (!box) return null;
    this.boxes.set(k, box);
    return box;
  }

  /** A box for a cell (whether or not the form marks it as one). */
  makeBox(sh: Sheet, row: number, col: number, labelHint?: string): XBox | null {
    const cell = sh.cells.get(key(row, col));
    if (cell?.formula) return null;
    const style = this.wb.style(cell?.style ?? 0);
    const box: XBox = { id: `${sheetRef(sh.name)}!${cellRef(row, col)}`, label: labelHint ?? "", type: "text", value: cell?.shown ?? "", sheet: sh, row, col };
    const m = mergeAt(sh, row, col);
    box.single_line = !m || m.r1 === m.r2;
    if (style.kind === "date") { box.type = "date"; box.dateCell = true; }
    if (style.kind === "time") box.timeCell = true;
    if (style.kind === "text") box.textCell = true;
    const v = validationAt(sh, row, col);
    if (v?.stop) {
      const num = (f: string | null) => (f !== null && /^-?\d+(\.\d+)?$/.test(f.trim()) ? Number(f) : undefined);
      if (v.type === "list" && v.f1) {
        const options = this.wb.listOptions(sh, v.f1);
        if (options?.length) {
          box.type = "choice";
          box.options = [...new Set(options)];
          box.numericOptions = options.every((o) => /^-?\d+(\.\d+)?$/.test(o));
        }
      } else if (v.type === "whole" || v.type === "decimal") {
        box.type = "number";
        box.whole = v.type === "whole";
        const a = num(v.f1), b = num(v.f2);
        if (v.operator === "between") { box.min = a; box.max = b; }
        else if (v.operator === "greaterThanOrEqual") box.min = a;
        else if (v.operator === "greaterThan" && a !== undefined) box.min = box.whole ? a + 1 : a;
        else if (v.operator === "lessThanOrEqual") box.max = a;
        else if (v.operator === "lessThan" && a !== undefined) box.max = box.whole ? a - 1 : a;
      } else if (v.type === "date") {
        box.type = "date";
      } else if (v.type === "textLength") {
        const a = num(v.f1), b = num(v.f2);
        if (v.operator === "between") box.max_length = b;
        else if (v.operator === "lessThanOrEqual") box.max_length = a;
        else if (v.operator === "lessThan" && a !== undefined) box.max_length = a - 1;
      }
    }
    return box;
  }

  private find(sh: Sheet) {
    const candidates: [number, number][] = [];
    const topLefts = new Set(sh.merges.map((m) => key(m.r1, m.c1)));
    if (sh.protected) {
      for (const c of sh.cells.values()) {
        if (!this.wb.style(c.style).locked && !c.formula && !isCovered(sh, c.row, c.col)) candidates.push([c.row, c.col]);
      }
    } else {
      // Cells with a drop-down or other check on them.
      for (const v of sh.validations) {
        if (v.type === "none") continue;
        for (const r of v.ranges) {
          for (let row = r.r1; row <= Math.min(r.r2, Math.max(r.r1, sh.maxRow + 1)); row++) {
            for (let col = r.c1; col <= Math.min(r.c2, r.c1 + 30); col++) if (!isCovered(sh, row, col)) candidates.push([row, col]);
          }
        }
      }
      // Empty bordered or merged cells, and the cell after a "Label:".
      for (const c of sh.cells.values()) {
        if (isCovered(sh, c.row, c.col) || c.formula) continue;
        if (!c.shown && (this.wb.style(c.style).boxed || topLefts.has(key(c.row, c.col)))) candidates.push([c.row, c.col]);
        if (/:\s*$/.test(c.shown) && isLabelText(c.shown)) {
          const m = mergeAt(sh, c.row, c.col);
          const next = (m ? m.c2 : c.col) + 1;
          if (!this.textAt(sh, c.row, next) && !sh.cells.get(key(c.row, next))?.formula) candidates.push([c.row, next]);
        }
      }
      for (const k of topLefts) {
        const [row, col] = k.split(":").map(Number);
        if (!sh.cells.has(k)) candidates.push([row, col]);
      }
    }
    candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const headed: { box: XBox; key: string; n: number }[] = [];
    const seen = new Set<string>();
    for (const [row, col] of candidates) {
      const k = key(row, col);
      if (seen.has(k)) continue;
      seen.add(k);
      const cell = sh.cells.get(k);
      const listed = sh.protected || !!validationAt(sh, row, col);
      if (!listed && cell?.shown) continue;
      const { left, head, headRow } = this.label(sh, row, col);
      if (!listed && !left && !head) continue;
      const box = this.add(sh, row, col);
      if (!box) break;
      box.label = cleanLabel(left || head);
      box.left = left;
      box.head = head;
      if (!left && head) headed.push({ box, key: `${headRow}:${col}`, n: row - headRow });
    }
    // "Date (row 2)" when a heading has several boxes under it; "Fit — Yes" when a row label has several.
    const count = new Map<string, number>();
    for (const h of headed) count.set(h.key, (count.get(h.key) ?? 0) + 1);
    for (const h of headed) if ((count.get(h.key) ?? 0) > 1) h.box.label = `${h.box.label} (row ${h.n})`;
    const byLeft = new Map<string, XBox[]>();
    for (const b of this.boxes.values()) {
      if (b.sheet === sh && b.left) byLeft.set(`${b.row}:${b.left}`, [...(byLeft.get(`${b.row}:${b.left}`) ?? []), b]);
    }
    for (const list of byLeft.values()) {
      if (list.length > 1) for (const b of list) if (b.head) b.label = `${cleanLabel(b.left!)} — ${cleanLabel(b.head)}`;
    }
    for (const b of this.boxes.values()) if (b.sheet === sh && !b.label) b.label = "(no label — see where it sits)";
  }

  /**
   * The box a request names: one found on the form, or another empty cell.
   * Throws a string saying why it can't be filled.
   */
  resolve(id: string): XBox {
    const raw = id.trim();
    const m = raw.match(/^(?:(?:'((?:[^']|'')+)'|([^!']+))!)?(\$?[A-Za-z]{1,3}\$?\d{1,7})$/);
    const visible = this.wb.sheets.filter((s) => !s.hidden);
    if (!m) throw `"${id}" isn't a cell — give it like ${sheetRef(visible[0].name)}!B5.`;
    const sheetName = (m[1] ?? m[2])?.replace(/''/g, "'");
    const sh = sheetName ? this.wb.sheetByName(sheetName.trim()) : visible[0];
    if (!sh) throw `There's no sheet called "${sheetName}". The sheets are ${visible.map((s) => `"${s.name}"`).join(", ")}.`;
    if (sh.hidden) throw `The sheet "${sh.name}" is hidden — it isn't part of the form.`;
    const p = parseRef(m[3])!;
    let { row, col } = p;
    const merge = mergeAt(sh, row, col);
    if (merge) { row = merge.r1; col = merge.c1; }
    const found = this.boxes.get(bkey(sh, row, col));
    if (found) return found;
    const ref = `${sheetRef(sh.name)}!${cellRef(row, col)}`;
    const cell = sh.cells.get(key(row, col));
    if (cell?.formula) throw `${ref} is worked out by a formula — it can't be filled.`;
    if (cell?.shown) throw `${ref} already says "${cell.shown}" — that's part of the form, not a box.`;
    if (sh.protected && (!cell || this.wb.style(cell.style).locked)) throw `${ref} is locked — the sheet "${sh.name}" is protected and only its boxes can be filled.`;
    if (row > Math.max(sh.maxRow + 50, 200) || col > Math.max(sh.maxCol + 10, 30)) throw `${ref} is outside the form.`;
    const box = this.makeBox(sh, row, col)!;
    const { left, head } = this.label(sh, row, col);
    box.label = cleanLabel(left || head) || "(no label)";
    return box;
  }
}

// ─── Opening, reading and showing ────────────────────────────────────────────

function openXlsx(bytes: Uint8Array): { pkg: OfficePackage; wb: Workbook; form: XlsxForm } {
  const pkg = OfficePackage.open(bytes);
  const wb = new Workbook(pkg);
  return { pkg, wb, form: new XlsxForm(wb) };
}

const publicBox = (b: XBox): FormBox => {
  const out: FormBox = { id: b.id, label: b.label, type: b.type, value: b.value };
  for (const k of ["options", "max_length", "min", "max"] as const) if (b[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = b[k];
  if (b.single_line === false) out.single_line = false;
  return out;
};

const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/\s*\n\s*/g, " ⏎ ");

/** The form's boxes, and each sheet as text with the boxes marked where they sit. */
export function scanXlsx(bytes: Uint8Array): FormScan {
  const { wb, form } = openXlsx(bytes);
  const notes: string[] = [];
  const lines: string[] = [];
  const boxAt = new Map<string, XBox>();
  for (const b of form.boxes.values()) boxAt.set(bkey(b.sheet, b.row, b.col), b);
  for (const sh of wb.sheets) {
    if (sh.hidden) continue;
    lines.push(`[Sheet "${sh.name}"${sh.protected ? " — protected: only its boxes can be filled" : ""}]`);
    if (sh.tickBoxes) notes.push(`The sheet "${sh.name}" has ${sh.tickBoxes} tick box${sh.tickBoxes === 1 ? "" : "es"} made with Excel's form controls. The hub can't tick those: tell the person which to tick.`);
    for (let r = 1; r <= sh.maxRow; r++) {
      const parts: string[] = [];
      for (let c = 1; c <= sh.maxCol; c++) {
        if (isCovered(sh, r, c)) continue;
        const m = mergeAt(sh, r, c);
        const ref = m && (m.r2 > m.r1 || m.c2 > m.c1) ? `${cellRef(m.r1, m.c1)}:${cellRef(m.r2, m.c2)}` : cellRef(r, c);
        const box = boxAt.get(bkey(sh, r, c));
        const cell = sh.cells.get(key(r, c));
        if (box) parts.push(`${ref} ⟦${box.id}${box.value ? `: "${clip(box.value, 60)}"` : ""}⟧`);
        else if (cell?.formula) parts.push(`${ref} =${clip(cell.formula, 40)} → ${clip(cell.shown, 30) || "(blank)"}`);
        else if (cell?.shown) parts.push(`${ref} "${clip(cell.shown)}"`);
        else if (cell && wb.style(cell.style).boxed && !sh.protected) parts.push(`${ref} ▢`);
      }
      if (parts.length) lines.push(`Row ${r}: ${parts.join(" | ")}`);
    }
  }
  let layout = lines.join("\n");
  if (layout.length > MAX_LAYOUT) layout = `${layout.slice(0, MAX_LAYOUT)}\n… (the rest of the sheet is cut off)`;
  if (form.boxes.size >= MAX_BOXES) notes.push(`Only the first ${MAX_BOXES} boxes are listed.`);
  if (!form.boxes.size) notes.push("No boxes were found. You can still fill an empty cell by naming it, e.g. Sheet1!B5.");
  notes.push("You can also fill any other empty cell by naming it (e.g. Sheet1!B12), as long as it isn't locked or worked out by a formula.");
  return { kind: "xlsx", boxes: [...form.boxes.values()].map(publicBox), layout, notes };
}

/** Each visible sheet's text for searching. */
export function readXlsx(bytes: Uint8Array): string[] {
  const { wb } = openXlsx(bytes);
  const out: string[] = [];
  for (const sh of wb.sheets) {
    if (sh.hidden) continue;
    const lines: string[] = [];
    for (let r = 1; r <= sh.maxRow; r++) {
      const vals: string[] = [];
      for (let c = 1; c <= sh.maxCol; c++) { const v = sh.cells.get(key(r, c))?.shown; if (v) vals.push(v); }
      if (vals.length) lines.push(vals.join(" | "));
    }
    if (lines.length) out.push(`Sheet: ${sh.name}\n${lines.join("\n")}`);
  }
  return out;
}

// ─── Filling ─────────────────────────────────────────────────────────────────

function cellElement(wb: Workbook, sh: Sheet, row: number, col: number): Element {
  const existing = sh.cells.get(key(row, col))?.el;
  if (existing) return existing;
  const doc = sh.doc;
  const data = sh.data;
  let rowEl: Element | null = null;
  let before: Element | null = null;
  for (const r of kids(data, S, "row")) {
    const n = Number(r.getAttribute("r"));
    if (n === row) { rowEl = r; break; }
    if (n > row) { before = r; break; }
  }
  if (!rowEl) {
    rowEl = make(doc, data, S, "row");
    rowEl.setAttribute("r", String(row));
    data.insertBefore(rowEl, before);
  }
  rowEl.removeAttribute("spans");
  const c = make(doc, data, S, "c");
  c.setAttribute("r", cellRef(row, col));
  // Keep the look of the row or column it's in.
  let style: string | null = rowEl.getAttribute("customFormat") === "1" ? rowEl.getAttribute("s") : null;
  if (!style) {
    for (const colEl of under(doc, S, "col")) {
      if (Number(colEl.getAttribute("min")) <= col && col <= Number(colEl.getAttribute("max")) && colEl.getAttribute("style")) style = colEl.getAttribute("style");
    }
  }
  if (style && style !== "0") c.setAttribute("s", style);
  let next: Element | null = null;
  for (const other of kids(rowEl, S, "c")) {
    const p = parseRef(other.getAttribute("r") ?? "");
    if (p && p.col > col) { next = other; break; }
  }
  rowEl.insertBefore(c, next);
  // Widen the sheet's recorded size if this cell is outside it.
  const dim = under(doc, S, "dimension")[0];
  const range = dim ? parseRange(dim.getAttribute("ref") ?? "") : null;
  if (dim && range && (row > range.r2 || col > range.c2 || row < range.r1 || col < range.c1)) {
    dim.setAttribute("ref", `${cellRef(Math.min(range.r1, row), Math.min(range.c1, col))}:${cellRef(Math.max(range.r2, row), Math.max(range.c2, col))}`);
  }
  sh.cells.set(key(row, col), { row, col, el: c, style: Number(style ?? 0), formula: null, shown: "" });
  return c;
}

function writeCell(wb: Workbook, box: XBox, v: CheckedValue) {
  const c = cellElement(wb, box.sheet, box.row, box.col);
  const doc = box.sheet.doc;
  for (const k of kids(c)) remove(k);
  for (const a of ["t", "cm", "vm"]) c.removeAttribute(a);
  if (v.value === "") return;
  const number = (n: number | string) => {
    const el = make(doc, c, S, "v");
    el.appendChild(doc.createTextNode(String(n)));
    c.appendChild(el);
  };
  if (v.type === "date") {
    if (box.dateCell) number(wb.dateToSerial(v.value));
    else writeText(doc, c, formatDate(v.value));
    return;
  }
  if (v.type === "number" || (v.type === "choice" && box.numericOptions)) { number(Number(v.value)); return; }
  const t = v.value;
  if (box.timeCell && /^\d{1,2}:\d{2}$/.test(t)) {
    const [h, m] = t.split(":").map(Number);
    if (h < 24 && m < 60) { number(parseFloat(((h * 60 + m) / 1440).toPrecision(15))); return; }
  }
  if (!box.textCell && v.type === "text" && /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t)) { number(t); return; }
  writeText(doc, c, t);
}

function writeText(doc: Document, c: Element, text: string) {
  c.setAttribute("t", "inlineStr");
  const is = make(doc, c, S, "is");
  const t = make(doc, c, S, "t");
  if (/^\s|\s$/.test(text)) setAttr(t, XML_NS, "space", "preserve");
  t.appendChild(doc.createTextNode(text));
  is.appendChild(t);
  c.appendChild(is);
}

/** Asks Excel to recalculate every formula when the filled file is opened. */
function recalcOnOpen(wb: Workbook) {
  const doc = wb.workbookDoc;
  const root = doc.documentElement!;
  let calc = kid(root, S, "calcPr");
  if (!calc) {
    calc = make(doc, root, S, "calcPr");
    const after = ["oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst"];
    const before = kids(root).find((k) => after.includes(k.localName ?? "")) ?? null;
    root.insertBefore(calc, before);
  }
  calc.setAttribute("fullCalcOnLoad", "1");
}

/** Checks the values against the boxes (and any cells named directly). */
function check(form: XlsxForm, requests: FillRequest[]): { values: CheckedValue[]; boxes: XBox[]; problems: string[] } {
  const values: CheckedValue[] = [];
  const boxes: XBox[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of requests) {
    let box: XBox;
    try { box = form.resolve(String(r.box ?? "")); } catch (e) { problems.push(String(e)); continue; }
    if (seen.has(box.id)) { problems.push(`${box.id} is given twice.`); continue; }
    seen.add(box.id);
    const v = checkValue(publicBox(box), r.value);
    if (typeof v === "string") { problems.push(v); continue; }
    if (box.whole && v.value && !/^-?\d+$/.test(v.value)) { problems.push(`${box.id} (${box.label}) takes a whole number.`); continue; }
    values.push(v);
    boxes.push(box);
  }
  if (!requests.length) problems.push("Give at least one box to fill.");
  return { values, boxes, problems };
}

/** Fills an Excel form. If any value is wrong nothing is filled and an OfficeError lists the problems. */
export function fillXlsx(bytes: Uint8Array, requests: FillRequest[]): { file: Uint8Array; values: CheckedValue[] } {
  const { pkg, wb, form } = openXlsx(bytes);
  const { values, boxes, problems } = check(form, requests);
  if (problems.length) throw new OfficeError(problems.join("\n"));
  const touched = new Set<Sheet>();
  values.forEach((v, i) => {
    writeCell(wb, boxes[i], v);
    touched.add(boxes[i].sheet);
    if (v.type === "date" && v.value) v.shown = dayLabel(v.value);
  });
  for (const sh of touched) pkg.setText(sh.part, serializeXml(sh.doc));
  recalcOnOpen(wb);
  pkg.setText("xl/workbook.xml", serializeXml(wb.workbookDoc));
  return { file: pkg.save(), values };
}

