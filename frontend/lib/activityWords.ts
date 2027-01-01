import { format, isToday, isYesterday } from "date-fns";
import { ukDate, ukDateTime } from "@/lib/ukDate";
import { hoursWords } from "~backend/lib/hoursMinutes";

// Admin → Activity log, in the station's words. The log itself holds short
// machine names ("remove_crewing", "equipment_defect"); a line has to read as
// what someone did ("Taken off the crewing board").

/** What each kind of record is called: in a sentence, and in the filter. */
const KINDS: Record<string, { a: string; list: string }> = {
  absence: { a: "an absence", list: "Absences" },
  api: { a: "something", list: "Helper keys" },
  appliance: { a: "an appliance", list: "Appliances" },
  assistant_proposal: { a: "an assistant card", list: "Assistant cards" },
  assistant_shortcut: { a: "an assistant shortcut", list: "Assistant shortcuts" },
  auth: { a: "a sign-in", list: "Signing in" },
  bulletin: { a: "a bulletin", list: "Bulletins" },
  calendar_event: { a: "a calendar entry", list: "Calendar" },
  calendar_key: { a: "a calendar key", list: "Calendar keys" },
  detachment: { a: "a detachment", list: "Detachments" },
  dictionary: { a: "a skill or certificate name", list: "Skill and certificate names" },
  equipment_check: { a: "a J4 check", list: "J4 checks" },
  equipment_defect: { a: "a line on the J4 board", list: "J4 board" },
  equipment_item: { a: "a kit item", list: "Kit lists" },
  guide: { a: "a guide", list: "Guides" },
  handover: { a: "a handover", list: "Handovers" },
  inspection: { a: "an inspection", list: "Inspections" },
  knowledge_note: { a: "a note in Documents", list: "Notes in Documents" },
  note: { a: "a note", list: "Your notes" },
  policy: { a: "a document", list: "Documents" },
  policy_query: { a: "a question", list: "Questions about documents" },
  profile: { a: "a profile", list: "Profiles" },
  report: { a: "a file", list: "Files in and out" },
  roster_day: { a: "an orange or purple day", list: "Orange and purple days" },
  settings: { a: "the station's settings", list: "Station settings" },
  shift_adjustment: { a: "a booking", list: "TOIL, flexi and H4H bookings" },
  shift_crewing: { a: "the crewing board", list: "Crewing board" },
  shift_request: { a: "a flexi or H4H request", list: "Flexi and H4H requests" },
  skill_renewal: { a: "a skill on a profile", list: "Skills on profiles" },
  station_contact: { a: "a contact", list: "Contacts" },
  station_link: { a: "a link", list: "Links" },
  target: { a: "a target", list: "Targets" },
  task: { a: "a task", list: "Tasks" },
  toil: { a: "TOIL hours", list: "TOIL hours" },
  user: { a: "an account", list: "Accounts" },
};

/** The kinds to pick from, in the order they're read. */
export const KIND_CHOICES = Object.entries(KINDS)
  .map(([value, k]) => ({ value, label: k.list }))
  .sort((a, b) => a.label.localeCompare(b.label, "en-GB"));

/** What was done, as words to look for in the log's own names (any of them). */
export const DONE_CHOICES = [
  { value: "create,add_,added,import,upload,invite,saved,book_shift", label: "Added" },
  { value: "update,change,rename,set_,reassign,approve,decide,confirm", label: "Changed" },
  { value: "delete,remove,revoke,cancel,deactivate", label: "Deleted or taken off" },
  { value: "sign_in", label: "Signed in" },
] as const;

/** Names that don't read right as "Changed a …". */
const WORDS: Record<string, string> = {
  sign_in: "Signed in",
  helper_key_change: "A helper key made a change",
  // the crewing board
  add_crewing: "Put on the crewing board",
  remove_crewing: "Taken off the crewing board",
  detach_crewing: "Detached to another station",
  copy_previous_crewing: "Copied the last shift's crewing",
  change_crewing: "Changed the crewing board",
  remove_detachment: "Took someone off the detachment rota",
  // J4 and kit
  complete_j4_check: "Finished a J4 check",
  add_equipment: "Added a kit item",
  remove_equipment: "Took a kit item off the list",
  update_equipment: "Changed a kit item",
  rename_kit_section: "Renamed a kit section",
  remove_kit_section: "Took a section off a kit list",
  // time off
  approve_absence: "Answered an absence",
  book_back_fit: "Marked someone fit",
  back_to_work_interview_done: "Back-to-work interview done",
  book_shift_request: "Booked a flexi or H4H",
  create_shift_request: "Asked for a flexi or H4H",
  shift_request_outcome: "Recorded how a request went",
  decide_shift_request: "Answered a flexi or H4H request",
  delete_calendar_event_cascade_adjustment: "Deleted a booking with its calendar entry",
  confirm_orange_day: "Confirmed an orange day",
  save_roster_day: "Set an orange or purple day",
  import_roster_days: "Loaded the yearly schedule",
  set_flexi_limits: "Changed the flexi limits",
  set_flexi_opening: "Changed when flexi opens",
  // documents and news
  acknowledge_policy: "Read a document",
  acknowledge_bulletin: "Read a bulletin",
  set_policy_requires_ack: "Changed whether a document must be read",
  ask_policy_question: "Asked a question about a document",
  rename_library_section: "Renamed a section of the library",
  delete_library_section: "Deleted a section of the library",
  rename_contact_section: "Renamed a section of the contacts",
  delete_contact_section: "Deleted a section of the contacts",
  // people and accounts
  create_person: "Added a person",
  import_person: "Brought a person in from a list",
  import_staff_csv: "Loaded a staff list",
  export_csv: "Downloaded a spreadsheet",
  invite_user: "Made an invite link",
  change_role: "Changed someone's role",
  grant_admin: "Gave admin access",
  remove_admin: "Took admin access away",
  deactivate_user: "Marked someone as left",
  reactivate_user: "Brought someone back",
  reassign_assets: "Handed someone's work over",
  // the rest
  bulk_assign_task: "Gave a task to several people",
  create_inspection_event: "Added an inspection",
  assistant_card_confirmed: "Confirmed a card from the assistant",
  change_toil_record: "Put a TOIL record right",
  update_absence_thresholds: "Changed the absence triggers",
  update_branding: "Changed the hub's colours",
  update_skills_certs: "Changed the skill and certificate names",
  calendar_key_added_event: "A calendar key added an entry",
  calendar_key_removed_event: "A calendar key took an entry off",
};

const DONE: Record<string, string> = {
  add: "Added", create: "Added", created: "Added", saved: "Saved", upload: "Uploaded",
  update: "Changed", changed: "Changed",
  delete: "Deleted", deleted: "Deleted", remove: "Removed", cancel: "Called off", reinstate: "Put back", revoked: "Turned off",
};

/** What someone did: "Deleted a task". */
export function whatHappened({ action, entity_type }: { action: string; entity_type: string }): string {
  if (WORDS[action]) return WORDS[action];
  const parts = action.split("_");
  const kind = KINDS[entity_type];
  const done = DONE[parts[0]] ?? DONE[parts[parts.length - 1]];
  if (done && kind) return `${done} ${kind.a}`;
  // Something newer than this list: its own name, at least without the joins.
  const words = parts.join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Details = Record<string, unknown>;

/** The log's details as an object. Old lines hold them as text. */
export function readDetails(details: unknown): Details {
  let d = details;
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch { return d ? { note: d } : {}; }
  }
  return d && typeof d === "object" && !Array.isArray(d) ? (d as Details) : {};
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const words = (v: unknown) => text(v)?.replace(/_/g, " ") ?? null;
const METHOD: Record<string, string> = { POST: "added to", PATCH: "changed", PUT: "changed", DELETE: "deleted" };
const STATUS: Record<string, string> = { NotStarted: "To do", InProgress: "In progress", Done: "Done", Open: "Open", Ordered: "Ordered", Resolved: "Cleared" };

/** Who or what it was about, in a few words: "Evan Shaw, B10P1, 1st Day, 23 Dec 2026". */
export function aboutWhat(log: { action: string; entity_type: string; entity_id?: string | null; details?: unknown }, nameOf: (id: string) => string | undefined): string {
  const d = readDetails(log.details);
  const person = [d.user_id, d.firefighter_id, d.for, log.entity_type === "user" ? log.entity_id : null]
    .map((id) => text(id)).map((id) => id && nameOf(id)).find(Boolean) ?? null;
  const day = text(d.shift_date) ?? text(d.day);
  const parts: (string | null)[] = [];

  switch (log.entity_type) {
    case "auth": return "";
    case "api": return [text(d.key_name), METHOD[String(d.method)] ?? text(d.method), text(d.path)].filter(Boolean).join(" ");
    case "shift_crewing": {
      const seat = text(d.appliance);
      const to = text(d.to_station) ?? text(d.to);
      const named = (ids: unknown, what: string) => {
        const people = Array.isArray(ids) ? ids.flatMap((id) => nameOf(String(id)) ?? []) : [];
        return people.length ? `${people.join(" and ")} ${what}` : null;
      };
      parts.push(
        person ?? text(d.external_name),
        Array.isArray(d.moves) && d.moves.length ? `${d.moves.length} people` : null,
        to ? `to ${to}` : d.from ? `off ${d.from}` : seat && (/^b\d/i.test(seat) ? seat.toUpperCase() : words(seat)),
        named(d.on_canteen, "on canteen") ?? named(d.off_canteen, "off canteen"),
        named(d.not_in, "not in") ?? named(d.in_after_all, "in after all"),
        text(d.shift_type), day && ukDate(day), text(d.watch) && `${d.watch} Watch`,
      );
      break;
    }
    case "equipment_check":
      parts.push(
        typeof d.total_items === "number" ? `${d.total_items} items` : null,
        typeof d.defects_found === "number" && d.defects_found > 0 ? `${d.defects_found} missing or defective` : null,
        text(d.watch) && `${d.watch} shift`,
      );
      break;
    default: {
      const name = text(d.title) ?? text(d.summary) ?? text(d.skill_name) ?? text(d.name) ?? text(d.deleted_name) ?? text(d.value) ?? text(d.section) ?? text(d.locker) ?? text(d.file_name) ?? text(d.firefighter_name);
      const status = text(d.status);
      parts.push(
        person, name,
        d.new_name ? `now ${d.new_name}` : null,
        text(d.old_role) && text(d.new_role) ? `${d.old_role} to ${d.new_role}` : null,
        d.hours ? hoursWords(d.hours as number | string) : null, // TOIL's
        !name && status ? `now ${(STATUS[status] ?? words(status)!).toLowerCase()}` : null,
        !name && !person ? words(d.type) : null,
        day && ukDate(day),
      );
    }
  }
  return parts.filter(Boolean).join(", ");
}

const NAMES: Record<string, string> = {
  user_id: "Person", firefighter_id: "Person", for: "Person", assigned_to: "Given to", is_change_of_shift: "Change of shift",
  due_at: "Due", watch_unit: "Watch", ba: "BA", oic: "OIC", erd: "ERD", lgv: "LGV",
};

/** Everything a line recorded, as name and value, with ids turned into names. */
export function everything(details: unknown, nameOf: (id: string) => string | undefined): { name: string; value: string }[] {
  return Object.entries(readDetails(details)).flatMap(([key, v]) => {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) return [];
    const plain = key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    const name = NAMES[key] ?? plain.charAt(0).toUpperCase() + plain.slice(1);
    return [{ name, value: key === "hours" ? hoursWords(v as number | string) : say(v, nameOf) }];
  });
}

function say(v: unknown, nameOf: (id: string) => string | undefined): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string") {
    if (/^\d{4}-\d\d-\d\dT/.test(v)) return ukDateTime(v);
    if (/^\d{4}-\d\d-\d\d$/.test(v)) return ukDate(v);
    return STATUS[v] ?? nameOf(v) ?? v;
  }
  if (Array.isArray(v)) return v.map((x) => say(x, nameOf)).join(v.some((x) => x && typeof x === "object") ? "; " : ", ");
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => (k === "who" ? say(x, nameOf) : `${k.replace(/_/g, " ")} ${say(x, nameOf)}`)).join(", ");
  return String(v);
}

/** The day a run of lines happened on: "Today", "Yesterday", "Wed 16 Dec 2026". */
export function dayHeading(iso: string): string {
  const d = new Date(iso);
  return isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, "EEE d MMM yyyy");
}
