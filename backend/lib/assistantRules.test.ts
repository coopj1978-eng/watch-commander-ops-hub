import { describe, expect, it } from "vitest";
import {
  anyWordQuery, canUseAssistant, chatTitle, checkBookingProposal, checkCalendarProposal, checkNoteProposal,
  checkToilProposal, checkTrainingProposal, cleanPageText, looksScanned, missingWindow, outcomeNote, pagesToChunks, splitForIndex,
  timeOffIn, ukLocal, ukToday,
} from "./assistantRules";

const NOW = new Date("2026-12-03T12:00:00Z");
const ME = { userId: "u-john", watch: "Blue", now: NOW };

describe("who may use it", () => {
  it("WCs, CCs and admins only", () => {
    expect(canUseAssistant({ role: "WC" })).toBe(true);
    expect(canUseAssistant({ role: "CC" })).toBe(true);
    expect(canUseAssistant({ role: "FF", isAdmin: true })).toBe(true);
    expect(canUseAssistant({ role: "FF" })).toBe(false);
    expect(canUseAssistant({ role: "RO" })).toBe(false);
    expect(canUseAssistant(null)).toBe(false);
  });
});

describe("SOP text", () => {
  it("tidies a PDF page", () => {
    expect(cleanPageText("Return  to\u0000 work\n\n\n\nInter-\nview  \n  notes")).toBe("Return to work\n\nInterview\nnotes");
  });
  it("cuts a long page at paragraph or sentence breaks, never over the limit", () => {
    const para = "The interview is held on the first shift back. ".repeat(30).trim();
    const text = `${para}\n\n${para}\n\n${para}`;
    const parts = splitForIndex(text, 2400);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(2400);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " "));
  });
  it("numbers pages from 1 and leaves blank pages out", () => {
    expect(pagesToChunks(["Page one", "   ", "Page three"])).toEqual([
      { page: 1, part: 1, text: "Page one" },
      { page: 3, part: 1, text: "Page three" },
    ]);
  });
  it("spots a scan (no text layer)", () => {
    expect(looksScanned(["", " ", "\n"])).toBe(true);
    expect(looksScanned(["1", "2"])).toBe(true);
    expect(looksScanned(["Breathing apparatus entry control procedure for all incidents. ".repeat(5)])).toBe(false);
  });
  it("a loose search uses only letters and digits", () => {
    expect(anyWordQuery("What's the RTW process? (sickness) & 7 days | DROP")).toBe("rtw:* | process:* | sickness:* | 7:* | days:* | drop:*");
    expect(anyWordQuery("the and of")).toBeNull();
  });
});

describe("UK time", () => {
  it("is GMT in winter and BST in summer", () => {
    expect(ukLocal("2026-11-27", "09:00").toISOString()).toBe("2026-11-27T09:00:00.000Z");
    expect(ukLocal("2026-07-01", "09:00").toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(ukLocal("2026-03-29", "12:00").toISOString()).toBe("2026-03-29T11:00:00.000Z");
    expect(ukLocal("2026-10-25", "00:30").toISOString()).toBe("2026-10-24T23:30:00.000Z");
  });
  it("refuses dates that aren't", () => {
    expect(() => ukLocal("2026-02-30")).toThrow(/real date/);
    expect(() => ukLocal("27/11/2026")).toThrow();
    expect(() => ukLocal("2026-11-27", "9am")).toThrow();
  });
  it("today in the UK", () => {
    expect(ukToday(new Date("2026-07-01T23:30:00Z"))).toBe("2026-07-02");
  });
});

describe("calendar cards", () => {
  it("the appraisal: 9–10 on 27 Nov in my own calendar, reminder on the day", () => {
    const p = checkCalendarProposal({ title: "Appraisal", date: "2026-11-27", start_time: "09:00", end_time: "10:00", reminder: "day" }, ME);
    expect(p.kind).toBe("calendar");
    expect(p.payload).toMatchObject({
      title: "Appraisal", calendar_visibility: "personal", event_type: "personal", user_id: "u-john", created_by: "u-john",
      start_time: "2026-11-27T09:00:00.000Z", end_time: "2026-11-27T10:00:00.000Z", all_day: false, reminder: "day",
    });
    expect(p.summary).toContain("Fri 27 Nov 2026");
    expect(p.summary).toContain("your calendar");
  });
  it("all day when there's no time; an hour long when there's no end", () => {
    const all = checkCalendarProposal({ title: "Course", date: "2027-01-12", end_date: "2027-01-13" }, ME);
    expect(all.payload).toMatchObject({ all_day: true, start_time: "2027-01-12T00:00:00.000Z", end_time: "2027-01-13T23:59:00.000Z" });
    const hour = checkCalendarProposal({ title: "Call", date: "2027-01-12", start_time: "14:30" }, ME);
    expect(hour.payload).toMatchObject({ end_time: "2027-01-12T15:30:00.000Z" });
  });
  it("a watch entry goes on that watch (or mine) with no personal owner", () => {
    const p = checkCalendarProposal({ title: "Drill", date: "2027-01-12", start_time: "10:00", calendar: "watch", event_type: "training" }, ME);
    expect(p.payload).toMatchObject({ calendar_visibility: "watch", watch: "Blue", event_type: "training", is_watch_event: true, user_id: undefined });
    expect(() => checkCalendarProposal({ title: "Drill", date: "2027-01-12", calendar: "watch" }, { userId: "a", watch: null, now: NOW })).toThrow(/which watch/);
  });
  it("refuses what doesn't add up", () => {
    expect(() => checkCalendarProposal({ date: "2027-01-12" }, ME)).toThrow(/title/);
    expect(() => checkCalendarProposal({ title: "x", date: "2027-01-12", start_time: "10:00", end_time: "09:00" }, ME)).toThrow(/before the start/);
    expect(() => checkCalendarProposal({ title: "x", date: "2030-01-12" }, ME)).toThrow(/years away/);
    expect(() => checkCalendarProposal({ title: "x", date: "2027-01-12", reminder: "week" }, ME)).toThrow();
    expect(checkCalendarProposal({ title: "x", date: "2027-01-12", reminder: "none" }, ME).payload.reminder).toBeUndefined();
  });
});

describe("booking cards", () => {
  const evan = { id: "u-evan", name: "Evan Shaw" };
  const amy = { id: "u-amy", name: "Amy Reid" };
  it("a Head for Head for someone else, covered by someone in the hub", () => {
    const p = checkBookingProposal("h4h", { date: "2026-12-20", payback_date: "2027-01-04" }, { userId: evan.id, person: amy, cover: evan, now: NOW });
    expect(p.payload).toEqual({ type: "h4h", shift_date: "2026-12-20", for_user_id: "u-amy", cover_user_id: "u-evan", cover_name: undefined, payback_date: "2027-01-04", notes: undefined });
    expect(p.summary).toBe("Head for Head: Evan Shaw works Amy Reid's shift on Sun 20 Dec 2026, paid back Mon 4 Jan 2027");
  });
  it("cover from another station by name; my own shift has no for_user_id", () => {
    const p = checkBookingProposal("h4h", { date: "2026-12-20" }, { userId: evan.id, person: evan, cover: null, coverName: "Sam Kerr (B12)", now: NOW });
    expect(p.payload).toMatchObject({ for_user_id: undefined, cover_user_id: undefined, cover_name: "Sam Kerr (B12)" });
  });
  it("needs a cover, and not the same person", () => {
    expect(() => checkBookingProposal("h4h", { date: "2026-12-20" }, { userId: evan.id, person: evan, now: NOW })).toThrow(/covering/);
    expect(() => checkBookingProposal("h4h", { date: "2026-12-20" }, { userId: evan.id, person: evan, cover: evan, now: NOW })).toThrow(/own shift/);
  });
  it("a flexi day", () => {
    const p = checkBookingProposal("flexi", { date: "2026-12-21", notes: "Kids' nativity" }, { userId: evan.id, person: amy, now: NOW });
    expect(p.payload).toEqual({ type: "flexi", shift_date: "2026-12-21", for_user_id: "u-amy", notes: "Kids' nativity" });
  });
});

describe("TOIL cards", () => {
  const joe = { id: "u-joe", name: "Joe Barr" };
  const evan = { id: "u-evan", name: "Evan Shaw" };
  const day = { userId: "u-joe", person: evan, dayNight: "Day" as const, now: NOW };

  it("the whole shift, with no cover", () => {
    const c = checkToilProposal({ date: "2026-12-30" }, day);
    expect(c.kind).toBe("toil");
    expect(c.summary).toBe("TOIL for Evan Shaw: the whole day shift on Wed 30 Dec 2026, 10 hours, no cover");
    expect(c.payload).toEqual({
      type: "toil", start_date: "2026-12-30T00:00:00.000Z", end_date: "2026-12-30T00:00:00.000Z",
      for_user_id: "u-evan", covering_user_id: undefined, covering_name: undefined, covering_watch: undefined, shift_day_night: "Day", toil_hours: 10, notes: undefined,
    });
  });
  it("off a shift with another watch, saying which and why they were in", () => {
    const c = checkToilProposal({ date: "2026-12-28" }, { ...day, otherWatch: { watch: "Red", why: "orange day" } });
    expect(c.summary).toBe("TOIL for Evan Shaw: the whole day shift with Red Watch (orange day) on Mon 28 Dec 2026, 10 hours, no cover");
    expect(c.payload).toMatchObject({ covering_watch: "Red", shift_day_night: "Day", toil_hours: 10 });
  });
  it("part of a night, covered by someone at the station or from another one", () => {
    const night = { ...day, dayNight: "Night" as const };
    const c = checkToilProposal({ date: "2026-12-30", hours: 4, notes: "From 1800" }, { ...night, cover: { id: "u-amy", name: "Amy Reid" }, coverName: "Amy" });
    expect(c.summary).toBe("TOIL for Evan Shaw: part of the night shift on Wed 30 Dec 2026, 4 hours, covered by Amy Reid");
    expect(c.payload).toMatchObject({ covering_user_id: "u-amy", covering_name: "Amy Reid", shift_day_night: "Night", toil_hours: 4, notes: "From 1800" });
    expect(checkToilProposal({ date: "2026-12-30" }, night).payload.toil_hours).toBe(14);
    const odd = checkToilProposal({ date: "2026-12-30", hours: 16 / 3 }, night);
    expect(odd.summary).toBe("TOIL for Evan Shaw: part of the night shift on Wed 30 Dec 2026, 5 hours 20 minutes, no cover");
    expect(odd.payload.toil_hours).toBe(5.33);
    const other = checkToilProposal({ date: "2026-12-30" }, { ...night, cover: null, coverName: "Jo Bell" });
    expect(other.payload).toMatchObject({ covering_name: "Jo Bell" });
    expect(other.payload.covering_user_id).toBeUndefined();
  });
  it("Sunday's day is 8 hours and Saturday's night 16", () => {
    const sunday = checkToilProposal({ date: "2026-12-27" }, day);
    expect(sunday.summary).toBe("TOIL for Evan Shaw: the whole day shift on Sun 27 Dec 2026, 8 hours, no cover");
    expect(sunday.payload.toil_hours).toBe(8);
    const saturday = checkToilProposal({ date: "2026-12-26" }, { ...day, dayNight: "Night" as const });
    expect(saturday.summary).toBe("TOIL for Evan Shaw: the whole night shift on Sat 26 Dec 2026, 16 hours, no cover");
    expect(saturday.payload.toil_hours).toBe(16);
    expect(checkToilProposal({ date: "2026-12-26", hours: 14 }, { ...day, dayNight: "Night" as const }).summary).toContain("part of the night shift");
    expect(() => checkToilProposal({ date: "2026-12-27", hours: 10 }, day)).toThrow(/day shift on Sun 27 Dec 2026 is 8 hours/);
  });
  it("the person's own doesn't say who it's for", () => {
    expect(checkToilProposal({ date: "2026-12-30" }, { ...day, person: joe }).payload.for_user_id).toBeUndefined();
  });
  it("refuses hours that can't be right, a bad date, and covering yourself", () => {
    expect(() => checkToilProposal({ date: "2026-12-30", hours: 3 }, day)).toThrow(/4 hours or more/);
    expect(() => checkToilProposal({ date: "2026-12-30", hours: "ten" }, day)).toThrow(/4 hours or more/);
    expect(() => checkToilProposal({ date: "2026-12-30", hours: 14 }, day)).toThrow(/day shift on Wed 30 Dec 2026 is 10 hours/);
    expect(() => checkToilProposal({ date: "30/12/2026" }, day)).toThrow();
    expect(() => checkToilProposal({ date: "2029-12-30" }, day)).toThrow();
    expect(() => checkToilProposal({ date: "2026-12-30" }, { ...day, cover: evan })).toThrow(/their own shift/);
  });
});

describe("a calendar note that says someone is off", () => {
  const NAMES = ["Amy Blue", "Evan Shaw", "Neil Lawson", "Neil Weir", "Joe Barr", "Pat O'Neil", "Sam Kerr-Smith", "Tom Weir"];
  const who = (t: string) => timeOffIn(t, NAMES);

  it("knows the ones the hub can book, and what books them", () => {
    expect(who("FF Evan Shaw – TOIL (whole shift)")).toEqual({ who: "Evan Shaw", tool: "propose_toil" });
    expect(who("Time off in lieu: Shaw")).toEqual({ who: "Evan Shaw", tool: "propose_toil" });
    expect(who("H4H Lawson covered by Kerr-Smith")).toMatchObject({ who: "Neil Lawson", tool: "propose_head_for_head" });
    expect(who("Head for head - Sam Kerr-Smith")).toMatchObject({ who: "Sam Kerr-Smith", tool: "propose_head_for_head" });
    expect(who("Pat O'Neil's flexi day")).toEqual({ who: "Pat O'Neil", tool: "propose_flexi_day" });
    expect(who("Pat O’Neil flexi day")?.who).toBe("Pat O'Neil");
  });
  it("and the ones it can't", () => {
    expect(who("Evan Shaw annual leave")).toEqual({ who: "Evan Shaw", tool: null });
    expect(who("Shaw off sick")).toEqual({ who: "Evan Shaw", tool: null });
    expect(who("Joe Barr on leave")).toEqual({ who: "Joe Barr", tool: null });
    expect(who("Lawson – night off")).toEqual({ who: "Neil Lawson", tool: null });
  });
  it("leaves everything else alone", () => {
    expect(who("Evan Shaw BA course")).toBeNull();
    expect(who("TOIL forms due in")).toBeNull();
    expect(who("Blue Watch flexi list closes")).toBeNull(); // the watch, not Amy Blue
    expect(who("Evan Shaw flexi payback")).toBeNull();
    expect(who("Evan Shaw TOIL request declined")).toBeNull();
    expect(who("Awaiting Evan Shaw TOIL")).toBeNull();
    expect(who("Shawlands flexi demo")).toBeNull(); // a place, not Shaw
  });
  it("tells two people with the same surname apart, or gives only the surname", () => {
    expect(who("Tom Weir TOIL")?.who).toBe("Tom Weir");
    expect(who("Neil Weir TOIL")?.who).toBe("Neil Weir");
    expect(who("Weir TOIL")?.who).toBe("Weir");
    expect(who("Neil Lawson TOIL, Weir covering")?.who).toBe("Neil Lawson");
    expect(who("Amy Blue TOIL")?.who).toBe("Amy Blue");
  });
});

describe("training and note cards", () => {
  it("training for a watch", () => {
    const p = checkTrainingProposal({ watch: "red", date: "2026-12-14", shift: "1st day", training_type: "ba_drill", topic: "Entry control" }, ME);
    expect(p.payload).toEqual({ watch: "Red", training_date: "2026-12-14", shift_type: "1st Day", training_type: "ba_drill", topic: "Entry control" });
    expect(() => checkTrainingProposal({ watch: "Purple", date: "2026-12-14", training_type: "ba_drill", topic: "x" }, ME)).toThrow(/which watch/);
    expect(() => checkTrainingProposal({ date: "2026-12-14", training_type: "swimming", topic: "x" }, ME)).toThrow(/training_type/);
  });
  it("a note", () => {
    const p = checkNoteProposal({ title: "BA servicing from Jan", summary: "- Sets go to Cowcaddens on Tuesdays\n- Book via the portal", source: "Email, 2 Dec", tags: ["BA", "ba", "Servicing"] });
    expect(p.payload).toEqual({ title: "BA servicing from Jan", body: "- Sets go to Cowcaddens on Tuesdays\n- Book via the portal", source: "Email, 2 Dec", tags: ["ba", "servicing"] });
    expect(() => checkNoteProposal({ title: "x", summary: "" })).toThrow();
  });
});

describe("telling it what happened to its cards", () => {
  it("lists only the decided ones", () => {
    expect(outcomeNote([{ id: 1, summary: "A", status: "pending" }])).toBeNull();
    expect(outcomeNote([
      { id: 1, summary: "Appraisal", status: "done", result: "Added to the calendar (entry 9)" },
      { id: 2, summary: "Flexi", status: "skipped" },
      { id: 3, summary: "H4H", status: "failed", result: "There's already a Head for Head for that date" },
    ])).toBe("[What happened to your earlier suggestions]\n- #1 Appraisal: Confirmed and added — Added to the calendar (entry 9)\n- #2 Flexi: Skipped by the user\n- #3 H4H: Confirmed but it failed — There's already a Head for Head for that date");
  });
  it("titles chats from the first message", () => {
    expect(chatTitle("  What's the   process for RTW?  ")).toBe("What's the process for RTW?");
    expect(chatTitle("", true)).toBe("Screenshot");
    expect(chatTitle("x".repeat(80))).toHaveLength(58);
  });
});

describe("when a J4 item went missing", () => {
  const s = (at: string, status: "OK" | "Missing", watch: string) => ({ at, status, watch, by: `${watch} CC` });
  it("between the last check that found it OK and the first that didn't", () => {
    const w = missingWindow([
      s("2026-11-17T09:00:00Z", "OK", "Red"),
      s("2026-11-19T09:00:00Z", "OK", "White"),
      s("2026-11-20T15:37:00Z", "Missing", "Blue"),
      s("2026-11-21T09:00:00Z", "Missing", "Blue"),
    ], "2026-11-20T15:37:52Z");
    expect(w.last_ok?.watch).toBe("White");
    expect(w.first_found?.at).toBe("2026-11-20T15:37:00Z");
  });
  it("no earlier OK check", () => {
    const w = missingWindow([s("2026-11-20T15:37:00Z", "Missing", "Blue")], "2026-11-20T15:37:52Z");
    expect(w.last_ok).toBeNull();
    expect(w.first_found?.watch).toBe("Blue");
  });
  it("ignores checks after the line went up", () => {
    const w = missingWindow([s("2026-11-25T09:00:00Z", "OK", "Amber")], "2026-11-20T15:37:52Z");
    expect(w.last_ok).toBeNull();
  });
});

describe("files attached in a chat", () => {
  it("cleans the file name and makes a title from it", async () => {
    const { cleanFileName, titleFromFileName } = await import("./assistantRules");
    expect(cleanFileName('../Overtime "claim"\u0007.docx')).toBe(".._Overtime 'claim'.docx");
    expect(cleanFileName(`${"a".repeat(200)}.docx`)).toHaveLength(120);
    expect(cleanFileName(`${"a".repeat(200)}.docx`).endsWith(".docx")).toBe(true);
    expect(titleFromFileName("Return_to_work  form.docx")).toBe("Return to work form");
    expect(titleFromFileName(".docx")).toBe("Document");
  });

  it("a saved Word file: a note, then each section as a citable result linked to Documents", async () => {
    const { attachedFileBlocks, parseAttachedNote } = await import("./assistantRules");
    const { blocks, used } = attachedFileBlocks(
      { name: "Overtime claim.docx", parts: ["Name\nService number", "", "Signed"], document: { id: 57, title: "Overtime claim", alreadyThere: false } },
      120_000
    );
    expect(blocks[0].type).toBe("text");
    expect(blocks[0].text).toMatch(/^\[Attached file\] "Overtime claim\.docx" \(document 57\) — a Word file, 3 sections\./);
    expect(blocks[0].text).toContain("saved it to Documents as document 57");
    expect(parseAttachedNote(blocks[0].text)).toEqual({ name: "Overtime claim.docx", document: 57 });
    const results = blocks.slice(1);
    expect(results).toHaveLength(2); // the empty section is left out
    expect(results[0]).toMatchObject({
      type: "search_result", source: "hub:document/57", title: "Overtime claim — section 1 (document 57)",
      content: [{ type: "text", text: "Name\nService number" }], citations: { enabled: true },
    });
    expect(results[1].title).toBe("Overtime claim — section 3 (document 57)");
    expect(used).toBe("Name\nService number".length + "Signed".length);
  });

  it("a PDF links each page; a file already in Documents isn't saved again", async () => {
    const { attachedFileBlocks } = await import("./assistantRules");
    const { blocks } = attachedFileBlocks({ name: "SOP 4.pdf", parts: ["One", "Two"], document: { id: 9, title: "SOP 4", alreadyThere: true } }, 1000);
    expect(blocks[0].text).toContain("already in Documents as document 9");
    expect(blocks.slice(1).map((b) => b.source)).toEqual(["hub:document/9#page=1", "hub:document/9#page=2"]);
  });

  it("a file only in this chat, cut short when it's long", async () => {
    const { attachedFileBlocks, parseAttachedNote } = await import("./assistantRules");
    const { blocks, used } = attachedFileBlocks({ name: "Rota.xlsx", parts: ["a".repeat(30), "b".repeat(30), "c".repeat(30)], document: null }, 40);
    expect(blocks[0].text).toContain("only in this chat");
    expect(blocks[0].text).toContain("only the first 2 sheets with text are below, so say what you couldn't see");
    expect(parseAttachedNote(blocks[0].text)).toEqual({ name: "Rota.xlsx", document: null });
    expect(blocks.slice(1).map((b) => b.source)).toEqual(["chat:file/Rota.xlsx", "chat:file/Rota.xlsx"]);
    expect(blocks[2].content[0].text).toBe(`${"b".repeat(10)}…`);
    expect(used).toBe(40);
  });

  it("not an attached-file note", async () => {
    const { parseAttachedNote } = await import("./assistantRules");
    expect(parseAttachedNote("[Context] Asked by John")).toBeNull();
  });
});

describe("a real Word and Excel file added to a chat", () => {
  it("reads into citable results", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { readDocx } = await import("./office/docx");
    const { readXlsx } = await import("./office/xlsx");
    const { attachedFileBlocks } = await import("./assistantRules");
    const dir = join(__dirname, "office", "fixtures");
    for (const [file, read] of [["rtw-form.docx", readDocx], ["overtime-claim.xlsx", readXlsx]] as const) {
      const parts = read(new Uint8Array(readFileSync(join(dir, file))));
      const { blocks, used } = attachedFileBlocks({ name: file, parts, document: { id: 3, title: "T", alreadyThere: false } }, 120_000);
      expect(blocks.length).toBeGreaterThan(1);
      expect(used).toBeGreaterThan(20);
      for (const b of blocks.slice(1)) {
        expect(b.type).toBe("search_result");
        expect(b.source).toBe("hub:document/3");
        expect(b.content[0].text.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
