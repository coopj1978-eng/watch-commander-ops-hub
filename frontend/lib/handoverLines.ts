import type { handover } from "@/client";

export type Item = handover.HandoverItem;
export type Kind = Item["kind"];
/** A line being written. `key` keeps its box the same box while lines come and go. */
export type Line = Item & { key: number };

/** What a line can be about. */
export const HANDOVER_TAGS = [
  { id: "incident", label: "Incident" },
  { id: "equipment", label: "Equipment" },
  { id: "road", label: "Road" },
  { id: "call", label: "Call to make" },
  { id: "staff", label: "Staff" },
];
export const tagLabel = (id?: string) => HANDOVER_TAGS.find((t) => t.id === id)?.label ?? id;

export const blankLine = (kind: Kind, key: number): Line => ({ key, kind, text: "" });

const highest = (lines: Line[]) => lines.reduce((most, l) => Math.max(most, l.key), 0);

/**
 * Both lists as they're written, each with an empty line waiting at its end,
 * so there's no "Add" to press and nothing typed that doesn't count.
 */
export function withBlanks(lines: Line[]): Line[] {
  let key = highest(lines);
  return (["action", "info"] as const).flatMap((kind) => {
    const list = lines.filter((l) => l.kind === kind);
    return list.at(-1)?.text === "" ? list : [...list, blankLine(kind, ++key)];
  });
}

export const startLines = (items: Item[]): Line[] => withBlanks(items.map((item, i) => ({ ...item, key: i + 1 })));

/** A list pasted from a message brings its marks with it: "- Kitbag", "• Kitbag", "2) Kitbag". */
const unmarked = (line: string) => line.trim().replace(/^(?:[-*•–]|\d{1,2}[.)])\s+/, "");

/** Type in a line. Several lines pasted at once become several lines. */
export function writeLine(lines: Line[], key: number, text: string): Line[] {
  const said = /\n/.test(text) ? text.split(/\r?\n/).map(unmarked).filter(Boolean) : [text];
  let next = highest(lines);
  return withBlanks(lines.flatMap((l) => l.key !== key
    ? [l]
    : [{ ...l, text: said[0] ?? "" }, ...said.slice(1).map((t) => ({ ...blankLine(l.kind, ++next), text: t }))]));
}

/** Take out a line, or one that's been emptied; never the one waiting at the end. */
export const removeLine = (lines: Line[], key: number): Line[] => withBlanks(lines.filter((l) => l.key !== key));

/** Move a line to the other list. A date is only for something to know. */
export const moveLine = (lines: Line[], key: number): Line[] => {
  const line = lines.find((l) => l.key === key);
  if (!line) return lines;
  const kind = line.kind === "action" ? "info" : "action";
  const others = lines.filter((l) => l.key !== key);
  const place = others.findLastIndex((l) => l.kind === kind && l.text.trim()) + 1;
  return withBlanks([...others.slice(0, place), { ...line, kind, show_until: undefined }, ...others.slice(place)]);
};

/** What gets saved: every line with words in it, jobs first. */
export const savedLines = (lines: Line[]): Item[] =>
  lines.filter((l) => l.text.trim()).map(({ key: _key, ...item }) => ({ ...item, text: item.text.trim() }));

/** Where its jobs have got to. One whose card was deleted from the board is neither to do nor done. */
export function jobsOn(items: Item[]) {
  const jobs = items.filter((i) => i.kind === "action");
  const done = jobs.filter((i) => i.task_status === "Done").length;
  return { jobs, done, left: jobs.filter((i) => i.task_status !== "Done" && i.task_id).length };
}
