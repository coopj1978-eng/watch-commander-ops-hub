import { api, APIError } from "encore.dev/api";
import db from "../db";
import { policyDocuments } from "../storage";
import { requireAssistant } from "./access";
import { fillForm, type FormDocument, type FormPayload } from "../lib/formProposal";
import { scanDocx } from "../lib/office/docx";
import type { FormScan } from "../lib/office/forms";
import { scanXlsx } from "../lib/office/xlsx";
import { OfficeError, kindOf, mimeFor } from "../lib/office/zip";

// Filling in Word and Excel forms from Documents (John, Dec 2026: "i also have
// word docs, excel forms that need to get filled out and emailed"). The
// assistant reads a form's boxes (read_form) and suggests a card with a value
// for each (propose_filled_form). Only when the person presses Confirm is the
// filled copy made — and it isn't kept: it's made again from the original
// form and the card's values each time it's downloaded or emailed. Emailing
// is from the person's own email (the card hands the file to their phone's
// share sheet or their mail app), never from the hub.

/** A form from Documents, opened. A string back says why it can't be filled (for the assistant). */
export async function openForm(id: number): Promise<FormDocument | string> {
  const doc = await db.rawQueryRow<{ id: number; title: string; file_name: string; file_path: string }>(
    `SELECT id::int AS id, title, file_name, file_path FROM policy_docs WHERE id = $1`, id
  );
  if (!doc) return "There's no document with that id — use list_documents.";
  const bytes = new Uint8Array(await policyDocuments.download(doc.file_path));
  let kind;
  try {
    kind = kindOf(bytes, doc.file_name);
  } catch (e) {
    if (e instanceof OfficeError) return `"${doc.title}" can't be opened: ${e.message}`;
    throw e;
  }
  switch (kind) {
    case "docx":
    case "xlsx":
      return { id: doc.id, title: doc.title, file_name: doc.file_name, kind, bytes };
    case "pdf":
      return `"${doc.title}" is a PDF. The hub can only fill in Word (.docx) and Excel (.xlsx) forms. Read it with read_document and tell the person what to write in each box.`;
    case "doc":
    case "xls": {
      const [old, now] = kind === "doc" ? ["Word (.doc)", ".docx"] : ["Excel (.xls)", ".xlsx"];
      return `"${doc.title}" is an old ${old} file, which can't be filled. Tell the person what to write in each box — and that if they open it, Save As ${now} and upload that to Documents, you can fill it next time.`;
    }
    default:
      return `"${doc.title}" isn't a Word or Excel form.`;
  }
}

/** The form's boxes and layout, as told to the assistant. */
export function describeForm(form: FormDocument, scan: FormScan): string {
  const boxes = scan.boxes.map((b) => JSON.stringify({
    id: b.id, label: b.label, type: b.type,
    ...(b.value ? { now: b.value } : {}),
    ...(b.options ? { choices: b.options } : {}),
    ...(b.max_length ? { max_length: b.max_length } : {}),
    ...(b.min !== undefined ? { min: b.min } : {}),
    ...(b.max !== undefined ? { max: b.max } : {}),
    ...(b.single_line ? { one_line: true } : {}),
  }));
  return [
    `Form: "${form.title}" (document ${form.id}, ${form.kind === "docx" ? "Word" : "Excel"})`,
    ...scan.notes.map((n) => `Note: ${n}`),
    "",
    "The form as text (⟦id⟧ marks each box where it sits; ↑ is a cell merged with the one above):",
    scan.layout,
    "",
    `Boxes (${scan.boxes.length}):`,
    ...boxes,
  ].join("\n");
}

export function scanForm(form: FormDocument): FormScan {
  return form.kind === "docx" ? scanDocx(form.bytes) : scanXlsx(form.bytes);
}

export interface FilledForm {
  file_name: string;
  mime_type: string;
  /** The file, base64-encoded. */
  data: string;
}

/** Makes the filled copy a card describes. */
export async function makeFilledForm(pl: FormPayload): Promise<FilledForm> {
  const form = await openForm(pl.document_id);
  if (typeof form === "string") throw APIError.failedPrecondition("The form isn't in Documents any more, so it can't be filled.");
  try {
    const { file } = fillForm(form.kind, form.bytes, pl.fill);
    return { file_name: pl.file_name, mime_type: mimeFor(form.kind, pl.file_name), data: Buffer.from(file).toString("base64") };
  } catch (e) {
    if (e instanceof OfficeError) throw APIError.failedPrecondition(`The form in Documents has changed since this card was made, so it can't be filled the same way. Ask the assistant again.`);
    throw e;
  }
}

/** The filled copy of a confirmed form card (yours only). */
export const getFilledForm = api<{ id: number }, FilledForm>(
  { auth: true, expose: true, method: "GET", path: "/assistant/proposals/:id/file" },
  async ({ id }) => {
    const auth = requireAssistant();
    const p = await db.rawQueryRow<{ kind: string; status: string; payload: FormPayload; user_id: string }>(
      `SELECT kind, status, payload, user_id FROM assistant_proposals WHERE id = $1`, id
    );
    if (!p || p.user_id !== auth.userID || p.kind !== "form") throw APIError.notFound("That form isn't there.");
    if (p.status !== "done") throw APIError.failedPrecondition("Press Confirm on the card first.");
    return makeFilledForm(p.payload);
  }
);
