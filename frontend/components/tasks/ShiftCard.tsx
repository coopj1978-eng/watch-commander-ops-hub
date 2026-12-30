import { useState } from "react";
import { Check, ExternalLink, Link2 } from "lucide-react";
import { CardChecklist, CardLink, ShiftTag, TickBox, cardPage, cardTop, isDayCard, routineCarriedTag } from "@/components/TaskCard";
import { carriedOver } from "@/lib/shiftPlan";
import { getLabelById } from "@/lib/taskLabels";
import { taskLinks } from "@/lib/taskLinks";
import { ChecklistBar, DueChip, Initials, LabelTag, OnlyYouTag, PriorityChip, initialsOf } from "@/lib/taskUi";
import type { task } from "~backend/client";
import type { Task } from "~backend/task/types";

// A card with everything on it, for a shift opened in full (John, Dec 2026:
// "it should bring everything up in full, tick box, calendar entries, training
// etc."): the whole title, what it says, every line to tick and every link.
// The board's card (TaskCard) is the short version of the same thing.

/** What can be done with a card. */
export interface CardDoes {
  /** False: its boxes show, and pressing one says why it's shut. */
  mayTick: boolean;
  onTickLine: (label: string, done: boolean) => void;
  /** A card with no lines has one box of its own. */
  onTickCard: (done: boolean) => void;
  onShut: () => void;
  /** Opens it, to change it. A card still to come has nothing to open. */
  onOpen?: () => void;
}

export const fullCard: React.CSSProperties = {
  background: "var(--cal-surface)", borderRadius: 16, boxShadow: "var(--cal-card-shadow)", padding: "12px 14px 14px",
  display: "flex", flexDirection: "column", gap: 9, color: "var(--cal-ink)", minWidth: 0,
};

/** The one box of a card with no lines: ticking it finishes the job. */
export function CardTick({ title, done, does }: { title: string; done: boolean; does: CardDoes }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-disabled={!does.mayTick || undefined}
      aria-label={`${title}: done`}
      onClick={() => (does.mayTick ? does.onTickCard(!done) : does.onShut())}
      className="cal-focus tc-check relative z-10 -my-1.5 -ml-1.5 -mr-1 grid size-8 flex-none cursor-pointer place-items-center rounded-lg border-0 bg-transparent p-0 pointer-coarse:-my-3 pointer-coarse:-ml-3 pointer-coarse:-mr-2.5 pointer-coarse:size-11"
    >
      <TickBox done={done} shut={!does.mayTick} size={20} />
    </button>
  );
}

/** A card's whole title. Pressing the card anywhere but a box or a link opens it. */
export function CardTitle({ title, done, onOpen }: { title: string; done?: boolean; onOpen?: () => void }) {
  return (
    <h4
      style={{
        margin: 0, flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.35, overflowWrap: "anywhere",
        ...(done ? { textDecoration: "line-through", color: "var(--cal-ink-2)" } : {}),
      }}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          className="cal-focus cursor-pointer rounded-sm border-0 bg-transparent p-0 text-left after:absolute after:inset-0 after:rounded-2xl after:content-['']"
          style={{ font: "inherit", color: "inherit", textDecoration: "inherit" }}
        >
          {title}
        </button>
      ) : title}
    </h4>
  );
}

/** What a card or an entry says, line breaks and all. Only a very long one is folded. */
export function Notes({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 700 || text.split("\n").length > 14;
  return (
    <>
      <p
        style={{
          margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--cal-ink-2)", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
          ...(long && !open ? { display: "-webkit-box", WebkitLineClamp: 10, WebkitBoxOrient: "vertical", overflow: "hidden" } : {}),
        }}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="cal-focus relative z-10 -ml-1.5 h-8 cursor-pointer self-start rounded-lg border-0 bg-transparent px-1.5 pointer-coarse:min-h-11"
          style={{ font: "inherit", fontSize: 13, fontWeight: 600, color: "var(--cal-brand-text)" }}
        >
          {open ? "Show less" : "Show all of it"}
        </button>
      )}
    </>
  );
}

/** Who has it, by name. */
export function GivenTo({ card, me }: { card: task.ShiftTask; me?: string }) {
  if (!card.assigned_to_user_id) return null;
  const name = card.assigned_to_name ?? "";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, fontSize: 13, color: "var(--cal-ink-2)" }}>
      <Initials userId={card.assigned_to_user_id} initials={initialsOf(name)} size={24} />
      {card.assigned_to_user_id === me ? "You" : name}
    </span>
  );
}

/** Who finished it. */
export function DoneBy({ card }: { card: task.ShiftTask }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 600, color: "var(--cal-leave-fg)" }}>
      <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} /> Done{card.completed_by_name ? ` by ${card.completed_by_name}` : ""}
    </span>
  );
}

/** Every line of a card, open or shut. */
export function CardLines({ card, does }: { card: task.ShiftTask; does: CardDoes }) {
  return (
    <div className="relative z-10">
      <CardChecklist task={card as unknown as Task} full shut={!does.mayTick} onToggle={does.mayTick ? does.onTickLine : does.onShut} />
    </div>
  );
}

export default function ShiftCard({ card, shiftStart, does, me, tag }: {
  card: task.ShiftTask;
  /** The shift being looked at, to tell what's left over from before it. */
  shiftStart: string;
  does: CardDoes;
  me?: string;
  /** Something more to say about it, first in the row of tags. */
  tag?: React.ReactNode;
}) {
  const t = card as unknown as Task;
  const done = card.status === "Done";
  const { header, picture, band } = cardTop(t);
  const page = cardPage(t);
  const links = taskLinks(card.attachments);
  const lines = card.checklist?.length ?? 0;
  const isCheck = card.kind === "check";
  const labels = (card.tags ?? []).filter((id) => getLabelById(id) && !(isCheck && id === "routine"));
  // A day's routine card says what it is in its header; anything else has a tag for it.
  const kind = isDayCard(t) ? routineCarriedTag(t, shiftStart)
    : card.kind === "watch" && !carriedOver(card.due_at, shiftStart) ? null
    : <ShiftTag task={t} shiftStart={shiftStart} />;
  const showDue = !done && !!card.due_at && card.kind === "watch" && !carriedOver(card.due_at, shiftStart);

  return (
    <article
      aria-label={card.title}
      className="relative"
      style={{
        ...fullCard,
        ...(band ? { background: `${band} top / 100% 6px no-repeat, var(--cal-surface)`, paddingTop: 16 } : {}),
        ...(header || picture ? { paddingTop: 8 } : {}),
        ...(done ? { opacity: 0.85 } : {}),
      }}
    >
      {picture && <div style={{ ...picture, height: 110, borderRadius: 11, margin: "0 -6px" }} />}
      {header && <div style={{ margin: "0 -6px" }}>{header}</div>}

      {(tag || kind || card.only_me || labels.length > 0) && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {tag}
          {kind}
          {card.only_me && <OnlyYouTag />}
          {labels.map((id) => <LabelTag key={id} id={id} />)}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        {lines === 0 && <CardTick title={card.title} done={done} does={does} />}
        <CardTitle title={card.title} done={done} onOpen={does.onOpen} />
      </div>

      {card.description && <Notes text={card.description} />}
      {lines > 0 && <ChecklistBar task={t} />}
      {lines > 0 && <CardLines card={card} does={does} />}

      {(page || links.length > 0) && (
        <div className="relative z-10" style={{ display: "flex", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
          {page && <CardLink full href={page.href} icon={ExternalLink}>{page.label}</CardLink>}
          {links.map((l) => <CardLink full key={l.index} href={l.url} icon={Link2}>{l.label}</CardLink>)}
        </div>
      )}

      {(done || showDue || card.priority !== "Med" || card.assigned_to_user_id) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {done ? <DoneBy card={card} /> : showDue ? <DueChip task={t} /> : null}
          {card.priority !== "Med" && <PriorityChip priority={card.priority} />}
          <GivenTo card={card} me={me} />
        </div>
      )}
    </article>
  );
}
