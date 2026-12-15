import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import { toPublicUser, type UpdateUserRequest, type User } from "./types";
import { looksLikeEmail, normaliseEmail } from "../lib/emailCheck";

interface UpdateUserParams {
  id: string;
  updates: UpdateUserRequest;
}

export const update = api<UpdateUserParams, User>(
  { auth: true, expose: true, method: "PATCH", path: "/users/:id" },
  async ({ id, updates }) => {
    const auth = getAuthData()!;
    const isWC = auth.role === "WC";
    const isSelf = auth.userID === id;

    // Role or email changes enable account takeover, so they're admin-only,
    // and nobody can change their own role (avoids locking everyone out).
    if ((updates.role !== undefined || updates.email !== undefined) && !auth.isAdmin) {
      throw APIError.permissionDenied("Only the admin can change someone's role or email");
    }
    // Never with a helper key, even full access: a new email plus the public
    // "forgot password" would hand someone's account to whoever holds the key.
    if (updates.email !== undefined && auth.keyId) {
      throw APIError.permissionDenied("A helper key can't change anyone's email — do it signed in.");
    }
    if (updates.role !== undefined && isSelf) {
      throw APIError.permissionDenied("You can't change your own role");
    }
    if (!isSelf && !isWC && auth.role !== "CC" && !auth.isAdmin) {
      throw APIError.permissionDenied("You can only update your own account");
    }

    const setClauses: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (updates.email !== undefined) {
      // Kept tidy and one per person: it's what they sign in with.
      const email = normaliseEmail(updates.email);
      if (!looksLikeEmail(email)) throw APIError.invalidArgument("That doesn't look like an email address.");
      const taken = await db.queryRow<{ name: string }>`
        SELECT name FROM users WHERE LOWER(email) = ${email} AND id <> ${id}
      `;
      if (taken) throw APIError.alreadyExists(`${taken.name} already uses that email.`);
      setClauses.push(`email = $${paramIndex++}`);
      params.push(email);
    }
    if (updates.name !== undefined) {
      const name = updates.name.trim().replace(/\s+/g, " ");
      if (!name) throw APIError.invalidArgument("A name can't be blank.");
      if (name.length > 100) throw APIError.invalidArgument("That name is too long.");
      setClauses.push(`name = $${paramIndex++}`);
      params.push(name);
    }
    if (updates.role !== undefined) {
      setClauses.push(`role = $${paramIndex++}`);
      params.push(updates.role);
    }

    if (setClauses.length === 0) {
      throw APIError.invalidArgument("no updates provided");
    }

    setClauses.push(`updated_at = NOW()`);
    params.push(id);

    const query = `
      UPDATE users
      SET ${setClauses.join(", ")}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const user = await db.rawQueryRow<User>(query, ...params);

    if (!user) {
      throw APIError.notFound("user not found");
    }

    await logActivity({
      user_id: auth.userID,
      action: "update_user",
      entity_type: "user",
      entity_id: id,
      details: updates,
    });

    return toPublicUser(user);
  }
);
