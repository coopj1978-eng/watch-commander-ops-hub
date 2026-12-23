import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { assistant } from "@/client";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";

const DOCUMENTS_KEY = ["policies"];
const NOTES_KEY = ["assistant-knowledge"];

/** Everything in Library → Documents: one copy for the page and for Home's "to read and confirm". */
export const useDocuments = () =>
  useQuery({ queryKey: DOCUMENTS_KEY, queryFn: () => backend.policy.list({ limit: 1000 }) });

const notesOf = (all: { notes: assistant.KnowledgeNote[] }) => all.notes;

/** The notes you've saved from the assistant's chats (nobody else's are given). For WCs, CCs and admins: anyone else is told no. */
export const useSavedNotes = (enabled: boolean, more: { staleTime?: number } = {}) =>
  useQuery({ queryKey: NOTES_KEY, queryFn: () => backend.assistant.getKnowledge(), enabled, select: notesOf, ...more });

/** After a file or a note is added, read or taken off. */
export function refreshLibrary(client: QueryClient) {
  void client.invalidateQueries({ queryKey: DOCUMENTS_KEY });
  void client.invalidateQueries({ queryKey: NOTES_KEY });
}

/** Has the assistant read whatever it hasn't yet, and says how far it's got. Quietly: right after an upload, when the list says it all. */
export function useReadNew() {
  const client = useQueryClient();
  const { toast } = useToast();
  const [progress, setProgress] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (_: { quietly: boolean }) => {
      let done = 0, problems = 0;
      // The hub reads a few at a time.
      for (let i = 0; i < 40; i++) {
        const r = await backend.assistant.readNewDocuments();
        done += r.read.length;
        problems += r.read.filter((x) => x.error).length;
        setProgress(r.remaining ? `${done} read, ${r.remaining} to go…` : null);
        refreshLibrary(client);
        if (!r.remaining || !r.read.length) break;
      }
      return { done, problems };
    },
    onSuccess: ({ done, problems }, { quietly }) => {
      if (quietly) return;
      toast({
        variant: problems ? "warning" : done ? "default" : "info",
        title: done ? `Read ${done} document${done === 1 ? "" : "s"}` : "Nothing new to read",
        description: problems ? `${problems} couldn't be read. The list says why.` : undefined,
      });
    },
    onError: (e: Error, { quietly }) => {
      if (!quietly) toast({ title: "Couldn't read the documents", description: e.message, variant: "destructive" });
    },
    onSettled: () => setProgress(null),
  });
  return { reading: run.isPending, progress, readNew: run.mutate };
}
