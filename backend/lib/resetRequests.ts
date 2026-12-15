import { APIError } from "encore.dev/api";
import db from "../db";
import type { AuthData } from "../auth/auth";
import { createNotification } from "../notification/helpers";
import { onWatchHereSql } from "./station";
import { mayIssueResetLink, type ResetPerson } from "./resetRights";

// "Forgot password?" on the sign-in page tells the people who can send the
// link — the managers on the person's watch who are senior to them, and the
// admin — in the bell (John, Dec 2026: "ask my WC to reset password"). The
// reset email can't reach crew, so this is how a reset gets done.

const ENTITY = "password_reset";

interface PersonRow { id: string; name: string; email: string; role: string | null; is_admin: boolean | null; watch: string | null; has_password: boolean }

export async function resetPerson(userId: string): Promise<(ResetPerson & { name: string; email: string; hasPassword: boolean }) | null> {
  const r = await db.queryRow<PersonRow>`
    SELECT u.id, u.name, u.email, u.role, u.is_admin, COALESCE(u.watch_unit, fp.watch) AS watch, (u.password_hash IS NOT NULL) AS has_password
    FROM users u LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
    WHERE u.id = ${userId} AND u.left_at IS NULL
  `;
  return r ? { id: r.id, name: r.name, email: r.email, role: r.role, isAdmin: !!r.is_admin, watch: r.watch, hasPassword: r.has_password } : null;
}

/** For the reset and invite link endpoints: the admin, or a manager senior to them on their watch. */
export async function requireResetRights(auth: AuthData, targetId: string): Promise<void> {
  const target = await resetPerson(targetId);
  if (!target) throw APIError.notFound("User not found");
  if (auth.isAdmin) return;
  const me = await resetPerson(auth.userID);
  if (!me || !mayIssueResetLink(me, target)) {
    throw APIError.permissionDenied("Only the admin, or a manager on their watch senior to them, can send them a link.");
  }
}

/**
 * Tell everyone who can send `userId` a link that they've asked for one.
 * `typed` is the email they typed when it wasn't the one the hub has (a
 * near miss — the hub's may be wrong). Never throws.
 */
export async function askForReset(userId: string, typed: string | null): Promise<number> {
  try {
    const target = await resetPerson(userId);
    if (!target) return 0;
    const candidates = await db.rawQueryAll<{ id: string; role: string | null; is_admin: boolean | null; watch: string | null }>(
      `SELECT u.id, u.role, u.is_admin, COALESCE(u.watch_unit, fp.watch) AS watch
       FROM users u LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
       WHERE u.left_at IS NULL AND u.is_active = true AND u.id <> $1
         AND (u.is_admin = true OR (u.role IN ('WC', 'CC') AND ${onWatchHereSql("fp")}))`,
      userId
    );
    const first = target.name.split(" ")[0] || target.name;
    const title = target.hasPassword ? `${target.name} can't sign in` : `${target.name} needs their invite link`;
    const message = (target.hasPassword
      ? `${first} has asked for a password reset link. Open their profile, make the link and send it to them (WhatsApp or text).`
      : `${first} hasn't set up their account yet and has asked for a link. Open their profile, make an invite link and send it to them.`)
      + (typed ? ` They typed ${typed}, but the hub has ${target.email} — check which is right.` : "");
    let sent = 0;
    for (const c of candidates) {
      if (!mayIssueResetLink({ id: c.id, role: c.role, isAdmin: !!c.is_admin, watch: c.watch }, target)) continue;
      // One at a time: not again while the last one's unread.
      const open = await db.queryRow<{ id: number }>`
        SELECT id FROM notifications
        WHERE user_id = ${c.id} AND entity_type = ${ENTITY} AND entity_id = ${userId} AND read = false
          AND created_at > NOW() - INTERVAL '1 day'
      `;
      if (open) continue;
      await createNotification({
        user_id: c.id, type: "general", title, message,
        entity_type: ENTITY, entity_id: userId, link: `/people/${userId}?reset=1`,
      });
      sent++;
    }
    return sent;
  } catch (err) {
    console.error("Failed to pass on a password reset request:", err);
    return 0;
  }
}

/** Once someone's sent the link, the others needn't. */
export async function clearResetAsks(userId: string): Promise<void> {
  await db.exec`
    UPDATE notifications SET read = true
    WHERE entity_type = ${ENTITY} AND entity_id = ${userId} AND read = false
  `;
}
