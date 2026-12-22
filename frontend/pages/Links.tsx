import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import LibraryTabs from "@/components/library/LibraryTabs";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, FolderPlus, Link2, Pencil, Plus, Trash2, SearchX } from "lucide-react";
import backend from "@/lib/backend";
import type { library } from "@/client";
import { useIsAdmin } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useConfirm } from "@/components/ConfirmBox";
import { LineForm, RenameSection, SectionField } from "@/components/library/SectionBoxes";
import { useKept } from "@/lib/useKept";
import { bySection, hostOf, isInternal, textMatches } from "@/lib/guideMarkup";
import { EmptyState } from "@/components/EmptyState";

// ──────────────────────────────────────────────────────────────────────────────
// Links — the systems and sites the station uses (John, Nov 2026). They were a
// list on a Notion page. Here they sit under headings, each one a tap away;
// the admin adds, changes and removes them, and whole sections.
// ──────────────────────────────────────────────────────────────────────────────

type StationLink = library.StationLink;

interface Draft { id: number | null; newSection?: boolean; section: string; title: string; url: string; note: string }
const EMPTY: Draft = { id: null, section: "", title: "", url: "", note: "" };

export default function Links() {
  const isAdmin = useIsAdmin();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown = useKept(draft);
  const [renaming, setRenaming] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["station-links"],
    queryFn: async () => (await backend.library.listLinks()).links,
  });
  const links = data ?? [];
  const all = useMemo(() => bySection(links), [links]);
  const sections = useMemo(
    () => bySection(links.filter((l) => textMatches(query, l.title, l.section, l.note, hostOf(l.url)))),
    [links, query],
  );
  const headings = all.map((s) => s.section);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["station-links"] });
  const fail = (title: string) => (e: any) => toast({ title, description: e?.message, variant: "destructive" });

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { section: d.section, title: d.title, url: d.url.trim(), note: d.note || null };
      return d.id === null ? backend.library.createLink(body) : backend.library.updateLink(d.id, body);
    },
    onSuccess: (_r, d) => { refresh(); setDraft(null); toast({ title: d.id === null ? "Link added" : "Link updated" }); },
    onError: fail("Couldn't save it"),
  });
  const remove = useMutation({
    mutationFn: (id: number) => backend.library.removeLink(id),
    onSuccess: () => { refresh(); setDraft(null); toast({ title: "Link removed" }); },
    onError: fail("Couldn't remove it"),
  });
  const renameSection = useMutation({
    mutationFn: (r: { from: string; to: string }) => backend.library.renameSection({ kind: "links", section: r.from, to: r.to }),
    onSuccess: () => { refresh(); setRenaming(null); toast({ title: "Section renamed" }); },
    onError: fail("Couldn't rename it"),
  });
  const removeSection = useMutation({
    mutationFn: (section: string) => backend.library.removeSection({ kind: "links", section }),
    onSuccess: (r) => { refresh(); toast({ title: "Section removed", description: `${r.lines} ${r.lines === 1 ? "link" : "links"} taken off.` }); },
    onError: fail("Couldn't remove it"),
  });

  const askRemove = async (link: StationLink) => {
    if (await confirm({ title: `Remove ${link.title}?`, body: "It comes off the Links page for everyone. This can't be undone.", yes: "Remove" })) remove.mutate(link.id);
  };
  const askRemoveSection = async (section: string, count: number) => {
    if (await confirm({
      title: `Remove the ${section} section?`,
      body: `${count === 1 ? "Its one link comes" : `All ${count} of its links come`} off the page for everyone. This can't be undone.`,
      yes: "Remove section",
    })) removeSection.mutate(section);
  };

  return (
    <div className="space-y-5">
      <LibraryTabs />
      <PageHeader
        title="Links"
        nameInTabs
        actions={isAdmin && (
          <>
            <Button variant="outline" onClick={() => setDraft({ ...EMPTY, newSection: true })}><FolderPlus />New section</Button>
            <Button onClick={() => setDraft({ ...EMPTY, section: headings[0] ?? "" })}><Plus />Add a link</Button>
          </>
        )}
      >
        The systems and sites the station uses. Some only open on a station computer.
      </PageHeader>

      {links.length > 0 && (
        <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a system or site" aria-label="Search links" />
      )}

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
      ) : isError ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">The links couldn't be loaded. Try again in a minute.</div>
      ) : links.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="No links yet"
          description={isAdmin ? "Add the systems people open most: the rota, pay, training, SharePoint." : "The admin adds the station's regular links here."}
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
            <header className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate text-sm font-semibold">{s.section}<span className="ml-2 text-xs font-normal text-muted-foreground">{s.lines.length}</span></h2>
              {isAdmin && (
                <div className="flex shrink-0 items-center">
                  {([
                    [Plus, `Add a link to ${s.section}`, () => setDraft({ ...EMPTY, section: s.section })],
                    [Pencil, `Rename the ${s.section} section`, () => setRenaming(s.section)],
                    [Trash2, `Remove the ${s.section} section`, () => askRemoveSection(s.section, all.find((x) => x.section === s.section)?.lines.length ?? s.lines.length)],
                  ] as const).map(([Icon, label, onClick]) => (
                    <button key={label} type="button" aria-label={label} title={label} onClick={onClick} className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8 sm:w-8">
                      <Icon className="h-4 w-4" />
                    </button>
                  ))}
                </div>
              )}
            </header>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {s.lines.map((l) => (
                <li key={l.id} className="relative">
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex h-full min-h-[4.5rem] items-start gap-3 rounded-2xl border border-border/70 bg-card shadow-card p-3.5 pr-11 transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:bg-muted/30"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-semibold">{l.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{hostOf(l.url)}</span>
                      {(l.note || isInternal(l.url)) && (
                        <span className="mt-1.5 block break-words text-xs text-muted-foreground">{l.note ?? "Opens on a station computer only"}</span>
                      )}
                    </span>
                    <span aria-hidden className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border border-border/80 text-muted-foreground transition-[background-color,color,border-color,transform] duration-200 group-hover:border-brand group-hover:bg-brand group-hover:text-brand-foreground">
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </a>
                  {isAdmin && (
                    <button
                      type="button"
                      aria-label={`Change ${l.title}`}
                      onClick={() => setDraft({ id: l.id, section: l.section, title: l.title, url: l.url, note: l.note ?? "" })}
                      className="absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-lg pointer-coarse:bottom-1 pointer-coarse:right-1 pointer-coarse:h-10 pointer-coarse:w-10 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        {/* web-design-ok: its title is in LineForm */}
        <DialogContent pinned className="sm:max-w-md">
          {shown && (
            <LinkForm
              start={shown}
              headings={headings}
              busy={save.isPending || remove.isPending}
              onSave={(d) => save.mutate(d)}
              onRemove={() => { const link = links.find((l) => l.id === shown.id); if (link) askRemove(link); }}
              onClose={() => setDraft(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <RenameSection
        section={renaming}
        about="Its links stay as they are."
        busy={renameSection.isPending}
        onSave={(to) => renaming !== null && renameSection.mutate({ from: renaming, to })}
        onClose={() => setRenaming(null)}
      />
    </div>
  );
}

/** Add or change a link, or start a section with its first one. */
function LinkForm({ start, headings, busy, onSave, onRemove, onClose }: {
  start: Draft;
  headings: string[];
  busy: boolean;
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const [left, setLeft] = useState(false);
  const set = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));
  const isNew = start.id === null;
  const url = draft.url.trim();
  const isAddress = /^https?:\/\/\S+/i.test(url);
  return (
    <LineForm
      title={start.newSection ? "New section" : isNew ? "Add a link" : "Change this link"}
      about={start.newSection ? "Name the section and give it its first link." : "Everyone who can open Links sees it."}
      valid={draft.section.trim() !== "" && draft.title.trim() !== "" && isAddress}
      busy={busy}
      yes={start.newSection ? "Add section" : isNew ? "Add link" : "Save"}
      onSave={() => onSave(draft)}
      onRemove={isNew ? undefined : onRemove}
      onClose={onClose}
    >
      <SectionField value={draft.section} onChange={(section) => set({ section })} headings={headings} starting={start.newSection} placeholder="e.g. Systems" />
      <Field label="Name">
        <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Kronos" maxLength={100} autoComplete="off" />
      </Field>
      <Field
        label="Address"
        error={left && url !== "" && !isAddress ? "It needs to start with https:// or http://" : undefined}
        hint="Paste the page's address. Leave out anything after a ? if it has your name or a session in it."
      >
        <Input inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={draft.url} onChange={(e) => set({ url: e.target.value })} onBlur={() => setLeft(true)} placeholder="https://" maxLength={2000} autoComplete="off" />
      </Field>
      <Field label="Note" optional>
        <Input value={draft.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. Watch Commanders only" maxLength={200} autoComplete="off" />
      </Field>
    </LineForm>
  );
}
