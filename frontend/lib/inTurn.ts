// Changes to a card, sent so none can pass one it has to follow. Ticks on
// different lines go at once, side by side: the server takes them one at a time
// (backend/lib/cardList), and on a slow signal none is left on the phone when
// it's locked and put in a pocket. Only two things wait. The same line pressed
// again follows its own tick. And a change to the card itself, its column or the
// wording of its list, goes after the ticks made before it and ahead of those
// made since, so a tick can't get there before the line it's on.

/** For each card, the last thing sent about the card itself, and the last tick on each line since. Each is over whether or not it was saved. */
const sent = new Map<number, { card: Promise<unknown>; lines: Map<string, Promise<unknown>> }>();

/** Sends a change to a card once what it follows is over. `line` is the one being ticked: with none, the change is to the card itself. */
export function inTurn<T>(id: number, line: string | undefined, send: () => Promise<T>): Promise<T> {
  let last = sent.get(id);
  if (!last) sent.set(id, (last = { card: Promise.resolve(), lines: new Map() }));
  // A line's last tick has already waited for the card.
  const before = line === undefined ? Promise.all([last.card, ...last.lines.values()]) : last.lines.get(line) ?? last.card;
  const mine = before.then(send);
  const over = mine.catch(() => {});
  if (line === undefined) {
    last.card = over;
    last.lines.clear();
  } else {
    last.lines.set(line, over);
  }
  return mine;
}
