// What the Station Assistant's tools do. Reading tools look at the hub's own
// records for the person asking (WC/CC/admin); the propose_* tools only make a
// card — nothing is added until the person presses Confirm (chat.ts).
import db from "../db";
import { eventVisibility, onYourCalendar, VISIBILITY_JOINS } from "../calendar/visibility";
import { EXTRA_NAME, pickShift, sameWatch, shiftsDue, type DueShift } from "../lib/extraShifts";
import { bookingsFor } from "../lib/extraShiftsData";
import { rotaFor } from "../lib/shiftRequests";
import { shiftTimes } from "../lib/shiftHours";
import { slotAt, watchForSlot } from "../lib/shiftRota";
import { RIDE_BOTH, RIDE_ONE, shiftStrength } from "../lib/strength";
import { idsOn, loadStrengthData } from "../lib/strengthData";
import { hoursWords, toMinutes } from "../lib/hoursMinutes";
import { toilAvailable } from "../lib/toilData";
import { checkToilRecord, describeToilRecord } from "../lib/toilRecord";
import {
  ISO_DATE, checkBookingProposal, checkCalendarProposal, checkNoteProposal, checkToilProposal, checkTrainingProposal,
  missingWindow, partName, timeOffIn, ukDateTimeLabel, ukDayLabel, ukLocal, ukToday, type CheckSighting, type CheckedProposal, type PersonRef,
} from "../lib/assistantRules";
import { absenceViewerFor, seesEveryWatch, visiblePersonIds } from "../lib/absenceAccess";
import { monthsBefore, personAbsenceRecord, watchAbsenceLine, type AbsenceOptions, type AbsenceRecordRow } from "../lib/absenceSummary";
import { drivingLabel } from "../lib/driving";
import { dutyDayCheckForWatch, triggerThresholds } from "../lib/sickness";
import { checkFormProposal } from "../lib/formProposal";
import { PEOPLE_QUALIFICATIONS, skillDue, type PeopleQualification } from "../lib/peopleQualifications";
import { OfficeError } from "../lib/office/zip";
import { describeForm, openForm, scanForm } from "./forms";
import { anyPassages, readNote, readPages, savedNotes, searchPassages, type Passage } from "./knowledge";
import { replaceOlderCards, toilRecordOf } from "./toilRecord";

export interface Viewer {
  id: string;
  name: string;
  role: string;
  isAdmin: boolean;
  watch: string | null;
}

type SearchResultBlock = {
  type: "search_result";
  source: string;
  title: string;
  content: { type: "text"; text: string }[];
  citations: { enabled: boolean };
};
export interface ToolOutcome {
  content: string | SearchResultBlock[];
  is_error?: boolean;
}

/** A tool's input was wrong: told back to the assistant so it can fix it. */
class ToolInputError extends Error {}

const json = (v: unknown) => JSON.stringify(v, null, 1);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const int = (v: unknown, dflt: number, lo: number, hi: number) => {
  const n = Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.trunc(Number(v)) : dflt;
  return Math.min(hi, Math.max(lo, n));
};

function dateRange(input: Record<string, unknown>, maxDays = 400): { from: string; to: string } {
  const from = str(input.from), to = str(input.to);
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) throw new ToolInputError("from and to must be dates like 2026-12-01.");
  if (to < from) throw new ToolInputError("to is before from.");
  if ((ukLocal(to).getTime() - ukLocal(from).getTime()) / 86_400_000 > maxDays) throw new ToolInputError(`Ask for ${maxDays} days at most.`);
  return { from, to };
}

/** "Blue (1st Day)" — the watch on duty at a moment, from the rota. */
export function onDutyAt(at: Date | string): string | null {
  const w = watchForSlot(slotAt(new Date(at)));
  return w ? `${w.watch} (${w.label})` : null;
}

// ─── Knowledge ───────────────────────────────────────────────────────────────

/** Each passage as a citable search result: "SOP title — page 4" (or "section 2" of a Word file, "sheet 1" of an Excel file). */
export function asSearchResults(passages: Passage[]): SearchResultBlock[] {
  return passages.map((p) => {
    const part = partName(p.file_name);
    return {
      type: "search_result",
      // Only a PDF can be opened at a page.
      source: p.policy_id != null ? `hub:document/${p.policy_id}${p.page && part === "page" ? `#page=${p.page}` : ""}` : `hub:note/${p.note_id}`,
      title: p.policy_id != null
        ? `${p.title}${p.page ? ` — ${part} ${p.page}` : ""} (document ${p.policy_id})`
        : `Note: ${p.title} (note ${p.note_id})`,
      content: [{ type: "text", text: p.text }],
      citations: { enabled: true },
    };
  });
}

async function searchKnowledge(input: Record<string, unknown>, viewer: Viewer): Promise<ToolOutcome> {
  const query = str(input.query);
  if (!query) throw new ToolInputError("Say what to search for.");
  const found = await searchPassages(query.slice(0, 300), int(input.limit, 6, 1, 10), viewer.id);
  if (!found.length) {
    return {
      content: (await anyPassages(viewer.id))
        ? `Nothing in Documents matched "${query}". Try other words, or list_documents to see what's there.`
        : "Documents is empty: no SOPs have been uploaded (or read) yet, and this person has saved no notes. Say so, and that a WC can upload the SOPs in Library → Documents.",
    };
  }
  return { content: asSearchResults(found) };
}

async function readDocument(input: Record<string, unknown>, viewer: Viewer): Promise<ToolOutcome> {
  if (input.note_id != null) {
    const note = await readNote(int(input.note_id, 0, 0, Number.MAX_SAFE_INTEGER), viewer.id);
    if (!note) throw new ToolInputError("This person has no saved note with that id.");
    return { content: asSearchResults([note]) };
  }
  const id = int(input.document_id, 0, 0, Number.MAX_SAFE_INTEGER);
  const doc = await db.rawQueryRow<{ title: string; file_name: string; pages: number | null; problem: string | null }>(
    `SELECT title, file_name, COALESCE(index_pages, total_pages) AS pages, index_error AS problem FROM policy_docs WHERE id = $1`, id
  );
  if (!doc) throw new ToolInputError("There's no document with that id — use list_documents.");
  if (doc.problem) return { content: `"${doc.title}" couldn't be read: ${doc.problem}` };
  const part = partName(doc.file_name);
  const from = int(input.from_page, 1, 1, 10_000);
  const to = Math.min(int(input.to_page, from + 3, from, 10_000), from + 7);
  const pages = await readPages(id, from, to);
  if (!pages.length) return { content: `"${doc.title}" has no readable text in ${part}s ${from}–${to}${doc.pages ? ` (it has ${doc.pages} ${part}${doc.pages === 1 ? "" : "s"})` : ""}.` };
  return { content: asSearchResults(pages) };
}

async function listDocuments(viewer: Viewer): Promise<ToolOutcome> {
  const docs = await db.rawQueryAll<{ id: number; title: string; file_name: string; category: string | null; pages: number | null; read: boolean; problem: string | null; version: string | null }>(
    `SELECT id::int AS id, title, file_name, category, version, COALESCE(index_pages, total_pages) AS pages, indexed_at IS NOT NULL AS read, index_error AS problem
     FROM policy_docs ORDER BY lower(title)`
  );
  const fileKind = (name: string) => /\.(docx|docm)$/i.test(name) ? "Word (can be filled in)" : /\.(xlsx|xlsm)$/i.test(name) ? "Excel (can be filled in)"
    : /\.doc$/i.test(name) ? "old Word .doc" : /\.xls$/i.test(name) ? "old Excel .xls" : "PDF";
  const notes = (await savedNotes(viewer.id)).slice(0, 200);
  return {
    content: json({
      documents: docs.map((d) => ({
        id: d.id, title: d.title, file: fileKind(d.file_name), category: d.category, version: d.version,
        [`${partName(d.file_name)}s`]: d.pages,
        status: d.problem ? `can't be read: ${d.problem}` : d.read ? "read" : "waiting to be read",
      })),
      notes: notes.map((n) => ({ id: n.id, title: n.title, source: n.source, saved: ukDayLabel(n.created_at) })),
    }),
  };
}

// ─── Kit and the J4 ──────────────────────────────────────────────────────────

const CATEGORIES = ["BA", "Ladders", "Hose", "TIC", "PPE", "Tools", "Medical", "Other"];

async function equipmentReport(input: Record<string, unknown>): Promise<ToolOutcome> {
  const appliance = str(input.appliance).toUpperCase() || null;
  const category = CATEGORIES.find((c) => c.toLowerCase() === str(input.category).toLowerCase()) ?? null;
  if (str(input.category) && !category) throw new ToolInputError(`category must be one of ${CATEGORIES.join(", ")}.`);
  const since = str(input.since) || null;
  if (since && !ISO_DATE.test(since)) throw new ToolInputError("since must be a date like 2026-11-01.");
  const includeResolved = input.include_resolved === true;

  const appliances = await db.rawQueryAll<{ id: number; call_sign: string; name: string }>(
    `SELECT id::int AS id, call_sign, name FROM appliances WHERE active AND ($1::text IS NULL OR upper(call_sign) = $1) ORDER BY call_sign`,
    appliance
  );
  if (appliance && !appliances.length) {
    const all = await db.rawQueryAll<{ call_sign: string }>(`SELECT call_sign FROM appliances WHERE active ORDER BY call_sign`);
    throw new ToolInputError(`No appliance ${appliance}. The appliances are ${all.map((a) => a.call_sign).join(", ")}.`);
  }
  const ids = appliances.map((a) => a.id);

  const items = await db.rawQueryAll<{ appliance_id: number; name: string; category: string; serial_number: string | null; quantity: number; locker: string | null; shelf: string | null }>(
    `SELECT appliance_id::int AS appliance_id, name, category, serial_number, quantity, locker, shelf
     FROM equipment_items WHERE active AND appliance_id = ANY($1::int[]) AND ($2::text IS NULL OR category = $2)
     ORDER BY appliance_id, sort_order, name`,
    ids, category
  );

  const kit = appliances.map((a) => {
    const mine = items.filter((i) => i.appliance_id === a.id);
    if (category) {
      return {
        appliance: a.call_sign, name: a.name,
        items: mine.map((i) => ({
          item: i.name, serial: i.serial_number ?? undefined, quantity: i.quantity,
          where: [i.locker, i.shelf].filter(Boolean).join(", ") || undefined,
        })),
      };
    }
    const counts: Record<string, number> = {};
    for (const i of mine) counts[i.category] = (counts[i.category] ?? 0) + 1;
    return {
      appliance: a.call_sign, name: a.name, kit_lines_by_category: counts,
      ba_sets: mine.filter((i) => i.category === "BA").map((i) => i.serial_number ? `${i.name} (serial ${i.serial_number})` : i.name),
    };
  });

  const lines = await db.rawQueryAll<{
    id: number; defect_type: string; title: string | null; description: string; status: string;
    reported_at: Date; resolved_at: Date | null; watch: string | null; j7_raised: boolean; location: string | null;
    item_id: number | null; item: string | null; category: string | null; serial_number: string | null;
    call_sign: string | null; reported_by: string | null; resolved_by: string | null;
  }>(
    `SELECT d.id::int AS id, d.defect_type, d.title, d.description, d.status, d.reported_at, d.resolved_at, d.watch,
            d.j7_raised, d.location, ei.id::int AS item_id, ei.name AS item, ei.category, ei.serial_number,
            a.call_sign, u.name AS reported_by, ru.name AS resolved_by
     FROM equipment_defects d
     LEFT JOIN equipment_items ei ON ei.id = d.equipment_item_id
     LEFT JOIN appliances a ON a.id = d.appliance_id
     LEFT JOIN users u ON u.id = d.reported_by
     LEFT JOIN users ru ON ru.id = d.resolved_by
     WHERE ($1::text IS NULL OR upper(a.call_sign) = $1)
       AND ($2::text IS NULL OR ei.category = $2)
       AND ($3::boolean OR d.status <> 'Resolved')
       AND ($4::date IS NULL OR d.reported_at >= $4::date)
     ORDER BY d.reported_at DESC LIMIT 200`,
    appliance, category, includeResolved, since
  );

  const itemIds = [...new Set(lines.map((l) => l.item_id).filter((x): x is number => x != null))];
  const sightings = itemIds.length
    ? await db.rawQueryAll<{ item_id: number; status: CheckSighting["status"]; at: Date; by: string | null; by_watch: string | null }>(
      `SELECT ci.equipment_item_id::int AS item_id, ci.status, COALESCE(c.completed_at, c.started_at) AS at,
              u.name AS by, u.watch_unit AS by_watch
       FROM equipment_check_items ci
       JOIN equipment_checks c ON c.id = ci.check_id
       LEFT JOIN users u ON u.id = c.checked_by
       WHERE ci.equipment_item_id = ANY($1::int[])
       ORDER BY at`,
      itemIds
    )
    : [];

  const seen = (s: CheckSighting | null) => s && {
    when: ukDateTimeLabel(s.at), checked_by: s.by ?? undefined, watch_on_duty: onDutyAt(s.at) ?? s.watch ?? undefined,
  };

  const j4 = lines.map((l) => {
    const mine = sightings.filter((s) => s.item_id === l.item_id).map((s) => ({ at: s.at, status: s.status, watch: s.by_watch, by: s.by }));
    const w = l.item_id != null ? missingWindow(mine, l.reported_at) : null;
    return {
      line: l.id,
      kind: l.defect_type,
      appliance: l.call_sign ?? undefined,
      item: l.item ?? l.title ?? undefined,
      category: l.category ?? undefined,
      serial: l.serial_number ?? undefined,
      problem: l.title && l.title !== l.item ? l.title : undefined,
      notes: l.description || undefined,
      where: l.location ?? undefined,
      status: l.status,
      j7_raised: l.j7_raised,
      reported: ukDateTimeLabel(l.reported_at),
      reported_by: l.reported_by ?? undefined,
      watch_that_put_it_up: l.watch ?? undefined,
      watch_on_duty_when_reported: onDutyAt(l.reported_at) ?? undefined,
      ...(w ? {
        last_found_ok: seen(w.last_ok) ?? "no earlier J4 check in the hub found it OK",
        first_found_wrong: seen(w.first_found) ?? undefined,
      } : {}),
      resolved: l.resolved_at ? `${ukDateTimeLabel(l.resolved_at)}${l.resolved_by ? ` by ${l.resolved_by}` : ""}` : undefined,
    };
  });

  return {
    content: json({
      filter: { appliance: appliance ?? "all", category: category ?? "all", lines: includeResolved ? "all J4 lines" : "open and ordered J4 lines", since: since ?? undefined },
      kit,
      kit_note: category ? undefined : "Counts only — ask with a category for the full list.",
      j4_lines: j4,
      how_to_read: "reported = when the line went on the J4 board. last_found_ok / first_found_wrong come from the J4 checks recorded in the hub: the item went missing or wrong between those two checks. watch_on_duty is from the station rota.",
    }),
  };
}

// ─── People, calendar, bookings, training, rota ──────────────────────────────

// The crewing qualifications on a profile (driving is worked out separately:
// lib/driving.ts), and the SQL each find_people qualification filter means.
const QUALIFICATION_COLUMNS = [
  ["oic", "OIC"], ["ba", "BA"], ["prps", "PRPS"], ["mass_decon", "Mass Decon"], ["hooklift_operator", "Hooklift / Prime Mover"],
] as const;
const QUALIFICATION_FILTERS: Record<PeopleQualification, string> = {
  "Driver": "p.driver_lgv AND p.driver_erd",
  "On the driver pathway": "p.driver_pathway_status IS NOT NULL AND p.driver_pathway_status <> 'passed'",
  "Hooklift / Prime Mover": "p.hooklift_operator",
  "BA": "p.ba",
  "OIC": "p.oic",
  "PRPS": "p.prps",
  "Mass Decon": "p.mass_decon",
};

const isPeopleQualification = (q: string): q is PeopleQualification => (PEOPLE_QUALIFICATIONS as readonly string[]).includes(q);

async function findPeople(input: Record<string, unknown>): Promise<ToolOutcome> {
  const name = str(input.name);
  const qualification = str(input.qualification);
  const skill = str(input.skill);
  if (qualification && !isPeopleQualification(qualification)) {
    throw new ToolInputError(`qualification must be one of: ${PEOPLE_QUALIFICATIONS.join(", ")}.`);
  }
  // The filter is one of the fixed SQL snippets above, never the input itself.
  const qualSql = isPeopleQualification(qualification) ? QUALIFICATION_FILTERS[qualification] : "true";
  const rows = await db.rawQueryAll<{
    name: string; rank: string | null; role: string; watch_unit: string | null; profile_id: number | null;
    oic: boolean | null; ba: boolean | null; prps: boolean | null; mass_decon: boolean | null; hooklift_operator: boolean | null;
    driver_lgv: boolean | null; driver_erd: boolean | null; driver_pathway_status: string | null;
    lgv_passed: string | null; erd_passed: string | null; signed_in: boolean;
  }>(
    `SELECT u.name, u.rank, u.role, u.watch_unit, p.id::int AS profile_id, u.is_active AS signed_in,
            p.oic, p.ba, p.prps, p.mass_decon, p.hooklift_operator, p.driver_lgv, p.driver_erd, p.driver_pathway_status,
            p.driver_pathway_lgv_passed_date::text AS lgv_passed, p.driver_pathway_erd_passed_date::text AS erd_passed
     FROM users u
     LEFT JOIN LATERAL (SELECT * FROM firefighter_profiles fp WHERE fp.user_id = u.id ORDER BY fp.id LIMIT 1) p ON true
     -- Still at the station: someone who hasn't signed in yet is still on the
     -- watch and can be crewed and booked (is_active only means signed in).
     WHERE u.left_at IS NULL
       AND ($1::text = '' OR u.name ILIKE '%' || $1 || '%')
       AND ($2::text = '' OR lower(u.watch_unit) = lower($2))
       AND ($3::text = '' OR u.role = $3)
       AND ($4::text = '' OR EXISTS (SELECT 1 FROM skill_renewals r WHERE r.profile_id = p.id AND r.skill_name ILIKE '%' || $4 || '%'))
       AND (${qualSql})
     ORDER BY u.watch_unit NULLS LAST, CASE u.role WHEN 'WC' THEN 0 WHEN 'CC' THEN 1 ELSE 2 END, u.name
     LIMIT 120`,
    name, str(input.watch), str(input.role), skill
  );
  if (!rows.length) {
    const what = [name && `named "${name}"`, qualification, skill && `with a "${skill}" skill`].filter(Boolean).join(", ");
    return { content: what ? `No one at the station matches (${what}).` : "No one matches." };
  }

  const ids = rows.map((r) => r.profile_id).filter((id): id is number => id !== null);
  const skills = ids.length
    ? await db.rawQueryAll<{ profile_id: number; skill_name: string; acquired: string | null; expiry: string | null }>(
        `SELECT profile_id::int AS profile_id, skill_name, acquired_date::text AS acquired, expiry_date::text AS expiry
         FROM skill_renewals WHERE profile_id = ANY($1::bigint[]) ORDER BY skill_name`,
        ids
      )
    : [];
  const today = ukToday();
  const allSkills = input.include_skills === true || (!!name && rows.length <= 3);
  const skillMatch = skill.toLowerCase();

  return {
    content: json({
      people: rows.map((r) => {
        const own = skills.filter((s) => s.profile_id === r.profile_id);
        const dated = (s: (typeof own)[number]) => ({
          skill: s.skill_name, since: s.acquired ?? undefined, expires: s.expiry ?? undefined, status: skillDue(s.expiry, today, 100_000) ?? undefined,
        });
        return {
          name: r.name,
          rank: r.rank ?? undefined,
          role: r.role,
          watch: r.watch_unit ?? undefined,
          ...(r.signed_in ? {} : { account: "Hasn't signed in to the hub yet (Pending Login). Still at the station: can be booked, crewed and put on the rota." }),
          ...(r.profile_id === null
            ? { profile: "No profile in the hub, so no qualifications recorded." }
            : {
                driving: drivingLabel(r),
                lgv_passed: r.driver_lgv ? r.lgv_passed ?? undefined : undefined,
                erd_passed: r.driver_erd ? r.erd_passed ?? undefined : undefined,
                qualifications: QUALIFICATION_COLUMNS.filter(([col]) => r[col]).map(([, label]) => label),
                ...(allSkills
                  ? { skills: own.map(dated) }
                  : {
                      expired_or_due: own.flatMap((s) => {
                        const due = skillDue(s.expiry, today);
                        return due ? [{ skill: s.skill_name, expires: s.expiry ?? undefined, status: due }] : [];
                      }),
                      ...(skill ? { matching_skills: own.filter((s) => s.skill_name.toLowerCase().includes(skillMatch)).map(dated) } : {}),
                    }),
              }),
        };
      }),
      how_to_read:
        "driving: someone is a Driver once they've passed ERD (the last step of the driver pathway) and can then drive the pumps and the prime mover; anyone before that, including passed LGV, is on the pathway and not a Driver. " +
        "Hooklift / Prime Mover means they've done the course and can work the hooklift. " +
        (allSkills ? "skills lists every skill on their Skills tab with dates." : "expired_or_due lists skills that have expired or expire within 90 days; ask with include_skills for every skill.") +
        ` Today is ${today}.`,
    }),
  };
}

// ─── Absence ─────────────────────────────────────────────────────────────────

const WHO_SEES_ABSENCE = "Absence records can only be seen by the WC and CCs on the person's own watch (and an admin who isn't on a watch).";

const ABSENCE_HOW_TO_READ =
  "Sickness totals count approved sickness only, the way the hub's profile page does: overlapping bookings once, and a sickness that's still open (not booked back fit) up to today. " +
  "duty_days = rostered shifts (day or night) missed, from their watch's rota; the hub counts these as the Handbook's 'working days'. A sickness that fell only on rest days isn't counted as an absence. calendar_days counts every day. " +
  "absence_triggers applies the Attendance Management Handbook's triggers (as set in the hub's Settings) to these figures. Confirm them against the Handbook (search_knowledge) and cite it, and say what it says happens next. " +
  "The hub doesn't record whether an absence was self-certified or unauthorised, or whether it was pregnancy-related (the Handbook leaves that out of the triggers) unless the reason says so. sick_line_uploaded only says whether a sick line (fit note) image is on the record; 'no' doesn't prove it was self-certified. Ask the person for anything you need that isn't here.";

async function absenceRecord(input: Record<string, unknown>, viewer: Viewer): Promise<ToolOutcome> {
  const name = str(input.name);
  const watch = str(input.watch);
  const months = int(input.months, 12, 1, 36);
  const includeLeave = input.include_leave === true;

  const access = await absenceViewerFor(viewer);
  const visible = await visiblePersonIds(access);
  const people = await db.rawQueryAll<{ id: string; name: string; role: string; watch: string | null }>(
    `SELECT u.id, u.name, u.role, COALESCE(u.watch_unit, p.watch) AS watch
     FROM users u
     LEFT JOIN LATERAL (SELECT fp.watch FROM firefighter_profiles fp WHERE fp.user_id = u.id ORDER BY fp.id LIMIT 1) p ON true
     WHERE u.left_at IS NULL
       AND ($1::text = '' OR u.name ILIKE '%' || $1 || '%')
       AND ($2::text = '' OR lower(COALESCE(u.watch_unit, p.watch)) = lower($2))
     ORDER BY 4 NULLS LAST, CASE u.role WHEN 'WC' THEN 0 WHEN 'CC' THEN 1 ELSE 2 END, u.name
     LIMIT 300`,
    name, watch
  );
  // Your own record only when you ask for it by name; the watch list is everyone else.
  const shown = people.filter((p) => visible.has(p.id) && (name !== "" || p.id !== viewer.id));
  const hidden = people.filter((p) => !visible.has(p.id));
  const yours = access.watch ? `your own watch (${access.watch})` : "your own watch, and the hub doesn't have you on a watch at this station";

  if (!people.length) return { content: name ? `No one at the station is called "${name}". Check the name with find_people.` : `No one is on ${watch} Watch.` };
  if (!shown.length) {
    if (!name) return { content: `${viewer.name} can only see absence records for ${yours}. ${WHO_SEES_ABSENCE}` };
    const who = hidden.map((p) => `${p.name}${p.watch ? ` (${p.watch} Watch)` : ""}`).join(", ");
    return { content: `${viewer.name} can't see ${who}'s absence record. ${WHO_SEES_ABSENCE} They can see ${yours}.` };
  }

  const today = ukToday();
  const listFrom = monthsBefore(today, months);
  const rows = await db.rawQueryAll<AbsenceRecordRow & { user_id: string }>(
    `SELECT a.firefighter_id AS user_id, a.type, a.status, a.start_date::text AS start_date, a.end_date::text AS end_date,
            a.returned_to_work_at, a.reason, COALESCE(a.sick_line_document, '') <> '' AS sick_line,
            b.shift_label AS btw_shift_label, b.done_at AS btw_done_at
     FROM absences a
     LEFT JOIN back_to_work_interviews b ON b.absence_id = a.id
     WHERE a.firefighter_id = ANY($1::text[])
       AND ($2::boolean OR a.type IN ('sickness', 'other'))
       AND (a.end_date >= $3::date OR (a.type = 'sickness' AND a.returned_to_work_at IS NULL))
     ORDER BY a.start_date DESC`,
    shown.map((p) => p.id), includeLeave, monthsBefore(today, Math.max(months, 12))
  );
  const thresholds = await triggerThresholds();
  const label = (d: Date | string) => ukDayLabel(typeof d === "string" && ISO_DATE.test(d) ? ukLocal(d) : d);
  const optionsFor = (p: { watch: string | null }): AbsenceOptions => ({ today, isDutyDay: dutyDayCheckForWatch(p.watch), thresholds, label });
  const rowsOf = (id: string) => rows.filter((r) => r.user_id === id);

  if (name && shown.length <= 3) {
    return {
      content: json({
        people: shown.map((p) => ({
          name: p.name, role: p.role, watch: p.watch ?? undefined,
          listing: `${label(listFrom)} to today${includeLeave ? "" : " (sickness and other absence; leave left out)"}`,
          ...personAbsenceRecord(rowsOf(p.id), listFrom, optionsFor(p)),
        })),
        also_matched: hidden.length ? `${hidden.map((p) => p.name).join(", ")} (not shown: not on ${yours})` : undefined,
        how_to_read: `${ABSENCE_HOW_TO_READ} Today is ${today}.`,
      }),
    };
  }

  const lines = shown.map((p) => ({ p, line: watchAbsenceLine(rowsOf(p.id), optionsFor(p)) }));
  return {
    content: json({
      showing: watch ? `${watch} Watch` : seesEveryWatch(access) ? "every watch" : `${access.watch} Watch`,
      sickness_in_last_12_months: lines.filter((l) => l.line).map(({ p, line }) => ({ name: p.name, role: p.role, watch: p.watch ?? undefined, ...line })),
      no_sickness_in_last_12_months: lines.filter((l) => !l.line).map(({ p }) => p.name),
      how_to_read: `${ABSENCE_HOW_TO_READ} Ask for one person by name to see each absence. Today is ${today}.`,
    }),
  };
}

async function calendarEntries(input: Record<string, unknown>, viewer: Viewer): Promise<ToolOutcome> {
  const { from, to } = dateRange(input, 120);
  const watch = str(input.watch) || viewer.watch;
  const vis = eventVisibility(viewer.id, watch, 1); // $1 is the viewer
  const p = vis.nextParam;
  const rows = await db.rawQueryAll<{ title: string; event_type: string; calendar_visibility: string; start_time: Date; end_time: Date; all_day: boolean; location: string | null; watch: string | null; cancelled_at: Date | null }>(
    `SELECT DISTINCT ce.id, ce.title, ce.event_type, ce.calendar_visibility, ce.start_time, ce.end_time, ce.all_day, ce.location, ce.watch, ce.cancelled_at
     FROM calendar_events ce ${VISIBILITY_JOINS}
     WHERE ${vis.conditions.join(" AND ")} AND ${onYourCalendar("$1")} AND ce.end_time >= $${p} AND ce.start_time < $${p + 1}
     ORDER BY ce.start_time LIMIT 300`,
    ...vis.params, ukLocal(from), new Date(ukLocal(to).getTime() + 86_400_000)
  );
  if (!rows.length) return { content: `Nothing in the calendar from ${ukDayLabel(ukLocal(from))} to ${ukDayLabel(ukLocal(to))}.` };
  return {
    content: json({
      showing: `station-wide, ${watch ? `${watch} Watch` : "every watch"}, and ${viewer.name}'s personal entries`,
      entries: rows.map((e) => ({
        title: e.title,
        when: e.all_day ? `${ukDayLabel(e.start_time)} (all day)` : `${ukDateTimeLabel(e.start_time)} – ${ukDateTimeLabel(e.end_time)}`,
        calendar: e.calendar_visibility === "watch" ? `${e.watch ?? ""} Watch`.trim() : e.calendar_visibility,
        kind: e.event_type,
        where: e.location ?? undefined,
        cancelled: e.cancelled_at ? true : undefined,
      })),
    }),
  };
}

const TYPE_LABEL: Record<string, string> = {
  h4h: "Head for Head", flexi: "Flexi day", flexi_payback: "Flexi payback", toil: "TOIL",
  orange_day: "Orange day", overtime: "Overtime", training: "Training",
};

async function shiftBookings(input: Record<string, unknown>): Promise<ToolOutcome> {
  const { from, to } = dateRange(input);
  const person = str(input.person);
  const requests = await db.rawQueryAll<{ id: number; type: string; status: string; user_name: string; watch: string; shift_date: string; shift_type: string; day_night: string; cover_name: string | null; cover_watch: string | null; payback_date: string | null; notes: string | null }>(
    `SELECT id::int AS id, type, status, user_name, watch, shift_date::text AS shift_date, shift_type, day_night,
            cover_name, cover_watch, payback_date::text AS payback_date, notes
     FROM shift_requests
     WHERE shift_date BETWEEN $1::date AND $2::date
       AND ($3::text = '' OR user_name ILIKE '%' || $3 || '%' OR cover_name ILIKE '%' || $3 || '%')
     ORDER BY shift_date, user_name LIMIT 300`,
    from, to, person
  );
  const other = await db.rawQueryAll<{ type: string; name: string; watch_unit: string; start_date: string; end_date: string; shift_day_night: string | null; covering: string | null; covering_watch: string | null; toil_hours: string | null; overtime_hours: string | null; notes: string | null }>(
    `SELECT sa.type, u.name, sa.watch_unit, sa.start_date::text AS start_date, sa.end_date::text AS end_date, sa.shift_day_night,
            COALESCE(cu.name, sa.covering_name) AS covering, sa.covering_watch, sa.toil_hours::text AS toil_hours,
            sa.overtime_hours::text AS overtime_hours, sa.notes
     FROM shift_adjustments sa
     JOIN users u ON u.id = sa.user_id
     LEFT JOIN users cu ON cu.id = sa.covering_user_id
     WHERE sa.type NOT IN ('h4h', 'flexi') AND sa.end_date >= $1::date AND sa.start_date <= $2::date
       AND ($3::text = '' OR u.name ILIKE '%' || $3 || '%' OR COALESCE(cu.name, sa.covering_name, '') ILIKE '%' || $3 || '%')
     ORDER BY sa.start_date, u.name LIMIT 300`,
    from, to, person
  );
  if (!requests.length && !other.length) return { content: `No bookings from ${ukDayLabel(ukLocal(from))} to ${ukDayLabel(ukLocal(to))}${person ? ` for "${person}"` : ""}.` };
  return {
    content: json({
      head_for_heads_and_flexi: requests.map((r) => ({
        ref: r.id, what: TYPE_LABEL[r.type] ?? r.type, status: r.status, person: r.user_name, watch: r.watch,
        shift: `${ukDayLabel(ukLocal(r.shift_date, "12:00"))} ${r.shift_type || r.day_night}`,
        covered_by: r.cover_name ? `${r.cover_name}${r.cover_watch ? ` (${r.cover_watch})` : ""}` : undefined,
        payback: r.payback_date ? ukDayLabel(ukLocal(r.payback_date, "12:00")) : undefined,
        notes: r.notes ?? undefined,
      })),
      other_bookings: other.map((o) => ({
        what: TYPE_LABEL[o.type] ?? o.type, person: o.name, watch: o.watch_unit,
        dates: o.start_date === o.end_date ? ukDayLabel(ukLocal(o.start_date, "12:00")) : `${ukDayLabel(ukLocal(o.start_date, "12:00"))} – ${ukDayLabel(ukLocal(o.end_date, "12:00"))}`,
        shift: o.shift_day_night ?? undefined,
        covered_by: o.covering ?? undefined, [o.type === "toil" ? "off_a_shift_with_watch" : "with_watch"]: o.covering_watch ?? undefined,
        hours: o.toil_hours ? hoursWords(o.toil_hours) : o.overtime_hours ?? undefined, notes: o.notes ?? undefined,
      })),
    }),
  };
}

async function trainingSessions(input: Record<string, unknown>): Promise<ToolOutcome> {
  const { from, to } = dateRange(input);
  const rows = await db.rawQueryAll<{ watch: string; training_date: string; shift_type: string | null; training_type: string; topic: string; status: string; duration_hours: string | null }>(
    `SELECT watch, training_date::text AS training_date, shift_type, training_type, topic, status, duration_hours::text AS duration_hours
     FROM training_records
     WHERE training_date BETWEEN $1::date AND $2::date AND ($3::text = '' OR lower(watch) = lower($3))
     ORDER BY training_date, watch LIMIT 300`,
    from, to, str(input.watch)
  );
  if (!rows.length) return { content: "No training sessions in that time." };
  return {
    content: json(rows.map((r) => ({
      watch: r.watch, date: ukDayLabel(ukLocal(r.training_date, "12:00")), shift: r.shift_type ?? undefined,
      type: r.training_type, topic: r.topic, status: r.status, hours: r.duration_hours ?? undefined,
    }))),
  };
}

function watchOnDuty(input: Record<string, unknown>): ToolOutcome {
  const date = str(input.date);
  const time = str(input.time) || "12:00";
  let at: Date;
  try { at = ukLocal(date, time); } catch (e) { throw new ToolInputError((e as Error).message); }
  const slot = slotAt(at);
  const w = watchForSlot(slot);
  return {
    content: w
      ? `${ukDateTimeLabel(at)}: ${w.watch} Watch on duty (${w.label}, the ${slot.type} shift ${shiftTimes(slot.date, slot.type)} dated ${ukDayLabel(ukLocal(slot.date, "12:00"))}).`
      : `${ukDateTimeLabel(at)}: the rota doesn't show a watch on duty.`,
  };
}

// ─── Forms ───────────────────────────────────────────────────────────────────

async function readForm(input: Record<string, unknown>): Promise<ToolOutcome> {
  const form = await openForm(int(input.document_id, 0, 0, Number.MAX_SAFE_INTEGER));
  if (typeof form === "string") return { content: form };
  try {
    return { content: describeForm(form, scanForm(form)) };
  } catch (e) {
    if (e instanceof OfficeError) return { content: `"${form.title}" can't be read as a form: ${e.message}` };
    throw e;
  }
}

async function proposeFilledForm(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const form = await openForm(int(input.document_id, 0, 0, Number.MAX_SAFE_INTEGER));
  if (typeof form === "string") throw new ToolInputError(form);
  let p: CheckedProposal;
  try {
    p = checkFormProposal(input, form, { today: ukToday(), senderName: ctx.viewer.name });
  } catch (e) {
    if (e instanceof OfficeError || e instanceof Error) throw new ToolInputError(e.message);
    throw e;
  }
  return saveProposal(ctx, p);
}

// ─── Suggestions ─────────────────────────────────────────────────────────────

/** Finds one person at the station by name. Null when no one matches; throws when several do. */
async function onePerson(name: string): Promise<PersonRef | null> {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  // Still at the station, signed in or not: someone who hasn't signed in yet
  // (Pending Login) is still on the watch and can be booked or cover a shift.
  const active = `left_at IS NULL`;
  const exact = await db.rawQueryAll<PersonRef>(`SELECT id, name FROM users WHERE ${active} AND lower(name) = lower($1)`, clean);
  if (exact.length === 1) return exact[0];
  const words = clean.toLowerCase().split(" ").filter((w) => w.length > 1);
  const like = await db.rawQueryAll<PersonRef>(
    `SELECT id, name FROM users WHERE ${active} AND lower(name) LIKE ALL($1::text[]) ORDER BY name LIMIT 6`,
    words.map((w) => `%${w}%`)
  );
  if (like.length === 1) return like[0];
  if (like.length > 1) throw new ToolInputError(`More than one person matches "${clean}": ${like.map((p) => p.name).join(", ")}. Ask which one.`);
  return null;
}

/** Keeps the card, and tells the assistant it's showing (with anything more it should say about it). */
async function saveProposal(ctx: ToolContext, p: CheckedProposal, ...more: string[]): Promise<ToolOutcome> {
  const { chatId, viewer, toolUseId } = ctx;
  const row = await db.rawQueryRow<{ id: number }>(
    `INSERT INTO assistant_proposals (chat_id, user_id, tool_use_id, kind, payload, summary)
     VALUES ($1, $2, $3, $4, $5::text::jsonb, $6) RETURNING id::int AS id`,
    chatId, viewer.id, toolUseId, p.kind, JSON.stringify(p.payload), p.summary
  );
  if (p.kind === "form") {
    return {
      content: `Card #${row?.id} is now showing to ${viewer.name}: ${p.summary}. It lists every box and its value. Nothing is filled until they check it and press Confirm; then they can download the filled form or email it from their own email with the card's buttons. Tell them it's ready to check, and mention any box you left empty and why.`,
    };
  }
  const isRecord = p.kind === "toil_record";
  const notYet = isRecord
    ? "Nothing on the record has changed yet: it's only done if they press Confirm on the card."
    : "It has NOT been added — it's only added if they press Confirm on the card.";
  const old = isRecord ? await replaceOlderCards(row!.id, chatId, String(p.payload.user_id)) : [];
  return {
    content: [
      `Card #${row?.id} is now showing to ${viewer.name}: ${p.summary}. ${notYet} Tell them it's ready to confirm.`,
      ...(old.length ? [`It takes the place of card #${old.join(" and card #")}, which can't be pressed any more, so anything that was only on that one has to go on this.`] : []),
      ...more,
    ].join("\n"),
  };
}

/** A suggestion that doesn't add up goes back to the assistant to put right. */
function check<P extends CheckedProposal>(fn: () => P): P {
  try { return fn(); } catch (e) { throw new ToolInputError((e as Error).message); }
}

/** Who a booking is for: the named person, or whoever's asking. */
async function whoFor(input: Record<string, unknown>, viewer: Viewer): Promise<PersonRef> {
  const name = str(input.person);
  const person = name ? await onePerson(name) : { id: viewer.id, name: viewer.name };
  if (!person) throw new ToolInputError(`No one at the station is called "${name}". Check the name with find_people.`);
  return person;
}

/**
 * TOIL: the shift comes from the rota of the person's watch, and the answer
 * says what it does to their hours and to the crew, so the person confirming
 * hears both.
 */
async function proposeToil(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const person = await whoFor(input, ctx.viewer);
  const date = str(input.date);
  if (!ISO_DATE.test(date)) throw new ToolInputError("date must be a date like 2026-12-30.");
  const day = ukDayLabel(ukLocal(date, "12:00"));
  const theirWatch = (await db.rawQueryRow<{ watch: string | null }>(`SELECT watch_unit AS watch FROM users WHERE id = $1`, person.id))?.watch;
  if (!theirWatch) throw new ToolInputError(`${person.name} isn't on a watch in the hub, so there's no shift to take off.`);

  // Their own watch's shift, or an extra one they're working with another (lib/extraShifts).
  const asked = str(input.shift).toLowerCase();
  const bookings = await bookingsFor(person.id, date, date);
  const due = shiftsDue({ userId: person.id, watch: theirWatch, date, bookings });
  const named = (s: DueShift) => `${s.watch} Watch's ${s.dayNight.toLowerCase()} shift${s.extra ? ` (${EXTRA_NAME[s.extra]})` : ""}`;
  const pick = pickShift(due, asked === "day" ? "Day" : asked === "night" ? "Night" : null);
  if (!pick.shift) {
    if (pick.why === "which") {
      throw new ToolInputError(`${person.name} has two shifts on ${day}: ${due.map(named).join(" and ")}. If it isn't clear which one the TOIL is for, ask, then call this again with shift.`);
    }
    if (pick.why === "off") {
      const off = due.find((s) => s.off)!.off!;
      throw new ToolInputError(`${person.name} is already booked off that shift: ${TYPE_LABEL[off.type] ?? off.type}${off.covering_name ? `, covered by ${off.covering_name}` : ""}. If TOIL should replace it, that booking has to be removed first: they can open it on the calendar and delete it.`);
    }
    if (due.length) throw new ToolInputError(`${person.name} isn't down for a ${asked} shift on ${day}, only ${due.map(named).join(" and ")}. Check the date, and whether it's a day or a night.`);
    throw new ToolInputError(
      `${theirWatch} Watch have no shift on ${day} (${rotaFor(theirWatch, date).leave ? "annual leave" : "a rest day"} on the rota), and the hub has no extra shift booked for ${person.name} that day, so there's no TOIL to book. Check the date.`
      + (bookings.some((b) => b.type === "overtime" && b.user_id === person.id)
        ? " There's overtime booked that day, which isn't taken off as TOIL: if it isn't being worked, they change or delete the overtime."
        : " If they were due to work it for another watch, that shift has to be booked first (Log shift on the calendar)."),
    );
  }
  const { watch, dayNight, extra } = pick.shift;

  const coverName = str(input.cover);
  const cover = coverName ? await onePerson(coverName) : null;
  const otherWatch = extra && !sameWatch(watch, theirWatch) ? { watch, why: EXTRA_NAME[extra] } : null;
  const p = check(() => checkToilProposal(input, { userId: ctx.viewer.id, person, dayNight, otherWatch, cover, coverName }));
  const hours = Number(p.payload.toil_hours);

  const [available, data] = await Promise.all([toilAvailable(person.id), loadStrengthData(watch, date, date)]);
  const crew = shiftStrength({
    watch, date, dayNight, roster: data.roster, absences: data.absences,
    adjustments: [...data.adjustments, {
      user_id: person.id, user_name: person.name, type: "toil", start: date, end: date, day_night: dayNight, watch_unit: theirWatch,
      covering_watch: otherWatch?.watch ?? null, covering_user_id: cover?.id ?? null, covering_name: (p.payload.covering_name as string | undefined) ?? null,
    }],
    detachedIds: idsOn(data.detached, date, rotaFor(watch, date).label),
    notInIds: idsOn(data.notIn, date, rotaFor(watch, date).label),
  });
  const left = (toMinutes(available) - toMinutes(hours)) / 60;
  return saveProposal(ctx, p,
    left < 0
      ? `TOIL hours: the hub has ${hoursWords(available)} for ${person.name}, so this leaves ${hoursWords(left)}. It can still be confirmed, but tell them, and ask what hours ${person.name} has earned that aren't on the hub: you can add them with propose_toil_record, or they can with "Add hours" under Hours on the person's profile.`
      : `TOIL hours: ${hoursWords(available)} on the hub for ${person.name}, ${hoursWords(left)} left after this.`,
    `Crew: ${watch} Watch would have ${crew.available} available that shift. B10P1 rides with ${RIDE_ONE}, both pumps with ${RIDE_BOTH}.`,
  );
}

/** Someone's TOIL record, line by line. A WC or CC sees anyone's, as on their profile. */
async function toilRecord(input: Record<string, unknown>, viewer: Viewer): Promise<ToolOutcome> {
  const person = await whoFor(input, viewer);
  if (person.id !== viewer.id && viewer.role !== "WC" && viewer.role !== "CC") return { content: "Only a Watch or Crew Commander sees someone else's TOIL record." };
  const { watch, lines } = await toilRecordOf(person.id);
  if (!lines.length) return { content: `${person.name} has nothing on their TOIL record yet.` };
  return { content: json(describeToilRecord({ name: person.name, watch }, lines)) };
}

/** Every change to one person's TOIL record, on one card (lib/toilRecord.ts). */
async function proposeToilRecord(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const { id, role, watch: byWatch } = ctx.viewer;
  const person = await whoFor(input, ctx.viewer);
  const [{ watch, lines }, bookings] = await Promise.all([toilRecordOf(person.id), bookingsFor(person.id, "2000-01-01", ukToday())]);
  const { notes, ...p } = check(() => checkToilRecord(input, { person: { ...person, watch }, by: { id, role, watch: byWatch }, lines, bookings }));
  return saveProposal(ctx, p, ...notes);
}

/** A calendar entry. Time off the hub can book isn't put on a shared calendar as a note. */
async function proposeCalendarEntry(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const { viewer } = ctx;
  const p = check(() => checkCalendarProposal(input, { userId: viewer.id, watch: viewer.watch }));
  const names = await db.rawQueryAll<{ name: string }>(`SELECT name FROM users WHERE left_at IS NULL ORDER BY name`);
  const off = timeOffIn(String(p.payload.title), names.map((n) => n.name));
  if (!off) return saveProposal(ctx, p);
  const own = p.payload.calendar_visibility === "personal";
  if (off.tool && !own) {
    throw new ToolInputError(`That says ${off.who} is off. A calendar entry wouldn't take them off the crewing board, so book it with ${off.tool} instead; the booking puts itself on the calendar. If it isn't their time off (a reminder about a form, say), leave their name out of the title.`);
  }
  if (!own) p.summary += ` (a note only: ${off.who} stays on the crewing board)`;
  return saveProposal(ctx, p,
    off.tool
      ? `If this is ${off.who}'s time off, it won't take them off the crewing board: book it with ${off.tool} instead.`
      : `This is only a note: it doesn't take ${off.who} off the crewing board. Say so.`,
  );
}

async function propose(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const { viewer } = ctx;
  switch (name) {
    case "propose_filled_form":
      return proposeFilledForm(input, ctx);
    case "propose_calendar_entry":
      return proposeCalendarEntry(input, ctx);
    case "propose_toil":
      return proposeToil(input, ctx);
    case "propose_toil_record":
      return proposeToilRecord(input, ctx);
    case "propose_training_session":
      return saveProposal(ctx, check(() => checkTrainingProposal(input, { watch: viewer.watch })));
    case "save_to_knowledge_base":
      return saveProposal(ctx, check(() => checkNoteProposal(input)));
    case "propose_flexi_day":
    case "propose_head_for_head": {
      const person = await whoFor(input, viewer);
      if (name === "propose_flexi_day") {
        return saveProposal(ctx, check(() => checkBookingProposal("flexi", input, { userId: viewer.id, person })));
      }
      const coverName = str(input.cover);
      const cover = await onePerson(coverName);
      return saveProposal(ctx, check(() => checkBookingProposal("h4h", input, { userId: viewer.id, person, cover, coverName })));
    }
  }
  throw new ToolInputError(`There's no tool called ${name}.`);
}

// ─── Running a tool ──────────────────────────────────────────────────────────

/** Runs one tool call. Never throws: a problem goes back to the assistant as an error result. */
export interface ToolContext { chatId: number; viewer: Viewer; toolUseId: string }

export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const input = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput) ? (rawInput as Record<string, unknown>) : {};
  try {
    switch (name) {
      case "search_knowledge": return await searchKnowledge(input, ctx.viewer);
      case "read_document": return await readDocument(input, ctx.viewer);
      case "list_documents": return await listDocuments(ctx.viewer);
      case "equipment_report": return await equipmentReport(input);
      case "find_people": return await findPeople(input);
      case "absence_record": return await absenceRecord(input, ctx.viewer);
      case "calendar_entries": return await calendarEntries(input, ctx.viewer);
      case "shift_bookings": return await shiftBookings(input);
      case "toil_record": return await toilRecord(input, ctx.viewer);
      case "training_sessions": return await trainingSessions(input);
      case "watch_on_duty": return watchOnDuty(input);
      case "read_form": return await readForm(input);
      default: return await propose(name, input, ctx);
    }
  } catch (err) {
    if (err instanceof ToolInputError) return { content: err.message, is_error: true };
    console.error(`Assistant tool ${name} failed:`, err);
    return { content: `The ${name} tool hit a problem in the hub and couldn't finish. Tell the person it didn't work rather than guessing.`, is_error: true };
  }
}
