import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import backend from "@/lib/backend";
import { inTurn } from "@/lib/inTurn";
import { boxBack, boxChange, lineBack, lineChange, patchCachedTask, type CardChange, type TickedCard } from "@/lib/ticks";
import { linesOf } from "~backend/lib/routine";
import type { task } from "~backend/client";

const TICKS = ["ticks"];
/** How many have been pressed, on any page. */
let pressed = 0;

/**
 * A card as the server has it. Two ticks sent at once can come back in either
 * order, so only one that was `alone` is sure to have every tick made here.
 */
export type Saved = task.Task & { alone: boolean };

interface Press {
  id: number;
  /** The line, or none for the card's own box. */
  line?: string;
  send: { ticks?: task.ChecklistTick[]; status?: string };
  /** How the card looks while it's being saved, and what's put back if it can't be. */
  show: (card: TickedCard) => CardChange;
  back: (card: TickedCard) => CardChange;
  /** The last tick finishes a card: said once it's saved, with a way back. */
  undo?: { title: string; press: () => void };
}

/**
 * Ticks a card's lines, or a card with no lines. It shows at once in every list
 * the card is in, and only what's pressed is sent (lib/ticks, lib/inTurn). Each
 * gives back the card as saved, or null if it wasn't, which has been said by then.
 */
export function useTicks() {
  const { user } = useAuth();
  const { toast } = useToast();
  const client = useQueryClient();
  /** No other is on its way. */
  const lastOne = () => client.isMutating({ mutationKey: TICKS }) === 1;

  const { mutateAsync } = useMutation({
    mutationKey: TICKS,
    // With no signal it's tried, comes off again and says so. Left to wait for
    // one, a tick would look saved, and be lost if the hub was closed first.
    networkMode: "always",
    mutationFn: async ({ id, line, send }: Press): Promise<Saved> => {
      const press = ++pressed;
      const first = lastOne();
      const saved = await inTurn(id, line, () => backend.task.update(id, send as Parameters<typeof backend.task.update>[1]));
      return { ...saved, alone: first && press === pressed };
    },
    onMutate: ({ id, show }) => {
      void client.cancelQueries({ queryKey: ["tasks"] });
      patchCachedTask(client, id, show);
    },
    onSuccess: (saved, { id, undo }) => {
      if (saved.alone) patchCachedTask(client, id, () => ({ checklist: linesOf(saved.checklist), status: saved.status }));
      if (!undo || saved.status !== "Done") return;
      toast({
        duration: 10_000, // long enough to reach Undo
        title: "All ticked, so it's in Done",
        description: undo.title,
        action: <ToastAction altText="Undo" onClick={undo.press}>Undo</ToastAction>,
      });
    },
    onError: (err: Error, { id, back }) => {
      patchCachedTask(client, id, back);
      toast({ title: "That tick wasn't saved", description: err.message || "Check your connection and try again.", variant: "destructive" });
    },
    onSettled: () => {
      if (lastOne()) void client.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  const press = (p: Press): Promise<Saved | null> => mutateAsync(p).catch(() => null);

  const who = { id: user?.id, name: user?.name };
  const line = (was: TickedCard, label: string, done: boolean, status?: string): Promise<Saved | null> => press({
    id: was.id,
    line: label,
    send: { ticks: [{ label, done }], ...(status && { status }) },
    show: (card) => ({ ...lineChange(card, label, done, who), ...(status && { status }) }),
    back: (card) => lineBack(card, was, label),
    undo: done && was.status !== "Done"
      ? {
          title: was.title,
          press: () => void line({ ...was, ...lineChange(was, label, true, who), status: "Done" }, label, false, was.status),
        }
      : undefined,
  });

  return {
    /** One line of a card's list. */
    tickLine: (card: TickedCard, label: string, done: boolean) => line(card, label, done),
    /** The one box on a card with no lines. Unticked, it's back in To Do, or for Undo in the column it came from. */
    tickCard: (card: TickedCard, done: boolean, from = "NotStarted") => {
      const status = done ? "Done" : from;
      return press({ id: card.id, send: { status }, show: () => boxChange(status, who), back: () => boxBack(card) });
    },
  };
}
