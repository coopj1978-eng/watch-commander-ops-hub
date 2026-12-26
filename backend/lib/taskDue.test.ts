import { describe, expect, it } from "vitest";
import { daysOverdue, isOverdue, overdueFrom } from "./taskDue";

describe("when a task is overdue", () => {
  // A card made on the 1st Night of Mon 16 Nov 2026: due at the shift's start.
  const due = "2026-11-16T18:00:00Z";
  it("not while its night shift is still running", () => {
    expect(isOverdue(due, new Date("2026-11-16T22:00:00Z"))).toBe(false);
    expect(isOverdue(due, new Date("2026-11-17T06:30:00Z"))).toBe(false);
  });
  it("from 08:00 the next morning", () => {
    expect(overdueFrom(due).toISOString()).toBe("2026-11-17T08:00:00.000Z");
    expect(isOverdue(due, new Date("2026-11-17T08:00:00Z"))).toBe(true);
    expect(daysOverdue(due, new Date("2026-11-17T09:00:00Z"))).toBe(1);
    expect(daysOverdue(due, new Date("2026-11-19T09:00:00Z"))).toBe(3);
  });
  it("a date-only due day lasts the whole day and its night", () => {
    expect(isOverdue("2026-11-16T00:00:00Z", new Date("2026-11-16T23:00:00Z"))).toBe(false);
    expect(isOverdue("2026-11-16T00:00:00Z", new Date("2026-11-17T08:01:00Z"))).toBe(true);
  });
  it("keeps to UK time in summer (08:00 BST is 07:00 UTC)", () => {
    expect(overdueFrom("2026-07-01T17:00:00Z").toISOString()).toBe("2026-07-02T07:00:00.000Z");
    // 23:30 UTC on 1 July is already 2 July in the UK.
    expect(overdueFrom("2026-07-01T23:30:00Z").toISOString()).toBe("2026-07-03T07:00:00.000Z");
  });
  it("not until 10:00 on a Sunday, as Saturday's night is still running", () => {
    const saturday = "2026-12-26T18:00:00Z";
    expect(overdueFrom(saturday).toISOString()).toBe("2026-12-27T10:00:00.000Z");
    expect(isOverdue(saturday, new Date("2026-12-27T09:59:00Z"))).toBe(false);
    expect(isOverdue(saturday, new Date("2026-12-27T10:00:00Z"))).toBe(true);
    // Due on the Sunday: that night ends at 08:00 on the Monday.
    expect(overdueFrom("2026-12-27T00:00:00Z").toISOString()).toBe("2026-12-28T08:00:00.000Z");
  });
  it("counts the days by the calendar over a weekend, from each day's first shift", () => {
    const days = (due: string, now: string) => daysOverdue(due, new Date(now));
    // Due on Friday 25 Dec 2026.
    expect([
      days("2026-12-25T00:00:00Z", "2026-12-26T08:00:00Z"), days("2026-12-25T00:00:00Z", "2026-12-27T09:00:00Z"),
      days("2026-12-25T00:00:00Z", "2026-12-27T10:00:00Z"), days("2026-12-25T00:00:00Z", "2026-12-28T07:59:00Z"),
      days("2026-12-25T00:00:00Z", "2026-12-28T08:00:00Z"),
    ]).toEqual([1, 1, 2, 2, 3]);
    // Due on the Saturday: a Sunday that starts later doesn't make Monday's count late.
    expect([days("2026-12-26T00:00:00Z", "2026-12-27T10:00:00Z"), days("2026-12-26T00:00:00Z", "2026-12-28T08:00:00Z")]).toEqual([1, 2]);
    // Over the weekend the clocks go back.
    expect(days("2026-10-24T11:00:00Z", "2026-10-26T08:00:00Z")).toBe(2);
  });
  it("nothing due is never overdue", () => {
    expect(isOverdue(null)).toBe(false);
  });
});
