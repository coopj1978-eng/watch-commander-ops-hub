/**
 * For `scrollIntoView` and `scrollTo`: glides there, or goes straight there for
 * someone whose phone or computer is set to Reduce Motion. (CSS can't turn off
 * a scroll that code asks for.)
 */
export const glide = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
