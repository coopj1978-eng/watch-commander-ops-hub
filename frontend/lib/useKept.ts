import { useState } from "react";

/** The last thing that was there, so a pop-up keeps its words while it closes. */
export function useKept<T>(now: T | null): T | null {
  const [kept, setKept] = useState(now);
  if (now !== null && now !== kept) setKept(now);
  return now ?? kept;
}
