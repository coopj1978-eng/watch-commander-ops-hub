export type ApplianceType = "Rescue" | "Decon" | "Aerial" | "Special" | "Other";

export type EquipmentCategory = "BA" | "Ladders" | "Hose" | "TIC" | "PPE" | "Tools" | "Medical" | "Other";

export type CheckStatus = "InProgress" | "Complete";

export type CheckItemStatus = "OK" | "Defective" | "Missing";

export type WatchType = "Day" | "Night";

export type DefectStatus = "Open" | "Ordered" | "Resolved";

export type DefectType = "equipment" | "appliance" | "station";

export interface Appliance {
  id: number;
  call_sign: string;
  name: string;
  type: ApplianceType;
  station_call_sign: string;
  station_name: string;
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface EquipmentItem {
  id: number;
  appliance_id: number;
  name: string;
  category: EquipmentCategory;
  serial_number: string | null;
  quantity: number;
  /** Where it's kept, as the J4 folder has it: "Offside Front · Locker 7", "Front Cab". */
  locker: string | null;
  /** "Shelf 3", "ToolBox" — within the locker. */
  shelf: string | null;
  /** Its place in the appliance's list (the folder's order). */
  sort_order: number;
  active: boolean;
  created_at: Date;
  updated_at: Date;
  /** The last completed check's answer for it (the kit list only). */
  last_status?: CheckItemStatus | null;
  /** How many that check counted. */
  last_quantity?: number | null;
  last_checked_at?: Date | null;
}

export interface EquipmentCheck {
  id: number;
  appliance_id: number;
  checked_by: string;
  watch: WatchType;
  status: CheckStatus;
  notes: string | null;
  started_at: Date;
  completed_at: Date | null;
  created_at: Date;
}

export interface EquipmentCheckItem {
  id: number;
  check_id: number;
  equipment_item_id: number;
  status: CheckItemStatus;
  quantity_checked: number;
  notes: string | null;
  created_at: Date;
}

export interface EquipmentDefect {
  id: number;
  check_item_id: number | null;
  equipment_item_id: number | null;
  appliance_id: number | null;
  defect_type: DefectType;
  title: string | null;
  location: string | null;
  reported_by: string;
  description: string;
  status: DefectStatus;
  /** A J7 has gone in for it (the tick on the office board). */
  j7_raised: boolean;
  /** The watch that put it on the board. */
  watch: string | null;
  reported_at: Date;
  resolved_at: Date | null;
  resolved_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ReportDefectRequest {
  defect_type: DefectType;
  appliance_id?: number;          // required when type is 'equipment' or 'appliance'
  equipment_item_id?: number;     // required when type is 'equipment'
  location?: string;              // used when type is 'station'
  title: string;                  // short summary
  description: string;            // full detail
  j7_raised?: boolean;            // a J7 has gone in
  // WC/CC only — for copying up a line that's already on the office board:
  watch?: string;                 // the watch that found it (default: your own)
  reported_on?: string;           // YYYY-MM-DD it went on the board (default: today)
  status?: DefectStatus;          // "Ordered" when a replacement is already on its way
}

// Request/Response types

export interface CreateApplianceRequest {
  call_sign: string;
  name: string;
  type: ApplianceType;
  station_call_sign: string;
  station_name: string;
}

export interface UpdateApplianceRequest {
  id: number;
  call_sign?: string;
  name?: string;
  type?: ApplianceType;
  active?: boolean;
}

export interface CreateEquipmentRequest {
  appliance_id: number;
  name: string;
  category: EquipmentCategory;
  serial_number?: string;
  quantity?: number;
  locker?: string;
  shelf?: string;
  /** Left out, the item goes at the end of the appliance's list. */
  sort_order?: number;
}

export interface UpdateEquipmentRequest {
  id: number;
  name?: string;
  category?: EquipmentCategory;
  serial_number?: string;
  quantity?: number;
  /** "" clears it. */
  locker?: string;
  shelf?: string;
  sort_order?: number;
  active?: boolean;
}

export interface StartCheckRequest {
  appliance_id: number;
  watch: WatchType;
  items: CheckItemInput[];
  notes?: string;
  /**
   * Lines on this appliance's J4 board the crew found back (or fixed) at the
   * check: they come off the board when the check is completed.
   */
  found_defect_ids?: number[];
  /**
   * Lines on the board with no kit on the check's list that the crew found
   * to be the other problem: missing kit that's back but defective, or
   * defective kit that's now gone. They say so from now on. (Kit on the
   * list says so on its own row.)
   */
  changed_defects?: ChangedDefect[];
}

/** A line on the J4 board that a check found to be the other problem. */
export interface ChangedDefect {
  id: number;
  /** What's wrong now. */
  problem: "Missing" | "Defective";
  /** What the crew wrote about it; it becomes the line's remarks. */
  note?: string;
}

export interface CheckItemInput {
  equipment_item_id: number;
  status: CheckItemStatus;
  quantity_checked: number;
  notes?: string;
}

export interface CompleteCheckRequest {
  id: number;
  items: CheckItemInput[];
  notes?: string;
}

export interface UpdateDefectRequest {
  id: number;
  status?: DefectStatus;
  description?: string;
  j7_raised?: boolean;
  /** Ties a typed-in line to a kit item on its appliance, so the J4 check knows it's on the board. */
  equipment_item_id?: number;
}

export interface ListAppliancesResponse {
  appliances: Appliance[];
}

export interface ListEquipmentResponse {
  items: EquipmentItem[];
}

export interface ListChecksResponse {
  checks: EquipmentCheck[];
  total: number;
}

export interface CheckDetailResponse {
  check: EquipmentCheck;
  items: (EquipmentCheckItem & {
    equipment_name: string; equipment_category: string; equipment_serial: string | null;
    equipment_locker: string | null; equipment_shelf: string | null;
  })[];
  checked_by_name: string;
}

export interface ListDefectsResponse {
  // equipment_name / appliance_call_sign are empty strings when the defect
  // isn't tied to a specific item or appliance (appliance-level and station-
  // level defects respectively). Kept as string for API-shape stability.
  // equipment_locker / equipment_shelf: where the kit lives (null when the
  // line isn't tied to kit, or the kit has no locker yet).
  // resolved_by_name: who cleared it off the board (null while it's on).
  defects: (EquipmentDefect & {
    equipment_name: string; equipment_locker: string | null; equipment_shelf: string | null;
    appliance_call_sign: string; reported_by_name: string; resolved_by_name: string | null; overdue: boolean;
  })[];
}
