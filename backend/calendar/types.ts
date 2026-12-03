export type EventType = "watch" | "personal" | "training" | "meeting" | "inspection" | "maintenance" | "reminder";

export type CalendarVisibility = "station" | "watch" | "personal";

export interface CalendarEvent {
  id: number;
  title: string;
  description?: string;
  event_type: EventType;
  calendar_visibility: CalendarVisibility;
  start_time: Date;
  end_time: Date;
  all_day: boolean;
  user_id?: string;
  is_watch_event: boolean;
  location?: string;
  attendees?: string[];
  color?: string;
  watch?: string;
  source_type?: string;
  source_id?: number;
  /** Set on the entries a TOIL / H4H / flexi booking writes (both copies). */
  shift_adjustment_id?: number;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  /** Struck through rather than deleted — with who and why. */
  cancelled_at?: Date;
  cancelled_by?: string;
  cancelled_by_name?: string;
  cancel_reason?: string;
  /** Where a rescheduled event was originally due, and the note left with the change. */
  rescheduled_from?: Date;
  change_note?: string;
  changed_by?: string;
  changed_by_name?: string;
  /** A bell alert for whoever made it: on the day (07:00), the day before, or an hour before. */
  reminder?: string | null;
  reminded_at?: Date | null;
}

export interface CreateEventRequest {
  title: string;
  description?: string;
  event_type: EventType;
  calendar_visibility?: CalendarVisibility;
  start_time: Date;
  end_time: Date;
  all_day?: boolean;
  user_id?: string;
  is_watch_event?: boolean;
  location?: string;
  attendees?: string[];
  color?: string;
  watch?: string;
  source_type?: string;
  source_id?: number;
  created_by: string;
  /** "day" | "day_before" | "hour"; "" or left out for none. */
  reminder?: string;
}

export interface UpdateEventRequest {
  title?: string;
  description?: string;
  event_type?: EventType;
  calendar_visibility?: CalendarVisibility;
  start_time?: Date;
  end_time?: Date;
  all_day?: boolean;
  location?: string;
  attendees?: string[];
  color?: string;
  /** Why it was changed (shown on the event, e.g. "Moved — appliance off the run"). */
  change_note?: string;
  /** "day" | "day_before" | "hour"; "" for none. */
  reminder?: string;
}
