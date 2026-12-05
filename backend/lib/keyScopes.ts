/**
 * Helper keys (John, Dec 2026: "so that you can carry out these head for
 * heads and delete things that I ask you to"). A key someone makes in
 * Settings works like their own login — with their rights — but only in the
 * areas they ticked when they made it, and only until it runs out. Everything
 * else is refused (auth/keyScope.ts checks every request). A key can never
 * make, list or remove keys, change a password, or touch user accounts.
 * No Encore imports, so it can be unit-tested directly.
 */

export const KEY_SCOPES = {
  calendar: {
    label: "Calendar entries",
    hint: "Add, change and remove entries in the calendar, as you can.",
    services: ["calendar"],
  },
  bookings: {
    label: "Bookings — H4H, flexi, TOIL, orange days",
    hint: "Book, change and remove Head for Heads, flexi days, TOIL and orange or purple days, as you can.",
    services: ["shift_adjustments", "h4h", "toil"],
  },
  // John, Dec 2026: "allow the key to be in the admin area and have full
  // access". Everything its owner can do, Admin included — except the NEVER
  // list below, which stops a leaked key keeping itself alive or taking over
  // someone else's account.
  full: {
    label: "Full access — everything you can do, Admin included",
    hint: "People, Admin, tasks, sickness — the lot. Not keys, passwords or sign-in links.",
    services: ["*"],
  },
} as const;

export type KeyScope = keyof typeof KEY_SCOPES;
export const SCOPE_NAMES = Object.keys(KEY_SCOPES) as KeyScope[];

/** What any key may read, to know whose key it is and find people by name. */
const ALWAYS = new Set(["user.get", "user.listBasic"]);

/**
 * What no key may ever do, whatever it was given: make, change or remove keys
 * (so a leaked one can't keep itself alive), and anything that signs someone
 * in — passwords, invite and reset links — so it can't take over an account.
 */
const NEVER = new Set([
  "calendar.createKey", "calendar.listKeys", "calendar.revokeKey", "calendar.updateKey",
  "admin.getInviteLink", "admin.getPasswordResetLink",
]);
const NEVER_SERVICES = new Set(["localauth"]);

/** May a key with these scopes call this endpoint (`service.endpoint`)? */
export function keyMayCall(scopes: readonly string[] | null | undefined, service: string, endpoint: string): boolean {
  const name = `${service}.${endpoint}`;
  if (NEVER.has(name) || NEVER_SERVICES.has(service)) return false;
  if (ALWAYS.has(name)) return true;
  return (scopes ?? []).some((s) => {
    const services = (KEY_SCOPES as Record<string, { services: readonly string[] }>)[s]?.services ?? [];
    return services.includes("*") || services.includes(service);
  });
}

/** The scopes asked for, tidied: known ones only, no repeats. Throws when there are none. */
export function cleanScopes(asked: unknown): KeyScope[] {
  const list = Array.isArray(asked) ? asked : [];
  const out = SCOPE_NAMES.filter((s) => list.includes(s));
  if (out.length === 0) throw new Error("Tick at least one thing the key may do.");
  return out;
}

/** How long a key lasts: 7, 30 or 90 days (30 when not said). */
export const KEY_DAYS = [7, 30, 90] as const;
export function keyExpiry(days: unknown, now: Date = new Date()): Date {
  const d = (KEY_DAYS as readonly number[]).includes(Number(days)) ? Number(days) : 30;
  return new Date(now.getTime() + d * 86_400_000);
}
