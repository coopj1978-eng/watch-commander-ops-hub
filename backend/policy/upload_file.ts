import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { policyDocuments } from "../storage";
import { Permission, requirePermission } from "../auth/rbac";
import { OfficeError, kindOf, mimeFor, type FileKind } from "../lib/office/zip";

// A policy document (a PDF, or since Dec 2026 a Word or Excel file, e.g. a
// form that gets filled in and emailed) comes up through the app itself and goes into the private
// policy-documents bucket (Nov 2026). The browser can't upload straight to
// storage: the site's content security policy only lets it talk to the app,
// so the old signed-upload-URL route never worked. Saving the record is still
// a separate step (POST /api/policies) with the file_path this returns.

const MAX_BYTES = 25 * 1024 * 1024; // also the endpoint's bodyLimit (Encore needs a literal there)
const STATUS: Record<string, number> = {
  invalid_argument: 400,
  unauthenticated: 401,
  permission_denied: 403,
};

/** The extension a file of this kind should have (kept if it already has a right one). */
const EXTENSIONS: Record<FileKind, string[]> = {
  pdf: ["pdf"], docx: ["docx", "docm"], xlsx: ["xlsx", "xlsm"], doc: ["doc", "dot"], xls: ["xls", "xlt"],
};
function withExtension(name: string, kind: FileKind): string {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  return EXTENSIONS[kind].includes(ext) ? name : `${name}.${EXTENSIONS[kind][0]}`;
}

/** POST /policies/files?filename=… with the file as the body: PDF, Word or Excel. WC only. */
export const uploadFile = api.raw(
  { auth: true, expose: true, method: "POST", path: "/policies/files", bodyLimit: 26214400 },
  async (req, resp) => {
    const send = (status: number, body: unknown) => {
      resp.writeHead(status, { "Content-Type": "application/json" });
      resp.end(JSON.stringify(body));
    };
    try {
      requirePermission(getAuthData()!, Permission.CREATE_POLICIES);

      const url = new URL(req.url ?? "", "http://app");
      const given = (url.searchParams.get("filename") ?? "document").replace(/[/\\]/g, "_").slice(0, 120) || "document";

      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BYTES) throw APIError.invalidArgument("Files can be up to 25 MB.");
        chunks.push(Buffer.from(chunk));
      }
      if (!size) throw APIError.invalidArgument("The file is empty.");
      const body = Buffer.concat(chunks);
      let kind: FileKind | null;
      try {
        kind = kindOf(new Uint8Array(body.buffer, body.byteOffset, body.byteLength), given);
      } catch (e) {
        if (e instanceof OfficeError) throw APIError.invalidArgument(e.message);
        throw e;
      }
      if (!kind) throw APIError.invalidArgument("Only PDF, Word (.docx) and Excel (.xlsx) files can be uploaded.");

      const filename = withExtension(given, kind);
      const file_path = `policies/${Date.now()}-${filename}`;
      await policyDocuments.upload(file_path, body, { contentType: mimeFor(kind, filename) });
      send(200, { file_path, file_size: size, file_name: filename, kind });
    } catch (err) {
      const code = err instanceof APIError ? err.code : "internal";
      if (!(err instanceof APIError)) console.error("Policy file upload failed:", err);
      send(STATUS[code] ?? 500, {
        code,
        message: err instanceof APIError ? err.message : "Couldn't save the file.",
        details: null,
      });
    }
  }
);
