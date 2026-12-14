// Word (.docx) and Excel (.xlsx) files are zip archives of XML parts. This
// opens them (with a limit, so a "zip bomb" can't fill the memory) and puts
// them back together with only the changed parts replaced.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";

/** Something about the file means it can't be read or filled; the message is for the person. */
export class OfficeError extends Error {}

/** What a file is, from its first bytes (and, for old Office files, its name). */
export type FileKind = "pdf" | "docx" | "xlsx" | "doc" | "xls";

const MAX_PART = 60 * 1024 * 1024;
const MAX_TOTAL = 150 * 1024 * 1024;

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // PK..
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // old Office / password-protected Office

const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "");

/** Names of the parts in a zip, without unpacking them. */
function partNames(bytes: Uint8Array): string[] {
  const names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => { names.push(f.name); return false; } });
  } catch {
    return [];
  }
  return names;
}

/**
 * Works out what kind of document this is. Throws an OfficeError (with what
 * to do) for a password-protected Office file; null for anything else.
 */
export function kindOf(bytes: Uint8Array, fileName: string): FileKind | null {
  if (startsWith(bytes, PDF)) return "pdf";
  const e = ext(fileName);
  if (startsWith(bytes, ZIP)) {
    const names = partNames(bytes);
    if (names.includes("word/document.xml")) return "docx";
    if (names.includes("xl/workbook.xml")) return "xlsx";
    return null;
  }
  if (startsWith(bytes, OLE)) {
    if (e === "doc" || e === "dot") return "doc";
    if (e === "xls" || e === "xlt") return "xls";
    if (["docx", "docm", "xlsx", "xlsm"].includes(e)) {
      throw new OfficeError("This file has a password on it. Open it, remove the password (File → Info → Protect), save it and upload it again.");
    }
  }
  return null;
}

export const MIME: Record<FileKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
};

/** The right content type for a file, keeping macro-enabled files as they are. */
export function mimeFor(kind: FileKind, fileName: string): string {
  const e = ext(fileName);
  if (kind === "xlsx" && e === "xlsm") return "application/vnd.ms-excel.sheet.macroEnabled.12";
  if (kind === "docx" && e === "docm") return "application/vnd.ms-word.document.macroEnabled.12";
  return MIME[kind];
}

/** The extensions a file of each kind may have (the first is the one added when it has none of them). */
const EXTENSIONS: Record<FileKind, string[]> = {
  pdf: ["pdf"], docx: ["docx", "docm"], xlsx: ["xlsx", "xlsm"], doc: ["doc", "dot"], xls: ["xls", "xlt"],
};

/** The file name with the right extension for its kind (kept if it already has a right one). */
export function withExtension(name: string, kind: FileKind): string {
  return EXTENSIONS[kind].includes(ext(name)) ? name : `${name}.${EXTENSIONS[kind][0]}`;
}

/** An opened Word or Excel file: its parts, in their original order. */
export class OfficePackage {
  private constructor(private readonly parts: Map<string, Uint8Array>) {}

  static open(bytes: Uint8Array): OfficePackage {
    let total = 0;
    let parts: Record<string, Uint8Array>;
    try {
      parts = unzipSync(bytes, {
        filter: (f) => {
          total += f.originalSize;
          if (f.originalSize > MAX_PART || total > MAX_TOTAL) throw new OfficeError("This file is too big to open.");
          return true;
        },
      });
    } catch (e) {
      if (e instanceof OfficeError) throw e;
      throw new OfficeError("This file is damaged and can't be opened.");
    }
    return new OfficePackage(new Map(Object.entries(parts)));
  }

  has(name: string): boolean {
    return this.parts.has(name);
  }

  names(): string[] {
    return [...this.parts.keys()];
  }

  text(name: string): string | null {
    const b = this.parts.get(name);
    return b ? strFromU8(b) : null;
  }

  setText(name: string, text: string) {
    this.parts.set(name, strToU8(text));
  }

  /** The file again, with any changed parts. */
  save(): Uint8Array {
    const out: Zippable = {};
    for (const [name, data] of this.parts) out[name] = [data, { level: /\.(xml|rels|vml)$/i.test(name) ? 6 : 0 }];
    return zipSync(out);
  }
}

/** Resolves a relationship target (e.g. "worksheets/sheet1.xml" from "xl/workbook.xml") to a part name. */
export function resolvePart(fromPart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const base = fromPart.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") base.pop();
    else if (seg && seg !== ".") base.push(seg);
  }
  return base.join("/");
}
