// What a fillable box on a Word or Excel form looks like to the assistant,
// and the checks a value has to pass before it goes in one. No Encore imports.

export type BoxType = "text" | "checkbox" | "choice" | "date" | "number";

export interface FormBox {
  /** "b3" in a Word form; a cell like "Form!C5" in Excel. */
  id: string;
  /** What it's for, from the words next to it on the form. */
  label: string;
  type: BoxType;
  /** What's in it now: "" when empty; "yes"/"no" for a tick box. */
  value: string;
  /** For a choice: the only values it takes. */
  options?: string[];
  max_length?: number;
  /** Only one line fits. */
  single_line?: boolean;
  /** For a number: the range it has to be in. */
  min?: number;
  max?: number;
}

export interface FormScan {
  kind: "docx" | "xlsx";
  boxes: FormBox[];
  /** The form as text, with each box marked ⟦id⟧ where it sits. */
  layout: string;
  /** Things to tell the person (a protected sheet, tick boxes the hub can't tick…). */
  notes: string[];
}

export interface FillRequest {
  box: string;
  value: string;
}

/** A value that passed the checks: `value` is what's written, `shown` how it reads on the card. */
export interface CheckedValue {
  box: string;
  label: string;
  type: BoxType;
  value: string;
  shown: string;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function realDate(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** A date as YYYY-MM-DD, from YYYY-MM-DD, UK d/m/y, or "4 Dec 2026". Null if it isn't one. */
export function parseDate(raw: string): string | null {
  const s = raw.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, "");
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (m) return realDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/i);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m![2].toLowerCase()) && m![2].length >= 3);
    if (mi >= 0) return realDate(+m[3], mi + 1, +m[1]);
  }
  return null;
}

/**
 * Writes a YYYY-MM-DD date in a Word/Excel date format such as "dd/MM/yyyy"
 * or "d MMMM yyyy" (Excel's lower-case "mm" next to d/y is the month).
 */
export function formatDate(iso: string, format = "dd/MM/yyyy"): string {
  const [y, mo, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const month = MONTHS[mo - 1];
  const cap = month[0].toUpperCase() + month.slice(1);
  const out = format.replace(/"([^"]*)"|'([^']*)'|\\(.)|\[[^\]]*\]|dddd|ddd|dd|d|MMMM|MMM|MM|M|mmmm|mmm|mm|m|yyyy|yy|HH|H|hh|h|ss|s|AM\/PM|am\/pm/g, (t, q1, q2, esc) => {
    if (q1 !== undefined) return q1;
    if (q2 !== undefined) return q2;
    if (esc !== undefined) return esc;
    if (t.startsWith("[")) return "";
    switch (t) {
      case "dddd": return DAYS[dow];
      case "ddd": return DAYS[dow].slice(0, 3);
      case "dd": return pad(d);
      case "d": return String(d);
      case "MMMM": case "mmmm": return cap;
      case "MMM": case "mmm": return cap.slice(0, 3);
      case "MM": case "mm": return pad(mo);
      case "M": case "m": return String(mo);
      case "yyyy": return String(y);
      case "yy": return pad(y % 100);
      case "HH": case "hh": case "ss": return "00";
      case "H": case "h": case "s": return "0";
      default: return "AM";
    }
  });
  return out.replace(/;@$/, "").trim();
}

/** "Fri 4 Dec 2026" */
export function dayLabel(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${DAYS[dow].slice(0, 3)} ${d} ${MONTHS[mo - 1][0].toUpperCase()}${MONTHS[mo - 1].slice(1, 3)} ${y}`;
}

const YES = new Set(["yes", "y", "true", "ticked", "tick", "checked", "check", "x", "✓", "✔", "☑", "☒", "1", "on"]);
const NO = new Set(["no", "n", "false", "unticked", "untick", "unchecked", "blank", "", "0", "off", "☐"]);

/** Tidies the words next to a box into a label: "Name of employee:" → "Name of employee". */
export function cleanLabel(s: string, max = 80): string {
  let t = s.replace(/[  \s]+/g, " ").replace(/[_…]{2,}|\.{4,}/g, " ").trim();
  t = t.replace(/^[\s:–—\-•*·|]+|[\s:–—\-•*·|(]+$/g, "").trim();
  if (t.length > max) t = `…${t.slice(t.length - max + 1).trim()}`;
  return t;
}

const MAX_VALUE = 2000;

/** Checks one value against its box. A string back is the problem, in words for the assistant. */
export function checkValue(box: FormBox, raw: unknown): CheckedValue | string {
  const given = raw === null || raw === undefined ? "" : typeof raw === "boolean" ? (raw ? "yes" : "no") : String(raw);
  const base = { box: box.id, label: box.label, type: box.type };
  const what = `${box.id}${box.label ? ` (${box.label})` : ""}`;
  switch (box.type) {
    case "checkbox": {
      const k = given.trim().toLowerCase();
      if (YES.has(k)) return { ...base, value: "yes", shown: "☒ Ticked" };
      if (NO.has(k)) return { ...base, value: "no", shown: "☐ Not ticked" };
      return `${what} is a tick box: give yes or no.`;
    }
    case "choice": {
      const k = given.trim().toLowerCase().replace(/\s+/g, " ");
      const hit = (box.options ?? []).find((o) => o.trim().toLowerCase().replace(/\s+/g, " ") === k);
      if (hit === undefined) return `"${given}" isn't one of the choices for ${what}. The choices are: ${(box.options ?? []).map((o) => `"${o}"`).join(", ")}.`;
      return { ...base, value: hit, shown: hit };
    }
    case "date": {
      if (!given.trim()) return { ...base, value: "", shown: "(left blank)" };
      const iso = parseDate(given);
      if (!iso) return `${what} takes a date: give it as YYYY-MM-DD.`;
      return { ...base, value: iso, shown: dayLabel(iso) };
    }
    case "number": {
      const t = given.trim().replace(/,/g, "");
      if (!t) return { ...base, value: "", shown: "(left blank)" };
      const n = Number(t);
      if (!/^-?\d+(\.\d+)?$/.test(t) || !Number.isFinite(n)) return `${what} takes a number, not "${given}".`;
      if (box.min !== undefined && n < box.min) return `${what} must be at least ${box.min}.`;
      if (box.max !== undefined && n > box.max) return `${what} must be no more than ${box.max}.`;
      return { ...base, value: t, shown: t };
    }
    default: {
      let t = given.replace(/\r\n?/g, "\n").replace(/[^\S\n]+$/gm, "").trim();
      if (box.single_line) t = t.replace(/\s*\n\s*/g, "; ");
      // A date in a plain box reads the UK way.
      if (/^\d{4}-\d{2}-\d{2}$/.test(t) && parseDate(t)) t = formatDate(t);
      if (t.length > MAX_VALUE) return `The value for ${what} is too long (${t.length} characters; ${MAX_VALUE} at most).`;
      if (box.max_length && t.length > box.max_length) return `${what} takes ${box.max_length} characters at most; "${t}" is ${t.length}.`;
      return { ...base, value: t, shown: t || "(left blank)" };
    }
  }
}

/** Checks every value; all the problems together, so the assistant can fix them in one go. */
export function checkValues(boxes: Map<string, FormBox>, requests: FillRequest[]): { values: CheckedValue[]; problems: string[] } {
  const values: CheckedValue[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of requests) {
    const box = boxes.get(r.box);
    if (!box) { problems.push(`There's no box ${r.box} on this form — use the ids from read_form.`); continue; }
    if (seen.has(box.id)) { problems.push(`${box.id} is given twice.`); continue; }
    seen.add(box.id);
    const v = checkValue(box, r.value);
    if (typeof v === "string") problems.push(v);
    else values.push(v);
  }
  if (!requests.length) problems.push("Give at least one box to fill.");
  return { values, problems };
}
