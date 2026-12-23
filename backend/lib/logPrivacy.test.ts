import { describe, expect, it } from "vitest";
import { eventVisibility, isPrivateEntry, notSomebodyElses } from "../calendar/visibility";
import { calendarLogVisibleSql, cardLogVisibleSql, logVisibleSql } from "./logPrivacy";
import { taskLogVisibleSql } from "./taskPrivacy";

// John, 23 Dec 2026: other people's personal calendar entries stay out of the
// activity log, as their notes and private tasks do.

describe("isPrivateEntry", () => {
  it("is one on somebody's own calendar, or a note's reminder", () => {
    expect(isPrivateEntry({ calendar_visibility: "personal", event_type: "personal" })).toBe(true);
    expect(isPrivateEntry({ calendar_visibility: "personal", event_type: "training" })).toBe(true);
    expect(isPrivateEntry({ calendar_visibility: "station", event_type: "reminder" })).toBe(true);
  });

  it("isn't one on a watch's calendar or the station's", () => {
    expect(isPrivateEntry({ calendar_visibility: "watch", event_type: "watch" })).toBe(false);
    expect(isPrivateEntry({ calendar_visibility: "station", event_type: "meeting" })).toBe(false);
  });
});

describe("eventVisibility", () => {
  it("leaves out other people's private entries, and other watches'", () => {
    const v = eventVisibility("evan", "Blue", 3);
    expect(v.params).toEqual(["evan", "Blue"]);
    expect(v.nextParam).toBe(5);
    expect(v.conditions).toEqual([
      ...notSomebodyElses("$3"),
      "(ce.calendar_visibility <> 'watch' OR LOWER(COALESCE(ce.watch, creator.watch_unit, '')) = LOWER($4))",
    ]);
  });

  it("shows every watch's to somebody who isn't on one", () => {
    const v = eventVisibility("evan", null, 1);
    expect(v).toEqual({ conditions: notSomebodyElses("$1"), params: ["evan"], nextParam: 2 });
  });
});

describe("the activity log", () => {
  it("shows an entry's lines by the calendar's own rule", () => {
    const sql = calendarLogVisibleSql("$1");
    for (const rule of notSomebodyElses("$1")) expect(sql).toContain(rule);
  });

  it("needs only the reader's id, in the one place it's given", () => {
    expect([...new Set(logVisibleSql("$7").match(/\$\d+/g))]).toEqual(["$7"]);
  });

  it("covers both kinds of note, private tasks, personal entries and the assistant's cards", () => {
    const sql = logVisibleSql("$1", "log");
    expect(sql).toContain("(COALESCE(log.entity_type, '') NOT IN ('note', 'knowledge_note') OR log.user_id = $1)");
    expect(sql).toContain(taskLogVisibleSql("$1", "log"));
    expect(sql).toContain(calendarLogVisibleSql("$1", "log"));
    expect(sql).toContain(cardLogVisibleSql("$1", "log"));
    expect(sql).not.toContain("al.");
  });
});
