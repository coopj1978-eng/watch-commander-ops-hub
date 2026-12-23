import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, FileSpreadsheet, FileText, Loader2, MoreHorizontal, SearchX, ShieldCheck, ShieldOff, Trash2, Upload, Users } from "lucide-react";
import { useAuth } from "@/App";
import { useBackend } from "@/lib/backend";
import { DOC_KIND_LABEL, docKind, docTitle, type DocKind } from "@/lib/docTitle";
import { useFeatureFlags } from "@/lib/feature-flags";
import { EVERYTHING, NOTES, NO_CATEGORY, UNREADABLE, isShown, libraryItems, readingState, readingWords } from "@/lib/libraryDocs";
import { didntLoad } from "@/lib/loads";
import { ukDate } from "@/lib/ukDate";
import { refreshLibrary, useDocuments, useReadNew, useSavedNotes } from "@/lib/useLibrary";
import { cn } from "@/lib/utils";
import type { policy } from "@/client";
import { useConfirm } from "@/components/ConfirmBox";
import LibraryTabs from "@/components/library/LibraryTabs";
import { NoteRow } from "@/components/library/SavedNote";
import PolicyUpload, { DOC_CATEGORIES } from "@/components/PolicyUpload";
import { PolicyAckReceipts, PolicyReadStatus, usePolicyAck } from "@/components/PolicyAckControls";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";

// Documents: the one place for what the station keeps (John, 23 Dec 2026). The
// crew read it here and the Station Assistant answers from it, so nothing goes
// in twice. One list, a line each: the files, and (for WCs, CCs and admins) the
// notes you've saved from the assistant's chats, which nobody else sees. Each
// line says what it is and when it was added, with the way to open it on the
// right. The same people are told what the assistant hasn't read, or can't.

/** How long the files wait for the notes that go in among them. */
const LONGEST_WAIT_MS = 2000;

// web-design-palette: the colours people know the file types by
const KIND_TILE: Record<DocKind, string> = {
  pdf: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  word: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  excel: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
};

export default function Policies() {
  const backend = useBackend();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const switches = useFeatureFlags();
  // Uploading and deleting are WC only (CREATE_POLICIES on the server).
  const canManage = user?.role === "WC";
  const isManager = canManage || user?.role === "CC";
  // Who the assistant is for (the server checks too).
  const usesAssistant = isManager || user?.is_admin === true;
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState(EVERYTHING);
  const [uploading, setUploading] = useState(false);
  const confirm = useConfirm();

  const docsQ = useDocuments();
  const notesQ = useSavedNotes(usesAssistant);
  const { reading, progress, readNew } = useReadNew();
  const docs = docsQ.data?.policies ?? [];
  const notes = notesQ.data ?? [];
  const state = readingState(docs);

  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), LONGEST_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const ready = !!docsQ.data && (!usesAssistant || !!notesQ.data || didntLoad(notesQ) || waited);

  // The usual categories, plus any an older upload was given.
  const categories = [...new Set<string>([...DOC_CATEGORIES, ...docs.map((d) => d.category).filter((c): c is string => !!c)])].sort();
  const others = [
    docs.some((d) => !d.category) && { value: NO_CATEGORY, label: "No category" },
    notes.length > 0 && { value: NOTES, label: "Your notes" },
    usesAssistant && state.unreadable > 0 && { value: UNREADABLE, label: "The assistant can't read" },
  ].filter((o) => o !== false);
  // What was picked may have nothing left in it (the last of them read, or deleted).
  const picked = categories.includes(asked) || others.some((o) => o.value === asked) ? asked : EVERYTHING;

  const items = libraryItems(docs, notes);
  const shown = items.filter((i) => isShown(i, picked, search));

  const download = useMutation({
    mutationFn: async (id: number) => {
      const result = await backend.policy.getDownloadUrl(id);
      window.open(result.download_url, "_blank");
    },
    onError: () => toast({ title: "Couldn't open the document", description: "Please try again in a minute.", variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => backend.policy.deletePolicy(id),
    onSuccess: () => {
      refreshLibrary(queryClient);
      toast({ title: "Document deleted" });
    },
    onError: (e) => toast({ title: "Couldn't delete it", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
  });

  const uploadButton = canManage && (
    <Button onClick={() => setUploading(true)}><Upload /><span>Upload<span className="max-sm:sr-only"> document</span></span></Button>
  );

  return (
    <div className="space-y-5">
      <LibraryTabs />
      <PageHeader title="Documents" nameInTabs actions={uploadButton}>
        Policies, procedures, handbooks and forms.{usesAssistant && " The assistant answers from these too."}
      </PageHeader>

      {usesAssistant && switches.asked?.data !== undefined && !switches.flags.policies && (
        <p className="text-sm text-muted-foreground">
          Firefighters can't open this page yet.
          {user?.is_admin && <>{" "}<Link to="/admin?tab=features" className="tap font-medium text-brand hover:underline">Switch it on in Admin</Link></>}
        </p>
      )}

      {ready && items.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          <SearchField
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={notes.length ? "Search the documents and notes" : "Search the documents"}
            aria-label={notes.length ? "Search documents and notes" : "Search documents"}
            className="min-w-[14rem] flex-1"
          />
          <Select value={picked} onValueChange={setAsked}>
            <SelectTrigger aria-label="Category" className="w-full data-[size=default]:h-10 sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYTHING}>All categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              {others.length > 0 && <SelectSeparator />}
              {others.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}

      {ready && usesAssistant && (state.waiting > 0 || state.unreadable > 0 || reading) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p role="status" className="min-w-0 text-sm text-muted-foreground">
            {reading ? progress ?? "The assistant is reading what's new…" : readingWords(state, notes.length)}
          </p>
          <div className="flex flex-wrap gap-2">
            {(state.waiting > 0 || reading) && (
              <Button variant="outline" size="sm" disabled={reading} onClick={() => readNew({ quietly: false })}>
                {reading && <Loader2 className="animate-spin" />}
                {reading ? "Reading…" : state.waiting === 1 ? "Read it now" : "Read them now"}
              </Button>
            )}
            {state.unreadable > 0 && picked !== UNREADABLE && (
              <Button variant="outline" size="sm" onClick={() => { setSearch(""); setAsked(UNREADABLE); }}>
                {state.unreadable === 1 ? "Show the one it can't read" : "Show the ones it can't read"}
              </Button>
            )}
          </div>
        </div>
      )}

      {didntLoad(docsQ) ? (
        <DidntLoad what="The documents" of={docsQ} variant="card" />
      ) : !ready ? (
        <div className="space-y-px overflow-hidden rounded-2xl border bg-card shadow-card">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
              <Skeleton className="h-10 w-10 rounded-lg" />
              <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents yet"
          description={canManage ? "Add the policies, procedures and forms the watch uses, as PDF, Word or Excel files. The assistant reads them too." : "Your Watch Commander adds the station's documents here."}
          action={uploadButton || undefined}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={search.trim() ? `Nothing matches "${search.trim()}"` : "Nothing in that category"}
          action={<Button variant="outline" size="sm" onClick={() => { setSearch(""); setAsked(EVERYTHING); }}>Show them all</Button>}
        />
      ) : (
        <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border bg-card shadow-card">
          {shown.map((i) => i.kind === "note" ? (
            <NoteRow key={`note-${i.note.id}`} note={i.note} />
          ) : (
            <DocumentRow
              key={i.doc.id}
              doc={i.doc}
              canManage={canManage}
              isManager={isManager}
              usesAssistant={usesAssistant}
              reading={reading}
              opening={download.isPending && download.variables === i.doc.id}
              onDownload={() => download.mutate(i.doc.id)}
              onDelete={async () => {
                if (await confirm({ title: "Delete this document?", body: `"${docTitle(i.doc.title)}" is removed for everyone, along with the record of who has read it. It can't be brought back.`, yes: "Delete" })) remove.mutate(i.doc.id);
              }}
            />
          ))}
        </ul>
      )}

      {ready && didntLoad(notesQ) && <DidntLoad what="The saved notes" of={notesQ} />}
      {ready && usesAssistant && shown.length > 0 && shown.length === items.length && state.waiting === 0 && state.unreadable === 0 && (
        <p className="text-[13px] text-muted-foreground">{readingWords(state, notes.length)}</p>
      )}

      <PolicyUpload open={uploading} onOpenChange={setUploading} onUploaded={() => readNew({ quietly: true })} />
    </div>
  );
}

function DocumentRow({ doc, canManage, isManager, usesAssistant, reading, opening, onDownload, onDelete }: {
  doc: policy.PolicyDoc;
  canManage: boolean;
  isManager: boolean;
  usesAssistant: boolean;
  reading: boolean;
  opening: boolean;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const [showReaders, setShowReaders] = useState(false);
  const { confirmRead, setRequired } = usePolicyAck(doc);
  const kind = docKind(doc.file_name);
  const Icon = kind === "excel" ? FileSpreadsheet : FileText;
  const name = docTitle(doc.title);
  const pages = doc.index_pages ?? doc.total_pages;
  const about = [
    DOC_KIND_LABEL[kind],
    pages ? `${pages} ${pages === 1 ? "page" : "pages"}` : null,
    doc.version ? `version ${doc.version}` : null,
  ].filter(Boolean).join(", ");
  const mustRead = doc.requires_ack && !doc.is_acknowledged;

  return (
    <li className="px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5">
      <div className="flex items-start gap-3.5">
        <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", KIND_TILE[kind])}>
          <Icon className="h-5 w-5" />
        </span>

        <div className="min-w-0 flex-1 md:flex md:min-h-10 md:items-center md:gap-6">
          <div className="min-w-0 flex-1">
            <p className="break-words text-[15px] font-medium leading-snug">{name}</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{about}, <span className="max-sm:hidden">added </span><span className="whitespace-nowrap">{ukDate(doc.uploaded_at)}</span></p>
            {doc.category && <p className="mt-0.5 text-[13px] text-muted-foreground md:hidden">{doc.category}</p>}
            {usesAssistant && doc.index_error && <CantRead id={doc.id} why={doc.index_error} />}
            {usesAssistant && !doc.index_error && !doc.indexed_at && (
              <p className="mt-1 text-[13px] text-muted-foreground">{reading ? "The assistant is reading it now." : "The assistant hasn't read it yet."}</p>
            )}
          </div>
          {(doc.is_acknowledged || mustRead) && (
            <div className="mt-2 shrink-0 md:mt-0">
              <PolicyReadStatus doc={doc} onConfirm={() => confirmRead.mutate()} busy={confirmRead.isPending} />
            </div>
          )}
          {doc.category && <span className="hidden w-44 shrink-0 text-[13px] text-muted-foreground md:block">{doc.category}</span>}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" className="max-sm:w-11 max-sm:px-0 sm:w-29" onClick={onDownload} disabled={opening} aria-label={`Download ${name}`}>
            <Download />
            <span className="max-sm:hidden">Download</span>
          </Button>
          {canManage || (isManager && doc.requires_ack) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`More for ${name}`}><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {doc.requires_ack && (
                  <DropdownMenuItem onSelect={() => setShowReaders((v) => !v)}>
                    <Users />{showReaders ? "Hide who has read it" : "See who has read it"}
                  </DropdownMenuItem>
                )}
                {canManage && (
                  <>
                    <DropdownMenuItem disabled={setRequired.isPending} onSelect={() => setRequired.mutate(!doc.requires_ack)}>
                      {doc.requires_ack ? <ShieldOff /> : <ShieldCheck />}
                      {doc.requires_ack ? "Stop asking everyone to read it" : "Ask everyone to read it"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 />Delete</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            // Other lines have a menu here: this one's button stays under theirs.
            usesAssistant && <span className="w-9 pointer-coarse:w-11" />
          )}
        </div>
      </div>
      {showReaders && <div className="mt-3 sm:ml-[3.375rem]"><PolicyAckReceipts id={doc.id} /></div>}
    </li>
  );
}

/** Why the assistant can't read a file, and another go at it. */
function CantRead({ id, why }: { id: number; why: string }) {
  const backend = useBackend();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const again = useMutation({
    mutationFn: () => backend.assistant.rereadDocument(id),
    onSuccess: (r) => {
      refreshLibrary(queryClient);
      toast(r.error
        ? { title: "It still couldn't be read", description: r.error, variant: "destructive" }
        : { title: "The assistant has read it", description: docTitle(r.title) });
    },
    onError: (e: Error) => toast({ title: "Couldn't try it again", description: e.message, variant: "destructive" }),
  });
  return (
    <p className="mt-1 flex items-start gap-1.5 text-[13px] text-warning">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        The assistant can't read it: {why}{" "}
        <button type="button" disabled={again.isPending} onClick={() => again.mutate()} className="tap font-medium underline underline-offset-2">
          {again.isPending ? "Trying…" : "Try again"}
        </button>
      </span>
    </p>
  );
}
