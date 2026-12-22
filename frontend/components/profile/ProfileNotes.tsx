import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, isSameDay, parseISO, startOfToday } from "date-fns";
import { CalendarDays, FileText, Loader2, MoreHorizontal, Paperclip, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import { useAuth } from "@/App";
import { useBackend } from "@/lib/rbac";
import type { note as noteApi } from "@/client";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { fileSizeLabel } from "@/lib/assistantFiles";
import { refreshCalendar } from "@/lib/calendarQueries";
import { useKept } from "@/lib/useKept";
import { cn } from "@/lib/utils";

// The Notes & 1:1s tab. A title says what each note was about, so the list
// reads at a glance, and its writer can change or delete it. Notes stay private
// to whoever wrote them (the server only ever lists your own).
//
// On a computer a new one is written beside the earlier ones, so last time's is
// there to read. A phone shows the notes first, with a button for a new one.

type Note = noteApi.Note;

// A note can hold as many files as it needs (the server's limit is per file).
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.gif";
const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

interface Draft {
  title: string;
  text: string;
  /** YYYY-MM-DD, or "" for none. */
  followUp: string;
  onCalendar: boolean;
  files: File[];
}
const BLANK: Draft = { title: "", text: "", followUp: "", onCalendar: false, files: [] };
const draftOf = (n: Note): Draft => ({ title: n.title ?? "", text: n.note_text, followUp: n.next_follow_up_date ?? "", onCalendar: n.reminder_enabled, files: [] });
const same = (a: Draft, b: Draft) => a.title === b.title && a.text === b.text && a.followUp === b.followUp && a.onCalendar === b.onCalendar && a.files.length === b.files.length;
/** The day goes on the writer's calendar only when there is a day. */
const onCalendar = (d: Draft) => d.onCalendar && !!d.followUp;

/**
 * Half-written notes on a computer, by writer and person, kept while the hub is
 * open: a look at another tab or another person doesn't lose one, and it never
 * turns up on someone else's page.
 */
const halfWritten = new Map<string, Draft>();

export function ProfileNotes({ profileId, firstName, notes, failed, onRetry, canWrite }: {
  profileId: number;
  firstName: string;
  /** Undefined until they've loaded. */
  notes: Note[] | undefined;
  failed: boolean;
  onRetry: () => void;
  /** Can add new notes about this person (changing your own is always allowed). */
  canWrite: boolean;
}) {
  const { refresh, attach, fits } = useNoteHelpers(profileId);
  const [writing, setWriting] = useState<Note | "new" | null>(null);
  const [attachingTo, setAttachingTo] = useState<number | null>(null);
  const { toast } = useToast();
  const fileBox = useRef<HTMLInputElement>(null);
  const filesFor = useRef<number | null>(null);

  const addFiles = async (picked: FileList | null) => {
    const id = filesFor.current;
    const files = fits(picked);
    if (!id || !files.length) return;
    setAttachingTo(id);
    const lost = await attach(id, files);
    setAttachingTo(null);
    refresh(false);
    if (lost.length) toast({ title: lost.length === 1 ? "A file wasn't attached" : `${lost.length} files weren't attached`, description: `${lost.join(", ")}. Check your connection and try again.`, variant: "destructive" });
    else toast({ title: files.length === 1 ? "File attached" : `${files.length} files attached` });
  };

  const newestFirst = [...(notes ?? [])].sort((a, b) => parseISO(b.created_at).getTime() - parseISO(a.created_at).getTime());

  return (
    <div className={cn("grid grid-cols-1 items-start gap-4", canWrite && "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
      {canWrite && <Composer profileId={profileId} firstName={firstName} />}

      <section className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
        <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Your notes</h2>
            <p className={cn("mt-0.5 text-[13px] text-muted-foreground", canWrite && "lg:hidden")}>Only you can see them.</p>
          </div>
          {canWrite && <Button size="sm" className="lg:hidden" onClick={() => setWriting("new")}><Plus />New note</Button>}
        </div>
        <div className="border-t border-border/60">
          {notes ? (
            newestFirst.length ? (
              <ul className="divide-y divide-border/60">
                {newestFirst.map((n) => (
                  <NoteRow
                    key={n.id}
                    note={n}
                    profileId={profileId}
                    attaching={attachingTo === n.id}
                    onChange={() => setWriting(n)}
                    onAttach={() => { filesFor.current = n.id; fileBox.current?.click(); }}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState variant="plain" icon={StickyNote} title="No notes yet" description={canWrite ? `What you write about ${firstName} is kept here.` : undefined} />
            )
          ) : failed ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">
              Your notes didn't load. <Button variant="link" className="h-auto p-0" onClick={onRetry}>Try again</Button>
            </p>
          ) : (
            <div aria-busy="true" className="space-y-2.5 px-4 py-4 sm:px-5">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          )}
        </div>
      </section>

      {/* One file box for the whole list: each note's menu opens it. */}
      <input ref={fileBox} type="file" multiple accept={ACCEPT} className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
      <NoteDialog writing={writing} profileId={profileId} firstName={firstName} onClose={() => setWriting(null)} />
    </div>
  );
}

/** What every part of the tab needs: refreshing, and putting files on a note. */
function useNoteHelpers(profileId: number) {
  const backend = useBackend();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const refresh = (calendarToo: boolean) => {
    queryClient.invalidateQueries({ queryKey: ["notes", profileId] });
    if (calendarToo) {
      refreshCalendar(queryClient);
      queryClient.invalidateQueries({ queryKey: ["crewing-roster"] });
    }
  };

  /** The files small enough to go on, saying which aren't. */
  const fits = (picked: FileList | null): File[] => {
    const files = Array.from(picked ?? []);
    const big = files.filter((f) => f.size > MAX_FILE_BYTES);
    if (big.length) {
      toast({
        title: big.length === 1 ? `${big[0].name} is over 10 MB` : `${big.length} files are over 10 MB`,
        description: "Each file can be up to 10 MB.",
        variant: "destructive",
      });
    }
    return files.filter((f) => f.size <= MAX_FILE_BYTES);
  };

  /** Puts files on a saved note. Answers the names of any that didn't go on. */
  const attach = async (noteId: number, files: File[]): Promise<string[]> => {
    const lost: string[] = [];
    for (const file of files) {
      try {
        await backend.note.uploadFile(noteId, file, file.name);
      } catch {
        lost.push(file.name);
      }
    }
    return lost;
  };

  return { refresh, fits, attach };
}

/** Saves a note: a new one, or changes to one already there. */
function useSaveNote(profileId: number, note: Note | null, onSaved: () => void) {
  const backend = useBackend();
  const { toast } = useToast();
  const { refresh, attach } = useNoteHelpers(profileId);
  return useMutation({
    mutationFn: async (d: Draft) => {
      if (note) {
        await backend.note.update(note.id, { title: d.title.trim(), note_text: d.text, next_follow_up_date: d.followUp, reminder_enabled: onCalendar(d) });
        return [];
      }
      const added = await backend.note.create({
        profile_id: profileId,
        title: d.title.trim() || undefined,
        note_text: d.text,
        next_follow_up_date: d.followUp || undefined,
        reminder_enabled: onCalendar(d),
      });
      return attach(added.id, d.files);
    },
    onSuccess: (lost, d) => {
      refresh(onCalendar(d) || !!note?.reminder_enabled);
      // One message for the lot: a second one takes the place of the first.
      if (lost.length) {
        toast({ title: `Your note is saved, without ${lost.length === 1 ? "one of its files" : `${lost.length} of its files`}`, description: `${lost.join(", ")} didn't upload. Try again from the note's menu.`, variant: "destructive" });
      } else {
        const n = d.files.length;
        toast({ title: note ? "Note saved" : "Note added", description: n ? (n === 1 ? "1 file attached." : `${n} files attached.`) : undefined });
      }
      onSaved();
    },
    onError: (e: Error) => toast({ title: note ? "The note wasn't saved" : "The note wasn't added", description: e.message || "Check your connection and try again.", variant: "destructive" }),
  });
}

/** A new note, on the page beside the earlier ones (computers only). */
function Composer({ profileId, firstName }: { profileId: number; firstName: string }) {
  const { user } = useAuth();
  const key = `${user?.id}:${profileId}`;
  const [draft, setDraft] = useState(() => halfWritten.get(key) ?? BLANK);
  const change = (next: Draft) => {
    setDraft(next);
    if (same(next, BLANK)) halfWritten.delete(key);
    else halfWritten.set(key, next);
  };
  const save = useSaveNote(profileId, null, () => change(BLANK));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.text.trim() && !save.isPending) save.mutate(draft);
  };
  return (
    <section className="hidden rounded-2xl border border-border/70 bg-card p-5 shadow-card lg:sticky lg:top-[calc(var(--topbar)+1.5rem)] lg:block lg:max-h-[calc(100dvh-var(--topbar)-3rem)] lg:overflow-y-auto">
      <h2 className="text-sm font-semibold">New note or 1:1</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Only you can see your notes.</p>
      <form className="mt-4 space-y-4" onSubmit={submit}>
        <NoteBoxes draft={draft} onChange={change} firstName={firstName} withFiles profileId={profileId} />
        <Button type="submit" className="w-full" disabled={!draft.text.trim() || save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" />}{save.isPending ? "Saving…" : "Add note"}
        </Button>
      </form>
    </section>
  );
}

/** Changing a note, or writing a new one on a phone. */
function NoteDialog({ writing, profileId, firstName, onClose }: { writing: Note | "new" | null; profileId: number; firstName: string; onClose: () => void }) {
  const confirm = useConfirm();
  const shown = useKept(writing);
  const [written, setWritten] = useState(false);
  const note = shown === "new" ? null : shown;
  // A tap beside the pop-up closes it, so ask before anything written goes.
  const leave = async () => {
    if (!written || (await confirm({ title: "Leave this note?", body: note ? "Your changes won't be kept." : "What you've written won't be kept.", yes: "Leave it" }))) onClose();
  };
  return (
    <Dialog open={!!writing} onOpenChange={(to) => { if (!to) void leave(); }}>
      <DialogContent pinned className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{note ? "Change this note" : "New note or 1:1"}</DialogTitle>
          <DialogDescription>{note ? "Only you can see it." : `About ${firstName}. Only you can see it.`}</DialogDescription>
        </DialogHeader>
        <DialogForm note={note} profileId={profileId} firstName={firstName} onWritten={setWritten} onLeave={leave} onSaved={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function DialogForm({ note, profileId, firstName, onWritten, onLeave, onSaved }: {
  note: Note | null;
  profileId: number;
  firstName: string;
  onWritten: (written: boolean) => void;
  onLeave: () => void;
  onSaved: () => void;
}) {
  const [start] = useState(() => (note ? draftOf(note) : BLANK));
  const [draft, setDraft] = useState(start);
  const written = !same(draft, start);
  useEffect(() => onWritten(written), [written]);
  const save = useSaveNote(profileId, note, onSaved);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.text.trim() && !save.isPending) save.mutate(draft);
  };
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <DialogBody>
        <NoteBoxes draft={draft} onChange={setDraft} firstName={firstName} withFiles={!note} profileId={profileId} />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onLeave}>Cancel</Button>
        <Button type="submit" disabled={!draft.text.trim() || save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" />}{save.isPending ? "Saving…" : note ? "Save" : "Add note"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function NoteBoxes({ draft, onChange, firstName, withFiles, profileId }: {
  draft: Draft;
  onChange: (next: Draft) => void;
  firstName: string;
  /** Files are picked with a new note. A saved one takes them from its own menu. */
  withFiles: boolean;
  profileId: number;
}) {
  const { fits } = useNoteHelpers(profileId);
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  // Each pick adds to the list: on a phone you choose one photo at a time.
  const pick = (picked: FileList | null) => {
    const have = new Set(draft.files.map(fileKey));
    set({ files: [...draft.files, ...fits(picked).filter((f) => !have.has(fileKey(f)))] });
  };
  return (
    <>
      <Field label="What it was about" optional>
        <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} placeholder="e.g. Driving course" />
      </Field>
      <Field label="Note">
        <Textarea rows={5} className="min-h-28" value={draft.text} onChange={(e) => set({ text: e.target.value })} placeholder={`What you and ${firstName} talked about`} />
      </Field>
      <Field label="Follow up on" optional>
        <Input type="date" value={draft.followUp} onChange={(e) => set({ followUp: e.target.value })} />
      </Field>
      {draft.followUp && (
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-sm">
            <span className="font-medium">Put it on my calendar</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">Nobody else sees it there.</span>
          </span>
          <Switch checked={draft.onCalendar} onCheckedChange={(on) => set({ onCalendar: on })} />
        </label>
      )}
      {withFiles && (
        <Field label="Files" optional group>
          {draft.files.length > 0 && (
            <Files
              files={draft.files.map((f) => ({ key: fileKey(f), name: f.name, size: f.size }))}
              onRemove={(f) => set({ files: draft.files.filter((x) => fileKey(x) !== f.key) })}
            />
          )}
          {/* The file box lies over the button, so a tap or a file dropped on it lands there. */}
          <Button asChild variant="outline" className="relative cursor-pointer self-start has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <label>
              <Paperclip />{draft.files.length ? "Add another file" : "Attach files"}
              <input type="file" multiple accept={ACCEPT} className="absolute inset-0 cursor-pointer opacity-0 file:cursor-pointer" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
            </label>
          </Button>
        </Field>
      )}
    </>
  );
}

interface FileInfo {
  key?: string;
  name: string;
  size?: number;
  url?: string;
}

/** A note's files: a saved one opens in a new tab, and each can be taken off. */
function Files({ files, onRemove, removing }: { files: FileInfo[]; onRemove: (file: FileInfo) => void; removing?: string }) {
  return (
    <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
      {files.map((f, i) => {
        const about = (
          <>
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 truncate">{f.name}</span>
            {!!f.size && <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{fileSizeLabel(f.size)}</span>}
          </>
        );
        const line = "flex min-h-10 min-w-0 flex-1 items-center gap-2.5 px-3 text-sm pointer-coarse:min-h-11";
        return (
          <li key={f.key ?? i} className={cn("flex items-center", removing === f.key && f.key && "opacity-50")}>
            {f.url ? (
              <a href={f.url} target="_blank" rel="noopener noreferrer" className={cn(line, "outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset")}>{about}</a>
            ) : (
              <span className={line}>{about}</span>
            )}
            {f.key && (
              <Button type="button" variant="ghost" size="icon" className="mx-0.5 shrink-0 text-muted-foreground" disabled={!!removing} aria-label={`Take off ${f.name}`} onClick={() => onRemove(f)}>
                <X />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function NoteRow({ note, profileId, attaching, onChange, onAttach }: { note: Note; profileId: number; attaching: boolean; onChange: () => void; onAttach: () => void }) {
  const backend = useBackend();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { refresh } = useNoteHelpers(profileId);
  const files = note.attachments ?? [];
  const when = format(parseISO(note.created_at), "EEE d MMM yyyy");
  // Saved again more than a minute after it was written.
  const changed = parseISO(note.updated_at).getTime() - parseISO(note.created_at).getTime() > 60_000 && format(parseISO(note.updated_at), "d MMM");

  const remove = useMutation({
    mutationFn: () => backend.note.deleteNote(note.id),
    onSuccess: () => { refresh(note.reminder_enabled); toast({ title: "Note deleted" }); },
    onError: (e: Error) => toast({ title: "The note wasn't deleted", description: e.message || "Check your connection and try again.", variant: "destructive" }),
  });
  const takeOff = useMutation({
    mutationFn: (key: string) => backend.note.removeFile(note.id, { key }),
    onSuccess: () => { refresh(false); toast({ title: "File removed" }); },
    onError: (e: Error) => toast({ title: "The file wasn't removed", description: e.message || "Check your connection and try again.", variant: "destructive" }),
  });

  const askDelete = async () => {
    const goes = [files.length > 0 && `its ${files.length === 1 ? "file" : `${files.length} files`}`, note.reminder_enabled && "its day on your calendar"].filter(Boolean).join(" and ");
    if (await confirm({ title: "Delete this note?", body: `${note.title ? `"${note.title}" from` : "Your note from"} ${when} goes for good${goes ? `, with ${goes}` : ""}.`, yes: "Delete" })) remove.mutate();
  };
  const askTakeOff = async (f: FileInfo) => {
    if (await confirm({ title: "Remove this file?", body: `${f.name} is deleted for good. The note stays.`, yes: "Remove" })) takeOff.mutate(f.key!);
  };

  return (
    <li className={cn("px-4 py-4 sm:px-5", remove.isPending && "opacity-50")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">{note.title || when}</h3>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
            {note.title ? <span>{when}{changed && `, changed ${changed}`}</span> : (
              <>
                {changed && <span>Changed {changed}</span>}
                <button type="button" onClick={onChange} className="tap underline underline-offset-2 hover:text-foreground">Add a title</button>
              </>
            )}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="-mr-2 -mt-1.5 shrink-0 text-muted-foreground" aria-label={`More for ${note.title ? `"${note.title}"` : `the note from ${when}`}`}><MoreHorizontal /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onChange}><Pencil />Change</DropdownMenuItem>
            <DropdownMenuItem onSelect={onAttach} disabled={attaching}><Paperclip />Attach files</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={askDelete}><Trash2 />Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{note.note_text}</p>
      {note.next_follow_up_date && (
        <p className="mt-2.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {followUpWords(note.next_follow_up_date)}{note.reminder_enabled && ", on your calendar"}
        </p>
      )}
      {files.length > 0 && (
        <div className="mt-3">
          <Files files={files.map((a) => ({ key: a.key, name: a.filename, size: a.fileSize, url: a.url }))} onRemove={askTakeOff} removing={takeOff.isPending ? takeOff.variables : undefined} />
        </div>
      )}
      {attaching && <p role="status" className="mt-2.5 flex items-center gap-1.5 text-[13px] text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Attaching…</p>}
    </li>
  );
}

/** "Follow up Tue 12 Jan", and once it has gone by, "Follow-up was Fri 4 Dec". */
function followUpWords(iso: string): string {
  const day = parseISO(iso);
  const today = startOfToday();
  if (isSameDay(day, today)) return "Follow up today";
  return `${day < today ? "Follow-up was" : "Follow up"} ${format(day, "EEE d MMM")}`;
}
