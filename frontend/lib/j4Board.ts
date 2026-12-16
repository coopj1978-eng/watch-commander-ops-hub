// The J4 board (John, Nov 2026): the whiteboard in the office, in the app.
// One column per appliance, and on each line the date, the item, a J7 tick,
// remarks and the watch that put it up. A line stays on the board until it's
// cleared; "Ordered" means a replacement or repair is on its way.
//
// Each line also says whether the kit is Missing or Defective, where it lives
// on the appliance, and how long it's been up (John, Dec 2026), so the board
// reads at a glance.

import { differenceInCalendarDays, differenceInMonths, differenceInYears } from "date-fns";
import { whereKept } from "./kitList";

export interface BoardDefect {
  id: number;
  defect_type: string;
  appliance_id: number | null;
  equipment_item_id: number | null;
  appliance_call_sign: string;
  equipment_name: string;
  title: string | null;
  description: string;
  location: string | null;
  status: string;
  j7_raised: boolean;
  watch: string | null;
  reported_at: string;
  reported_by_name: string;
  overdue: boolean;
  /** Where the kit lives (null when the line isn't tied to kit, or it has no locker yet). */
  equipment_locker?: string | null;
  equipment_shelf?: string | null;
  resolved_at?: string | null;
  /** Who cleared it off the board: a WC or CC, or the crew at a J4 check. */
  resolved_by_name?: string | null;
}

/** Missing: not on the appliance. Defective: there, but broken, out of test or away for repair. */
export type Problem = "Missing" | "Defective";

export interface BoardLine {
  id: number;
  item: string;
  remarks: string;
  status: "Open" | "Ordered" | "Resolved";
  j7: boolean;
  watch: string | null;
  date: string;
  reportedBy: string;
  overdue: boolean;
  /** The appliance it's on (null for the station). */
  applianceId: number | null;
  /**
   * How it stands with the appliance's kit list — only a line tied to a kit
   * item starts that item as missing or defective in the J4 check:
   *   "unlinked" — typed in, on an appliance, not tied to a kit item yet;
   *   "linked"   — typed in and since tied to one (the tie can be changed);
   *   null       — raised from the kit list itself, or a station line.
   */
  kit: "unlinked" | "linked" | null;
  /** What was typed in, for finding its kit item. */
  typed: string;
  problem: Problem;
  /** Where the kit lives: "Front Cab", "Offside Front · Locker 7 · Shelf 6"; "" when not known. */
  where: string;
  /** When it came off the board (cleared lines only). */
  cleared: string | null;
  /** Who cleared it (cleared lines only, when known). */
  clearedBy: string | null;
}

export interface BoardGroup {
  /** Appliance id, or "station". */
  key: string;
  heading: string;
  sub: string;
  lines: BoardLine[];
}

const clean = (s: string | null | undefined) => (s ?? "").trim();

// Words that mean the kit isn't there. "Lost pressure" is a fault, not missing kit.
const MISSING_WORDS =
  /\b(missing|lost(?! (pressure|power|air|charge))|left (at|behind)|not on (the )?(appliance|pump|machine|truck|unit|run)|not returned|never returned)\b/i;
// Words that mean it's there but no good — only to tell which comes first.
const FAULT_WORDS =
  /\b(defective|broken|damaged|faulty|fault|repairs?|expired|out of test|failed|fails|leak(s|ing)?|cracked|torn|u\/s|unserviceable|not working)\b/i;

/**
 * Missing or Defective. A J4 check writes one of the two as the title; a line
 * typed in by hand is Missing when it says so (whichever word comes first
 * wins, so "Defective – strap missing" is Defective) and Defective otherwise.
 */
export function problemOf(title: string, detail: string): Problem {
  if (/^missing$/i.test(title)) return "Missing";
  if (/^defective$/i.test(title)) return "Defective";
  const text = `${title}. ${detail}`;
  const missing = text.search(MISSING_WORDS);
  if (missing < 0) return "Defective";
  const fault = text.search(FAULT_WORDS);
  return fault >= 0 && fault < missing ? "Defective" : "Missing";
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The remarks without what the tag already says: a part that's only
 * "Missing" or "Defective" (or the old "Item marked as Defective during J4
 * check") goes, and "Defective away for repair" reads "Away for repair".
 */
function tidyRemarks(parts: string[], problem: Problem): string {
  const lead = new RegExp(`^${problem}\\b[\\s.,:;–—-]*`, "i");
  return parts
    .map((p) => clean(p))
    .filter((p) => p && !/^(missing|defective)\.?$/i.test(p) && !/^item marked as (missing|defective) during (a |the )?j4 check\.?$/i.test(p))
    .map((p) => capitalise(p.replace(lead, "")))
    .filter(Boolean)
    .join(". ");
}

/** What the line is about, and what's wrong with it — as the board's Item and Remarks. */
export function boardLine(d: BoardDefect): BoardLine {
  const title = clean(d.title);
  const detail = clean(d.description);
  let item: string;
  let parts: string[];
  if (d.defect_type === "equipment") {
    // Kit from the appliance's list: the kit is the item, the rest is remarks.
    item = clean(d.equipment_name) || title || "Equipment";
    parts = [title && title !== item ? title : "", detail];
  } else if (d.defect_type === "station") {
    const where = clean(d.location);
    item = title || where || "Station";
    parts = [where && where !== item ? where : "", detail];
  } else {
    item = title || "Appliance";
    parts = [detail];
  }
  const problem = problemOf(title, detail);
  return {
    id: d.id,
    item,
    remarks: tidyRemarks(parts, problem),
    problem,
    where: whereKept({ locker: d.equipment_locker, shelf: d.equipment_shelf }),
    cleared: d.resolved_at ?? null,
    clearedBy: d.resolved_at ? clean(d.resolved_by_name) || null : null,
    status: d.status === "Ordered" ? "Ordered" : d.status === "Resolved" ? "Resolved" : "Open",
    j7: !!d.j7_raised,
    watch: clean(d.watch) || null,
    date: d.reported_at,
    reportedBy: d.reported_by_name,
    overdue: d.overdue,
    applianceId: d.appliance_id,
    kit: kitState(d),
    typed: title,
  };
}

/** A check writes "Missing" or "Defective" as the title; anything else was typed in by someone. */
const typedIn = (title: string) => !!title && !/^(missing|defective)$/i.test(title);

function kitState(d: BoardDefect): BoardLine["kit"] {
  if (d.appliance_id === null || d.defect_type === "station") return null;
  if (d.defect_type === "equipment" && d.equipment_item_id) return typedIn(clean(d.title)) ? "linked" : null;
  return "unlinked";
}

/**
 * Kit items that look like what was typed on a line ("Electrical gauntlets"
 * → Gauntlets), best first: those sharing most words of four letters or
 * more, plurals aside.
 */
export function kitMatches<T extends { name: string }>(typed: string, items: T[]): T[] {
  const words = (s: string) =>
    s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.replace(/s$/, ""));
  const want = new Set(words(typed));
  if (want.size === 0) return [];
  return items
    .map((item) => ({ item, score: new Set(words(item.name).filter((w) => want.has(w))).size }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.item.name.length - b.item.name.length)
    .map((x) => x.item);
}

/** Still on the board: not cleared. */
export const outstanding = (d: { status: string }) => d.status !== "Resolved";

/**
 * The board: every appliance in call-sign order (an empty column still shows,
 * as it does in the office), then the station if it has anything. Oldest line
 * first within a column, the way a whiteboard fills up.
 */
export function boardGroups(
  appliances: { id: number; call_sign: string; name: string }[],
  defects: BoardDefect[],
): BoardGroup[] {
  const byDate = (a: BoardDefect, b: BoardDefect) => a.reported_at.localeCompare(b.reported_at) || a.id - b.id;
  const groups: BoardGroup[] = appliances
    .slice()
    .sort((a, b) => a.call_sign.localeCompare(b.call_sign))
    .map((a) => ({
      key: String(a.id),
      heading: a.call_sign,
      sub: a.name,
      lines: defects.filter((d) => d.appliance_id === a.id).sort(byDate).map(boardLine),
    }));
  // Lines for an appliance that's no longer listed keep their own column.
  const known = new Set(appliances.map((a) => a.id));
  const orphans = defects.filter((d) => d.appliance_id !== null && !known.has(d.appliance_id));
  for (const callSign of [...new Set(orphans.map((d) => d.appliance_call_sign || "Other"))].sort()) {
    groups.push({
      key: `old-${callSign}`,
      heading: callSign,
      sub: "No longer listed",
      lines: orphans.filter((d) => (d.appliance_call_sign || "Other") === callSign).sort(byDate).map(boardLine),
    });
  }
  const station = defects.filter((d) => d.appliance_id === null).sort(byDate).map(boardLine);
  if (station.length) groups.push({ key: "station", heading: "Station", sub: "Building and bays", lines: station });
  return groups;
}

/** "3 missing · 2 defective" — a block's header. */
export function problemSummary(lines: { problem: Problem }[]): string {
  const missing = lines.filter((l) => l.problem === "Missing").length;
  const defective = lines.length - missing;
  return [missing ? `${missing} missing` : "", defective ? `${defective} defective` : ""].filter(Boolean).join(" · ");
}

/**
 * How long a line has been up: "Today", "1 day", "80 days", then "9 months"
 * from three months on, and "2 years" from two years.
 */
export function boardAge(date: string | Date, now: Date = new Date()): string {
  const from = new Date(date);
  const days = differenceInCalendarDays(now, from);
  if (days <= 0) return "Today";
  if (days < 90) return days === 1 ? "1 day" : `${days} days`;
  const years = differenceInYears(now, from);
  if (years >= 2) return `${years} years`;
  return `${differenceInMonths(now, from)} months`;
}

/** "3 on B10P1 · 2 on B10P2" — the one-line summary above the tabs. */
export function boardSummary(groups: BoardGroup[]): string {
  return groups
    .filter((g) => g.lines.length > 0)
    .map((g) => `${g.lines.length} on ${g.heading === "Station" ? "the station" : g.heading}`)
    .join(" · ");
}
