import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import LibraryTabs from "@/components/library/LibraryTabs";
import { useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Eye, ListChecks, Pencil, Plus, SearchX } from "lucide-react";
import backend from "@/lib/backend";
import type { library } from "@/client";
import { useIsAdmin } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useConfirm } from "@/components/ConfirmBox";
import { LineForm, SectionField } from "@/components/library/SectionBoxes";
import { didntLoad } from "@/lib/loads";
import { useKept } from "@/lib/useKept";
import { GuideBody } from "@/components/guides/GuideBody";
import { bySection, stepCount, textMatches } from "@/lib/guideMarkup";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";

// ──────────────────────────────────────────────────────────────────────────────
// Guides — the station's how-to guides (John, Nov 2026). They were ~30 Notion
// pages; here they're filed under headings, searchable, and each one opens as
// a set of steps you can tick through. The admin writes and edits them in a
// plain text box (the marks are in lib/guideMarkup.ts).
//   /guides           the library
//   /guides/:guideId  one guide
// ──────────────────────────────────────────────────────────────────────────────

type Guide = library.Guide;

interface Draft { id: number | null; section: string; title: string; summary: string; body: string }
const EMPTY: Draft = { id: null, section: "", title: "", summary: "", body: "" };

const updated = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function Guides() {
  const { guideId } = useParams();
  const navigate = useNavigate();
  const isAdmin = useIsAdmin();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown = useKept(draft);

  const guidesQ = useQuery({
    queryKey: ["guides"],
    queryFn: async () => (await backend.library.listGuides()).guides,
  });
  const guides = guidesQ.data ?? [];
  const headings = useMemo(() => bySection(guides).map((s) => s.section), [guides]);
  const sections = useMemo(
    () => bySection(guides.filter((g) => textMatches(query, g.title, g.summary, g.section, g.body))),
    [guides, query],
  );
  const open = guideId ? guides.find((g) => String(g.id) === guideId) : undefined;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["guides"] });

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { section: d.section, title: d.title, summary: d.summary || null, body: d.body };
      return d.id === null ? backend.library.createGuide(body) : backend.library.updateGuide(d.id, body);
    },
    onSuccess: (g, d) => {
      refresh();
      setDraft(null);
      toast({ title: d.id === null ? "Guide added" : "Guide saved" });
      if (d.id === null) navigate(`/guides/${g.id}`);
    },
    onError: (e: any) => toast({ title: "Couldn't save it", description: e?.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => backend.library.removeGuide(id),
    onSuccess: () => { refresh(); setDraft(null); toast({ title: "Guide removed" }); navigate("/guides"); },
    onError: (e: any) => toast({ title: "Couldn't remove it", description: e?.message, variant: "destructive" }),
  });

  const edit = (g: Guide) => setDraft({ id: g.id, section: g.section, title: g.title, summary: g.summary ?? "", body: g.body });
  const askRemove = async (g: Guide) => {
    if (await confirm({ title: `Remove “${g.title}”?`, body: "The guide is deleted for everyone. This can't be undone.", yes: "Remove" })) remove.mutate(g.id);
  };

  const editor = (
    <Dialog open={!!draft} onOpenChange={(o) => { if (!o) setDraft(null); }}>
      {/* web-design-ok: its title is in LineForm */}
      <DialogContent pinned className="sm:max-w-2xl">
        {shown && (
          <GuideForm
            start={shown}
            headings={headings}
            busy={save.isPending || remove.isPending}
            onSave={(d) => save.mutate(d)}
            onRemove={() => { const g = guides.find((x) => x.id === shown.id); if (g) askRemove(g); }}
            onClose={() => setDraft(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );

  // ── One guide ──────────────────────────────────────────────────────────────
  if (guideId) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Link to="/guides" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11">
          <ArrowLeft className="h-4 w-4" />All guides
        </Link>
        {didntLoad(guidesQ) ? (
          <DidntLoad what="The guide" of={guidesQ} variant="card" />
        ) : !guidesQ.data ? (
          <div className="space-y-3"><Skeleton className="h-9 w-2/3" /><Skeleton className="h-64 w-full rounded-2xl" /></div>
        ) : !open ? (
          <EmptyState
            icon={SearchX}
            title="That guide isn't here"
            description="It may have been removed or renamed. Look for it in the list."
          />
        ) : (
          <article className="bento-item rounded-2xl border border-border/70 bg-card shadow-card p-5 sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">{open.section}</p>
                <h1 className="mt-1 text-balance text-2xl font-semibold tracking-tight">{open.title}</h1>
                {open.summary && <p className="mt-1.5 text-sm text-muted-foreground">{open.summary}</p>}
              </div>
              {isAdmin && (
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => edit(open)}><Pencil className="mr-2 h-3.5 w-3.5" />Edit</Button>
              )}
            </div>
            <div className="mt-5 border-t pt-5"><GuideBody key={open.id} body={open.body} /></div>
            <p className="mt-6 text-xs text-muted-foreground">Last changed {updated(open.updated_at)}. Tap a step to tick it off as you go; the ticks aren't saved.</p>
          </article>
        )}
        {editor}
      </div>
    );
  }

  // ── The library ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <LibraryTabs />
      <PageHeader
        title="Guides"
        nameInTabs
        actions={isAdmin && (
          <Button onClick={() => setDraft({ ...EMPTY, section: headings[0] ?? "" })}><Plus />New guide</Button>
        )}
      >
        How we do things at the station, step by step.
      </PageHeader>

      {guides.length > 0 && (
        <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the guides, e.g. defect, sickness, hydrant" aria-label="Search guides" />
      )}

      {didntLoad(guidesQ) ? (
        <DidntLoad what="The guides" of={guidesQ} variant="card" />
      ) : !guidesQ.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      ) : guides.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title="No guides yet"
          description={isAdmin ? "Write the first one: a process people ask you about most." : "The admin writes the station's how-to guides here."}
        />
      ) : sections.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={`Nothing matches "${query.trim()}"`}
          action={<Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>}
        />
      ) : (
        sections.map((s) => (
          <section key={s.section.toLowerCase()} aria-label={s.section} className="space-y-2.5">
            <h2 className="text-sm font-semibold">{s.section}<span className="ml-2 text-xs font-normal text-muted-foreground">{s.lines.length}</span></h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {s.lines.map((g) => {
                const steps = stepCount(g.body);
                return (
                  <li key={g.id}>
                    <Link
                      to={`/guides/${g.id}`}
                      className="group relative flex h-full min-h-[6.5rem] flex-col rounded-2xl border border-border/70 bg-card shadow-card p-4 pr-12 transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:bg-muted/30"
                    >
                      <span className="break-words text-sm font-semibold">{g.title}</span>
                      {g.summary && <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{g.summary}</span>}
                      <span className="mt-auto pt-3 text-[11px] text-muted-foreground">
                        {steps > 0 ? `${steps} ${steps === 1 ? "step" : "steps"} · ` : ""}{updated(g.updated_at)}
                      </span>
                      <span aria-hidden className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border border-border/80 text-muted-foreground transition-[background-color,color,border-color,transform] duration-200 group-hover:border-brand group-hover:bg-brand group-hover:text-brand-foreground">
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {editor}
    </div>
  );
}

/** Write or change a guide. The marks it understands are in lib/guideMarkup. */
function GuideForm({ start, headings, busy, onSave, onRemove, onClose }: {
  start: Draft;
  headings: string[];
  busy: boolean;
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const [preview, setPreview] = useState(false);
  const box = useId();
  const set = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));
  const isNew = start.id === null;
  return (
    <LineForm
      title={isNew ? "New guide" : "Edit this guide"}
      about="Write it as you'd say it at the watch desk. Keep logins and passwords out: anyone who can open Guides can read this."
      valid={draft.section.trim() !== "" && draft.title.trim() !== ""}
      busy={busy}
      yes={isNew ? "Add guide" : "Save"}
      onSave={() => onSave(draft)}
      onRemove={isNew ? undefined : onRemove}
      onClose={onClose}
    >
      <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
        <div><SectionField value={draft.section} onChange={(section) => set({ section })} headings={headings} placeholder="e.g. Defects and equipment" /></div>
        <Field label="Title">
          <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Raising a station defect" maxLength={120} autoComplete="off" />
        </Field>
      </div>
      <Field label="One line on what it's for" optional>
        <Input value={draft.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={160} autoComplete="off" />
      </Field>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={box}>The guide</Label>
          <button type="button" onClick={() => setPreview((p) => !p)} className="tap inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline">
            {preview ? <><Pencil className="h-3.5 w-3.5" aria-hidden />Back to writing</> : <><Eye className="h-3.5 w-3.5" aria-hidden />See how it looks</>}
          </button>
        </div>
        {preview ? (
          <div className="min-h-64 rounded-xl border border-border/70 p-4">
            {draft.body.trim() ? <GuideBody body={draft.body} /> : <p className="text-sm text-muted-foreground">Nothing written yet.</p>}
          </div>
        ) : (
          <Textarea id={box} aria-describedby={`${box}-marks`} value={draft.body} onChange={(e) => set({ body: e.target.value })} rows={14} className="min-h-64 leading-relaxed" placeholder={"1. Sign in to the system\n2. Choose New Help Call\n\n> Station computers only"} />
        )}
        <p id={`${box}-marks`} className="text-[13px] leading-relaxed text-muted-foreground">
          Start a line with <Mark>1.</Mark> for a step, <Mark>-</Mark> for a point, <Mark>##</Mark> for a heading, <Mark>&gt;</Mark> for a note. <Mark>**bold**</Mark> and pasted web addresses work too.
        </p>
      </div>
    </LineForm>
  );
}

const Mark = ({ children }: { children: string }) => <code className="rounded bg-muted px-1 font-mono text-foreground">{children}</code>;
