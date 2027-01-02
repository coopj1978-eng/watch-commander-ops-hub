/**
 * The pale band each part of the roll call page starts with, and the words on
 * it (John, 1 Jan 2027: "a little colour to separate sections"). They're all
 * cool colours, so amber and red still only mean a gap or somebody who isn't
 * in. Anything else on a band sits on its own white chip (ON_BAND): amber and
 * the brand's blue are too close to these to be read on them.
 */
export const BAND = {
  b10p1: "bg-(--pp-indigo-bg) text-(--pp-indigo-fg)",
  b10p2: "bg-(--pp-teal-bg) text-(--pp-teal-fg)",
  shift: "bg-(--cal-tasks-bg) text-(--cal-tasks-fg)",
  crew: "bg-(--lb-inspection-bg) text-(--lb-inspection-fg)",
  office: "bg-(--pp-slate-bg) text-(--pp-slate-fg)",
} as const;

export type Band = keyof typeof BAND;

/** Something to press on a band: 32 px to look at, 44 px to a finger. */
export const ON_BAND = "tap inline-flex h-8 shrink-0 items-center rounded-lg bg-card px-2 outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
