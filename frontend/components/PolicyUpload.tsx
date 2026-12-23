// web-design-drag-alternative: the same box is a file picker; click or tap it, or Tab to it and press Space
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, FileText, Loader2, Upload, X } from "lucide-react";
import { useAuth } from "@/App";
import { useBackend } from "@/lib/backend";
import { DOC_CATEGORIES } from "@/lib/docCategories";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";

export { DOC_CATEGORIES };

// Matches the server's limit on POST /policies/files.
const MAX_BYTES = 25 * 1024 * 1024;

// PDFs, and (Dec 2026) Word and Excel files — forms the Station Assistant can
// fill in. Old .doc/.xls files are kept but can't be read or filled.
const DOC_TYPES = /\.(pdf|docx|docm|xlsx|xlsm|doc|xls)$/i;
const OLD_OFFICE = /\.(doc|xls)$/i;
const ACCEPT = [
  ".pdf", ".docx", ".docm", ".doc", ".xlsx", ".xlsm", ".xls", "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword", "application/vnd.ms-excel",
].join(",");
const NO_CATEGORY = "none";

/** "SOP_Return-to-work v3.pdf" → "SOP Return-to-work v3" */
function titleFromFile(name: string): string {
  return name.replace(DOC_TYPES, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim() || name;
}

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

interface UploadValues {
  files: File[];
  title: string;
  category: string;
  version: string;
  tags: string;
}

export default function PolicyUpload({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const backend = useBackend();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [progress, setProgress] = useState<string | null>(null);

  // Several files can go up at once (Dec 2026: ~50 SOPs for the Station
  // Assistant). With one, it gets the title typed; with more, each is named
  // after its file, and the category, version and tags go on all of them.
  const upload = useMutation({
    mutationFn: async ({ files, title, category, version, tags }: UploadValues) => {
      if (!files.length || !user) throw new Error("Pick a file first.");
      const many = files.length > 1;
      const done: string[] = [];
      const failed: string[] = [];
      for (const [i, file] of files.entries()) {
        if (many) setProgress(`Uploading ${i + 1} of ${files.length}…`);
        try {
          const stored = await backend.policy.uploadFile(file, file.name);
          const policyDoc = await backend.policy.upload({
            title: (many ? "" : title) || titleFromFile(file.name),
            file_name: stored.file_name || file.name,
            file_path: stored.file_path,
            file_size: stored.file_size,
            category: category || undefined,
            tags: tags ? tags.split(",").map((t) => t.trim()).filter(Boolean) : undefined,
            version: version || undefined,
            uploaded_by: user.id,
          });
          done.push(policyDoc.title);
        } catch (err) {
          if (!many) throw err;
          failed.push(`${file.name} (${err instanceof Error ? err.message : "failed"})`);
        }
      }
      if (!done.length) throw new Error(`None of them went up: ${failed.join("; ")}`);

      // The Station Assistant reads new documents within the hour anyway; WCs
      // and CCs set it going now so they can ask about them straight away.
      if (user.role === "WC" || user.role === "CC" || user.is_admin) {
        void (async () => {
          for (let n = 0; n < 40; n++) {
            const r = await backend.assistant.readNewDocuments().catch(() => null);
            if (!r || !r.remaining || !r.read.length) break;
          }
          queryClient.invalidateQueries({ queryKey: ["assistant-knowledge"] });
        })();
      }
      return { done, failed };
    },
    onSuccess: ({ done, failed }) => {
      queryClient.invalidateQueries({ queryKey: ["policies"] });
      toast({
        title: done.length === 1 ? "Document uploaded" : `${done.length} documents uploaded`,
        description: failed.length ? `These didn't go up: ${failed.join("; ")}` : done.length === 1 ? done[0] : undefined,
        variant: failed.length ? "destructive" : undefined,
      });
      onOpenChange(false);
    },
    onError: (error) => {
      console.error("Failed to upload policy:", error);
      toast({
        title: "It didn't upload",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
    onSettled: () => setProgress(null),
  });

  return (
    // It stays open while files are going up, so what's happening is never out of sight.
    <Dialog open={open} onOpenChange={(o) => !upload.isPending && onOpenChange(o)}>
      <DialogContent pinned className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload documents</DialogTitle>
          <DialogDescription>PDF, Word or Excel, up to 25 MB each. Pick as many as you like.</DialogDescription>
        </DialogHeader>
        <UploadForm busy={upload.isPending} progress={progress} onCancel={() => onOpenChange(false)} onUpload={(u) => upload.mutate(u)} />
      </DialogContent>
    </Dialog>
  );
}

function UploadForm({ busy, progress, onCancel, onUpload }: {
  busy: boolean;
  progress: string | null;
  onCancel: () => void;
  onUpload: (u: UploadValues) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [version, setVersion] = useState("");
  const [tags, setTags] = useState("");
  const many = files.length > 1;
  const tooBig = files.some((f) => f.size > MAX_BYTES);
  const ready = files.length > 0 && !tooBig && (many || !!title.trim());

  const add = (picked: FileList | null) => {
    const all = Array.from(picked ?? []);
    if (!all.length) return;
    const docs = all.filter((f) => f.type === "application/pdf" || DOC_TYPES.test(f.name));
    setLeftOut(all.filter((f) => !docs.includes(f)).map((f) => f.name));
    const fresh = docs.filter((f) => !files.some((g) => g.name === f.name && g.size === f.size));
    if (!fresh.length) return;
    const next = [...files, ...fresh];
    setFiles(next);
    if (next.length === 1 && !title) setTitle(titleFromFile(next[0].name));
  };
  const drop = (file: File) => {
    const next = files.filter((f) => f !== file);
    // The title was the first file's name, so it doesn't belong to another one.
    if (title === titleFromFile(file.name) || many) setTitle(next.length === 1 ? titleFromFile(next[0].name) : "");
    setFiles(next);
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onUpload({ files, title: title.trim(), category, version, tags }); }}
    >
      <DialogBody>
        <div className="space-y-3">
          {files.length > 0 && (
            <ul className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70">
              {files.map((f) => <FileLine key={`${f.name} ${f.size}`} file={f} disabled={busy} onRemove={() => drop(f)} />)}
            </ul>
          )}
          <FileBox more={files.length > 0} disabled={busy} onFiles={add} />
          {leftOut.length > 0 && (
            <p role="alert" className="text-[13px] leading-snug text-destructive">
              Only PDF, Word and Excel files can go in, so {leftOut.length === 1 ? `${leftOut[0]} was` : `${leftOut.length} files were`} left out.
            </p>
          )}
        </div>

        {many ? (
          <p className="text-sm text-muted-foreground">Each one is named after its file. What you fill in below goes on all {files.length}.</p>
        ) : (
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          </Field>
        )}
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-3">
          <Field label="Category" optional>
            <Select value={category || NO_CATEGORY} onValueChange={(v) => setCategory(v === NO_CATEGORY ? "" : v)} disabled={busy}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                {DOC_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Version" optional>
            <Input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="e.g. 3, or Dec 2026" disabled={busy} />
          </Field>
        </div>
        <Field label="Tags" optional hint="Words people might look for it by, with commas between them.">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. BA, procedures" disabled={busy} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={!ready || busy}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? progress ?? "Uploading…" : many ? `Upload ${files.length} documents` : "Upload"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Where files go in: click it, drop them on it, or Tab to it and press Space. */
function FileBox({ more, disabled, onFiles }: { more: boolean; disabled: boolean; onFiles: (files: FileList | null) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) onFiles(e.dataTransfer.files); }}
      className={cn(
        "relative flex cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-dashed border-input px-4 text-sm font-medium transition-colors",
        "hover:border-brand hover:bg-brand-soft/60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
        more ? "min-h-11 py-2.5" : "min-h-28 flex-col py-5 text-center",
        over && "border-brand bg-brand-soft",
        disabled && "pointer-events-none opacity-50",
      )}
    >
      <Upload className={cn("shrink-0 text-muted-foreground", more ? "h-4 w-4" : "h-6 w-6")} aria-hidden="true" />
      <span>
        {more ? "Add another file" : "Choose files"}
        {!more && <span className="block font-normal text-muted-foreground pointer-coarse:hidden">or drop them here</span>}
      </span>
      <input
        type="file"
        accept={ACCEPT}
        multiple
        disabled={disabled}
        // Cleared each time, so the same file can be picked again after it's taken off.
        onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }}
        className="absolute inset-0 cursor-pointer opacity-0 file:cursor-pointer"
      />
    </label>
  );
}

function FileLine({ file, disabled, onRemove }: { file: File; disabled: boolean; onRemove: () => void }) {
  const Icon = /\.(xlsx|xlsm|xls)$/i.test(file.name) ? FileSpreadsheet : FileText;
  const big = file.size > MAX_BYTES;
  return (
    <li className="flex items-center gap-3 py-1.5 pl-3.5 pr-1.5">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 py-1">
        <p className="truncate text-sm font-medium">{file.name}</p>
        <p className={cn("text-xs", big ? "text-destructive" : "text-muted-foreground")}>
          {size(file.size)}
          {big && ". Over the 25 MB limit, so take it off."}
          {!big && OLD_OFFICE.test(file.name) && ". The assistant can't read this older kind. Save it as .docx or .xlsx first if you can."}
        </p>
      </div>
      <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground" disabled={disabled} aria-label={`Take off ${file.name}`} onClick={onRemove}>
        <X />
      </Button>
    </li>
  );
}
