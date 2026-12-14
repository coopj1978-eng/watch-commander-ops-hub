export interface FeatureFlags {
  dashboard: boolean;
  people: boolean;
  calendar: boolean;
  tasks: boolean;
  targets: boolean;
  detachments: boolean;
  equipment: boolean;
  handover: boolean;
  policies: boolean;
  resources: boolean;
  reports: boolean;
  inspections: boolean;
  // Pages that had no switch until Nov 2026 (missing on older settings rows
  // = off for firefighters until switched on).
  requests?: boolean;
  bulletins?: boolean;
  training?: boolean;
  hydrants?: boolean;
  references?: boolean;
  contacts?: boolean;
  guides?: boolean;
  links?: boolean;
}

export interface SystemSettings {
  id: number;
  skills_dictionary: string[];
  certifications_dictionary: string[];
  absence_threshold_days: number;
  absence_threshold_period_months: number;
  /** Absence triggers (Attendance Management Handbook): separate absences / working days in a rolling 6 and 12 months. */
  trigger_6m_instances: number;
  trigger_6m_days: number;
  trigger_12m_instances: number;
  trigger_12m_days: number;
  branding_logo_url?: string;
  branding_primary_color?: string;
  branding_secondary_color?: string;
  feature_flags: FeatureFlags;
  created_at: Date;
  updated_at: Date;
}

export interface UpdateFeatureFlagsRequest {
  feature_flags: FeatureFlags;
}

export interface UpdateSkillsCertsRequest {
  skills_dictionary?: string[];
  certifications_dictionary?: string[];
}

export interface UpdateAbsenceThresholdsRequest {
  absence_threshold_days?: number;
  absence_threshold_period_months?: number;
}

export interface UpdateTriggerThresholdsRequest {
  trigger_6m_instances?: number;
  trigger_6m_days?: number;
  trigger_12m_instances?: number;
  trigger_12m_days?: number;
}

export interface UpdateBrandingRequest {
  branding_logo_url?: string;
  branding_primary_color?: string;
  branding_secondary_color?: string;
}
