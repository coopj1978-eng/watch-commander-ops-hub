import { useQuery, type QueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";

const KEY = ["assistant-shortcuts"];

/** The questions the WCs and CCs have kept, as buttons on the Assistant's new-chat screen. */
export const useShortcuts = () =>
  useQuery({ queryKey: KEY, queryFn: async () => (await backend.assistant.listShortcuts()).shortcuts });

/** After one is saved, changed or taken off. The chat that's open says which of its questions can still be one. */
export function refreshShortcuts(client: QueryClient) {
  void client.invalidateQueries({ queryKey: KEY });
  void client.invalidateQueries({ queryKey: ["assistant-chat"] });
}

/** Blanks to fill in, like [name] or [date]. */
const BLANK = /(\[[^[\]]+\])/;

/** A question in pieces, every second one a blank. */
export const withBlanks = (question: string) => question.split(BLANK);

/** What goes in the message box when a question is picked, and the part to have picked out in it: the first blank, so typing fills it in, or else the end. */
export function toBox(question: string): { text: string; from: number; to: number } {
  // "Make this email short:" is followed by what's pasted in.
  const text = question.endsWith(":") ? `${question}\n\n` : question;
  const blank = BLANK.exec(text);
  return blank ? { text, from: blank.index, to: blank.index + blank[0].length } : { text, from: text.length, to: text.length };
}
