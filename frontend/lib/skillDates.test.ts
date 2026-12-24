import { describe, expect, it } from "vitest";
import { reminderFor, reminderHint, runningOut } from "./skillDates";

const today = "2026-12-24";

describe("reminderFor", () => {
  it("is 30 days before it expires", () => {
    expect(reminderFor("2027-03-03", today)).toBe("2027-02-01");
    expect(reminderFor("2027-01-23", today)).toBe("2026-12-24");
  });
  it("counts days, not hours, over the clocks changing", () => {
    expect(reminderFor("2027-04-10", today)).toBe("2027-03-11");
    expect(reminderFor("2027-11-10", today)).toBe("2027-10-11");
  });
  it("is today when 30 days before has gone, and nothing once it has expired", () => {
    expect(reminderFor("2027-01-10", today)).toBe(today);
    expect(reminderFor(today, today)).toBe(today);
    expect(reminderFor("2026-12-23", today)).toBe("");
    expect(reminderFor("", today)).toBe("");
    expect(reminderFor("0002-03-03", today)).toBe(""); // a year half typed
  });
});

describe("reminderHint", () => {
  const amy = { own: false, wc: false }, me = { own: true, wc: false }, wc = { own: false, wc: true }, meWc = { own: true, wc: true };
  const auto = { expires: "2027-03-03", remind: "2027-02-01" };

  it("says who's told", () => {
    expect(reminderHint(auto, today, amy)).toBe("30 days before it expires. It goes on their calendar, and they and their Watch Commander get an alert that morning.");
    expect(reminderHint(auto, today, me)).toBe("30 days before it expires. It goes on your calendar, and you and your Watch Commander get an alert that morning.");
    expect(reminderHint(auto, today, wc)).toBe("30 days before it expires. It goes on their calendar, and they get an alert that morning.");
    expect(reminderHint(auto, today, meWc)).toBe("30 days before it expires. It goes on your calendar, and you get an alert that morning.");
  });
  it("only says 30 days when it is", () => {
    expect(reminderHint({ ...auto, remind: "2027-01-15" }, today, amy)).toBe("It goes on their calendar, and they and their Watch Commander get an alert that morning.");
    expect(reminderHint({ expires: "", remind: "2027-01-15" }, today, amy)).toBe("It goes on their calendar, and they and their Watch Commander get an alert that morning.");
  });
  it("says today, a day that's gone, and none picked", () => {
    expect(reminderHint({ expires: "2027-01-10", remind: today }, today, amy)).toBe("It goes on their calendar, and they and their Watch Commander get an alert today.");
    expect(reminderHint({ ...auto, remind: "2026-12-23" }, today, amy)).toBe("That day has gone. Pick a later one for an alert.");
    expect(reminderHint({ expires: "", remind: "" }, today, amy)).toBe("Pick a day to put it on their calendar: they and their Watch Commander get an alert that morning.");
  });
});

describe("runningOut", () => {
  it("says when, or that it's due when there's no expiry date", () => {
    expect([0, 1, 12].map(runningOut)).toEqual(["Expires today", "Expires tomorrow", "Expires in 12 days"]);
    expect(runningOut(undefined)).toBe("Due for renewal");
  });
});
