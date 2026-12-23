// Documents keep the title they were added with, and a lot were added straight
// from a folder, so the title is the file's name: "op-high-rise-buildings".
// Those are tidied for reading (Dec 2026); a title someone typed is left alone.

/** Written in capitals: "sop-wildfires" is an SOP, not a sop. */
const CAPITALS = new Set(["sop", "op", "pog", "icpog", "gra", "sfrs", "toil", "h4h", "ba", "prps", "rtc", "eic", "asm", "hfsv", "ppe", "mdu", "erd", "lgv"]);

/** "attendance-management-policy" → "Attendance management policy". */
export function docTitle(title: string): string {
  const t = title.trim();
  if (/\s/.test(t)) return t;
  const words = t
    .replace(/[-_]+/g, " ")
    // "ConfidentialReferralForm"
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .split(/\s+/);
  if (words.length < 2) return t;
  return words
    .map((w, i) => (CAPITALS.has(w.toLowerCase()) ? w.toUpperCase() : i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w.charAt(1) === w.charAt(1).toUpperCase() ? w : w.toLowerCase()))
    .join(" ");
}

export type DocKind = "pdf" | "word" | "excel";

export const docKind = (fileName: string): DocKind =>
  /\.(xlsx|xlsm|xls)$/i.test(fileName) ? "excel" : /\.(docx|docm|doc)$/i.test(fileName) ? "word" : "pdf";

export const DOC_KIND_LABEL: Record<DocKind, string> = { pdf: "PDF", word: "Word", excel: "Excel" };
