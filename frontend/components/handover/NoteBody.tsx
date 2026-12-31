import type { ReactNode } from "react";
import { format, parseISO } from "date-fns";
import type { handover } from "@/client";
import { tagLabel, type Item } from "@/lib/handoverLines";
import { OLD_BOXES } from "./HandoverDialog";

/** What a handover says: on the Crewing page, and opened from Home at roll call. */
export function NoteBody({ note: n }: { note: handover.Handover }) {
  const jobs = n.items.filter((i) => i.kind === "action");
  const info = n.items.filter((i) => i.kind === "info");
  return (
    <>
      {jobs.length > 0 && <Part title="Needs doing"><Lines items={jobs} /></Part>}
      {info.length > 0 && <Part title="For info"><Lines items={info} /></Part>}
      {n.general_notes && <Part title="Anything else"><Said>{n.general_notes}</Said></Part>}
      {OLD_BOXES.map(([box, label]) => n[box] && <Part key={box} title={label}><Said>{n[box]}</Said></Part>)}
    </>
  );
}

/** How many things a handover says. */
export const saysHowMany = (n: handover.Handover) => n.items.length + (n.general_notes ? 1 : 0) + OLD_BOXES.filter(([box]) => n[box]).length;

/** A handover's lines. Under each: what it's about, whose it is and how long it's up for, or who did it. */
export const Lines = ({ items }: { items: (Item & { from_watch?: string })[] }) => (
  <ul className="mt-1.5 space-y-2">
    {items.map((i) => {
      const under = [
        tagLabel(i.tag),
        i.from_watch && `From ${i.from_watch} Watch`,
        i.show_until && `Kept up until ${format(parseISO(i.show_until), "EEE d MMM")}`,
        i.done && `Done${i.done_by_name ? ` by ${i.done_by_name}` : ""}`,
      ].filter(Boolean).join(". ");
      return (
        <li key={i.id} className="text-sm">
          {i.text}
          {under && <span className="block text-[13px] text-muted-foreground">{under}</span>}
        </li>
      );
    })}
  </ul>
);

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3 className="text-[13px] font-medium text-muted-foreground">{title}</h3>
    {children}
  </div>
);

const Said = ({ children }: { children: ReactNode }) => <p className="mt-1 whitespace-pre-wrap text-sm">{children}</p>;
