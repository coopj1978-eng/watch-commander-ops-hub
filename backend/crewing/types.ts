import { Query } from "encore.dev/api";

export type Appliance  = "b10p1" | "b10p2" | "detached";
export type CrewRole   = "oic" | "driver" | "ba" | "baeco" | "ff" | "detached";
export type ShiftType  = "1st Day" | "2nd Day" | "1st Night" | "2nd Night";

export interface CrewingEntry {
  id: number;
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  appliance: Appliance;
  user_id?: string;
  user_name?: string;
  user_system_role?: string; // WC | CC | FF
  user_rank?: string;
  external_name?: string;
  crew_role: CrewRole;
  /** Which seat of that role: 2 for BA2, 1 for the rest. None for somebody detached, or second in a seat for one. */
  seat?: number;
  is_change_of_shift: boolean;
  /** Where somebody detached has gone. */
  to_station?: string;
  notes?: string;
  created_at: string;
}

export interface ListCrewingRequest {
  watch: Query<string>;
  shift_date: Query<string>;
  shift_type: Query<ShiftType>;
}

export interface ListCrewingResponse {
  entries: CrewingEntry[];
  /** Marked as not in at roll call. For a WC or CC only. */
  not_in?: string[];
}

/** Somebody on canteen for one shift. */
export interface CanteenDuty {
  id: number;
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  user_id: string;
  user_name: string | null;
  created_at: string;
}

export interface AddCrewingRequest {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  appliance: Appliance;
  user_id?: string;
  external_name?: string;
  crew_role: CrewRole;
  /** Which seat of that role: 2 for BA2. Left out, it's the first that's free. */
  seat?: number;
  /** Worked out now: anyone who isn't on the watch or booked to ride with it. A page open from before still sends it. */
  is_change_of_shift?: boolean;
  notes?: string;
}

/** Somebody sent to another station for a shift. */
export interface DetachRequest {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  /** Somebody in the hub… */
  user_id?: string;
  /** …or a name typed in, which goes on the board but not on the detachment rota. */
  external_name?: string;
  /** Needed for somebody in the hub. */
  to_station?: string;
  reason?: string;
  notes?: string;
}

export interface DetachResponse {
  entry: CrewingEntry;
  /** Where they were on this board before, if they were on it. */
  was?: Appliance;
}

export interface CopyPreviousRequest {
  watch: string;
  shift_date: string;
  shift_type: ShiftType;
  /** The page showed nobody on the pumps, so it's stopped if somebody's been put on them since. */
  if_empty?: boolean;
}

// ── Roster ────────────────────────────────────────────────────────────────────

export interface RosterMember {
  id: string;
  name: string;
  system_role: string; // WC | CC | FF
  rank?: string;
  watch_unit?: string;
  profile_watch?: string;
  ba: boolean;
  prps: boolean;
  driver_lgv: boolean;
  driver_erd: boolean;
  oic: boolean;
  mass_decon: boolean;
  hooklift_operator: boolean;
}

export interface RosterRequest {
  watch: Query<string>;
}

export interface RosterResponse {
  members: RosterMember[];
}
