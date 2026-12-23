import { useEffect, useRef, useState } from "react";

/** Where the count is `t` of the way (0 to 1) from `a` to `target`: whole numbers on the way, the exact figure at the end (12.5 hours, not 13). */
export function countAt(a: number, target: number, t: number): number {
  return t >= 1 ? target : Math.round(a + (target - a) * (1 - Math.pow(1 - t, 4)));
}

/**
 * A number that counts to its value when it arrives or changes (Home tiles,
 * Nov 2026). Starts from what's showing, eases out, and takes ~0.6s. With
 * "reduce motion" on it simply shows the value.
 */
export function useCountUp(target: number, ms = 650): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // A hidden tab doesn't run animation frames: show the value, don't sit at zero.
    const hidden = typeof document !== "undefined" && document.hidden;
    if (reduce || hidden || !Number.isFinite(target) || target === from.current) {
      from.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const value = countAt(a, target, t);
      // Interrupted part-way (the value changed again): carry on from here.
      from.current = value;
      setShown(value);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);

  return shown;
}
