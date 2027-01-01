// Someone's TOIL record for the Station Assistant: what's on it, and doing what
// a card that puts it right says, once it's confirmed. The rules, and why it's
// here at all, are in lib/toilRecord.ts.
import { APIError } from "encore.dev/api";
import db from "../db";
import { allOrNothing, holdPerson, type Tx } from "../lib/detach";
import type { DayNight } from "../lib/extraShifts";
import { fromMinutes, hoursWords } from "../lib/hoursMinutes";
import { recordMark, toTake, whyNotTheirs, type CardLine, type Commander, type ToilLine, type ToilRecordCard } from "../lib/toilRecord";
import { logActivity } from "../logging/logger";
import { createNotification } from "../notification/helpers";
import { financialYearOf, markTakenShifts, rewriteAdjustmentEvents, toDateOnly, type AdjustmentRow } from "../shift-adjustments/events";
import type { ProposalView } from "./view";

type LineRow = Omit<ToilLine, "booking"> & {
  booking_id: number | null; start: string; end: string; day_night: DayNight | null; off_watch: string; cover: string | null; booked_hours: string | null;
};

// A night belongs to the day it starts, whatever an older booking's last day says.
const LINES = `SELECT t.id::int AS id, t.type, t.status, t.hours::text AS hours, t.incident_date::text AS incident_date, t.created_at,
         COALESCE(t.incident_date, (t.created_at AT TIME ZONE 'Europe/London')::date)::text AS day,
         t.reason, t.job_number, t.watch_unit, t.created_by, a.name AS approved_by,
         sa.id::int AS booking_id, sa.start_date::date::text AS start,
         (CASE WHEN sa.shift_day_night = 'Night' THEN sa.start_date ELSE sa.end_date END)::date::text AS "end",
         sa.shift_day_night AS day_night, COALESCE(sa.covering_watch, sa.watch_unit) AS off_watch,
         COALESCE(cu.name, sa.covering_name) AS cover, sa.toil_hours::text AS booked_hours
  FROM toil_ledger t
  LEFT JOIN users a ON a.id = t.approved_by_user_id
  LEFT JOIN shift_adjustments sa ON sa.id = t.shift_adjustment_id AND t.type = 'spent'
  LEFT JOIN users cu ON cu.id = sa.covering_user_id
  WHERE t.user_id = $1
  ORDER BY t.id`;

const asLine = ({ booking_id, start, end, day_night, off_watch, cover, booked_hours, ...l }: LineRow): ToilLine => ({
  ...l,
  booking: booking_id === null ? null : { id: booking_id, start, end, day_night, watch: off_watch, cover, hours: booked_hours },
});

const PERSON = `SELECT COALESCE(u.watch_unit, fp.watch) AS watch
  FROM users u LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id WHERE u.id = $1`;

/** The watch someone's on and every line of their TOIL record. */
export async function toilRecordOf(userId: string): Promise<{ watch: string | null; lines: ToilLine[] }> {
  const [person, lines] = await Promise.all([
    db.rawQueryRow<{ watch: string | null }>(PERSON, userId),
    db.rawQueryAll<LineRow>(LINES, userId),
  ]);
  return { watch: person?.watch ?? null, lines: lines.map(asLine) };
}

const CARD = `id::int AS id, kind, summary, status, result, payload, tool_use_id`;

/**
 * Only the newest card for someone in a chat can be confirmed: takes down the
 * ones before it that nobody has, and gives back their numbers. Confirming an
 * old one first would leave the new one's sums out.
 */
export async function replaceOlderCards(id: number, chatId: number, userId: string): Promise<number[]> {
  const old = await db.rawQueryAll<{ id: number }>(
    `UPDATE assistant_proposals SET status = 'skipped', result = $4, decided_at = NOW(), reported = TRUE
     WHERE chat_id = $1 AND id < $2 AND kind = 'toil_record' AND status IN ('pending', 'failed') AND payload->>'user_id' = $3
     RETURNING id::int AS id`,
    chatId, id, userId, "There's a newer card for this below, so nothing on this one was done.",
  );
  return old.map((o) => o.id).sort((a, b) => a - b);
}

/** What the activity log keeps of a line, so one that's been changed or deleted can be put back as it was. */
const forLog = (l: CardLine) => ({
  [l.type === "earned" ? "earned" : "taken"]: hoursWords(l.minutes / 60), on: l.date, for: l.reason, ...(l.job_number && { job: l.job_number }),
  ...(l.status && { status: l.status === "pending" ? "waiting for approval" : "rejected" }),
});

async function change(tx: Tx, card: ToilRecordCard, watch: string | null, by: string): Promise<void> {
  const theirs = card.user_id;
  if (card.remove.length) {
    await tx.rawExec(`DELETE FROM toil_ledger WHERE user_id = $1 AND id = ANY($2::bigint[])`, theirs, card.remove.map((l) => l.id));
  }
  if (card.approve.length) {
    await tx.rawExec(
      `UPDATE toil_ledger SET status = 'approved', approved_by_user_id = $3, approved_at = NOW(), updated_at = NOW()
       WHERE user_id = $1 AND id = ANY($2::bigint[])`,
      theirs, card.approve.map((l) => l.id), by,
    );
  }
  for (const { id, booking, was, now } of card.change) {
    if (now.minutes !== was.minutes) {
      await tx.rawExec(`UPDATE toil_ledger SET hours = $3, updated_at = NOW() WHERE user_id = $1 AND id = $2`, theirs, id, fromMinutes(now.minutes));
      if (booking !== null) {
        await tx.rawExec(`UPDATE shift_adjustments SET toil_hours = $3, updated_at = NOW() WHERE user_id = $1 AND id = $2`, theirs, booking, fromMinutes(now.minutes));
      }
    }
    if (now.date !== was.date) {
      await tx.rawExec(
        `UPDATE toil_ledger SET incident_date = $3::date, financial_year = $4, updated_at = NOW() WHERE user_id = $1 AND id = $2`,
        theirs, id, now.date, financialYearOf(now.date),
      );
    }
    if (now.reason !== was.reason) await tx.rawExec(`UPDATE toil_ledger SET reason = $3, updated_at = NOW() WHERE user_id = $1 AND id = $2`, theirs, id, now.reason);
    if (now.job_number !== was.job_number) await tx.rawExec(`UPDATE toil_ledger SET job_number = $3, updated_at = NOW() WHERE user_id = $1 AND id = $2`, theirs, id, now.job_number);
  }
  for (const l of card.add) {
    await tx.rawExec(
      `INSERT INTO toil_ledger (user_id, type, hours, status, reason, job_number, incident_date, financial_year, watch_unit, created_by, approved_by_user_id, approved_at)
       VALUES ($1, $2, $3, 'approved', $4, $5, $6::date, $7, $8, $9, $9, NOW())`,
      theirs, l.type, fromMinutes(l.minutes), l.reason, l.job_number, l.date, financialYearOf(l.date), watch, by,
    );
  }
}

/**
 * Does everything on a card that puts a TOIL record right, or none of it, and
 * gives the card back as done. Pressed again after an answer that never came
 * back, it gives the same card back and does nothing more. What's wrong is kept
 * on the card when it's refused, so the assistant hears why.
 */
export async function confirmToilRecord(id: number, userId: string): Promise<ProposalView> {
  /** `now` has who confirmed it and whose record it is, when this press is the one that did it. */
  let done: { row: ProposalView; now: { by: string; booked: AdjustmentRow[] } | null };
  try {
    done = await allOrNothing(async (tx) => {
      const row = await tx.rawQueryRow<ProposalView>(`SELECT ${CARD} FROM assistant_proposals WHERE id = $1 AND user_id = $2 AND kind = 'toil_record' FOR UPDATE`, id, userId);
      if (!row) throw APIError.notFound("That card isn't there.");
      if (row.status === "done") return { row, now: null };
      if (row.status === "skipped") throw APIError.failedPrecondition(row.result || "That card's been skipped.");
      const card = row.payload as ToilRecordCard;

      const { name } = await holdPerson(tx, card.user_id);
      const watch = (await tx.rawQueryRow<{ watch: string | null }>(PERSON, card.user_id))?.watch ?? null;
      const me = await tx.rawQueryRow<Commander & { name: string }>(`SELECT id, name, role, watch_unit AS watch FROM users WHERE id = $1`, userId);
      // Their bookings are held before their lines, in the order they're changed by hand, so a booking and its line can't come apart.
      await tx.rawQueryAll<{ id: number }>(`SELECT id::int AS id FROM shift_adjustments WHERE user_id = $1 AND type = 'toil' ORDER BY id FOR UPDATE`, card.user_id);
      const lines = (await tx.rawQueryAll<LineRow>(`${LINES} FOR UPDATE OF t`, card.user_id)).map(asLine);
      const touched = lines.filter((l) => [...card.change, ...card.remove].some((x) => x.id === l.id));
      const no = whyNotTheirs(me!, { name, watch }, touched);
      if (no) throw APIError.permissionDenied(no);
      if (card.add.length && !watch) throw APIError.failedPrecondition(`${name} isn't on a watch any more, so hours can't be added for them.`);
      if (recordMark(lines) !== card.mark) {
        throw APIError.failedPrecondition(`${name}'s TOIL record has changed since this card was made, so its sums are out. Ask the assistant to look at it again.`);
      }

      await change(tx, card, watch, userId);
      // The calendar says how long booked TOIL is, so it's written again, as when the booking's changed by hand.
      const booked: AdjustmentRow[] = [];
      for (const c of card.change) {
        const b = c.booking !== null && (await rewriteAdjustmentEvents(tx, c.booking, name));
        if (b) booked.push(b);
      }
      const left = toTake((await tx.rawQueryAll<LineRow>(LINES, card.user_id)).map(asLine));
      const finished = await tx.rawQueryRow<ProposalView>(
        `UPDATE assistant_proposals SET status = 'done', result = $2, decided_at = NOW(), reported = FALSE WHERE id = $1 RETURNING ${CARD}`,
        id, `${name} now has ${hoursWords(left / 60)} to take`,
      );
      return { row: finished!, now: { by: me!.name, booked } };
    });
  } catch (err) {
    if (err instanceof APIError) {
      await db.rawExec(
        `UPDATE assistant_proposals SET status = 'failed', result = $3, decided_at = NOW(), reported = FALSE
         WHERE id = $1 AND user_id = $2 AND kind = 'toil_record' AND status IN ('pending', 'failed')`,
        id, userId, err.message,
      );
    }
    throw err;
  }
  const { row, now } = done;
  if (!now) return row;

  const card = row.payload as ToilRecordCard;
  // An extra shift that's taken as TOIL has a line through it, for as long as it's all of it.
  for (const b of now.booked) {
    for (const who of new Set([b.user_id, b.covering_user_id])) {
      if (who) await markTakenShifts(who, toDateOnly(b.start_date), toDateOnly(b.end_date));
    }
  }
  await logActivity({
    user_id: userId, action: "change_toil_record", entity_type: "toil", entity_id: null,
    details: {
      user_id: card.user_id, before: hoursWords(card.before / 60), after: hoursWords(card.after / 60),
      added: card.add.map(forLog), approved: card.approve.map(forLog), deleted: card.remove.map(forLog),
      changed: card.change.map((c) => ({ was: forLog(c.was), now: forLog(c.now) })),
    },
  });
  if (card.user_id !== userId) {
    await createNotification({
      user_id: card.user_id, type: "general", title: "TOIL Record Changed",
      message: `${now.by} has changed your TOIL record. You now have ${hoursWords(card.after / 60)} to take.`,
      entity_type: "toil", link: "/profile?tab=hours",
    }).catch((err) => console.error("Couldn't tell them their TOIL record has changed:", err));
  }
  return row;
}
