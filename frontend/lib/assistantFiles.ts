// Files added to an assistant message besides screenshots: a PDF, Word or
// Excel file (John, Dec 2026: "I wanted to add a Word doc but is only
// allowing images … have it store it and bring it up for people to use").
// The server reads its text for the chat and, if ticked, keeps it in
// Documents for everyone.

export type DocKind = "pdf" | "docx" | "xlsx" | "doc" | "xls";

/** Most files in one message, and their size (the server's limits too). */
export const MAX_DOCS = 3;
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
/** Everything sent in one message, base64 (the server takes 30 MB). */
export const MAX_SEND_CHARS = 28 * 1024 * 1024;

/** What the file picker offers besides pictures. */
export const DOCUMENT_ACCEPT = [
  ".pdf", ".docx", ".docm", ".xlsx", ".xlsm", ".doc", ".xls",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

/** What kind of document a file is, from its name (or its type when the name says nothing). */
export function documentKind(name: string, type = ""): DocKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name ?? "")?.[1]?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "docx" || ext === "docm") return "docx";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  if (ext === "doc" || ext === "dot") return "doc";
  if (ext === "xls" || ext === "xlt") return "xls";
  if (type === "application/pdf") return "pdf";
  if (type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (type === "application/msword") return "doc";
  if (type === "application/vnd.ms-excel") return "xls";
  return null;
}

/** Why a document can't be added as it is, or null if it can. */
export function documentProblem(kind: DocKind, size: number): string | null {
  if (kind === "doc") return "That's an old Word file (.doc). Open it in Word, choose File → Save As → Word Document (.docx), and add that.";
  if (kind === "xls") return "That's an old Excel file (.xls). Open it in Excel, choose File → Save As → Excel Workbook (.xlsx), and add that.";
  if (size <= 0) return "That file is empty.";
  if (size > MAX_DOC_BYTES) return "Files can be up to 10 MB. Upload bigger ones in Documents.";
  return null;
}

/** "84 KB", "2.3 MB". */
export function fileSizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The file as base64 (no data: prefix). */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? "");
      resolve(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}
