import { describe, expect, it } from "vitest";
import { cleanKeyEntry, hashCalendarKey, keyHint, looksLikeKey, newCalendarKey } from "./calendarKeys";

describe("calendar keys", () => {
  it("are long, random, recognisable, and stored only as a hash", () => {
    const a = newCalendarKey();
    const b = newCalendarKey();
    expect(a).not.toBe(b);
    expect(a.startsWith("shk_")).toBe(true);
    expect(looksLikeKey(a)).toBe(true);
    expect(hashCalendarKey(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCalendarKey(a)).not.toContain(a.slice(4));
    expect(hashCalendarKey(` ${a} `)).toBe(hashCalendarKey(a));
    expect(keyHint(a)).toBe(a.slice(-4));
  });
  it("turn away anything that isn't one before touching the database", () => {
    expect(looksLikeKey(undefined)).toBe(false);
    expect(looksLikeKey("Bearer abc")).toBe(false);
    expect(looksLikeKey("shk_short")).toBe(false);
  });
});

describe("cleanKeyEntry", () => {
  const now = new Date("2026-12-03T15:00:00Z");
  it("takes an appraisal from a screenshot", () => {
    expect(cleanKeyEntry({
      title: "  WC Cooper   Appraisal ", start_time: "2026-12-23T09:00:00Z", end_time: "2026-12-23T10:00:00Z",
      location: "Springburn Community Fire Station", description: "With Craig Rider", reminder: "day",
    }, now)).toEqual({
      title: "WC Cooper Appraisal", start_time: new Date("2026-12-23T09:00:00Z"), end_time: new Date("2026-12-23T10:00:00Z"),
      all_day: false, location: "Springburn Community Fire Station", description: "With Craig Rider", reminder: "day",
    });
  });
  it("ends when it starts if no end is given, with no reminder unless asked", () => {
    const e = cleanKeyEntry({ title: "Call", start_time: "2026-12-10T14:00:00Z" }, now);
    expect(e.end_time).toEqual(e.start_time);
    expect(e.reminder).toBeNull();
  });
  it("says what's wrong", () => {
    expect(() => cleanKeyEntry({ start_time: "2026-12-10T14:00:00Z" }, now)).toThrow(/title/);
    expect(() => cleanKeyEntry({ title: "x", start_time: "next Tuesday" }, now)).toThrow(/date-times/);
    expect(() => cleanKeyEntry({ title: "x", start_time: "2026-12-10T14:00:00Z", end_time: "2026-12-10T13:00:00Z" }, now)).toThrow(/before/);
    expect(() => cleanKeyEntry({ title: "x", start_time: "2030-01-01T09:00:00Z" }, now)).toThrow(/two years/);
    expect(() => cleanKeyEntry({ title: "x", start_time: "2026-12-10T09:00:00Z", reminder: "weekly" }, now)).toThrow(/reminder/);
  });
});
