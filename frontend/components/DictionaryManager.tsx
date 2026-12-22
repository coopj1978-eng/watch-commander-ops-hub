import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import type { DictionaryType } from "~backend/dictionary/types";
import { useBackend, useIsWC } from "@/lib/rbac";
import { useConfirm } from "@/components/ConfirmBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { ukDate } from "@/lib/ukDate";

const LISTS: Record<DictionaryType, { title: string; one: string }> = {
  skill: { title: "Skills", one: "skill" },
  cert: { title: "Certificates", one: "certificate" },
};

/** Admin → Skills & certs: the names that can go on a firefighter's profile. */
export function DictionariesManager() {
  const isWC = useIsWC();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        The names to pick from on a firefighter's profile.{!isWC && " Only a Watch Commander can change them."}
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <NameList type="skill" canEdit={isWC} />
        <NameList type="cert" canEdit={isWC} />
      </div>
    </div>
  );
}

function NameList({ type, canEdit }: { type: DictionaryType; canEdit: boolean }) {
  const backend = useBackend();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const { title, one } = LISTS[type];
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const { data: names, isError, refetch } = useQuery({
    queryKey: ["dictionaries", type],
    queryFn: async () => (await backend.dictionary.list({ type })).items,
  });

  // The server writes each change to the activity log.
  const saved = (words: string) => {
    toast({ title: words });
    queryClient.invalidateQueries({ queryKey: ["dictionaries", type] });
    queryClient.invalidateQueries({ queryKey: ["settings"] });
  };
  const failed = (e: unknown) =>
    toast({ title: "That didn't save", description: e instanceof Error ? e.message : "Check your connection and try again.", variant: "destructive" });

  const add = useMutation({
    mutationFn: (value: string) => backend.dictionary.create({ type, value }),
    onSuccess: (made) => { saved(`${made.value} added`); setNewName(""); },
    onError: failed,
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => backend.dictionary.update(id, { value: name }),
    onSuccess: () => { saved("Name changed"); setEditing(null); },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: ({ id }: { id: number; name: string }) => backend.dictionary.deleteDictionary(id),
    onSuccess: (_r, { name }) => saved(`${name} deleted`),
    onError: failed,
  });

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="flex items-baseline justify-between gap-3 px-4 py-4 sm:px-5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {names && <span className="text-xs tabular-nums text-muted-foreground">{names.length}</span>}
      </header>

      {canEdit && (
        <form
          className="flex gap-2 border-t border-border/60 px-4 py-3 sm:px-5"
          onSubmit={(e) => { e.preventDefault(); if (newName.trim()) add.mutate(newName.trim()); }}
        >
          <Input aria-label={`New ${one}`} placeholder={`New ${one}`} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button type="submit" variant="outline" disabled={!newName.trim() || add.isPending}>
            {add.isPending && <Loader2 className="animate-spin" />}Add
          </Button>
        </form>
      )}

      {isError ? (
        <p className="border-t border-border/60 px-4 py-6 text-center text-sm text-muted-foreground">
          The list didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
        </p>
      ) : !names ? (
        <div className="space-y-2 border-t border-border/60 p-4">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
      ) : names.length === 0 ? (
        <p className="border-t border-border/60 px-4 py-6 text-center text-sm text-muted-foreground">None yet.</p>
      ) : (
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {names.map((item) => (
            <li key={item.id} className="flex min-h-12 items-center gap-2 py-1.5 pl-4 pr-2 sm:pl-5 sm:pr-3">
              {editing?.id === item.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-2"
                  onSubmit={(e) => { e.preventDefault(); if (editing.name.trim()) rename.mutate({ id: item.id, name: editing.name.trim() }); }}
                >
                  <Input
                    autoFocus
                    aria-label={`New name for ${item.value}`}
                    value={editing.name}
                    onChange={(e) => setEditing({ id: item.id, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }}
                  />
                  <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button type="submit" disabled={!editing.name.trim() || editing.name.trim() === item.value || rename.isPending}>Save</Button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-sm" title={`Added ${ukDate(item.created_at)}`}>{item.value}</span>
                  {!item.active && <Badge variant="outline">Not in use</Badge>}
                  {canEdit && (
                    <span className="flex shrink-0">
                      <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`Rename ${item.value}`} onClick={() => setEditing({ id: item.id, name: item.value })}><Pencil /></Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Delete ${item.value}`}
                        disabled={remove.isPending}
                        onClick={async () => {
                          if (await confirm({ title: `Delete “${item.value}”?`, body: "It may still be on someone's profile.", yes: "Delete" })) {
                            remove.mutate({ id: item.id, name: item.value });
                          }
                        }}
                      ><Trash2 /></Button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
