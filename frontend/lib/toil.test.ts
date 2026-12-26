import { describe, expect, it } from "vitest";
import { toMinutes } from "~backend/lib/hoursMinutes";
import { toilAfter, toilStatement } from "./toil";

describe("what a TOIL booking leaves", () => {
  it("enough on the hub", () => {
    expect(toilAfter(13.5, 10)).toEqual({ left: 3.5, short: false, text: "13 hours 30 minutes of TOIL on the hub, 3 hours 30 minutes left after this." });
    expect(toilAfter(10, 10)).toEqual({ left: 0, short: false, text: "10 hours of TOIL on the hub, none left after this." });
  });
  it("none, some, or already below zero", () => {
    expect(toilAfter(0, 10).text).toBe("No TOIL hours on the hub, so this leaves −10 hours until the hours they've earned are added.");
    expect(toilAfter(1, 10, "you").text).toBe("Only 1 hour of TOIL on the hub, so this leaves −9 hours until the hours you've earned are added.");
    expect(toilAfter(-10, 10)).toMatchObject({ left: -20, short: true, text: "Already at −10 hours of TOIL on the hub, so this leaves −20 hours until the hours they've earned are added." });
    expect(toilAfter(9.5, 10).text).toBe("Only 9 hours 30 minutes of TOIL on the hub, so this leaves −30 minutes until the hours they've earned are added.");
  });
  it("goes by the minute, so 4 hours 20 is enough for 4 hours 20", () => {
    expect(toilAfter(4.33, 13 / 3)).toMatchObject({ left: 0, short: false });
    expect(toilAfter(13 / 3, 4.33)).toMatchObject({ left: 0, short: false });
  });
});

describe("a TOIL record as a statement", () => {
  const line = (id: number, type: string, hours: number | string, status = "approved", incident_date: string | null = "2026-12-01") =>
    ({ id, type, status, hours, incident_date, created_at: "2026-12-20T10:00:00Z" });
  const read = (entries: ReturnType<typeof line>[]) => toilStatement(entries).map(({ entry, after }) => [entry.id, toMinutes(after)]);

  it("newest first, each with what was left once it counted", () => {
    expect(read([
      line(3, "spent", "10", "approved", "2026-12-10"),
      line(1, "earned", "13.50", "approved", "2026-11-01"),
      line(2, "earned", "1.50", "approved", "2026-12-05"),
    ])).toEqual([[3, 300], [2, 900], [1, 810]]);
  });
  it("what's waiting or was turned down is listed and doesn't count", () => {
    expect(read([line(1, "earned", 5), line(2, "earned", 3, "pending"), line(3, "earned", 2, "rejected"), line(4, "spent", 4, "approved")]))
      .toEqual([[4, 60], [3, 300], [2, 300], [1, 300]]);
  });
  it("adds up in minutes: three lots of 20 are an hour", () => {
    expect(read([line(1, "earned", "0.33"), line(2, "earned", "0.33"), line(3, "earned", "0.33")])).toEqual([[3, 60], [2, 40], [1, 20]]);
  });
  it("one with no date goes by when it was logged, and it can go below zero", () => {
    expect(read([line(2, "earned", 2, "approved", null), line(1, "spent", 10)])).toEqual([[2, -480], [1, -600]]);
  });
});
