// What Training and Hydrants show, kept as this person last left them, on any
// computer or phone (John, Dec 2026; lib/usePageSettings). A link that says
// what to show still wins, so what it's about is never filtered away.

import { watchNamed, type Watch } from "./watches";

const inside = (kept: unknown) => (kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Record<string, unknown>) : null);

// ── Training ────────────────────────────────────────────────────────────────

/** Whose sessions: one watch's, or "" for every watch's. */
export interface TrainingFilter { watch: Watch | "" }

export function tidyTrainingFilter(kept: unknown): TrainingFilter | null {
  const o = inside(kept);
  return o && { watch: watchNamed(o.watch) };
}

/** A session's link, from the calendar, a shift or Home, says whose it is: /training?watch=Blue. */
export function trainingFilterFromUrl(params: URLSearchParams): TrainingFilter | null {
  const watch = watchNamed(params.get("watch"));
  return watch ? { watch } : null;
}

/**
 * The watch "Plan training" starts on: the one picked on this visit, else your
 * own. One left on from last time never decides whose calendar a session goes on.
 */
export const planFor = (own: string | null | undefined, showing: Watch | "", pickedNow: boolean): Watch | "" =>
  (pickedNow && showing) || watchNamed(own) || showing;

/** The link to a watch's training. */
export function trainingLink(of: string | null | undefined): string {
  const watch = watchNamed(of);
  return watch ? `/training?watch=${watch}` : "/training";
}

// ── Hydrants ────────────────────────────────────────────────────────────────

export const HYDRANTS_SHOWN = ["all", "todo", "done", "faults"] as const;

export interface HydrantFilter {
  show: (typeof HYDRANTS_SHOWN)[number];
  /** The route last picked, for someone with no watch of their own. Everyone else starts on theirs, so a tick never lands on a route left open from last time. */
  watch: Watch | "";
}

export function tidyHydrantFilter(kept: unknown): HydrantFilter | null {
  const o = inside(kept);
  return o && { show: HYDRANTS_SHOWN.find((s) => s === o.show) ?? "all", watch: watchNamed(o.watch) };
}

/** What a link asks for: Home's "Hydrant faults to report" is /hydrants?show=faults. */
export function hydrantFilterFromUrl(params: URLSearchParams): HydrantFilter | null {
  const show = HYDRANTS_SHOWN.find((s) => s === params.get("show"));
  return show ? { show, watch: "" } : null;
}
