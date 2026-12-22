import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, CheckCircle2, Clock, FileSpreadsheet, FileText, Loader2, NotebookText, RefreshCw, Trash2, Upload } from "lucide-react";
import backend from "@/lib/backend";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";

// What the Station Assistant answers from: every PDF, Word and Excel file in
// Documents (read page by page, section by section or sheet by sheet, so
// answers can say where) and the notes saved from the chat.

export const KNOWLEDGE_KEY = ["assistant-knowledge"];

const day = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

export function KnowledgeDialog({ open, onOpenChange, focusNote }: { open: boolean; onOpenChange: (o: boolean) => void; focusNote?: number | null }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [openNote, setOpenNote] = useState<number | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: KNOWLEDGE_KEY,
    queryFn: () => backend.assistant.getKnowledge(),
    enabled: open,
  });

  useEffect(() => { if (open && focusNote) setOpenNote(focusNote); }, [open, focusNote]);

  const readAll = useMutation({
    mutationFn: async () => {
      let done = 0, problems = 0;
      for (let i = 0; i < 40; i++) {
        const r = await backend.assistant.readNewDocuments();
        done += r.read.length;
        problems += r.read.filter((x) => x.error).length;
        setProgress(r.remaining ? `Read ${done} — ${r.remaining} to go…` : null);
        qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
        if (!r.remaining || !r.read.length) break;
      }
      return { done, problems };
    },
    onSuccess: ({ done, problems }) => {
      setProgress(null);
      toast({
        title: done ? `Read ${done} document${done === 1 ? "" : "s"}` : "Nothing new to read",
        description: problems ? `${problems} couldn't be read — see the list.` : undefined,
      });
    },
    onError: (e: Error) => { setProgress(null); toast({ title: "Couldn't read the documents", description: e.message, variant: "destructive" }); },
  });
  const reread = useMutation({
    mutationFn: (id: number) => backend.assistant.rereadDocument(id),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY });
      toast({ title: r.error ? "Still couldn't read it" : `Read "${r.title}"`, description: r.error, variant: r.error ? "destructive" : undefined });
    },
  });
  const removeNote = useMutation({
    mutationFn: (id: number) => backend.assistant.deleteNote(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: KNOWLEDGE_KEY }); toast({ title: "Note removed" }); },
  });

  const docs = data?.documents ?? [];
  const notes = data?.notes ?? [];
  const readCount = docs.filter((d) => d.read_at).length;
  const problemCount = docs.filter((d) => d.problem).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-brand" />Knowledge base</DialogTitle>
          <DialogDescription>
            The assistant answers from the PDF, Word and Excel files in Documents and the notes saved here. Upload new SOPs in Documents — they're read
            automatically within the hour, or straight away with "Read new documents".
          </DialogDescription>
        </DialogHeader>

        {isError ? (
          <p role="alert" className="text-sm text-destructive">Couldn't load the knowledge base.</p>
        ) : isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>
        ) : (
          <div className="min-w-0 space-y-5">
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  Documents <span className="font-normal text-muted-foreground">· {readCount} of {docs.length} read{problemCount ? ` · ${problemCount} with a problem` : ""}</span>
                </h3>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline"><Link to="/policies"><Upload className="mr-1.5 h-4 w-4" />Upload</Link></Button>
                  <Button size="sm" disabled={readAll.isPending || !data?.waiting} onClick={() => readAll.mutate()}>
                    {readAll.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
                    Read new documents{data?.waiting ? ` (${data.waiting})` : ""}
                  </Button>
                </div>
              </div>
              {progress && <p role="status" className="text-xs text-muted-foreground">{progress}</p>}
              {docs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  No documents yet. Upload your SOPs and forms (PDF, Word or Excel) in <Link to="/policies" className="text-brand hover:underline">Documents</Link> — you can pick lots at once.
                </p>
              ) : (
                <ul className="max-h-72 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/70">
                  {docs.map((d) => (
                    <li key={d.id} className="flex items-start gap-2.5 px-3 py-2 text-sm">
                      {d.part_name === "sheet"
                        ? <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-medium">{d.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {[d.category, d.pages ? `${d.pages} ${d.part_name || "page"}${d.pages === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}
                        </p>
                        {d.problem && <p className="mt-0.5 text-xs text-warning">{d.problem}</p>}
                      </div>
                      {d.problem ? (
                        <Button size="sm" variant="ghost" disabled={reread.isPending} onClick={() => reread.mutate(d.id)} aria-label={`Read ${d.title} again`}>
                          <AlertTriangle className="mr-1 h-4 w-4 text-warning" />Retry
                        </Button>
                      ) : d.read_at ? (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" />Read</span>
                      ) : (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" />Waiting</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Saved notes <span className="font-normal text-muted-foreground">· {notes.length}</span></h3>
              {notes.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet. Paste a long email into the chat and ask for the short version — then save it.</p>
              ) : (
                <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
                  {notes.map((n) => (
                    <li key={n.id} className="px-3 py-2 text-sm">
                      <div className="flex items-start gap-2.5">
                        <NotebookText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenNote(openNote === n.id ? null : n.id)} aria-expanded={openNote === n.id}>
                          <span className="block break-words font-medium">{n.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {[n.source, `saved ${day(n.created_at)}`, n.created_by_name ? `by ${n.created_by_name}` : null].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                        <Button
                          size="sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Remove the note ${n.title}`}
                          disabled={removeNote.isPending}
                          onClick={async () => { if (await confirm({ title: `Remove the note “${n.title}”?`, body: "The assistant won't find it any more.", yes: "Remove" })) removeNote.mutate(n.id); }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      {openNote === n.id && (
                        <div className="mt-2 whitespace-pre-wrap rounded-lg bg-muted/50 p-2.5 text-xs leading-relaxed">
                          {n.body}
                          {n.tags.length ? `\n\nTags: ${n.tags.join(", ")}` : ""}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
