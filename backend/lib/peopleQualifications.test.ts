import { describe, expect, it } from "vitest";
import { skillDue } from "./peopleQualifications";

describe("skillDue", () => {
  const today = "2026-12-04";
  it("says expired before today", () => expect(skillDue("2026-12-03", today)).toBe("expired"));
  it("is due soon within 30 days (the hub's amber)", () => {
    expect(skillDue("2026-12-04", today)).toBe("due soon");
    expect(skillDue("2027-01-03", today)).toBe("due soon");
  });
  it("counts the days after that", () => expect(skillDue("2027-01-04", today)).toBe("due in 31 days"));
  it("leaves out anything further off than the window, and no date", () => {
    expect(skillDue("2027-03-04", today)).toBe("due in 90 days");
    expect(skillDue("2027-03-05", today)).toBeNull();
    expect(skillDue(null, today)).toBeNull();
    expect(skillDue("2027-03-05", today, 100_000)).toBe("due in 91 days");
  });
});
