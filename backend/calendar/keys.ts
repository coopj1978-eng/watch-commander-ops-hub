import { api, APIError, Header, Query } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import type { CalendarEvent } from "./types";
import { cleanKeyEntry, hashCalendarKey, keyHint, looksLikeKey, newCalendarKey } from "../lib/calendarKeys";
import { cleanScopes, keyExpiry } from "../lib/keyScopes";

// Helper keys (John, Dec 2026): "when I send you the date and time from my
// Outlook, put it in the hub under my calendar", then "head for heads … and
// delete things that I ask you to". Someone makes a key in Settings, ticks
// what it may do (lib/keyScopes.ts) and hands it to their helper (Claude).
// Sent in the X-Hub-Key header, it works like their login in those areas
// only, until it runs out (auth/auth.ts, auth/keyScope.ts). The
// /calendar/by-key endpoints below are a simple way to add personal entries.
// Only a hash of the key is kept.

const MAX_KEYS = 5;

export interface CalendarKeyInfo {
  id: number;
  name: string;
  /** The key's last four characters. */
  hint: string;
  created_at: Date;
  last_used_at?: Date | null;
  /** What it may do: "calendar", "bookings". */
  scopes: string[];
  /** When it stops working. */
  expires_at?: Date | null;
}

// ─── Your keys (signed in) ───────────────────────────────────────────────────

interface CreateKeyRequest {
  /** What it's for, e.g. "Claude". */
  name?: string;
  /** What it may do (lib/keyScopes.ts): "calendar", "bookings". Default: calendar. */
  scopes?: string[];
  /** How long it lasts: 7, 30 or 90 days (default 30). */
  days?: number;
}

interface CreateKeyResponse {
  key: CalendarKeyInfo;
  /** The key itself — shown this once, never again. */
  secret: string;
}

export const createKey = api<CreateKeyRequest, CreateKeyResponse>(
  { auth: true, expose: true, method: "POST", path: "/calendar/keys" },
  async ({ name, scopes, days }) => {
    const auth = getAuthData()!;
    if (auth.keyId) throw APIError.permissionDenied("A key can't make keys.");
    let allowed: string[];
    try { allowed = cleanScopes(scopes ?? ["calendar"]); }
    catch (e) { throw APIError.invalidArgument((e as Error).message); }
    const count = await db.rawQueryRow<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM calendar_keys WHERE user_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`, auth.userID
    );
    if ((count?.n ?? 0) >= MAX_KEYS) {
      throw APIError.resourceExhausted(`You have ${MAX_KEYS} keys already — remove one you don't use first.`);
    }
    const secret = newCalendarKey();
    const row = await db.rawQueryRow<CalendarKeyInfo>(
      `INSERT INTO calendar_keys (user_id, name, key_hash, key_hint, scopes, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, key_hint AS hint, created_at, last_used_at, scopes, expires_at`,
      auth.userID, (name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "Claude", hashCalendarKey(secret), keyHint(secret),
      allowed, keyExpiry(days)
    );
    if (!row) throw new Error("Couldn't make the key");
    await logActivity({ user_id: auth.userID, action: "calendar_key_created", entity_type: "calendar_key", entity_id: String(row.id), details: { name: row.name, scopes: row.scopes, expires_at: row.expires_at } });
    return { key: row, secret };
  }
);

interface ListKeysResponse {
  keys: CalendarKeyInfo[];
}

interface RevokeKeyRequest {
  id: number;
}

interface RevokeKeyResponse {
  revoked: boolean;
}

interface KeyDeleteResponse {
  deleted: boolean;
}

export const listKeys = api<void, ListKeysResponse>(
  { auth: true, expose: true, method: "GET", path: "/calendar/keys" },
  async () => {
    const auth = getAuthData()!;
    const keys = await db.rawQueryAll<CalendarKeyInfo>(
      `SELECT id, name, key_hint AS hint, created_at, last_used_at, scopes, expires_at FROM calendar_keys
       WHERE user_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at`,
      auth.userID
    );
    return { keys };
  }
);

interface UpdateKeyRequest {
  id: number;
  /** What it may do now (lib/keyScopes.ts): "calendar", "bookings", "full". */
  scopes?: string[];
  /** Start it again for 7, 30 or 90 days from now. */
  days?: number;
}

/** Change what a key may do (or give it longer) — signed in only; a key can't change keys. */
export const updateKey = api<UpdateKeyRequest, CalendarKeyInfo>(
  { auth: true, expose: true, method: "PATCH", path: "/calendar/keys/:id" },
  async ({ id, scopes, days }) => {
    const auth = getAuthData()!;
    if (auth.keyId) throw APIError.permissionDenied("A key can't change keys.");
    let allowed: string[] | null = null;
    if (scopes !== undefined) {
      try { allowed = cleanScopes(scopes); }
      catch (e) { throw APIError.invalidArgument((e as Error).message); }
    }
    const row = await db.rawQueryRow<CalendarKeyInfo>(
      `UPDATE calendar_keys
       SET scopes = COALESCE($3, scopes), expires_at = COALESCE($4, expires_at)
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
       RETURNING id, name, key_hint AS hint, created_at, last_used_at, scopes, expires_at`,
      id, auth.userID, allowed, days === undefined ? null : keyExpiry(days)
    );
    if (!row) throw APIError.notFound("key not found");
    await logActivity({ user_id: auth.userID, action: "calendar_key_changed", entity_type: "calendar_key", entity_id: String(id), details: { scopes: row.scopes, expires_at: row.expires_at } });
    return row;
  }
);

export const revokeKey = api<RevokeKeyRequest, RevokeKeyResponse>(
  { auth: true, expose: true, method: "POST", path: "/calendar/keys/:id/revoke" },
  async ({ id }) => {
    const auth = getAuthData()!;
    const row = await db.rawQueryRow<{ id: number }>(
      `UPDATE calendar_keys SET revoked_at = NOW() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id`,
      id, auth.userID
    );
    if (!row) throw APIError.notFound("key not found");
    await logActivity({ user_id: auth.userID, action: "calendar_key_revoked", entity_type: "calendar_key", entity_id: String(id), details: {} });
    return { revoked: true };
  }
);

// ─── With a key (not signed in) ──────────────────────────────────────────────

/** Whose key it is — a person still at the station with an active account. */
async function keyOwner(key: string | undefined): Promise<{ keyId: number; userId: string; name: string }> {
  if (!looksLikeKey(key)) throw APIError.unauthenticated("A calendar key is needed (X-Hub-Key).");
  const row = await db.rawQueryRow<{ key_id: number; user_id: string; name: string }>(
    `SELECT k.id AS key_id, u.id AS user_id, u.name
     FROM calendar_keys k JOIN users u ON u.id = k.user_id
     WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > NOW())
       AND 'calendar' = ANY(k.scopes) AND u.left_at IS NULL AND u.is_active = true`,
    hashCalendarKey(key)
  );
  if (!row) throw APIError.unauthenticated("That key isn't valid for the calendar — it may have been removed, run out, or not been given the calendar.");
  await db.rawExec(`UPDATE calendar_keys SET last_used_at = NOW() WHERE id = $1`, row.key_id);
  return { keyId: row.key_id, userId: row.user_id, name: row.name };
}

interface KeyListRequest {
  key?: Header<"X-Hub-Key">;
  /** From (ISO date or time). Default: today. */
  from?: Query<string>;
  /** To (ISO date or time). Default: 60 days after `from`. */
  to?: Query<string>;
}

interface KeyListResponse {
  /** The person the key belongs to. */
  owner: string;
  events: CalendarEvent[];
}

/** Their personal entries in a range — to check what's there before adding. */
export const keyListEvents = api<KeyListRequest, KeyListResponse>(
  { auth: false, expose: true, method: "GET", path: "/calendar/by-key/events" },
  async ({ key, from, to }) => {
    const owner = await keyOwner(key);
    const start = from ? new Date(from) : new Date(new Date().toISOString().slice(0, 10));
    const end = to ? new Date(to) : new Date(start.getTime() + 60 * 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw APIError.invalidArgument("from and to must be dates.");
    if (end.getTime() - start.getTime() > 400 * 86_400_000) throw APIError.invalidArgument("Ask for a year at most.");
    const events = await db.rawQueryAll<CalendarEvent>(
      `SELECT * FROM calendar_events
       WHERE calendar_visibility = 'personal' AND (user_id = $1 OR created_by = $1)
         AND cancelled_at IS NULL AND end_time >= $2 AND start_time < $3
       ORDER BY start_time`,
      owner.userId, start, end
    );
    return { owner: owner.name, events };
  }
);

interface KeyCreateRequest {
  key?: Header<"X-Hub-Key">;
  title: string;
  /** ISO date-time, e.g. "2026-12-23T09:00:00Z". */
  start_time: string;
  /** ISO date-time; defaults to the start. */
  end_time?: string;
  all_day?: boolean;
  location?: string;
  description?: string;
  /** "day" (07:00 on the day) | "day_before" | "hour"; left out for none. */
  reminder?: string;
}

/** Adds an entry to their personal calendar (only they see it). */
export const keyCreateEvent = api<KeyCreateRequest, CalendarEvent>(
  { auth: false, expose: true, method: "POST", path: "/calendar/by-key/events" },
  async ({ key, ...input }) => {
    const owner = await keyOwner(key);
    let entry;
    try { entry = cleanKeyEntry(input); }
    catch (e) { throw APIError.invalidArgument((e as Error).message); }
    const event = await db.rawQueryRow<CalendarEvent>(
      `INSERT INTO calendar_events
         (title, description, event_type, calendar_visibility, start_time, end_time, all_day,
          user_id, is_watch_event, location, created_by, reminder, added_by_key)
       VALUES ($1, $2, 'personal', 'personal', $3, $4, $5, $6, false, $7, $6, $8, $9)
       RETURNING *`,
      entry.title, entry.description, entry.start_time, entry.end_time, entry.all_day,
      owner.userId, entry.location, entry.reminder, owner.keyId
    );
    if (!event) throw new Error("Couldn't add the entry");
    await logActivity({
      user_id: owner.userId, action: "calendar_key_added_event", entity_type: "calendar_event",
      entity_id: String(event.id), details: { title: event.title, start_time: event.start_time, key_id: owner.keyId },
    });
    return event;
  }
);

interface KeyDeleteRequest {
  key?: Header<"X-Hub-Key">;
  id: number;
}

/** Removes an entry — only one a key added, never anything they made themselves. */
export const keyDeleteEvent = api<KeyDeleteRequest, KeyDeleteResponse>(
  { auth: false, expose: true, method: "DELETE", path: "/calendar/by-key/events/:id" },
  async ({ key, id }) => {
    const owner = await keyOwner(key);
    const row = await db.rawQueryRow<{ id: number; title: string }>(
      `DELETE FROM calendar_events
       WHERE id = $1 AND created_by = $2 AND calendar_visibility = 'personal' AND added_by_key IS NOT NULL
       RETURNING id, title`,
      id, owner.userId
    );
    if (!row) throw APIError.notFound("No entry added with a key has that id.");
    await logActivity({
      user_id: owner.userId, action: "calendar_key_removed_event", entity_type: "calendar_event",
      entity_id: String(id), details: { title: row.title, key_id: owner.keyId },
    });
    return { deleted: true };
  }
);
