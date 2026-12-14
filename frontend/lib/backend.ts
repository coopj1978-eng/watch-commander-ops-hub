import Client, { Local, Environment } from "~backend/client";
import type { AuthDataGenerator } from "~backend/client";
import { friendlyFetch } from "./friendlyFetch";

const authGenerator: AuthDataGenerator = () => {
  const token = localStorage.getItem("auth_token");
  if (token) {
    return { authorization: `Bearer ${token}` };
  }
  return undefined;
};

// When served from Encore (same origin) use "" so API calls are relative.
// In local dev (Vite on :5173) use Local (http://localhost:4000).
const baseURL = typeof window !== "undefined" && window.location.hostname !== "localhost"
  ? ""
  : Local;

// "Failed to fetch" becomes "Couldn't reach the Station Hub…" in every toast.
export const backendClient = new Client(baseURL, {
  auth: authGenerator,
  fetcher: friendlyFetch((input, init) => fetch(input, init)),
});

export default backendClient;

export function useBackend() {
  return backendClient;
}
