import { APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import type { AuthData } from "../auth/auth";
import { canUseAssistant } from "../lib/assistantRules";

/** Only Watch and Crew Commanders (and admins) use the assistant. */
export function requireAssistant(): AuthData {
  const auth = getAuthData();
  if (!auth) throw APIError.unauthenticated("Sign in first.");
  if (!canUseAssistant(auth)) throw APIError.permissionDenied("The Station Assistant is for Watch and Crew Commanders.");
  return auth;
}
