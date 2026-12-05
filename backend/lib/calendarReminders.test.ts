import { describe, expect, it } from "vitest";
import { cleanReminder, reminderDueAt, reminderIsDue, reminderNote } from "./calendarReminders";

// 23 Dec 2026 is GMT (UTC+0); 23 Jun 2026 is BST (UTC+1).
const appraisal = { start_time: "2026-12-23T09:00:00Z", end_time: "2026-12-23T10:00:00Z", all_day: false };

describe("cleanReminder", () => {
  it("takes the three choices, and none", () => {
    expect(cleanReminder("day")).toBe("day");
    expect(cleanReminder("")).toBeNull();
    expect(cleanReminder(null)).toBeNull();
    expect(cleanReminder(undefined)).toBeUndefined();
    expect(() => cleanReminder("weekly")).toThrow();
  });
});

describe("reminderDueAt", () => {
  it("on the day is 07:00 UK", () => {
    expect(reminderDueAt(appraisal, "day").toISOString()).toBe("2026-12-23T07:00:00.000Z");
    expect(reminderDueAt({ start_time: "2026-06-23T08:00:00Z", end_time: "2026-06-23T09:00:00Z" }, "day").toISOString())
      .toBe("2026-06-23T06:00:00.000Z"); // 07:00 BST
  });
  it("on the day is an hour before when it starts before 08:00", () => {
    expect(reminderDueAt({ start_time: "2026-12-23T06:30:00Z", end_time: "2026-12-23T07:00:00Z" }, "day").toISOString())
      .toBe("2026-12-23T05:30:00.000Z");
  });
  it("the day before is 07:00 the day before", () => {
    expect(reminderDueAt(appraisal, "day_before").toISOString()).toBe("2026-12-22T07:00:00.000Z");
  });
  it("an hour before is an hour before, or 07:00 for an all-day entry", () => {
    expect(reminderDueAt(appraisal, "hour").toISOString()).toBe("2026-12-23T08:00:00.000Z");
    expect(reminderDueAt({ start_time: "2026-12-23T00:00:00Z", end_time: "2026-12-23T00:00:00Z", all_day: true }, "hour").toISOString())
      .toBe("2026-12-23T07:00:00.000Z");
  });
});

describe("reminderIsDue", () => {
  const entry = { ...appraisal, reminder: "day" };
  it("goes once it's due, until the entry is over", () => {
    expect(reminderIsDue(entry, new Date("2026-12-23T06:59:00Z"))).toBe(false);
    expect(reminderIsDue(entry, new Date("2026-12-23T07:00:00Z"))).toBe(true);
    expect(reminderIsDue(entry, new Date("2026-12-23T09:30:00Z"))).toBe(true);
    expect(reminderIsDue(entry, new Date("2026-12-23T10:00:00Z"))).toBe(false);
  });
  it("never twice, and not for a cancelled entry or one with none", () => {
    const at = new Date("2026-12-23T08:00:00Z");
    expect(reminderIsDue({ ...entry, reminded_at: "2026-12-23T07:05:00Z" }, at)).toBe(false);
    expect(reminderIsDue({ ...entry, cancelled_at: "2026-12-20T10:00:00Z" }, at)).toBe(false);
    expect(reminderIsDue({ ...entry, reminder: null }, at)).toBe(false);
  });
});

describe("reminderNote", () => {
  it("says when, the time and where", () => {
    const note = reminderNote({ ...appraisal, title: "WC Cooper Appraisal", location: "Springburn Community Fire Station" }, new Date("2026-12-23T07:00:00Z"));
    expect(note).toEqual({ title: "Today: WC Cooper Appraisal", message: "Today, 09:00–10:00 · Springburn Community Fire Station" });
    expect(reminderNote({ ...appraisal, title: "Appraisal" }, new Date("2026-12-22T07:00:00Z")).title).toBe("Tomorrow: Appraisal");
  });
});
