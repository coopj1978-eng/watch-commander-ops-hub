import { useEffect, useState } from "react";

/** The time, kept going while a page is left open (on a wall screen, or a phone picked up again). */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, intervalMs);
    // A phone stops the clock while it's in a pocket.
    const back = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", back); };
  }, [intervalMs]);
  return now;
}
