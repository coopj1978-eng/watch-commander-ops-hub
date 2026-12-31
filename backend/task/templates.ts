import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { ROUTINE_RULES, cleanCardLinks, cleanChecklistLinks, cleanRoutineItems, routineSlotSpec } from "../lib/routine";
import { QUARTER, QUARTERLY_SQL, REMOVED, isQuarterly, quarterlySpec } from "../lib/quarterly";
import { dropOpenCards, settleQuarterlyCards, syncOpenCardLinks, syncOpenCardLook, syncOpenCards } from "../lib/routineCards";
import type { TaskTemplate, TaskCategory, TaskPriority, ChecklistItem } from "./types";

interface ListTemplatesResponse {
  templates: TaskTemplate[];
}

interface CreateTemplateRequest {
  name: string;
  description?: string;
  title_template: string;
  task_description?: string;
  category: TaskCategory;
  priority: TaskPriority;
  checklist?: ChecklistItem[];
  rrule: string;
  per_shift?: boolean;
}

interface UpdateTemplateRequest {
  id: number;
  name?: string;
  description?: string;
  title_template?: string;
  task_description?: string;
  category?: TaskCategory;
  priority?: TaskPriority;
  checklist?: ChecklistItem[];
  rrule?: string;
  per_shift?: boolean;
  is_active?: boolean;
}

interface DeleteTemplateRequest {
  id: number;
}

export const listTemplates = api<void, ListTemplatesResponse>(
  { auth: true, expose: true, method: "GET", path: "/task-templates" },
  async () => {
    // Without the quarterly cards that have been deleted (kept only so Undo can bring them back).
    const rawTemplates = await db.rawQueryAll<any>(
      `SELECT * /* templates v110 */ FROM task_templates WHERE routine_position > $1 ORDER BY created_at DESC`, REMOVED
    );
    return { templates: rawTemplates.map(parseTemplate) };
  }
);

export const createTemplate = api<CreateTemplateRequest, TaskTemplate>(
  { auth: true, expose: true, method: "POST", path: "/task-templates" },
  async (req) => {
    const auth = getAuthData()!;
    if (!["WC", "CC"].includes(auth.role)) {
      throw APIError.permissionDenied("only Watch Commanders and Crew Commanders can create templates");
    }

    const raw = await db.rawQueryRow<any>(
      `INSERT INTO task_templates
         (name, description, title_template, task_description, category, priority, checklist, rrule, created_by, per_shift)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING * /* templates v110 */`,
      req.name,
      req.description ?? null,
      req.title_template,
      req.task_description ?? null,
      req.category,
      req.priority,
      JSON.stringify(cleanChecklistLinks(req.checklist ?? [])),
      req.rrule,
      auth.userID,
      req.per_shift ?? false
    );

    if (!raw) throw new Error("Failed to create template");
    return {
      ...raw,
      checklist: typeof raw.checklist === "string" ? JSON.parse(raw.checklist) : (raw.checklist ?? []),
    };
  }
);

export const updateTemplate = api(
  { auth: true, expose: true, method: "PATCH", path: "/task-templates/:id" },
  async (params: UpdateTemplateRequest): Promise<TaskTemplate> => {
    const auth = getAuthData()!;
    if (!["WC", "CC"].includes(auth.role)) {
      throw APIError.permissionDenied("only Watch Commanders and Crew Commanders can update templates");
    }

    const { id, ...updates } = params;
    const setClauses: string[] = [];
    const queryParams: any[] = [];
    let paramIndex = 1;

    if (updates.name !== undefined) { setClauses.push(`name = $${paramIndex++}`); queryParams.push(updates.name); }
    if (updates.description !== undefined) { setClauses.push(`description = $${paramIndex++}`); queryParams.push(updates.description); }
    if (updates.title_template !== undefined) { setClauses.push(`title_template = $${paramIndex++}`); queryParams.push(updates.title_template); }
    if (updates.task_description !== undefined) { setClauses.push(`task_description = $${paramIndex++}`); queryParams.push(updates.task_description); }
    if (updates.category !== undefined) { setClauses.push(`category = $${paramIndex++}`); queryParams.push(updates.category); }
    if (updates.priority !== undefined) { setClauses.push(`priority = $${paramIndex++}`); queryParams.push(updates.priority); }
    if (updates.checklist !== undefined) {
      updates.checklist = cleanChecklistLinks(updates.checklist);
      setClauses.push(`checklist = $${paramIndex++}`); queryParams.push(JSON.stringify(updates.checklist));
    }
    if (updates.rrule !== undefined) { setClauses.push(`rrule = $${paramIndex++}`); queryParams.push(updates.rrule); }
    if (updates.is_active !== undefined) { setClauses.push(`is_active = $${paramIndex++}`); queryParams.push(updates.is_active); }
    if (updates.per_shift !== undefined) { setClauses.push(`per_shift = $${paramIndex++}`); queryParams.push(updates.per_shift); }

    if (setClauses.length === 0) throw APIError.invalidArgument("no updates provided");

    setClauses.push(`updated_at = NOW()`);
    queryParams.push(id);

    const raw = await db.rawQueryRow<any>(
      `UPDATE task_templates SET ${setClauses.join(", ")} WHERE id = $${paramIndex} RETURNING * /* templates v110 */`,
      ...queryParams
    );
    if (!raw) throw APIError.notFound("template not found");
    if (updates.checklist !== undefined) await syncOpenCards(id, updates.checklist);

    return {
      ...raw,
      checklist: typeof raw.checklist === "string" ? JSON.parse(raw.checklist) : (raw.checklist ?? []),
    };
  }
);

export const deleteTemplate = api<DeleteTemplateRequest, void>(
  { auth: true, expose: true, method: "DELETE", path: "/task-templates/:id" },
  async ({ id }) => {
    const auth = getAuthData()!;
    if (!["WC", "CC"].includes(auth.role)) {
      throw APIError.permissionDenied("only Watch Commanders and Crew Commanders can delete templates");
    }
    // Its unfinished cards come off the board too (kept as Missed, not deleted).
    await db.rawExec(
      `UPDATE tasks SET status = 'Missed', updated_at = NOW()
       WHERE id IN (SELECT task_id FROM task_template_instances WHERE template_id = $1)
         AND status NOT IN ('Done', 'Missed')`,
      id
    );
    await db.rawQueryAll(`DELETE FROM task_templates WHERE id = $1`, id);
  }
);

// ─── Routines (the planner on the Tasks page) ───────────────────────────────

interface RoutineCardInput {
  /** The planner's own id for a card it hasn't saved yet — echoed back with the new id. */
  key?: string;
  /** Set for a card that's already saved. */
  id?: number;
  /** A saved card sent with no name and no items is only there for its place in the order: it stays as it is. */
  name?: string;
  /** 'weekly' (default) | 'first' | 'last' | 'quarter-last'. Ignored for every-shift and quarterly cards. */
  rule?: string;
  /**
   * A quarterly card: who does it. 'quarter' = every watch, on its own last tour
   * of the quarter; 'quarter-blue' = that watch, on its; 'TU-day' = whoever's on
   * duty on the last Tuesday. The report to the SC and the references keep theirs.
   */
  who?: string;
  /** null = automatic header; else a colour id, image URL or uploaded picture (data URL). */
  cover?: string | null;
  items?: string[];
  /** The web address a line's wording opens, for the lines that have one. */
  links?: RoutineLineLink[];
  /**
   * Links on the card itself ("Name\nhttps://…" or just the address), put on
   * every card it makes. Left out (an older copy of the app): kept as they were.
   */
  card_links?: string[];
  /**
   * On the office's list (the Watch and Crew Commanders do it), not the crew's.
   * Left out (an older copy of the app): as it was, and a new one is the crew's.
   */
  for_office?: boolean;
}

interface RoutineLineLink {
  label: string;
  url: string;
}

interface SaveRoutineRequest {
  /** 'every', a weekday + shift such as 'MO-day' or 'FR-night', or 'quarter' for the quarterly cards. */
  slot: string;
  /** The slot's cards, in order. */
  cards: RoutineCardInput[];
  /**
   * The cards that were deleted. Left out (an older copy of the app), any of a
   * day's cards that wasn't sent is.
   */
  removed?: number[];
}

interface SaveRoutineResponse {
  cards: TaskTemplate[];
  keys: { key: string; id: number }[];
}

const MAX_COVER = 400_000; // characters — an uploaded header, resized in the browser

function cleanCover(cover: string | null | undefined): string | null {
  const c = (cover ?? "").trim();
  if (!c) return null;
  if (c.length > MAX_COVER) throw APIError.invalidArgument("That header picture is too big — try a smaller one.");
  if (c.startsWith("data:image/") || /^https?:\/\//.test(c) || /^#?[a-z0-9-]{1,40}$/i.test(c)) return c;
  throw APIError.invalidArgument("Unrecognised header.");
}

/** A template's links: its own, after the one kept apart for a reference's card (set on Watch references). */
const linksOn = (t: { link_url?: string | null; card_links?: string[] | null }): string[] =>
  t.link_url ? cleanCardLinks([t.link_url, ...(t.card_links ?? [])]) : t.card_links ?? [];

const parseTemplate = (raw: any): TaskTemplate => ({
  ...raw,
  checklist: typeof raw.checklist === "string" ? JSON.parse(raw.checklist) : (raw.checklist ?? []),
  card_links: linksOn(raw),
});

/** A card as it's kept, as far as saving the routine needs. */
interface RoutineRow {
  id: number;
  checklist: unknown;
  card_links: string[] | null;
  link_url: string | null;
  rrule: string;
  per_shift: boolean;
  shift_only: string | null;
  routine_slot: string | null;
  routine_rule: string | null;
  routine_position: number;
  reference_no: number | null;
  reference_cadence: string | null;
}

/**
 * Takes a card out of the routine: its cards come off the boards if nobody has
 * ticked anything on them. A quarterly one is only put out of sight, since its
 * cards can't be made again until next quarter if it's a mistake.
 */
async function removeCard(row: RoutineRow): Promise<void> {
  if (isQuarterly(row)) {
    await db.rawExec(`UPDATE task_templates SET is_active = false, routine_position = $2, updated_at = NOW() WHERE id = $1`, row.id, REMOVED);
    await settleQuarterlyCards(row.id);
    return;
  }
  await dropOpenCards(row.id);
  await db.rawExec(`DELETE FROM task_templates WHERE id = $1`, row.id);
}

// PUT /task-templates/routine/:slot — set one slot's cards, or the quarterly
// ones (WC/CC, or the admin). Each card is a template; cards on today's board
// pick up name, header, link and item changes (ticks are kept), and a card
// taken out of the planner leaves the board if nobody has ticked anything on
// it yet.
export const saveRoutine = api<SaveRoutineRequest, SaveRoutineResponse>(
  { auth: true, expose: true, method: "PUT", path: "/task-templates/routine/:slot" },
  async ({ slot, cards, removed }) => {
    const auth = getAuthData()!;
    if (!["WC", "CC"].includes(auth.role) && !auth.isAdmin) {
      throw APIError.permissionDenied("only Watch Commanders and Crew Commanders can change the routine");
    }
    const quarterly = slot === QUARTER;
    const day = quarterly ? null : routineSlotSpec(slot);
    if (!quarterly && !day) throw APIError.invalidArgument("unknown routine slot");
    const input = (Array.isArray(cards) ? cards : []).slice(0, quarterly ? 40 : 12);

    // What's there now, and any card that has just been moved here: a weekly
    // one made quarterly, say. (A day's own quarterly card counts as the day's,
    // so it can be made weekly or monthly again.)
    const here = (r: RoutineRow) => (quarterly ? isQuarterly(r) : r.routine_slot === slot);
    const canMove = (r: RoutineRow) => r.reference_no === null && !!r.routine_slot && r.routine_slot !== "every" && slot !== "every";
    const rows = (await db.rawQueryAll<RoutineRow>(
      `SELECT id, checklist, card_links, link_url, rrule, per_shift, shift_only, routine_slot, routine_rule, routine_position, reference_no, reference_cadence
       FROM task_templates WHERE id = ANY($1::int[]) OR ${quarterly ? QUARTERLY_SQL : "routine_slot = $2"}`,
      input.map((c) => Number(c.id)).filter(Number.isInteger), ...(quarterly ? [] : [slot])
    )).filter((r) => here(r) || canMove(r));
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    const keys: { key: string; id: number }[] = [];
    const kept = new Set<number>();

    for (const [position, card] of input.entries()) {
      const row = card.id ? byId.get(Number(card.id)) : undefined;
      const placeOnly = card.name === undefined && card.items === undefined;
      // An out-of-date page mustn't undo what somebody else has done since: a card
      // it hasn't changed stays where they've moved it, and deleted if they deleted it.
      // (An older copy of the app sends every card whole, changed or not.)
      if (row && !here(row) && (placeOnly || removed === undefined)) continue;
      if (placeOnly) {
        if (row && row.routine_position !== REMOVED) {
          if (row.routine_position !== position) await db.rawExec(`UPDATE task_templates SET routine_position = $2 WHERE id = $1`, row.id, position);
          kept.add(row.id);
        }
        continue;
      }

      const name = String(card.name ?? "").trim().slice(0, 80) || (day?.name ?? "Quarterly checks");
      const cover = cleanCover(card.cover);
      const checklist = cleanRoutineItems(Array.isArray(card.items) ? card.items : [], card.links ?? []);
      const oldLinks = row ? linksOn(row) : [];
      const cardLinks = card.card_links === undefined ? oldLinks : cleanCardLinks(card.card_links);
      // When it comes round, and for whom.
      let round: Pick<RoutineRow, "rrule" | "per_shift" | "shift_only" | "routine_slot" | "routine_rule">;
      if (row && row.reference_no !== null) {
        round = row; // the report to the SC goes to every watch, a reference to whoever holds it
      } else if (day) {
        const rule = slot === "every" ? "weekly" : (ROUTINE_RULES as readonly string[]).includes(card.rule ?? "") ? card.rule! : "weekly";
        round = { rrule: day.rrule, per_shift: true, shift_only: day.shift_only, routine_slot: slot, routine_rule: rule };
      } else {
        const who = card.who ?? row?.routine_slot ?? QUARTER;
        const spec = quarterlySpec(who);
        if (!spec) throw APIError.invalidArgument("unknown choice for who does the quarterly card");
        round = { ...spec, routine_slot: who, routine_rule: "quarter-last" };
      }

      let id: number;
      if (row) {
        id = row.id;
        await db.rawExec(
          `UPDATE task_templates
           SET name = $1, title_template = $1, checklist = $2, cover = $3, routine_position = $4, is_active = $5,
               card_links = $6, link_url = NULL, rrule = $7, per_shift = $8, shift_only = $9, routine_slot = $10, routine_rule = $11,
               for_office = COALESCE($13::boolean, for_office), updated_at = NOW()
           WHERE id = $12`,
          name, JSON.stringify(checklist), cover, position, checklist.length > 0,
          cardLinks, round.rrule, round.per_shift, round.shift_only, round.routine_slot, round.routine_rule, id,
          card.for_office ?? null
        );
        const nowQuarterly = isQuarterly({ ...round, reference_no: row.reference_no, reference_cadence: row.reference_cadence });
        await syncOpenCardLinks(id, row.card_links ?? [], cardLinks);
        await syncOpenCards(id, checklist, nowQuarterly);
        await syncOpenCardLook(id, name, cover);
        if (nowQuarterly || isQuarterly(row)) await settleQuarterlyCards(id);
      } else {
        const added = await db.rawQueryRow<{ id: number }>(
          `INSERT INTO task_templates
             (name, description, title_template, category, priority, checklist, rrule, created_by, per_shift, shift_only,
              routine_slot, routine_rule, cover, routine_position, is_active, card_links, for_office)
           VALUES ($1, NULL, $1, 'Other', 'Med', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING id`,
          name, JSON.stringify(checklist), round.rrule, auth.userID, round.per_shift, round.shift_only,
          round.routine_slot, round.routine_rule, cover, position, checklist.length > 0, cardLinks, card.for_office ?? false
        );
        if (!added) continue;
        id = added.id;
      }
      kept.add(id);
      if (card.key) keys.push({ key: card.key, id });
    }

    for (const r of rows) {
      const gone = removed ? removed.map(Number).includes(Number(r.id)) : !quarterly;
      if (gone && here(r) && !kept.has(r.id) && r.routine_position !== REMOVED) await removeCard(r);
    }

    const saved = await db.rawQueryAll<any>(
      quarterly
        ? `SELECT * /* templates v110 */ FROM task_templates WHERE ${QUARTERLY_SQL} AND routine_position > $1 ORDER BY routine_position, COALESCE(reference_no, 9), id`
        : `SELECT * /* templates v110 */ FROM task_templates WHERE routine_slot = $2 AND routine_position > $1 ORDER BY routine_position, id`,
      ...(quarterly ? [REMOVED] : [REMOVED, slot])
    );
    return { cards: saved.map(parseTemplate), keys };
  }
);
