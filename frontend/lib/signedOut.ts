import { isAPIError } from "~backend/client";

/**
 * Asked who's signed in, did the hub say "nobody", or did it not answer?
 * Only a refusal means signed out. No signal, or a hub that's restarting,
 * leaves the person signed in and is worth another try.
 */
export const saidSignedOut = (error: unknown): boolean =>
  isAPIError(error) && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
