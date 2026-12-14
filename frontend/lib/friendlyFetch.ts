/**
 * When the phone can't reach the hub (no signal, the app put in the
 * background mid-request), the browser only says "Failed to fetch" (Chrome)
 * or "Load failed" (Safari), and that's what the toast showed. Say what it
 * means instead. A cancelled request (AbortError) is passed on as it is.
 */
export const OFFLINE_MESSAGE = "Couldn't reach the Station Hub. Check your signal and try again.";

export function friendlyFetch(base: typeof fetch): typeof fetch {
  return async (input, init) => {
    try {
      return await base(input, init);
    } catch (err) {
      if (err instanceof TypeError) throw new Error(OFFLINE_MESSAGE);
      throw err;
    }
  };
}
