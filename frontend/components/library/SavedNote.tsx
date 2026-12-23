import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, MoreHorizontal, StickyNote, Trash2 } from "lucide-react";
import type { assistant } from "@/client";
import backend from "@/lib/backend";
import { parseInline } from "@/lib/guideMarkup";
import { didntLoad } from "@/lib/loads";
import { ukDate } from "@/lib/ukDate";
import { useKept } from "@/lib/useKept";
import { refreshLibrary, useSavedNotes } from "@/lib/useLibrary";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

// A note saved from one of the Station Assistant's chats: a line in Library →
// Documents that opens where it is, and a small box when the assistant quotes
// one in a chat. WCs, CCs and admins see them; the hub won't give them to
// anyone else.

type Note = assistant.KnowledgeNote;

const NOTE_FOR = "WCs and CCs only";

/** What it says, word for word, with its web addresses ready to press; then who saved it and where it's from. */
function NoteText({ note }: { note: Note }) {
  return (
    <div className="max-w-3xl space-y-3">
      <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
        {parseInline(note.body).map((p, i) =>
          p.kind === "link" ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">{p.text}</a>
            : p.kind === "bold" ? <strong key={i} className="font-semibold">{p.text}</strong>
            : p.text)}
      </p>
      <p className="text-[13px] text-muted-foreground">
        {[
          `Saved ${ukDate(note.created_at)}${note.created_by_name ? ` by ${note.created_by_name}` : ""}.`,
          note.source && `From: ${note.source}.`,
          note.tags.length > 0 && `Tags: ${note.tags.join(", ")}.`,
        ].filter(Boolean).join(" ")}
      </p>
    </div>
  );
}

/** Its line in Documents, in step with the files' lines (pages/Policies.tsx). */
export function NoteRow({ note }: { note: Note }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const text = `note-${note.id}`;
  const remove = useMutation({
    mutationFn: () => backend.assistant.deleteNote(note.id),
    onSuccess: () => { refreshLibrary(client); toast({ title: "Note deleted" }); },
    onError: (e: Error) => toast({ title: "Couldn't delete it", description: e.message, variant: "destructive" }),
  });

  return (
    <li className="px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5">
      <div className="flex items-start gap-3.5">
        {/* web-design-palette: yellow, as a sticky note is, beside the colours of the file types */}
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
          <StickyNote className="h-5 w-5" />
        </span>

        <div className="min-w-0 flex-1 md:flex md:min-h-10 md:items-center md:gap-6">
          <div className="min-w-0 flex-1">
            <p className="break-words text-[15px] font-medium leading-snug">{note.title}</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Note, <span className="max-sm:hidden">saved </span><span className="whitespace-nowrap">{ukDate(note.created_at)}</span></p>
            <p className="mt-0.5 text-[13px] text-muted-foreground md:hidden">{NOTE_FOR}</p>
          </div>
          <span className="hidden w-44 shrink-0 text-[13px] text-muted-foreground md:block">{NOTE_FOR}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="outline" className="max-sm:w-11 max-sm:px-0 sm:w-29"
            aria-expanded={open} aria-controls={text} aria-label={`Read ${note.title}`}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="max-sm:hidden">Read</span>
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More for ${note.title}`}><MoreHorizontal /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant="destructive" disabled={remove.isPending}
                onSelect={async () => {
                  if (await confirm({ title: "Delete this note?", body: `"${note.title}" goes for everyone, and the assistant won't find it any more. It can't be brought back.`, yes: "Delete" })) remove.mutate();
                }}
              >
                <Trash2 />Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div id={text} hidden={!open} className="mt-3 sm:ml-[3.375rem]">{open && <NoteText note={note} />}</div>
    </li>
  );
}

/** One note on its own, over the chat that quotes it. */
export function NoteDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const shown = useKept(id);
  // Asked for afresh, so one saved a minute ago on another computer isn't said to be gone.
  const notes = useSavedNotes(id !== null, { staleTime: 0 });
  const note = notes.data?.find((n) => n.id === shown);

  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent pinned className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{note?.title ?? "Saved note"}</DialogTitle>
          <DialogDescription>A note in Documents, for {NOTE_FOR}.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {note ? <NoteText note={note} />
            : didntLoad(notes) ? <DidntLoad what="The note" of={notes} />
            : notes.isFetching ? <div className="space-y-2" aria-busy="true"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-1/2" /></div>
            : <p className="text-sm text-muted-foreground">This note has been deleted since.</p>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
