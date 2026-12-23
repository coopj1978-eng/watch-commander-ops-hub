import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, FileSpreadsheet, FileText, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import backend from "@/lib/backend";
import type { assistant } from "@/client";
import { docTitle } from "@/lib/docTitle";
import { ukDate } from "@/lib/ukDate";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

// What the Station Assistant answers from: every PDF, Word and Excel file in
// Documents (read page by page, section by section or sheet by sheet, so
// answers can say where) and the notes saved from the chat.

export const KNOWLEDGE_KEY = ["assistant-knowledge"];

type KnowledgeDocument = assistant.KnowledgeDocument;
type KnowledgeNote = assistant.KnowledgeNote;

const LIST = "divide-y divide-border/60 overflow-clip rounded-xl border border-border/70";

export function KnowledgeDialog({ open, onOpenChange, focusNote }: { open: boolean; onOpenChange: (o: boolean) => void; focusNote?: number | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Knowledge</DialogTitle>
          <DialogDescription>What the assistant answers from: everything in Documents, and the notes you've saved.</DialogDescription>
        </DialogHeader>
        <Knowledge focusNote={focusNote ?? null} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Knowledge({ focusNote, onClose }: { focusNote: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<"documents" | "notes">(focusNote ? "notes" : "documents");
  const [progress, setProgress] = useState<string | null>(null);
  const knowledgeQ = useQuery({ queryKey: KNOWLEDGE_KEY, queryFn: () => backend.assistant.getKnowledge() });
  const data = knowledgeQ.data;

  const readAll = useMutation({
    mutationFn: async () => {
      let done = 0, problems = 0;
      for (let i = 0; i < 40; i++) {
        const r = await backend.assistant.readNewDocuments();
        done += r.read.length;
        problems += r.read.filter((x) => x.error).length;
        setProgress(r.remaining ? `${done} read, ${r.remaining} to go…` : null);
        qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
        if (!r.remaining || !r.read.length) break;
      }
      return { done, problems };
    },
    onSuccess: ({ done, problems }) => {
      toast({
        variant: problems ? "warning" : done ? "default" : "info",
        title: done ? `Read ${done} document${done === 1 ? "" : "s"}` : "Nothing new to read",
        description: problems ? `${problems} couldn't be read. The list says why.` : undefined,
      });
    },
    onError: (e: Error) => toast({ title: "Couldn't read the documents", description: e.message, variant: "destructive" }),
    onSettled: () => setProgress(null),
  });

  const docs = data?.documents ?? [];
  const notes = data?.notes ?? [];
  const waiting = data?.waiting ?? 0;

  return (
    <>
      <DialogBody>
        <Segmented
          label="What to show"
          value={view}
          onChange={setView}
          options={[
            { value: "documents", label: data ? `Documents (${docs.length})` : "Documents" },
            { value: "notes", label: data ? `Notes (${notes.length})` : "Notes" },
          ]}
        />
        {didntLoad(knowledgeQ) ? (
          <DidntLoad what="What the assistant has read" of={knowledgeQ} />
        ) : !data ? (
          <div className={LIST} aria-busy="true">
            {[...Array(6)].map((_, i) => <div key={i} className="space-y-2 px-4 py-3"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/4" /></div>)}
          </div>
        ) : view === "documents" ? (
          <Documents docs={docs} waiting={waiting} progress={progress} />
        ) : (
          <Notes notes={notes} focusNote={focusNote} />
        )}
      </DialogBody>
      <DialogFooter>
        <Button asChild variant="outline"><Link to="/policies" onClick={onClose}><Upload />Add documents</Link></Button>
        {(waiting > 0 || readAll.isPending) && (
          <Button disabled={readAll.isPending} onClick={() => readAll.mutate()}>
            {readAll.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {readAll.isPending ? "Reading…" : waiting === 1 ? "Read the new one now" : `Read the ${waiting} new ones now`}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

function Documents({ docs, waiting, progress }: { docs: KnowledgeDocument[]; waiting: number; progress: string | null }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const reread = useMutation({
    mutationFn: (id: number) => backend.assistant.rereadDocument(id),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
      toast({ title: r.error ? "It still couldn't be read" : `Read "${r.title}"`, description: r.error, variant: r.error ? "destructive" : undefined });
    },
    onError: (e: Error) => toast({ title: "Couldn't read it again", description: e.message, variant: "destructive" }),
  });

  if (!docs.length) {
    return (
      <p className="rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-muted-foreground">
        No documents yet. Add your SOPs and forms as PDF, Word or Excel files. You can pick lots at once.
      </p>
    );
  }
  const problems = docs.filter((d) => d.problem).length;
  // What's wrong first, then what's still to be read; the rest are all alike.
  const rank = (d: KnowledgeDocument) => (d.problem ? 0 : d.read_at ? 2 : 1);
  const sorted = [...docs].sort((a, b) => rank(a) - rank(b));
  return (
    <div className="space-y-2.5">
      <p role="status" className="text-sm text-muted-foreground">
        {progress
          ?? (problems === 0 && waiting === 0
            ? docs.length === 1 ? "It's been read." : `All ${docs.length} have been read.`
            : [
                `${docs.filter((d) => d.read_at && !d.problem).length} of ${docs.length} read.`,
                waiting > 0 && `${waiting} still to read, which happens within the hour.`,
                problems > 0 && `${problems} couldn't be read.`,
              ].filter(Boolean).join(" "))}
      </p>
      <ul className={LIST}>
        {sorted.map((d) => {
          const Icon = d.part_name === "sheet" ? FileSpreadsheet : FileText;
          const about = [d.category, d.pages ? `${d.pages} ${d.part_name || "page"}${d.pages === 1 ? "" : "s"}` : null].filter(Boolean).join(", ");
          return (
            <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{docTitle(d.title)}</p>
                {about && <p className="text-xs text-muted-foreground">{about}</p>}
                {d.problem && (
                  <p className="mt-0.5 flex items-start gap-1.5 text-xs text-warning">
                    <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />{d.problem}
                  </p>
                )}
              </div>
              {d.problem ? (
                <Button size="sm" variant="outline" className="shrink-0" disabled={reread.isPending} onClick={() => reread.mutate(d.id)} aria-label={`Read ${docTitle(d.title)} again`}>
                  Try again
                </Button>
              ) : !d.read_at && (
                <span className="shrink-0 text-xs text-muted-foreground">Not read yet</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Notes({ notes, focusNote }: { notes: KnowledgeNote[]; focusNote: number | null }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [openNote, setOpenNote] = useState<number | null>(focusNote);
  const removeNote = useMutation({
    mutationFn: (id: number) => backend.assistant.deleteNote(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY }); toast({ title: "Note removed" }); },
    onError: (e: Error) => toast({ title: "Couldn't remove it", description: e.message, variant: "destructive" }),
  });
  // Opened from a chat's "saved note": straight to that one.
  useEffect(() => { if (focusNote) document.getElementById(`note-${focusNote}`)?.scrollIntoView({ block: "center" }); }, [focusNote]);

  if (!notes.length) {
    return (
      <p className="rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-muted-foreground">
        No notes yet. Paste a long email into the chat, ask for the short version, then save it.
      </p>
    );
  }
  return (
    <ul className={LIST}>
      {notes.map((n) => {
        const on = openNote === n.id;
        return (
          <li key={n.id} id={`note-${n.id}`}>
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/50"
              onClick={() => setOpenNote(on ? null : n.id)}
              aria-expanded={on}
            >
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium">{n.title}</span>
                <span className="block text-xs text-muted-foreground">Saved {ukDate(n.created_at)}{n.created_by_name && ` by ${n.created_by_name}`}</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", on && "rotate-180")} aria-hidden="true" />
            </button>
            {on && (
              <div className="space-y-3 border-t border-border/60 bg-muted/40 px-4 py-3">
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{n.body}</p>
                {(n.source || n.tags.length > 0) && (
                  <p className="text-xs text-muted-foreground">
                    {[n.source && `From: ${n.source}.`, n.tags.length > 0 && `Tags: ${n.tags.join(", ")}.`].filter(Boolean).join(" ")}
                  </p>
                )}
                <Button
                  size="sm" variant="destructive-ghost" className="-ml-2.5" aria-label={`Remove the note ${n.title}`}
                  disabled={removeNote.isPending}
                  onClick={async () => { if (await confirm({ title: `Remove the note “${n.title}”?`, body: "The assistant won't find it any more.", yes: "Remove" })) removeNote.mutate(n.id); }}
                >
                  <Trash2 />Remove
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
