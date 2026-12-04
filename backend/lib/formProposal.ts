// A "form" card: a Word or Excel form from Documents, with the values the
// assistant wants to put in its boxes. Every value is checked by filling the
// form for real before the card is shown, so a card never offers something
// that won't fill. No Encore imports, so it can be unit-tested.
import type { CheckedProposal } from "./assistantRules";
import { fillDocx } from "./office/docx";
import type { CheckedValue, FillRequest } from "./office/forms";
import { fillXlsx } from "./office/xlsx";
import { OfficeError } from "./office/zip";

export interface FormDocument {
  id: number;
  title: string;
  /** The uploaded file's own name, e.g. "Overtime claim v2.xlsx". */
  file_name: string;
  kind: "docx" | "xlsx";
  bytes: Uint8Array;
}

export interface FormEmail {
  to: string[];
  cc: string[];
  subject: string;
  message: string;
}

export interface FormPayload {
  document_id: number;
  title: string;
  kind: "docx" | "xlsx";
  /** What the filled copy is called. */
  file_name: string;
  /** What goes in each box, as checked (re-used to make the file again). */
  fill: FillRequest[];
  /** For the card: each box's label and how its value reads. */
  values: { box: string; label: string; type: string; shown: string }[];
  /** Who it goes to (if known) and the email's words, for the card's Email button. */
  email: FormEmail;
}

const MAX_VALUES = 300;
const EMAIL = /^[^\s@<>(),;:"'[\]]+@[^\s@<>(),;:"'[\]]+\.[A-Za-z]{2,}$/;

/** Fills a form. Throws an OfficeError saying what's wrong. */
export function fillForm(kind: "docx" | "xlsx", bytes: Uint8Array, fill: FillRequest[]): { file: Uint8Array; values: CheckedValue[] } {
  return kind === "docx" ? fillDocx(bytes, fill) : fillXlsx(bytes, fill);
}

/** "Overtime claim v2.xlsx" → "Overtime claim v2 - filled 04-12-2026.xlsx" (or the name asked for). */
export function filledFileName(original: string, today: string, asked?: string): string {
  const ext = original.match(/\.[A-Za-z0-9]+$/)?.[0] ?? "";
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  const base = clean(asked ? asked.replace(/\.[A-Za-z0-9]+$/, "") : "") ||
    `${clean(original.replace(/\.[A-Za-z0-9]+$/, "")) || "Form"} - filled ${today.split("-").reverse().join("-")}`;
  return `${base}${ext}`;
}

function addresses(v: unknown, what: string): string[] {
  const list = (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? v.split(/[;,\s]+/) : [])
    .map((x) => String(x).trim().replace(/^mailto:/i, "")).filter(Boolean);
  for (const a of list) if (!EMAIL.test(a)) throw new Error(`"${a}" in ${what} isn't an email address.`);
  if (list.length > 10) throw new Error(`Give 10 addresses at most in ${what}.`);
  return [...new Set(list.map((a) => a.toLowerCase()))];
}

/** Checks a propose_filled_form call. Throws an Error with what to fix. */
export function checkFormProposal(
  input: Record<string, unknown>,
  doc: FormDocument,
  ctx: { today: string; senderName: string },
): CheckedProposal {
  const raw = Array.isArray(input.values) ? input.values : [];
  if (!raw.length) throw new Error("Give at least one box to fill, as values: [{ box, value }].");
  if (raw.length > MAX_VALUES) throw new Error(`That's too many boxes at once (${MAX_VALUES} at most).`);
  const requests: FillRequest[] = raw.map((v) => {
    const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    return { box: String(o.box ?? "").trim(), value: o.value === undefined || o.value === null ? "" : String(o.value) };
  });

  let values: CheckedValue[];
  try {
    values = fillForm(doc.kind, doc.bytes, requests).values;
  } catch (e) {
    if (e instanceof OfficeError) throw new Error(`Nothing was shown — fix these and try again:\n${e.message}`);
    throw e;
  }

  const to = addresses(input.email_to, "email_to");
  const cc = addresses(input.email_cc, "email_cc");
  const subject = (typeof input.email_subject === "string" ? input.email_subject : "").replace(/\s+/g, " ").trim().slice(0, 200)
    || `${doc.title} — ${ctx.senderName}`;
  const message = (typeof input.email_message === "string" ? input.email_message : "").trim().slice(0, 4000)
    || `Hello,\n\nPlease find attached the completed ${doc.title}.\n\nThanks,\n${ctx.senderName}`;

  const payload: FormPayload = {
    document_id: doc.id,
    title: doc.title,
    kind: doc.kind,
    file_name: filledFileName(doc.file_name, ctx.today, typeof input.file_name === "string" ? input.file_name : undefined),
    fill: values.map((v) => ({ box: v.box, value: v.value })),
    values: values.map((v) => ({ box: v.box, label: v.label, type: v.type, shown: v.shown })),
    email: { to, cc, subject, message },
  };
  const n = values.length;
  return {
    kind: "form",
    payload: payload as unknown as Record<string, unknown>,
    summary: `Fill in "${doc.title}" — ${n} box${n === 1 ? "" : "es"}${to.length ? `, to email to ${to.join(", ")}` : ""}`,
  };
}
