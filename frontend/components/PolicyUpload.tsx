import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/lib/backend";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { Upload, FileText, Loader2 } from "lucide-react";
import { useAuth } from "@/App";

// Canonical document categories. Keep in sync with the filter on Policies.tsx.
export const DOC_CATEGORIES = [
  "Form",
  "Operational Guidance",
  "Policy",
  "Safety Bulletin",
  "SOP",
  "Training Material",
] as const;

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

/** "SOP_Return-to-work v3.pdf" → "SOP Return-to-work v3" */
function titleFromFile(name: string): string {
  return name.replace(DOC_TYPES, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim() || name;
}

interface PolicyUploadProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function PolicyUpload({ open, onOpenChange }: PolicyUploadProps) {
  const backend = useBackend();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  // Several files can go up at once (Dec 2026: ~50 SOPs for the Station
  // Assistant). With one, it gets the title typed; with more, each is named
  // after its file, and the category, version and tags go on all of them.
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const selectedFile = selectedFiles[0] ?? null;
  const many = selectedFiles.length > 1;
  const [progress, setProgress] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [version, setVersion] = useState("");
  const [tags, setTags] = useState("");
  const [isUploading, setIsUploading] = useState(false);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFiles.length || !user) {
        throw new Error("No file selected or user not authenticated");
      }

      setIsUploading(true);

      const tooBig = selectedFiles.find((f) => f.size > MAX_BYTES);
      if (tooBig) {
        throw new Error(`${tooBig.name} is over 25 MB — files can be up to 25 MB.`);
      }

      const done: string[] = [];
      const failed: string[] = [];
      for (const [i, file] of selectedFiles.entries()) {
        if (many) setProgress(`Uploading ${i + 1} of ${selectedFiles.length}…`);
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
      if (!done.length) throw new Error(`None uploaded: ${failed.join("; ")}`);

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
        description: failed.length ? `Not uploaded: ${failed.join("; ")}` : done.length === 1 ? done[0] : undefined,
        variant: failed.length ? "destructive" : undefined,
      });
      resetForm();
      onOpenChange(false);
    },
    onError: (error) => {
      console.error("Failed to upload policy:", error);
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
    onSettled: () => {
      setIsUploading(false);
      setProgress(null);
    },
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    const docs = files.filter((f) => f.type === "application/pdf" || DOC_TYPES.test(f.name));
    if (docs.length < files.length) {
      toast({
        title: docs.length ? "Only the PDF, Word and Excel files were added" : "Invalid file type",
        description: "Please select PDF, Word (.docx) or Excel (.xlsx) files",
        variant: docs.length ? undefined : "destructive",
      });
    } else if (docs.some((f) => OLD_OFFICE.test(f.name))) {
      toast({
        title: "Old Word or Excel file",
        description: "A .doc or .xls file is kept for downloading, but the Station Assistant can't read or fill it in. Open it and Save As .docx or .xlsx first if you can.",
      });
    }
    if (!docs.length) return;
    setSelectedFiles(docs);
    if (docs.length === 1 && !title) {
      setTitle(titleFromFile(docs[0].name));
    }
  };

  const resetForm = () => {
    setSelectedFiles([]);
    setTitle("");
    setCategory("");
    setVersion("");
    setTags("");
  };

  const handleSubmit = () => {
    if (!selectedFiles.length) {
      toast({
        title: "No file selected",
        description: "Please select a file to upload",
        variant: "destructive",
      });
      return;
    }

    if (!many && !title) {
      toast({
        title: "Title required",
        description: "Please enter a title for the policy document",
        variant: "destructive",
      });
      return;
    }

    uploadMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload Document</DialogTitle>
          <DialogDescription>
            Upload a PDF, Word or Excel file — operational guidance, policy,
            safety bulletin, SOP, training material, or a form to fill in. Add
            a category so it's findable later.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4 py-4">
          <div>
            <Label htmlFor="file">File *</Label>
            <div className="mt-2">
              <label
                htmlFor="file"
                className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-lg cursor-pointer bg-muted/50 hover:bg-muted/80 transition-colors"
              >
                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                  {selectedFile ? (
                    <>
                      <FileText className="w-10 h-10 mb-3 text-success" />
                      <p className="max-w-full truncate px-3 text-sm font-medium text-foreground">
                        {many ? `${selectedFiles.length} files selected` : selectedFile.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {(selectedFiles.reduce((n, f) => n + f.size, 0) / 1024 / 1024).toFixed(2)} MB
                        {many ? " in all — each is named after its file" : ""}
                      </p>
                    </>
                  ) : (
                    <>
                      <Upload className="w-10 h-10 mb-3 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">
                        Click to select files — PDF, Word or Excel; one, or lots at once
                      </p>
                    </>
                  )}
                </div>
                <input
                  id="file"
                  type="file"
                  accept={ACCEPT}
                  multiple
                  className="hidden"
                  onChange={handleFileSelect}
                  disabled={isUploading}
                />
              </label>
            </div>
          </div>

          {!many && <div>
            <Label htmlFor="title">Title *</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Policy title"
              disabled={isUploading}
              className="mt-1"
            />
          </div>}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="category">Category</Label>
              <Select
                value={category || undefined}
                onValueChange={(v) => setCategory(v)}
                disabled={isUploading}
              >
                <SelectTrigger id="category" className="mt-1">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {DOC_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="version">Version</Label>
              <Input
                id="version"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="e.g., v1.0, 2024.1"
                disabled={isUploading}
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="tags">Tags (comma-separated)</Label>
            <Input
              id="tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="e.g., emergency, procedures, training"
              disabled={isUploading}
              className="mt-1"
            />
          </div>

        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              resetForm();
              onOpenChange(false);
            }}
            disabled={isUploading}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isUploading || !selectedFile || (!many && !title)}
            className="bg-indigo-600 hover:bg-indigo-700"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {progress ?? "Uploading…"}
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 mr-2" />
                {many ? `Upload ${selectedFiles.length} documents` : "Upload Document"}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
