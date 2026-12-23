// How someone last left a page (People's filters and columns), kept for next
// time (John, 23 Dec 2026: "it should auto save to your preference"). There
// are two copies: one on this device, there at once and with no signal, and
// one on their account, so it's the same on any computer or phone and a
// browser that forgets when it closes doesn't lose it. The newest wins.
// A page uses it through usePageSettings (lib/usePageSettings.ts).

/** One of the two copies. */
export interface Copy<T> {
  value: T;
  /** When it was last changed: by the hub's clock once it's on the account, by this device's until then. "" for one from before this was written down. */
  at: string;
  /** Changed here, and not on the account yet. */
  unsent?: boolean;
}

/** Where it's kept on this device: per person, so two commanders sharing the office computer each get their own. */
export const settingsKey = (name: string, userId: string | undefined) => `${name}:${userId ?? "anon"}`;

/** A copy as it was stored, tidied by the page's own `read`. Null when there's none, or it makes no sense. */
export function readCopy<T>(raw: string | null | undefined, read: (value: unknown) => T | null): Copy<T> | null {
  if (!raw) return null;
  let o: { value?: unknown; at?: unknown; unsent?: unknown } | null;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  // People's filters used to be stored on their own, and only on the device.
  const older = !("value" in o);
  const value = read(older ? o : o.value);
  if (value === null) return null;
  return older ? { value, at: "" } : { value, at: typeof o.at === "string" ? o.at : "", ...(o.unsent === true && { unsent: true }) };
}

/** The account's copy, from everything it keeps. */
export function fromAccount<T>(settings: { name: string; value: string; at: string }[] | undefined, name: string, read: (value: unknown) => T | null): Copy<T> | null {
  const s = settings?.find((x) => x.name === name);
  if (!s) return null;
  try {
    const value = read(JSON.parse(s.value));
    return value === null ? null : { value, at: s.at };
  } catch { return null; }
}

/** Which copy to open on. */
export function newest<T>(here: Copy<T> | null, account: Copy<T> | null): Copy<T> | null {
  if (!here || !account) return here ?? account;
  return account.at > here.at ? account : here;
}

/** A change made here now. Never dated before the copy it replaces, in case this device's clock is slow. */
export function changedNow<T>(value: T, before: Copy<T> | null, now: Date): Copy<T> {
  const at = now.toISOString();
  return { value, at: before && before.at > at ? before.at : at, unsent: true };
}

/** This device's copy once the account has `sent`: that, unless something has been changed since and is still waiting to go. */
export function afterSending<T>(here: Copy<T> | null, sent: string, at: string): Copy<T> {
  if (here?.unsent && JSON.stringify(here.value) !== sent) return { ...here, at: here.at > at ? here.at : at };
  return { value: JSON.parse(sent), at };
}

interface Job { next?: string; busy: boolean; timer?: ReturnType<typeof setTimeout> }
const jobs = new Map<string, Job>();

/**
 * Sends a change to the account shortly after the last tap, whether or not the
 * page is still open. One at a time, so an older change can never land on top
 * of a newer one. With no signal it stays marked `unsent` on the device, and
 * goes the next time the page is opened.
 */
export function sendSoon(key: string, value: string, post: (value: string) => Promise<string>, sent: (value: string, at: string) => void, wait = 400): void {
  const job = jobs.get(key) ?? { busy: false };
  jobs.set(key, job);
  job.next = value;
  clearTimeout(job.timer);
  job.timer = setTimeout(async () => {
    if (job.busy) return; // the one on its way sends the newest when it's done
    job.busy = true;
    try {
      while (job.next !== undefined) {
        const going = job.next;
        job.next = undefined;
        sent(going, await post(going));
      }
    } catch { /* no signal */ } finally {
      job.busy = false;
    }
  }, wait);
}

// ── Until the hub is closed ─────────────────────────────────────────────────
// A search is for now, not a preference: it's still there when you come back
// from someone's page, and gone tomorrow.

export function untilClosed(key: string): string {
  try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; }
}
export function keepUntilClosed(key: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* private window: it just won't be there when you come back */ }
}
