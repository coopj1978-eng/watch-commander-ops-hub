import { Header, Cookie, APIError, Gateway } from "encore.dev/api";
import { authHandler } from "encore.dev/auth";
import { secret } from "encore.dev/config";
import jwt from "jsonwebtoken";
import { adminEmail } from "./secrets";
import db from "../db";
import type { User } from "../user/types";
import { hashCalendarKey, looksLikeKey } from "../lib/calendarKeys";

const jwtSecretRef = secret("JWTSecret");

function getJwtSecret(): string {
  try {
    const val = jwtSecretRef();
    if (val) return val;
  } catch {
    // Secret not configured
  }
  throw new Error("JWTSecret is not configured. Run: encore secret set --type local JWTSecret");
}

interface AuthParams {
  authorization?: Header<"Authorization">;
  auth_token?: Cookie<"auth_token">;
  /** A helper key made in Settings (lib/keyScopes.ts) — used when there's no login. */
  hub_key?: Header<"X-Hub-Key">;
}

export type UserRole = "WC" | "CC" | "FF" | "RO";

export interface AuthData {
  userID: string;
  imageUrl: string;
  email: string | null;
  role: UserRole;
  isAdmin: boolean;
  watchUnit?: string;
  rank?: string;
  assignedCrews?: string[];
  /** Set when the request came with a helper key, not a login: which key, its name and what it may do. */
  keyId?: number;
  keyName?: string;
  keyScopes?: string[];
}

/**
 * A helper key (lib/keyScopes.ts) signs in as its owner, with their rights,
 * but only where the key was allowed — auth/keyScope.ts checks each request.
 * Refused once removed or run out, or if the owner has left or is inactive.
 */
async function keyAuth(key: string): Promise<AuthData> {
  if (!looksLikeKey(key)) throw APIError.unauthenticated("That isn't a valid key.");
  const row = await db.rawQueryRow<{ key_id: number; key_name: string; scopes: string[]; user_id: string }>(
    `SELECT k.id AS key_id, k.name AS key_name, k.scopes, k.user_id
     FROM calendar_keys k
     WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > NOW())`,
    hashCalendarKey(key)
  );
  if (!row) throw APIError.unauthenticated("That key isn't valid — it may have been removed or run out.");
  const dbUser = await db.queryRow<User>`SELECT * FROM users WHERE id = ${row.user_id}`;
  if (!dbUser || dbUser.left_at || !dbUser.is_active) throw APIError.unauthenticated("That key's owner can't sign in.");
  await db.rawExec(`UPDATE calendar_keys SET last_used_at = NOW() WHERE id = $1`, row.key_id);
  return {
    userID: dbUser.id,
    imageUrl: dbUser.avatar_url || "",
    email: dbUser.email,
    role: await effectiveRole(dbUser),
    isAdmin: dbUser.is_admin ?? false,
    watchUnit: dbUser.watch_unit || "",
    rank: dbUser.rank || "",
    keyId: row.key_id,
    keyName: row.key_name,
    keyScopes: row.scopes ?? [],
  };
}

/** The role someone signs in with (the first account, and the admin email, are the WC). */
async function effectiveRole(dbUser: User): Promise<UserRole> {
  let role = dbUser.role as UserRole;
  const existingWC = await db.queryRow<User>`
    SELECT * FROM users WHERE role = 'WC' LIMIT 1
  `;
  if (!existingWC) {
    role = "WC";
    await db.exec`
      UPDATE users SET role = 'WC' WHERE id = ${dbUser.id}
    `;
  } else if (dbUser.email === adminEmail()) {
    role = "WC";
    if (dbUser.role !== "WC") {
      await db.exec`
        UPDATE users SET role = 'WC' WHERE id = ${dbUser.id}
      `;
    }
  }
  return role;
}

export const auth = authHandler<AuthParams, AuthData>(async (data) => {
  const token = data.authorization?.replace("Bearer ", "");
  // No login, but a helper key: it signs in as its owner, within its scopes.
  if (!token && data.hub_key) return keyAuth(data.hub_key);
  if (!token) {
    throw APIError.unauthenticated("missing token");
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as {
      userId: string;
      email: string;
      role: string;
      iat?: number;
    };

    let dbUser = await db.queryRow<User & { password_changed_at: Date | null }>`
      SELECT * FROM users WHERE id = ${decoded.userId}
    `;

    if (!dbUser) {
      throw APIError.unauthenticated("user not found");
    }

    // A password change or reset signs out logins issued before it.
    if (
      dbUser.password_changed_at &&
      decoded.iat !== undefined &&
      decoded.iat < Math.floor(new Date(dbUser.password_changed_at).getTime() / 1000)
    ) {
      throw APIError.unauthenticated("Your password was changed — please sign in again.");
    }

    if (!dbUser.is_active) {
      throw APIError.permissionDenied("Account is inactive. Please contact your administrator.");
    }

    const role = await effectiveRole(dbUser);

    const authData: AuthData = {
      userID: dbUser.id,
      imageUrl: dbUser.avatar_url || "",
      email: dbUser.email,
      role,
      isAdmin: dbUser.is_admin ?? false,
      watchUnit: dbUser.watch_unit || "",
      rank: dbUser.rank || "",
    };

    return authData;
  } catch (err) {
    console.error("Authentication error:", {
      error: err,
      message: err instanceof Error ? err.message : "Unknown error",
      tokenPreview: token?.substring(0, 20) + "...",
    });
    if (err instanceof APIError) {
      throw err;
    }
    throw APIError.unauthenticated("invalid token", err as Error);
  }
});

export const gw = new Gateway({ authHandler: auth });
