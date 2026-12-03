import { APIError, middleware, type HandlerResponse } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { keyMayCall } from "../lib/keyScopes";
import { logActivity } from "../logging/logger";

/**
 * Helper keys (lib/keyScopes.ts): a request made with a key may only reach
 * the areas the key was given. Anything else is refused before it runs. A
 * change made with a key goes in the activity log as done by the helper for
 * the key's owner. On every service — lib/keyScopes.test.ts checks.
 */
export const keyScopeMiddleware = middleware(async (req, next) => {
  const meta = req.requestMeta;
  let auth: ReturnType<typeof getAuthData> = null;
  try { auth = getAuthData(); } catch { auth = null; }
  if (!auth?.keyId || meta?.type !== "api-call") return next(req);

  const { service, endpoint } = meta.api;
  if (!keyMayCall(auth.keyScopes, service, endpoint)) {
    throw APIError.permissionDenied(`The key "${auth.keyName ?? "helper"}" isn't allowed to do that (${service}.${endpoint}). Its owner can give it more in Settings.`);
  }
  const resp: HandlerResponse = await next(req);
  if (meta.method !== "GET") {
    await logActivity({
      user_id: auth.userID,
      action: "helper_key_change",
      entity_type: "api",
      entity_id: `${service}.${endpoint}`,
      details: { key_id: auth.keyId, key_name: auth.keyName, method: meta.method, path: meta.path, done_by: `${auth.keyName ?? "Helper"} for the key's owner` },
    }).catch(() => undefined);
  }
  return resp;
});
