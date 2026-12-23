import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Check, MoreHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { localTodayIso } from "@/lib/absences";
import { HANDOVER_TAGS, moveLine, removeLine, tagLabel, writeLine, type Kind, type Line } from "@/lib/handoverLines";
import { onTouchScreen } from "@/lib/touchPopupFocus";
import { useGrowing } from "@/lib/useGrowing";

const PLACEHOLDER: Record<Kind, string> = {
  action: "e.g. Kitbag to Stn 12 for the next shift",
  info: "e.g. A82 closed at the bridge until Friday",
};

/**
 * A handover's lines, as two short lists: what needs doing, and what's only to
 * be known. An empty line waits at the end of each, so there's nothing to
 * press to add one, and Enter goes to the next.
 */
export function HandoverLines({ lines, onChange, forWatch }: {
  lines: Line[];
  onChange: (change: (lines: Line[]) => Line[]) => void;
  /** The watch on next, if the rota says. */
  forWatch: string | null;
}) {
  const boxes = useRef(new Map<number, HTMLTextAreaElement>());
  /** Where the keyboard goes once a line's menu has closed, when the line itself has gone. */
  const goTo = useRef<number | null>(null);
  const change = (key: number, to: Partial<Line>) => onChange((all) => all.map((l) => (l.key === key ? { ...l, ...to } : l)));

  const list = (kind: Kind, label: string, hint: string) => {
    const mine = lines.filter((l) => l.kind === kind);
    return (
      <Field label={label} group hint={hint}>
        <ul className="space-y-2">
          {mine.map((line, i) => (
            <LineRow
              key={line.key}
              line={line}
              name={`${label}, line ${i + 1}`}
              placeholder={i === 0 ? PLACEHOLDER[kind] : "Another one"}
              boxes={boxes}
              goTo={goTo}
              onWrite={(text) => onChange((all) => writeLine(all, line.key, text))}
              onSet={(to) => change(line.key, to)}
              onNext={() => boxes.current.get(mine[i + 1]?.key)?.focus()}
              onLeave={() => { if (!line.text.trim() && i < mine.length - 1) onChange((all) => removeLine(all, line.key)); }}
              onRemove={() => { goTo.current = (mine[i + 1] ?? mine[i - 1])?.key ?? null; onChange((all) => removeLine(all, line.key)); }}
              onMove={() => { goTo.current = line.key; onChange((all) => moveLine(all, line.key)); }}
            />
          ))}
        </ul>
      </Field>
    );
  };

  return (
    <>
      {list("action", "Needs doing", "Each one goes on the board for whoever's on duty, and stays until someone does it.")}
      {list("info", "For info", `Shows on ${forWatch ? `${forWatch} Watch's` : "the next watch's"} Tasks page until they mark it read. With a date, every watch sees it until then.`)}
    </>
  );
}

function LineRow({ line, name, placeholder, boxes, goTo, onWrite, onSet, onNext, onLeave, onRemove, onMove }: {
  line: Line;
  name: string;
  placeholder: string;
  boxes: RefObject<Map<number, HTMLTextAreaElement>>;
  goTo: RefObject<number | null>;
  onWrite: (text: string) => void;
  onSet: (to: Partial<Line>) => void;
  onNext: () => void;
  onLeave: () => void;
  onRemove: () => void;
  onMove: () => void;
}) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [dating, setDating] = useState(false);
  useGrowing(box);
  const written = !!line.text.trim();
  const done = line.task_status === "Done";

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (written) onNext();
  };

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" aria-label={`More for “${line.text.trim()}”`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (goTo.current === null) return;
          e.preventDefault();
          if (!onTouchScreen()) boxes.current.get(goTo.current)?.focus();
          goTo.current = null;
        }}
      >
        {!done && (
          <>
            <DropdownMenuLabel>What it's about</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={line.tag ?? ""} onValueChange={(tag) => onSet({ tag: tag || undefined })}>
              {HANDOVER_TAGS.map((t) => <DropdownMenuRadioItem key={t.id} value={t.id}>{t.label}</DropdownMenuRadioItem>)}
              <DropdownMenuRadioItem value="">Nothing in particular</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onMove}>{line.kind === "action" ? "Move to For info" : "Move to Needs doing"}</DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>Remove</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Someone's done it, so its words stay as they were.
  if (done) {
    return (
      <li className="flex items-start gap-2.5 pl-3 text-sm">
        <Check className="mt-2.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span className="min-w-0 flex-1 py-2">
          {line.text}
          <span className="block text-[13px] text-muted-foreground">Done{line.done_by_name && ` by ${line.done_by_name}`}</span>
        </span>
        {menu}
      </li>
    );
  }

  return (
    <li>
      <div className="relative">
        <Textarea
          ref={(el) => { box.current = el; if (el) boxes.current.set(line.key, el); else boxes.current.delete(line.key); }}
          aria-label={name}
          rows={1}
          enterKeyHint="next"
          placeholder={placeholder}
          value={line.text}
          onChange={(e) => onWrite(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onLeave}
          className="min-h-9 resize-none py-[7px] pr-11 max-md:min-h-11 max-md:py-[9px]"
        />
        {written && <div className="absolute right-0 top-0">{menu}</div>}
      </div>
      {written && (line.tag || line.kind === "info") && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 pl-3 text-[13px] text-muted-foreground">
          {line.tag && <span>{tagLabel(line.tag)}</span>}
          {line.kind === "info" && (line.show_until || dating ? (
            <span className="flex items-center gap-2">
              Until
              <Input
                type="date"
                aria-label={`${name}: show it to every watch until`}
                min={localTodayIso()}
                value={line.show_until ?? ""}
                onChange={(e) => onSet({ show_until: e.target.value || undefined })}
                className="h-8 w-38"
              />
              <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Take the date off" onClick={() => { onSet({ show_until: undefined }); setDating(false); }}><X /></Button>
            </span>
          ) : (
            <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => setDating(true)}>Keep it up until a date</button>
          ))}
        </div>
      )}
    </li>
  );
}
