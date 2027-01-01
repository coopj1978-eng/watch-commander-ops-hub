import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { crewing } from "@/client";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import backend from "@/lib/backend";
import { noAnswer } from "@/lib/loads";
import type { SheetShift } from "@/lib/rollCall";
import { crewSheetKey, refreshCrew } from "@/lib/useCrewSheet";

interface Ask {
  shift: SheetShift;
  /** What was pressed, so that's what shows it's being saved. The first word is the panel it's in. */
  key: string;
  /** The change or, for a tick, how to work it out from the sheet when its turn comes. */
  change: crewing.CrewChange | ((now?: crewing.CrewSheet) => crewing.CrewChange);
}

/** What to say once a change is saved, and how to take it back. */
interface Words {
  said: string;
  also?: string;
  undo: crewing.CrewChange;
}
interface Done extends Words {
  shift: SheetShift;
  /** The one before it, if that didn't go in. */
  missed?: Missed | null;
}
interface Missed {
  key: string;
  what: "saved" | "undone";
  why: string;
  /** When that was said. */
  at: number;
}

const UNDO = "undo";
/** Long enough to have been read. */
const READ_MS = 5_000;
const panelOf = (key: string) => key.split(" ")[0];

// The last change sent from this phone. The next waits for it to be over, so
// none is lost when two things are pressed quickly, and an older answer never
// takes the place of a newer one.
let last: Promise<unknown> = Promise.resolve();

/**
 * Changes a shift's crew from the roll call sheet. Each change is saved in one
 * go and the sheet as it is after it comes straight back, with how to undo it.
 * If somebody else got there first the server stops it and says who's there.
 */
export function useCrewChange(panelOpen: boolean) {
  const client = useQueryClient();
  const { toast } = useToast();
  const [saving, setSaving] = useState<string[]>([]);
  // A message can't be pressed with a panel over the page, and it would cover the panel's heading: it waits.
  const waiting = useRef<Done | null>(null);
  const open = useRef(panelOpen);
  const missed = useRef<Missed | null>(null);
  /**
   * There's only ever one message up. If the last one said something didn't go in, and it can't have been read yet, the next says so too.
   * Not in the same panel: there it's been tried again.
   */
  const unread = (key: string) => {
    const it = missed.current;
    missed.current = null;
    return it && panelOf(it.key) !== panelOf(key) && performance.now() - it.at < READ_MS ? it : null;
  };

  /** With no signal it fails at once and says so, and isn't left looking saved. */
  const send = async ({ shift, key, change }: Ask): Promise<crewing.ChangeCrewResponse> => {
    const sheetKey = crewSheetKey(shift);
    setSaving((keys) => [...keys, key]);
    const mine = last.then(async () => {
      const what = typeof change === "function" ? change(client.getQueryData(sheetKey)) : change;
      const done = await backend.crewing.change({ watch: shift.watch, shift_date: shift.date, shift_type: shift.label, ...what });
      await client.cancelQueries({ queryKey: sheetKey }); // one asked for before this was saved would put it back
      client.setQueryData(sheetKey, done.sheet);
      refreshCrew(client, sheetKey);
      return done;
    });
    last = mine.catch(() => {});
    try {
      return await mine;
    } finally {
      setSaving((keys) => keys.filter((k) => k !== key));
    }
  };

  const failed = (e: unknown, ask: Ask) => {
    const undoing = ask.key === UNDO;
    const lost = noAnswer(e);
    if (!lost) refreshCrew(client); // the sheet's out of date
    const before = unread(ask.key);
    const it: Missed = { key: ask.key, what: undoing ? "undone" : "saved", why: (e as Error).message || "Check your connection and try again.", at: performance.now() };
    missed.current = it;
    toast({
      title: `It wasn't ${it.what}`,
      description: [it.why, before && `The change before it wasn't ${before.what} either.`].filter(Boolean).join(" "),
      variant: "destructive",
      // The message with Undo on it has gone by now.
      ...(undoing && lost && { duration: 10_000, action: <ToastAction altText="Try again" onClick={() => undo(ask)}>Try again</ToastAction> }),
    });
  };

  const undo = (ask: Ask): void => {
    send(ask).then(
      () => {
        missed.current = null;
        if (!open.current) toast({ title: "Put back as it was" });
      },
      (e) => failed(e, ask),
    );
  };

  const sayNow = ({ shift, said, also, undo: change, missed: before }: Done) => {
    const canUndo = Object.keys(change).length > 0;
    toast({
      title: said,
      description: [also, before && `The change before it wasn't ${before.what}. ${before.why}`].filter(Boolean).join(". ") || undefined,
      variant: before ? "warning" : undefined,
      duration: 10_000, // long enough to reach Undo
      action: canUndo ? <ToastAction altText="Undo" onClick={() => undo({ shift, key: UNDO, change })}>Undo</ToastAction> : undefined,
    });
  };

  /** Once no panel's open. Only the last one is said. */
  const say = (done: Done) => {
    if (open.current) waiting.current = done;
    else sayNow(done);
  };

  useEffect(() => {
    open.current = panelOpen;
    return () => {
      // It's closed, or they've gone to another page.
      open.current = false;
      if (waiting.current) sayNow(waiting.current);
      waiting.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen]);

  return {
    /** The keys of whatever's being saved, or waiting its turn to be. */
    saving,
    /**
     * The sheet after the change, and how to undo it. What's to be said about it, if anything, is worked out once it's saved.
     * If it wasn't, that's been said by then: "stopped" is the hub saying no, "unsaved" is nothing coming back.
     */
    save: async (shift: SheetShift, key: string, change: Ask["change"], words?: (done: crewing.ChangeCrewResponse) => Words): Promise<crewing.ChangeCrewResponse | "stopped" | "unsaved"> => {
      const ask = { shift, key, change };
      // What was going to be said about the press before this one: its Undo on its own would leave this one in.
      const held = waiting.current;
      if (words) waiting.current = null;
      let done: crewing.ChangeCrewResponse;
      try {
        done = await send(ask);
      } catch (e) {
        failed(e, ask);
        if (!noAnswer(e)) return "stopped";
        if (words && open.current) waiting.current ??= held;
        return "unsaved";
      }
      const before = unread(key);
      if (words) say({ shift, ...words(done), missed: before ?? held?.missed });
      else missed.current = before; // nothing's said about a tick
      return done;
    },
  };
}

export type CrewChanging = ReturnType<typeof useCrewChange>;
