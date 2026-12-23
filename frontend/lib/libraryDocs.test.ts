import { describe, expect, it } from "vitest";
import {
  EVERYTHING, NOTES, NO_CATEGORY, UNREADABLE, isShown, libraryItems, readingState, readingWords, type Item,
} from "./libraryDocs";

type Doc = Extract<Item, { kind: "file" }>["doc"];
type Note = Extract<Item, { kind: "note" }>["note"];

let id = 0;
const file = (title: string, more: Partial<Doc> = {}): Doc => ({
  id: ++id, title, file_name: `${title}.pdf`, file_path: "policies/x", file_size: 1, uploaded_by: "u1", requires_ack: false,
  uploaded_at: "2026-12-04T09:00:00.000Z", created_at: "2026-12-04T09:00:00.000Z", updated_at: "2026-12-04T09:00:00.000Z",
  indexed_at: "2026-12-04T09:01:00.000Z", index_error: null, ...more,
});
const note = (title: string, more: Partial<Note> = {}): Note => ({
  id: ++id, title, body: "Send the form to the mailbox.", source: null, tags: [], created_at: "2026-12-14T17:00:00.000Z", created_by_name: "Evan Shaw", ...more,
});
const names = (items: Item[]) => items.map((i) => (i.kind === "file" ? i.doc.title : i.note.title));

describe("one list of files and notes", () => {
  it("newest first, whichever kind it is", () => {
    const items = libraryItems(
      [file("New policy", { uploaded_at: "2026-12-22T09:20:33.913Z" }), file("Old policy")],
      [note("Referrals")],
    );
    expect(names(items)).toEqual(["New policy", "Referrals", "Old policy"]);
  });

  it("two added at the same moment stay as the hub gave them", () => {
    expect(names(libraryItems([file("B"), file("A")], []))).toEqual(["B", "A"]);
  });

  const list = libraryItems(
    [
      file("sop-high-rise", { category: "SOP", tags: ["evacuation", "stairwell"] }),
      file("Overtime claim", { category: "Form", file_name: "ot-claim-v2.docx" }),
      file("Scan of a letter", { indexed_at: null, index_error: "No text could be read from this PDF." }),
    ],
    [note("Where to send a referral", { source: "Email from HR", tags: ["wellbeing"] })],
  );
  const show = (picked: string, typed = "") => names(list.filter((i) => isShown(i, picked, typed)));

  it("a category shows its files and no notes", () => {
    expect(show(EVERYTHING)).toHaveLength(4);
    expect(show("SOP")).toEqual(["sop-high-rise"]);
    expect(show(NO_CATEGORY)).toEqual(["Scan of a letter"]);
    expect(show(NOTES)).toEqual(["Where to send a referral"]);
    expect(show(UNREADABLE)).toEqual(["Scan of a letter"]);
  });

  it("finds a file by its name as it reads, its file's name, its category or a tag", () => {
    expect(show(EVERYTHING, "SOP high rise")).toEqual(["sop-high-rise"]);
    expect(show(EVERYTHING, "ot-claim")).toEqual(["Overtime claim"]);
    expect(show(EVERYTHING, "form over")).toEqual(["Overtime claim"]);
    expect(show(EVERYTHING, "Stairwell")).toEqual(["sop-high-rise"]);
  });

  it("finds a note by what's in it, where it's from or a tag", () => {
    expect(show(EVERYTHING, "mailbox")).toEqual(["Where to send a referral"]);
    expect(show(EVERYTHING, "from hr")).toEqual(["Where to send a referral"]);
    expect(show(EVERYTHING, " wellbeing ")).toEqual(["Where to send a referral"]);
  });

  it("every word typed has to be there, in any order, with what's picked as well", () => {
    expect(show(EVERYTHING, "referral mailbox")).toEqual(["Where to send a referral"]);
    expect(show(EVERYTHING, "referral overtime")).toEqual([]);
    expect(show("Form", "referral")).toEqual([]);
  });
});

describe("what the assistant has read", () => {
  const waiting = (n: number) => [...Array(n)].map((_, i) => file(`New ${i}`, { indexed_at: null }));
  const scan = file("Scan", { indexed_at: null, index_error: "No text could be read from this PDF." });
  const words = (docs: Doc[], notes = 0) => readingWords(readingState(docs), notes);

  it("all of it", () => {
    expect(words([file("A"), file("B")], 5)).toBe("2 documents and 5 notes. The assistant has read them all.");
    expect(words([file("A"), file("B")])).toBe("2 documents. The assistant has read them all.");
    expect(words([file("A")])).toBe("1 document. The assistant has read it.");
    expect(words([], 1)).toBe("1 note. The assistant has read it.");
  });

  it("some still to read, and some it can't", () => {
    expect(readingState([file("A"), ...waiting(2), scan])).toEqual({ total: 4, read: 1, waiting: 2, unreadable: 1 });
    expect(words([file("A"), ...waiting(1)])).toBe("The assistant has read 1 of the 2 documents. 1 is still to read, which happens within the hour.");
    expect(words([file("A"), ...waiting(2), scan])).toBe("The assistant has read 1 of the 4 documents. 2 are still to read, which happens within the hour. 1 can't be read.");
    expect(words([file("A"), scan])).toBe("The assistant has read 1 of the 2 documents. 1 can't be read.");
  });

  it("doesn't promise fifty within the hour, and reads right for one or none", () => {
    expect(words([file("A"), ...waiting(50)])).toBe("The assistant has read 1 of the 51 documents. 50 are still to read.");
    expect(words(waiting(3))).toBe("The assistant has read none of the 3 documents. 3 are still to read, which happens within the hour.");
    expect(words(waiting(1))).toBe("The assistant hasn't read it yet, which happens within the hour.");
    expect(words([scan])).toBe("The assistant can't read it.");
  });
});
