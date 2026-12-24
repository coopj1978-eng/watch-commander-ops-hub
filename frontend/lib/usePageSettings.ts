import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useBackend } from "@/lib/rbac";
import type { PageSettingName } from "~backend/lib/pageSettings";
import { afterSending, changedNow, fromAccount, keepUntilClosed, settingsKey, newest, readCopy, sendSoon, untilClosed, type Copy } from "@/lib/pageSettings";

/** How long a page waits to hear how someone left it, on a device that has nothing of its own to open on. */
const LONGEST_WAIT_MS = 2000;

/**
 * How this person last left a page, on any computer or phone: `value` (null
 * until they've changed something), `keep` to change it, and `ready` once
 * there's no more to wait for. `read` tidies a stored copy (defined outside
 * the component, so it stays the same one). `link` is what the address itself
 * asks for: it wins for this visit, and isn't kept until something's changed.
 */
export function usePageSettings<T>(name: PageSettingName, read: (value: unknown) => T | null, link: T | null = null) {
  const backend = useBackend();
  const { user } = useAuth();
  const key = settingsKey(name, user?.id);

  const here = useCallback((): Copy<T> | null => {
    try { return readCopy(localStorage.getItem(key), read); } catch { return null; }
  }, [key, read]);
  const store = useCallback((copy: Copy<T>) => {
    try { localStorage.setItem(key, JSON.stringify(copy)); } catch { /* private window: the account still has it */ }
  }, [key]);

  // Going back or refreshing, the address only says how this device left it: that's not a link.
  const [asked] = useState(() => (link && JSON.stringify(link) !== JSON.stringify(here()?.value) ? link : null));
  const [changed, setChanged] = useState<T | null>(null);

  // One question for everything the account keeps, asked each time a page that uses it opens.
  const account = useQuery({
    queryKey: ["my-settings", user?.id],
    queryFn: () => backend.user.pageSettings(),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { extra: true },
  });
  const theirs = useMemo(() => fromAccount(account.data?.settings, name, read), [account.data, name, read]);
  const opening = useMemo(() => newest(here(), theirs), [here, theirs]);

  const send = useCallback((value: T) => {
    sendSoon(
      key,
      JSON.stringify(value),
      async (going) => (await backend.user.keepPageSetting({ name, value: going })).at,
      (sent, at) => store(afterSending(here(), sent, at)),
    );
  }, [backend, here, key, name, store]);

  // The account's is newer: this device has it too from now on. Or this one's
  // is, and never got there: it goes now. Once something's been changed here,
  // `keep` sees to both.
  useEffect(() => {
    if (!opening || changed !== null) return;
    if (opening === theirs) store(opening);
    else if (opening.unsent) send(opening.value);
  }, [opening, theirs, changed, send, store]);

  const keep = useCallback((value: T) => {
    setChanged(value);
    store(changedNow(value, here(), new Date()));
    send(value);
  }, [here, send, store]);

  const value = changed ?? asked ?? opening?.value ?? null;
  const [waited, setWaited] = useState(false);
  const ready = value !== null || account.isFetched || waited;
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setWaited(true), LONGEST_WAIT_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  return { value, keep, ready };
}

/** A search box: still filled in when you come back to the page, empty once the hub's been closed. `fresh` starts it empty, for a link that says what to show. */
export function useKeptSearch(name: string, fresh = false) {
  const { user } = useAuth();
  const key = settingsKey(name, user?.id);
  const [search, setSearch] = useState(() => (fresh ? "" : untilClosed(key)));
  useEffect(() => keepUntilClosed(key, search), [key, search]);
  return [search, setSearch] as const;
}
