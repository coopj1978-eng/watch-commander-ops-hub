import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Pencil, Phone, Plus, Trash2, SearchX } from "lucide-react";
import backend from "@/lib/backend";
import { useAuth } from "@/App";
import { PageHeader } from "@/components/PageHeader";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useConfirm } from "@/components/ConfirmBox";
import { LineForm, RenameSection, SectionField } from "@/components/library/SectionBoxes";
import { didntLoad } from "@/lib/loads";
import { useKept } from "@/lib/useKept";
import { groupContacts, sectionNames, splitNumbers, type ContactLine } from "@/lib/contacts";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";

// ──────────────────────────────────────────────────────────────────────────────
// Contacts — the station's regular phone numbers (John, Nov 2026): what was on
// the office whiteboard. Everyone reads it; a full number is a tap-to-call
// link. A Watch or Crew Commander adds, changes and removes lines, and
// whole sections: a section is the heading its lines share, so a new one is
// made by adding its first number.
// ──────────────────────────────────────────────────────────────────────────────

interface Draft {
  /** Starting a new section: the heading is typed fresh, not picked. */
  newSection?: boolean;
  id: number | null;
  section: string;
  name: string;
  detail: string;
  numbers: string;
  note: string;
}

const EMPTY: Draft = { id: null, section: "", name: "", detail: "", numbers: "", note: "" };

export default function Contacts() {
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const canEdit = user?.role === "WC" || user?.role === "CC";

  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown = useKept(draft);
  const [renaming, setRenaming] = useState<string | null>(null);

  const contactsQ = useQuery({
    queryKey: ["contacts"],
    queryFn: async () => (await backend.contacts.list()).contacts as ContactLine[],
  });
  const lines = contactsQ.data ?? [];
  const sections = useMemo(() => groupContacts(lines, query), [lines, query]);
  const headings = useMemo(() => sectionNames(lines), [lines]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["contacts"] });

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { section: d.section, name: d.name, detail: d.detail || null, numbers: d.numbers, note: d.note || null };
      return d.id === null ? backend.contacts.create(body) : backend.contacts.update(d.id, body);
    },
    onSuccess: (_r, d) => {
      refresh();
      setDraft(null);
      toast({ title: d.id === null ? "Number added" : "Number updated" });
    },
    onError: (e: any) => toast({ title: "Couldn't save it", description: e?.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => backend.contacts.remove(id),
    onSuccess: () => {
      refresh();
      setDraft(null);
      toast({ title: "Number removed" });
    },
    onError: (e: any) => toast({ title: "Couldn't remove it", description: e?.message, variant: "destructive" }),
  });

  const renameSection = useMutation({
    mutationFn: (r: { from: string; to: string }) => backend.contacts.renameSection(r),
    onSuccess: () => {
      refresh();
      setRenaming(null);
      toast({ title: "Section renamed" });
    },
    onError: (e: any) => toast({ title: "Couldn't rename it", description: e?.message, variant: "destructive" }),
  });

  const removeSection = useMutation({
    mutationFn: (section: string) => backend.contacts.removeSection({ section }),
    onSuccess: (r) => {
      refresh();
      toast({ title: "Section removed", description: `${r.lines} ${r.lines === 1 ? "number" : "numbers"} taken off.` });
    },
    onError: (e: any) => toast({ title: "Couldn't remove it", description: e?.message, variant: "destructive" }),
  });

  const askRemove = async (line: ContactLine) => {
    if (await confirm({ title: `Remove ${line.name}?`, body: "It comes off the Contacts page for everyone. This can't be undone.", yes: "Remove" })) remove.mutate(line.id);
  };
  const askRemoveSection = async (section: string) => {
    const same = section.trim().toLowerCase();
    const count = lines.filter((l) => l.section.trim().toLowerCase() === same).length;
    if (await confirm({
      title: `Remove the ${section} section?`,
      body: `${count === 1 ? "Its one number comes" : `All ${count} of its numbers come`} off the Contacts page for everyone. This can't be undone.`,
      yes: "Remove section",
    })) removeSection.mutate(section);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Contacts"
        actions={canEdit && (
          <>
            <Button variant="outline" onClick={() => setDraft({ ...EMPTY, newSection: true })}><FolderPlus />New section</Button>
            <Button onClick={() => setDraft({ ...EMPTY, section: headings[0] ?? "" })}><Plus />Add a number</Button>
          </>
        )}
      >
        The station's regular numbers. Tap a full number to call it.
      </PageHeader>

      {lines.length > 0 && (
        <SearchField value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a name, station or number" aria-label="Search contacts" />
      )}

      {didntLoad(contactsQ) ? (
        <DidntLoad what="The contacts" of={contactsQ} variant="card" />
      ) : !contactsQ.data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
        </div>
      ) : lines.length === 0 ? (
        <EmptyState
          icon={Phone}
          title="No numbers yet"
          description={canEdit ? "Add the numbers the station uses most: Control, staffing, the other stations." : "Your Watch or Crew Commander adds the station's numbers here."}
        />
      ) : sections.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={`Nothing matches "${query.trim()}"`}
          action={<Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>}
        />
      ) : (
        // Two columns on a computer; a section never splits across them.
        <div className="gap-4 lg:columns-2">
        {sections.map((s) => (
          <section key={s.section.toLowerCase()} aria-label={s.section} className="mb-4 break-inside-avoid overflow-hidden rounded-2xl border bg-card shadow-card">
            <header className="flex items-center justify-between gap-2 border-b py-1 pl-4 pr-1.5">
              <h2 className="min-w-0 truncate py-1.5 text-sm font-semibold">
                {s.section}
                <span className="ml-2 text-xs font-normal text-muted-foreground">{s.lines.length}</span>
              </h2>
              {canEdit && (
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-label={`Add a number to ${s.section}`}
                    title="Add a number here"
                    onClick={() => setDraft({ ...EMPTY, section: s.section })}
                    className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Rename the ${s.section} section`}
                    title="Rename this section"
                    onClick={() => setRenaming(s.section)}
                    className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove the ${s.section} section`}
                    title="Remove this section"
                    onClick={() => askRemoveSection(s.section)}
                    className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground hover:bg-red-500/10 hover:text-destructive sm:h-8 sm:w-8"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </header>
            <ul className="divide-y">
              {s.lines.map((line) => (
                <li key={line.id} className="flex items-center gap-1 py-1.5 pl-4 pr-1.5">
                  {/* The number sits beside the name while it fits, and under it when there are several. */}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                    <div className="min-w-0 flex-[1_1_7rem] py-1">
                      <p className="break-words text-sm font-semibold">{line.name}</p>
                      {line.detail && <p className="break-words text-sm text-muted-foreground">{line.detail}</p>}
                      {line.note && <p className="mt-0.5 break-words text-xs text-muted-foreground">{line.note}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {splitNumbers(line.numbers).map((n, i) =>
                        n.tel ? (
                          <a
                            key={i}
                            href={`tel:${n.tel}`}
                            aria-label={`Call ${line.name} on ${n.text}`}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-soft px-3 text-sm font-semibold tabular-nums text-brand-strong transition-colors hover:bg-brand hover:text-brand-foreground sm:min-h-9"
                          >
                            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {n.text}
                          </a>
                        ) : (
                          <span
                            key={i}
                            title="A desk extension or local number"
                            className="inline-flex min-h-11 items-center px-3 text-sm font-medium tabular-nums sm:min-h-9"
                          >
                            {n.text}
                          </span>
                        ),
                      )}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Change ${line.name}`}
                      onClick={() => setDraft({ id: line.id, section: line.section, name: line.name, detail: line.detail ?? "", numbers: line.numbers, note: line.note ?? "" })}
                      className="grid h-11 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8 sm:w-8"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        </div>
      )}

      {lines.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Short numbers are desk extensions, for a station phone. {canEdit ? "Use the pencil on a line to change or remove it. The buttons on a heading add a number to that section, rename it or remove it." : "A Watch or Crew Commander keeps this page up to date."}
        </p>
      )}

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open) setDraft(null); }}>
        {/* web-design-ok: its title is in LineForm */}
        <DialogContent pinned className="sm:max-w-md">
          {shown && (
            <ContactForm
              start={shown}
              headings={headings}
              busy={save.isPending || remove.isPending}
              onSave={(d) => save.mutate(d)}
              onRemove={() => { const line = lines.find((l) => l.id === shown.id); if (line) askRemove(line); }}
              onClose={() => setDraft(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <RenameSection
        section={renaming}
        about="Its numbers stay as they are."
        busy={renameSection.isPending}
        onSave={(to) => renaming !== null && renameSection.mutate({ from: renaming, to })}
        onClose={() => setRenaming(null)}
      />
    </div>
  );
}

/** Add or change a number, or start a section with its first one. */
function ContactForm({ start, headings, busy, onSave, onRemove, onClose }: {
  start: Draft;
  headings: string[];
  busy: boolean;
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const set = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));
  const isNew = start.id === null;
  return (
    <LineForm
      title={start.newSection ? "New section" : isNew ? "Add a number" : "Change this number"}
      about={start.newSection ? "Name the section and give it its first number." : "Everyone who can open Contacts sees it."}
      valid={draft.section.trim() !== "" && draft.name.trim() !== "" && /\d/.test(draft.numbers)}
      busy={busy}
      yes={start.newSection ? "Add section" : isNew ? "Add number" : "Save"}
      onSave={() => onSave(draft)}
      onRemove={isNew ? undefined : onRemove}
      onClose={onClose}
    >
      <SectionField
        value={draft.section}
        onChange={(section) => set({ section })}
        headings={headings}
        starting={start.newSection}
        hint={isNew ? undefined : "Pick another section to move this number there."}
        placeholder="e.g. Control and staffing"
      />
      <Field label="Who or what">
        <Input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Control" maxLength={100} autoComplete="off" />
      </Field>
      <Field label="What it's for" optional>
        <Input value={draft.detail} onChange={(e) => set({ detail: e.target.value })} placeholder="e.g. Property manager" maxLength={120} autoComplete="off" />
      </Field>
      {/* The full keyboard, not the phone pad: an iPhone's has no "/". */}
      <Field label="Number" hint="More than one? Put a / between them.">
        <Input value={draft.numbers} onChange={(e) => set({ numbers: e.target.value })} placeholder="e.g. 3999 / 0141 000 0000" maxLength={200} autoComplete="off" />
      </Field>
      <Field label="Note" optional>
        <Input value={draft.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. Office hours only" maxLength={300} autoComplete="off" />
      </Field>
    </LineForm>
  );
}
