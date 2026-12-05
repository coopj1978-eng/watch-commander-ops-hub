import { describe, expect, it } from "vitest";
import { ukDate, ukDateTime } from "./ukDate";

describe("ukDate", () => {
  it("writes dates the UK way, whatever the browser's language", () => {
    expect(ukDate("2023-04-10")).toBe("10 Apr 2023");
    expect(ukDate(new Date("2027-01-15T23:30:00Z"))).toBe("15 Jan 2027");
  });
  it("uses UK time, so a late-evening BST time stays on its day", () => {
    expect(ukDate("2026-07-01T23:30:00Z")).toBe("2 Jul 2026");
    expect(ukDateTime("2026-07-01T13:05:00Z")).toBe("1 Jul 2026, 14:05");
  });
  it("shows the fallback for nothing or nonsense", () => {
    expect(ukDate(null)).toBe("—");
    expect(ukDate(undefined, "-")).toBe("-");
    expect(ukDate("not a date")).toBe("—");
  });
});
