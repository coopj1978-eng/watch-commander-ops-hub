import { describe, expect, it } from "vitest";
import { cleanShortcut, fullNameIn, generalForm, mayChangeShortcut, SHORTCUT_MAX } from "./shortcutRules";

const PEOPLE = ["Evan Shaw", "Joe Barr", "Neil  Lawson", "Mark Grant", "Rose Black", "Amy O'Reid", "Tom Weir-Hill", "May White", "Admin", "Joe"];
const form = (message: string) => generalForm(message, PEOPLE);

describe("a message in a general form", () => {
  it("is left alone when it names nobody and no day", () => {
    for (const q of [
      "What's the process when someone returns to work after sickness?",
      "What BA sets do we have, and what's missing on the J4? When did it go missing, and which watch was on?",
      "Fill in the overtime claim form for my shift last Saturday, ready to email",
      "Who's on tonight, and who's off tomorrow?",
      "What does section 4.2.10 of the BA SOP say about 24/7 cover?",
      "Is the Driver on the 1st Day or the 2nd Night, White Watch or Red?",
      "What's due in May?",
    ]) expect(form(q)).toBe(q);
  });

  it("has a blank where somebody at the station is named, however they're named", () => {
    expect(form("What's Evan Shaw's TOIL balance?")).toBe("What's [name]'s TOIL balance?");
    expect(form("how much toil has evan got left")).toBe("how much toil has [name] got left");
    expect(form("Is FF Shaw on the driver pathway?")).toBe("Is FF [name] on the driver pathway?");
    expect(form("Swap Joe Barr with neil lawson on the 2nd Day")).toBe("Swap [name] with [name] on the 2nd Day");
    expect(form("When is Amy O’Reid’s next medical, and O'Reid's LGV?")).toBe("When is [name]'s next medical, and [name]'s LGV?");
    expect(form("What courses has Tom Weir-Hill done?")).toBe("What courses has [name] done?");
    expect(form("Evan is off sick, what do I do first?")).toBe("[name] is off sick, what do I do first?");
    // As it's typed on a phone, and as a board has it.
    expect(form("whats evans toil and NEIL LAWSON'S flexi")).toBe("whats [name]'s toil and [name]'s flexi");
    expect(form("has tom weir hill done his BA refresher")).toBe("has [name] done his BA refresher");
    expect(form("Shaw E, J Barr, N. Lawson and Lawson, Neil: who's free?")).toBe("[name], [name], [name] and [name]: who's free?");
  });

  it("leaves a street alone, but not somebody who can drive", () => {
    expect(form("Which hydrants on Shaw Street and lawson road need checked?")).toBe("Which hydrants on Shaw Street and lawson road need checked?");
    expect(form("Can Evan drive the pump, and is Barr on duty?")).toBe("Can [name] drive the pump, and is [name] on duty?");
  });

  it("has a blank for an email address or a phone number", () => {
    expect(form("Send it to evan.shaw@example.test and ring 07700 900123 or 0141 496 0123")).toBe("Send it to [email] and ring [phone] or [phone]");
    expect(form("Who's on from 0900 to 1800, and 0900 1800 on Sunday?")).toBe("Who's on from 0900 to 1800, and 0900 1800 on Sunday?");
  });

  it("doesn't take an ordinary word for somebody's name", () => {
    expect(form("Mark the J4 as checked for B10P1")).toBe("Mark the J4 as checked for B10P1");
    expect(form("Can you mark the black hose as defective?")).toBe("Can you mark the black hose as defective?");
    expect(form("Is this right? Grant or refuse the leave?")).toBe("Is this right? Grant or refuse the leave?");
    expect(form("Shawl, evangelist, barrier and joey stay as they are")).toBe("Shawl, evangelist, barrier and joey stay as they are");
    expect(form("What can the admin change for a user?")).toBe("What can the admin change for a user?");
    // But with a capital inside a sentence, or an 's, it is somebody.
    expect(form("Is Mark on shift, or Rose?")).toBe("Is [name] on shift, or [name]?");
    expect(form("Mark's absences this year, please")).toBe("[name]'s absences this year, please");
    expect(form("What marks do you get, and is there a barr or a shaw?")).toBe("What marks do you get, and is there a [name] or a [name]?");
  });

  it("has a blank where it says a particular day", () => {
    expect(form("Who's on duty on 5 January?")).toBe("Who's on duty on [date]?");
    expect(form("Who's off on Tue 30th December 2026, and why?")).toBe("Who's off on [date], and why?");
    expect(form("Who is free on the 14th of Dec?")).toBe("Who is free on [date]?");
    expect(form("Who is off between 5th and 9th January?")).toBe("Who is off between [date] and [date]?");
    expect(form("What's booked for 12-16 Jan, or Jan 20th?")).toBe("What's booked for [date] to [date], or [date]?");
    expect(form("Put me down for the 30th december 0900 to 1800")).toBe("Put me down for [date] 0900 to 1800");
    expect(form("Who's free on 24/12, or from 5/1 to 9/1, for 1/2 a day?")).toBe("Who's free on [date], or from [date] to [date], for 1/2 a day?");
    expect(form("Is anyone on 24/7 cover, or on 1/2 pay?")).toBe("Is anyone on 24/7 cover, or on 1/2 pay?");
    expect(form("What changes on Monday 11th, and on the 30th?")).toBe("What changes on [date], and on [date]?");
    expect(form("Who's riding on the 2nd Night and the 1st pump?")).toBe("Who's riding on the 2nd Night and the 1st pump?");
    expect(form("What happened on 21.12.26 with the pump?")).toBe("What happened on [date] with the pump?");
    expect(form("Which watch was on for 30/12/2026, 1/2/27, 03.04.2026 and 2026-12-30?")).toBe("Which watch was on for [date], [date], [date] and [date]?");
    expect(form("Is Evan Shaw available on Wednesday 30 December?")).toBe("Is [name] available on [date]?");
    expect(form("Who's on 2 May, 3rd may and 4 may 2027?")).toBe("Who's on [date], [date] and [date]?");
    expect(form("If 2 may be off at once, how may 3 people ask?")).toBe("If 2 may be off at once, how may 3 people ask?");
  });

  it("is only what's asked, not the email pasted in after it", () => {
    expect(form("Make this email short and save it to Documents:\n\nDear all,\nPlease note the arrangements for Evan.")).toBe("Make this email short and save it to Documents:");
    expect(form("Put these in the calendar for me:\nDentist 10:00\nHaircut 14:00")).toBe("Put these in the calendar for me:");
    expect(form("Hi\n\nWhat's the process for a lost radio?")).toBe("What's the process for a lost radio?");
    expect(form("What's missing on the J4?\nAnd who was on?")).toBe("What's missing on the J4? And who was on?");
    expect(form(`Shorten this for the watch please\n${"Long email. ".repeat(40)}`)).toBe("Shorten this for the watch please");
  });

  it("fits on a button", () => {
    const sentences = form(`What do I do about a lost radio? ${"And then there is this to think about as well. ".repeat(8)}`)!;
    expect(sentences.length).toBeLessThanOrEqual(SHORTCUT_MAX);
    expect(sentences.endsWith("as well.")).toBe(true);
    const oneLong = form(`tell me about ${"hoses ".repeat(80)}`)!;
    expect(oneLong.length).toBeLessThanOrEqual(SHORTCUT_MAX);
    expect(oneLong.endsWith("hoses")).toBe(true);
    // A long web address on its own.
    expect(form(`https://example.test/${"x".repeat(500)}`)).toBeNull();
  });

  it("is nothing for an answer, a thank you or a picture on its own", () => {
    for (const m of ["yes", "Yes, all three", "ok thanks", "", "   \n ", null, undefined]) expect(generalForm(m, PEOPLE)).toBeNull();
  });

  it("copes with a list of nobody", () => {
    expect(generalForm("What's Evan's TOIL balance?", [])).toBe("What's Evan's TOIL balance?");
    expect(generalForm("What's Evan's TOIL balance?", ["Admin"])).toBe("What's Evan's TOIL balance?");
  });
});

describe("what's kept", () => {
  it("is the words in the box, tidied", () => {
    expect(cleanShortcut("  What's  missing\non the J4? ", PEOPLE)).toEqual({ question: "What's missing on the J4?" });
  });
  it("isn't an empty box, or more than fits on a button", () => {
    for (const nothing of ["", "  ", "ok?", null, undefined]) expect(cleanShortcut(nothing, PEOPLE)).toEqual({ error: "Write the question first." });
    expect(cleanShortcut("a".repeat(SHORTCUT_MAX), PEOPLE)).toHaveProperty("question");
    expect(cleanShortcut("a".repeat(SHORTCUT_MAX + 1), PEOPLE)).toHaveProperty("error");
  });
  it("never names anybody at the station in full", () => {
    expect(cleanShortcut("What's evan  shaw's TOIL balance?", PEOPLE)).toEqual({ error: "That names Evan Shaw. Put [name] instead, so it works for anyone." });
    expect(cleanShortcut("Is Neil Lawson on?", PEOPLE)).toEqual({ error: "That names Neil Lawson. Put [name] instead, so it works for anyone." });
    expect(fullNameIn("When is Amy O’Reid next on?", PEOPLE)).toBe("Amy O'Reid");
    expect(fullNameIn("lawson, neil and the 2nd Night", PEOPLE)).toBe("Neil Lawson");
    expect(fullNameIn("Is the admin on, or Joe?", PEOPLE)).toBeNull();
    expect(fullNameIn("Joe Barrington at the workshops", PEOPLE)).toBeNull();
    expect(fullNameIn("Anyone at all", [])).toBeNull();
  });
  it("can always be what the box started with", () => {
    for (const m of ["What's Evan Shaw's TOIL balance?", "Swap Joe Barr with neil lawson on 5 January", "Ask Rose Black about May White's locker", "Shaw, Evan and Evan Shaw Street"]) {
      const start = form(m)!;
      expect(cleanShortcut(start, PEOPLE)).toEqual({ question: start });
    }
  });
});

describe("who may change one", () => {
  it("is whoever saved it, and the admin", () => {
    expect(mayChangeShortcut({ userID: "u1" }, "u1")).toBe(true);
    expect(mayChangeShortcut({ userID: "u2", isAdmin: false }, "u1")).toBe(false);
    expect(mayChangeShortcut({ userID: "u2", isAdmin: true }, "u1")).toBe(true);
    // Left by an account that's gone.
    expect(mayChangeShortcut({ userID: "u2" }, null)).toBe(false);
    expect(mayChangeShortcut({ userID: "u2", isAdmin: true }, null)).toBe(true);
  });
});
