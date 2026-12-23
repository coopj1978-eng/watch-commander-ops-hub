import { useEffect, useState, useSyncExternalStore } from "react";
import { notifyManager, useQueryClient, type QueryClient } from "@tanstack/react-query";

// When something doesn't load (Dec 2026). Phones lose signal in appliance
// bays and basements, and a page must never read as "none", "all done" or
// "nobody" because an answer didn't arrive, or drop what it was showing
// because a later refresh failed. So:
//  - a list, count or board with nothing to show asks `didntLoad(query)`
//    before it says there's nothing, and shows <DidntLoad>. (A query's own
//    `isError` is also true when only a refresh failed and what's on screen is
//    still good.)
//  - whatever doesn't say so itself is covered by the bar under the top bar
//    (components/OfflineBar.tsx), which also says when a page is out of date.
//    A query the page is whole without (the weather, the menu's counts) is
//    marked `meta: { extra: true }`.

/** What useQuery gives back, as far as this goes. */
export interface Asked {
  data: unknown;
  isError: boolean;
  isFetching: boolean;
  errorUpdateCount: number;
  refetch: () => unknown;
}

/** One of these has nothing to show because it didn't arrive. Stays true while it's asked again, so the words don't come and go with every try. */
export const didntLoad = (...asked: Asked[]): boolean =>
  asked.some((q) => q.data === undefined && q.errorUpdateCount > 0 && (q.isError || q.isFetching));

/** No signal, or the hub was in trouble. "That isn't yours to see" and "it isn't there" are answers. */
export function noAnswer(error: unknown): boolean {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status !== "number" || status >= 500 || status === 408 || status === 429;
}

/** The hub's "no" (it's gone, or it isn't theirs to see) when that's why there's nothing to show. Remembered while it's asked again. */
export function useRefusal(q: Asked & { error: Error | null }): Error | null {
  const [last, setLast] = useState<Error | null>(null);
  if (q.error && q.error !== last) setLast(q.error);
  return last && didntLoad(q) && !noAnswer(last) ? last : null;
}

/** A query in the cache, as far as this goes. */
interface Kept {
  state: { status: string; fetchStatus: string; data: unknown; error: unknown; errorUpdateCount: number; dataUpdatedAt: number };
  observers: { options: { enabled?: unknown; meta?: Record<string, unknown> } }[];
}

/** Those that were answered with a refusal the last time they were asked. */
const refused = new WeakSet<object>();

/** Something on the page is waiting for it, and the last time it was asked nothing came back. */
function unanswered(q: Kept): boolean {
  if (!q.observers.some((o) => o.options.enabled !== false && !o.options.meta?.extra)) return false;
  const { status, fetchStatus, data, error, errorUpdateCount } = q.state;
  if (status === "error") return noAnswer(error);
  return data === undefined && errorUpdateCount > 0 && fetchStatus === "fetching" && !refused.has(q);
}

/** How old something may be before the page says so: the same five minutes the hub keeps things for. */
const OLD_MS = 5 * 60_000;

/** What's missing from the page, and since when what's on it hasn't been brought up to date. */
export function loadTrouble(queries: Kept[], now: number): { missing: boolean; oldSince: number | null; trying: boolean } {
  let missing = false;
  let oldSince: number | null = null;
  let trying = false;
  for (const q of queries) {
    if (!unanswered(q)) continue;
    trying ||= q.state.fetchStatus === "fetching";
    if (q.state.data === undefined) missing = true;
    else if (now - q.state.dataUpdatedAt > OLD_MS) oldSince = Math.min(oldSince ?? Infinity, q.state.dataUpdatedAt);
  }
  return { missing, oldSince, trying };
}

/** Ask again for everything on the page that didn't arrive. */
export const askAgain = (client: QueryClient) =>
  void client.refetchQueries({ type: "active", predicate: (q) => unanswered(q as unknown as Kept) });

// How many places on the page say it for themselves, so the bar needn't.
let saying = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** For a part of a page that says it didn't load and has a "Try again" (which asks for everything): the bar leaves it to say so. */
export function useSaysSo() {
  useEffect(() => {
    saying += 1;
    changed();
    return () => { saying -= 1; changed(); };
  }, []);
}

/** What the bar has to say: something's missing that nothing on the page owns up to, or what's here is old. */
export function useLoadTrouble(): { missing: boolean; oldSince: number | null; trying: boolean } {
  const cache = useQueryClient().getQueryCache();
  // One word, so the bar is only drawn again when what it says changes.
  const word = useSyncExternalStore(
    (redraw) => {
      const soon = notifyManager.batchCalls(redraw);
      const stop = cache.subscribe((e) => {
        if (e.type === "updated" && e.action.type === "error") {
          if (noAnswer(e.action.error)) refused.delete(e.query);
          else refused.add(e.query);
        }
        soon();
      });
      listeners.add(redraw);
      return () => { stop(); listeners.delete(redraw); };
    },
    () => {
      const t = loadTrouble(cache.getAll() as unknown as Kept[], Date.now());
      return [t.missing && saying === 0 ? "missing" : "", t.oldSince ?? "", t.trying ? "trying" : ""].join("|");
    },
  );
  const [missing, oldSince, trying] = word.split("|");
  return { missing: !!missing, oldSince: oldSince ? Number(oldSince) : null, trying: !!trying };
}
