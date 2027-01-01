import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { boardFor, notInFor } from "./entries";
import type { ListCrewingRequest, ListCrewingResponse, ShiftType } from "./types";

// GET /crewing — returns all crewing entries for a specific watch/date/shift
export const list = api<ListCrewingRequest, ListCrewingResponse>(
  { auth: true, expose: true, method: "GET", path: "/crewing" },
  async (req) => {
    const shift = { watch: req.watch, shift_date: req.shift_date, shift_type: req.shift_type as ShiftType };
    // Who didn't turn up is for a WC or CC, like why anybody's off.
    if (!["WC", "CC"].includes(getAuthData()!.role)) return { entries: await boardFor(shift) };
    const [entries, not_in] = await Promise.all([boardFor(shift), notInFor(shift)]);
    return { entries, not_in };
  },
);
