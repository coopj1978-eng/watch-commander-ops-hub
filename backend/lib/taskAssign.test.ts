import { describe, expect, it } from "vitest";
import { assignRefusal, dueDays, givesTasks, severalWrong } from "./taskAssign";

describe("assignRefusal", () => {
  const ff = { userID: "ff1", role: "FF" };
  it("lets a WC, a CC or the admin give a task to anyone", () => {
    expect(assignRefusal({ userID: "wc", role: "WC" }, "ff1")).toBeNull();
    expect(assignRefusal({ userID: "cc", role: "CC" }, "ff1")).toBeNull();
    expect(assignRefusal({ userID: "a", role: "FF", isAdmin: true }, "ff2")).toBeNull();
  });
  it("lets anyone take a task themselves or hand it back", () => {
    expect(assignRefusal(ff, "ff1")).toBeNull();
    expect(assignRefusal(ff, null)).toBeNull();
  });
  it("stops a firefighter giving a task to someone else", () => {
    expect(assignRefusal(ff, "ff2")).toMatch(/Watch or Crew Commander/);
  });
});

describe("a task for several people", () => {
  const ask = { title: "Read the BA update", people: ["ff1", "ff2"], start: "2026-12-30", gap: 1 };

  it("is only a WC's, a CC's or the admin's to give", () => {
    expect([{ role: "WC" }, { role: "CC" }, { role: "FF", isAdmin: true }].map(givesTasks)).toEqual([true, true, true]);
    expect(givesTasks({ role: "FF" })).toBe(false);
  });

  it("is due on one day, or so many days apart, over the end of a month and a year", () => {
    expect(dueDays("2026-12-30", 0, 3)).toEqual(["2026-12-30", "2026-12-30", "2026-12-30"]);
    expect(dueDays("2026-12-30", 1, 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    // The clocks go back on 25 Oct 2026: still one day at a time.
    expect(dueDays("2026-10-24", 1, 3)).toEqual(["2026-10-24", "2026-10-25", "2026-10-26"]);
  });

  it("says what's still wanted", () => {
    expect(severalWrong(ask)).toBeNull();
    expect(severalWrong({ ...ask, title: "" })).toMatch(/name/);
    expect(severalWrong({ ...ask, people: [] })).toMatch(/at least one person/);
    for (const start of ["", "30/12/2026", "2026-02-30"]) expect(severalWrong({ ...ask, start })).toMatch(/day the first one's due/);
    for (const gap of [-1, 1.5, NaN, 61]) expect(severalWrong({ ...ask, gap })).toMatch(/0 to 60/);
  });
});
