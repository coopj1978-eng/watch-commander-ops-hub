import { useEffect, useId, useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { AlertTriangle, ArrowRight, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { hoursShort, hoursWords } from "~backend/lib/hoursMinutes";
import type { CardLine, ToilRecordCard } from "~backend/lib/toilRecord";

// What's on a card that puts someone's TOIL record right: every line it adds,
// changes, approves and deletes, then what it leaves them and whether that's
// what the paper sheet says (John, 1 Jan 2027). All of it shows until it's
// confirmed or skipped, because this is what's being confirmed.

const day = (iso: string) => format(parseISO(iso), "EEE d MMM yyyy");

/** Short for the eye ("+8h", "9h 30m"), in full when it's read out. */
function Hours({ short, read, className }: { short: string; read: string; className?: string }) {
  return <><span aria-hidden="true" className={className}>{short}</span><span className="sr-only">{read}</span></>;
}

/** What a line puts on or takes off: "+8h", "−14h". */
function LineHours({ line, className }: { line: CardLine; className?: string }) {
  const earned = line.type === "earned";
  return (
    <Hours
      className={className}
      short={`${earned ? "+" : ""}${hoursShort((earned ? line.minutes : -line.minutes) / 60)}`}
      read={`${hoursWords(line.minutes / 60)} ${earned ? "earned" : "taken"}`}
    />
  );
}

function To({ read, className = "h-3 w-3" }: { read: string; className?: string }) {
  return <><ArrowRight className={cn("shrink-0 text-muted-foreground", className)} aria-hidden="true" /><span className="sr-only">{read}</span></>;
}

/** What a changed line said before, other than its hours: "Was Thu 24 Dec 2026, job 57999261". */
function saidBefore(was: CardLine, now: CardLine): string | null {
  const said = [
    was.date !== now.date && day(was.date),
    was.job_number !== now.job_number && (was.job_number ? `job ${was.job_number}` : "no job number"),
    was.reason !== now.reason && `“${was.reason}”`,
  ].filter(Boolean);
  return said.length ? `Was ${said.join(", ")}` : null;
}

/** Why a line makes no difference to the hours at the bottom. */
const NOT_COUNTED = { pending: "Waiting for approval, so it doesn't count", rejected: "Rejected, so it doesn't count" };

function Line({ line, was, gone }: { line: CardLine; was?: CardLine; gone?: boolean }) {
  const before = was && saidBefore(was, line);
  return (
    // The hours drop below when there's no room beside the words (a small phone, or large text).
    <li className="flex flex-wrap items-start justify-between gap-x-3 px-2.5 py-1.5">
      <span className="min-w-0 flex-1 basis-28 break-words text-muted-foreground">
        <span className={cn("block", !gone && "font-medium text-foreground")}>{line.reason}</span>
        <span className="block">{day(line.date)}{line.job_number && `, job ${line.job_number}`}</span>
        {before && <span className="block">{before}</span>}
        {line.status && <span className="block">{NOT_COUNTED[line.status]}</span>}
      </span>
      <span className={cn("ml-auto flex flex-wrap items-center justify-end gap-x-1 tabular-nums", gone ? "text-muted-foreground" : "font-medium text-foreground")}>
        {was && was.minutes !== line.minutes && <><LineHours line={was} className="font-normal text-muted-foreground" /><To read=", now " /></>}
        <LineHours line={line} className={gone ? "line-through" : undefined} />
      </span>
    </li>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="py-1">
      <p id={id} className="px-2.5 pt-1 text-muted-foreground">{title}</p>
      <ul aria-labelledby={id}>{children}</ul>
    </div>
  );
}

/** `own`: it's the record of whoever's looking at it. */
export function ToilRecordDetails({ card, status, own }: { card: ToilRecordCard; status: string; own: boolean }) {
  const done = status === "done";
  const settled = done || status === "skipped";
  const [open, setOpen] = useState(!settled);
  useEffect(() => { setOpen(!settled); }, [settled]);

  const { add, change, approve, remove, before, after, sheet } = card;
  if (!open) {
    const lines = add.length + change.length + approve.length + remove.length;
    return (
      <button type="button" className="tap mt-1 text-xs text-brand hover:underline" onClick={() => setOpen(true)}>
        {done ? "Show what changed" : "Show what's in it"} ({lines} line{lines === 1 ? "" : "s"})
      </button>
    );
  }
  const out = sheet === null ? 0 : sheet - after;
  const SheetIcon = out ? AlertTriangle : Check;
  const also = [
    add.some((l) => l.type === "earned") && "Hours you add count straight away, approved by you.",
    !own && `${card.name} will be told.`,
  ].filter(Boolean).join(" ");
  return (
    <div className="mt-2 space-y-2 text-xs">
      <div className="divide-y divide-border/50 rounded-lg border border-border/60 bg-muted/30">
        {add.length > 0 && <Group title={done ? "Added" : "To add"}>{add.map((l, i) => <Line key={i} line={l} />)}</Group>}
        {change.length > 0 && <Group title={done ? "Changed" : "To change"}>{change.map((c) => <Line key={c.id} line={c.now} was={c.was} />)}</Group>}
        {approve.length > 0 && <Group title={done ? "Approved" : "To approve"}>{approve.map((l) => <Line key={l.id} line={l} />)}</Group>}
        {remove.length > 0 && <Group title={done ? "Deleted" : "To delete"}>{remove.map((l) => <Line key={l.id} line={l} gone />)}</Group>}
        <div className="px-2.5 py-2">
          <p className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="text-foreground">Hours to take</span>
            <span className="ml-auto flex flex-wrap items-center justify-end gap-x-1 text-sm tabular-nums">
              <Hours className="text-muted-foreground" short={hoursShort(before / 60)} read={hoursWords(before / 60)} />
              <To read={done ? ", then " : " now, and then "} className="h-3.5 w-3.5" />
              <Hours className={cn("font-semibold", after < 0 ? "text-warning" : "text-foreground")} short={hoursShort(after / 60)} read={hoursWords(after / 60)} />
            </span>
          </p>
          {sheet !== null && (
            <p className={cn("mt-1 flex items-start gap-1.5", out ? "text-warning" : "text-success")}>
              <SheetIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{out ? `The sheet says ${hoursWords(sheet / 60)}, ${hoursWords(Math.abs(out) / 60)} ${out > 0 ? "more" : "less"}.` : "The same as the sheet."}</span>
            </p>
          )}
        </div>
      </div>
      {!settled && also && <p className="text-muted-foreground">{also}</p>}
      {settled && <button type="button" className="tap text-brand hover:underline" onClick={() => setOpen(false)}>Hide</button>}
    </div>
  );
}
