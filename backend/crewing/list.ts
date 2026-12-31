import { api } from "encore.dev/api";
import { boardFor } from "./entries";
import type { ListCrewingRequest, ListCrewingResponse, ShiftType } from "./types";

// GET /crewing — returns all crewing entries for a specific watch/date/shift
export const list = api<ListCrewingRequest, ListCrewingResponse>(
  { auth: true, expose: true, method: "GET", path: "/crewing" },
  async (req) => ({ entries: await boardFor(req.watch, req.shift_date, req.shift_type as ShiftType) }),
);
