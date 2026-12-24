/** The station's watches, in the order they're always listed. */
export const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;
export type Watch = (typeof WATCHES)[number];

/** The watch by that name, however it's typed, or "" when it isn't one. */
export const watchNamed = (v: unknown): Watch | "" => WATCHES.find((w) => typeof v === "string" && w.toLowerCase() === v.trim().toLowerCase()) ?? "";
