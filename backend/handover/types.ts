export type ShiftType = "Day" | "Night";

/**
 * One line of a handover: something the next watch must do ("action"), or
 * something to know ("info"). Both stay on the handover.
 */
export interface HandoverItem {
  id?: number;
  kind: "action" | "info";
  /** incident | equipment | road | call | staff | other */
  tag?: string;
  text: string;
  /** Info only: kept at the top of the handover notes for every watch until this day (YYYY-MM-DD). */
  show_until?: string;
  /** Finished while "action" lines were cards on the shift board (until Dec 2026), and by whom. */
  done?: boolean;
  done_by_name?: string;
}

export interface Handover {
  id: number;
  watch: string;
  shift_type: ShiftType;
  shift_date: string;
  written_by_user_id: string;
  written_by_name?: string;
  incidents?: string;
  outstanding_tasks?: string;
  equipment_notes?: string;
  staff_notes?: string;
  general_notes: string;
  created_at: string;
  updated_at: string;
  items: HandoverItem[];
  /** The watch on the next shift (from the rota) — who it's for. */
  next_watch?: string;
  /** When someone on next_watch marked it read. */
  read_by_name?: string;
  read_at?: string;
}

export interface CreateHandoverRequest {
  watch: string;
  shift_type: ShiftType;
  shift_date: string;
  incidents?: string;
  outstanding_tasks?: string;
  equipment_notes?: string;
  staff_notes?: string;
  general_notes?: string;
  items?: HandoverItem[];
}

export interface UpdateHandoverRequest {
  id: number;
  /** The full list: a line left out is removed. */
  items?: HandoverItem[];
  incidents?: string;
  outstanding_tasks?: string;
  equipment_notes?: string;
  staff_notes?: string;
  general_notes?: string;
}

export interface ListHandoversRequest {
  watch?: string;
  limit?: number;
  offset?: number;
}

export interface ListHandoversResponse {
  handovers: Handover[];
  total: number;
}

export interface GetLatestHandoverRequest {
  watch?: string;
}
