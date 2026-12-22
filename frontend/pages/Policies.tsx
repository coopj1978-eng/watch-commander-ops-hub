import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, FileSpreadsheet, FileText, MoreHorizontal, SearchX, ShieldCheck, ShieldOff, Trash2, Upload, Users } from "lucide-react";
import { useAuth } from "@/App";
import { useBackend } from "@/lib/backend";
import { DOC_KIND_LABEL, docKind, docTitle, type DocKind } from "@/lib/docTitle";
import { ukDate } from "@/lib/ukDate";
import { cn } from "@/lib/utils";
import type { policy } from "@/client";
import LibraryTabs from "@/components/library/LibraryTabs";
import PolicyUpload, { DOC_CATEGORIES } from "@/components/PolicyUpload";
import { PolicyAckReceipts, PolicyReadStatus, usePolicyAck } from "@/components/PolicyAckControls";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";

// Documents (Dec 2026): one list, a line per document. It says what each one is
// and when it was added, with the download on the right. It only mentions the
// Station Assistant when it couldn't read something.

const NO_CATEGORY = "none";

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
  // Uploading and deleting are WC only (CREATE_POLICIES on the server).
  const canManage = user?.role === "WC";
  const isManager = canManage || user?.role === "CC";
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<policy.PolicyDoc | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["policies"],
    queryFn: () => backend.policy.list({ limit: 100 }),
  });
  const docs = (data?.policies ?? []) as policy.PolicyDoc[];

  // The usual categories, plus any an older upload was given.
  const categories = [...new Set<string>([...DOC_CATEGORIES, ...docs.map((d) => d.category).filter((c): c is string => !!c)])].sort();

  const q = search.trim().toLowerCase();
  const shown = docs.filter((d) => {
    if (category === NO_CATEGORY ? !!d.category : category !== "all" && d.category !== category) return false;
    return !q || [d.title, docTitle(d.title), d.file_name, d.category ?? ""].some((s) => s.toLowerCase().includes(q));
  });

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
      queryClient.invalidateQueries({ queryKey: ["policies"] });
      toast({ title: "Document deleted" });
    },
    onError: (e) => toast({ title: "Couldn't delete it", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
  });

  const uploadButton = canManage && <Button onClick={() => setUploading(true)}><Upload />Upload document</Button>;

  return (
    <div className="space-y-5">
      <LibraryTabs />
      <PageHeader title="Documents" nameInTabs actions={uploadButton}>
        Policies, procedures, handbooks and forms.
      </PageHeader>

      {docs.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          <SearchField
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search the documents"
            aria-label="Search documents"
            className="min-w-[14rem] flex-1"
          />
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label="Category" className="h-10 w-full sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              {docs.some((d) => !d.category) && <SelectItem value={NO_CATEGORY}>No category</SelectItem>}
            </SelectContent>
          </Select>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-px overflow-hidden rounded-2xl border bg-card shadow-card">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
              <Skeleton className="h-10 w-10 rounded-lg" />
              <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
            </div>
          ))}
        </div>
      ) : isError ? (
        <EmptyState icon={AlertTriangle} title="The documents couldn't be loaded" description="Try again in a minute." />
      ) : docs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents yet"
          description={canManage ? "Add the policies, procedures and forms the watch uses. PDF, Word and Excel files all work." : "Your Watch Commander adds the station's documents here."}
          action={uploadButton || undefined}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={q ? `Nothing matches "${search.trim()}"` : "Nothing in that category"}
          action={<Button variant="outline" size="sm" onClick={() => { setSearch(""); setCategory("all"); }}>Show them all</Button>}
        />
      ) : (
        <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border bg-card shadow-card">
          {shown.map((d) => (
            <DocumentRow
              key={d.id}
              doc={d}
              canManage={canManage}
              isManager={isManager}
              opening={download.isPending && download.variables === d.id}
              onDownload={() => download.mutate(d.id)}
              onDelete={() => setDeleting(d)}
            />
          ))}
        </ul>
      )}

      <PolicyUpload open={uploading} onOpenChange={setUploading} />

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleting && docTitle(deleting.title)}" is removed for everyone, along with the record of who has read it. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleting) remove.mutate(deleting.id); setDeleting(null); }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DocumentRow({ doc, canManage, isManager, opening, onDownload, onDelete }: {
  doc: policy.PolicyDoc;
  canManage: boolean;
  isManager: boolean;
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
            {isManager && doc.index_error && (
              <p className="mt-1 flex items-start gap-1.5 text-[13px] text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>The assistant can't read it: {doc.index_error}</span>
              </p>
            )}
            {isManager && !doc.index_error && !doc.indexed_at && (
              <p className="mt-1 text-[13px] text-muted-foreground">The assistant is still reading it.</p>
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
          <Button variant="outline" className="max-sm:w-11 max-sm:px-0" onClick={onDownload} disabled={opening} aria-label={`Download ${name}`}>
            <Download />
            <span className="max-sm:hidden">Download</span>
          </Button>
          {(canManage || (isManager && doc.requires_ack)) && (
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
          )}
        </div>
      </div>
      {showReaders && <div className="mt-3 sm:ml-[3.375rem]"><PolicyAckReceipts id={doc.id} /></div>}
    </li>
  );
}
