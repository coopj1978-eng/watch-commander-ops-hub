import { describe, expect, it } from "vitest";
import { nameForDay, quarterlyWords } from "./quarterlyCards";
import { nextReferenceCard } from "./referenceRota";

describe("a card's name when its day changes", () => {
  it("swaps the day, or drops it", () => {
    expect(nameForDay("Tuesday quarterly checks", "TU-day", "FR-day")).toBe("Friday quarterly checks");
    expect(nameForDay("Tuesday quarterly checks", "TU-day", "quarter-blue")).toBe("Quarterly checks");
    expect(nameForDay("Monday night weekly checks", "MO-night", "TU-night")).toBe("Tuesday night weekly checks");
    expect(nameForDay("Monday night weekly checks", "MO-night", "quarter")).toBe("Weekly checks");
  });
  it("leaves a name with no day in it alone", () => {
    expect(nameForDay("SWAH", "TU-day", "FR-day")).toBe("SWAH");
    expect(nameForDay("SWAH, every Tuesday", "TU-day", "quarter")).toBe("SWAH, every Tuesday");
    expect(nameForDay("Tuesday", "TU-day", "quarter")).toBe("Tuesday");
    expect(nameForDay("Report to the SC", "quarter", "quarter-red")).toBe("Report to the SC");
    expect(nameForDay("Quarterly checks", undefined, "TU-day")).toBe("Quarterly checks");
  });
});

// Q4 2026's last tours: White 20 Dec, Green 24, Amber 26, Red 28, Blue 30 Dec. Reference 4 is Blue's in 2026–2027.
describe("who does a quarterly card, and when it's next due", () => {
  const report = { reference_no: 0, reference_cadence: "quarterly" };

  it("every watch: the date is the asker's own", () => {
    expect(quarterlyWords(report, "2026-12-30", "Blue")).toEqual({ who: "Every watch, on its last tour of the quarter", next: "Blue Watch: this tour, from Wed 30 Dec" });
    expect(quarterlyWords(report, "2026-12-29", "Blue").next).toBe("Blue Watch: next on Wed 30 Dec");
    // White's has gone for this quarter: March's is next.
    expect(quarterlyWords(report, "2026-12-30", "white").next).toMatch(/^White Watch: next on \w+ \d+ Mar$/);
    // One added in Routines says the same.
    expect(quarterlyWords({ routine_slot: "quarter", routine_rule: "quarter-last" }, "2026-12-30", "Blue")).toEqual(quarterlyWords(report, "2026-12-30", "Blue"));
  });

  it("every watch, for someone on no watch: the first to come", () => {
    expect(quarterlyWords(report, "2026-12-05", null).next).toBe("White Watch: next on Sun 20 Dec");
  });

  it("one watch, and a reference's holder", () => {
    expect(quarterlyWords({ routine_slot: "quarter-blue", routine_rule: "quarter-last" }, "2026-12-05", "Red")).toEqual({ who: "Blue Watch, on its last tour of the quarter", next: "Next on Wed 30 Dec" });
    expect(quarterlyWords({ reference_no: 4, reference_cadence: "quarterly" }, "2026-12-30", "Red")).toEqual({ who: "Blue Watch, on its last tour of the quarter", next: "This tour, from Wed 30 Dec" });
  });

  it("whoever's on duty on a set day", () => {
    expect(quarterlyWords({ routine_slot: "TU-day", routine_rule: "quarter-last" }, "2026-12-30")).toEqual({ who: "Whoever's on duty on the last Tuesday of Jan, Apr, Jul and Oct", next: expect.stringMatching(/^Next on Tue 26 Jan, (Amber|Blue|Green|Red|White) Watch$/) });
    expect(quarterlyWords({ routine_slot: "TU-day", routine_rule: "quarter-last" }, "2027-01-26").next).toMatch(/^Today, \w+ Watch$/);
    expect(quarterlyWords({ routine_slot: "TU-day", routine_rule: "quarter-last" }, "2027-01-27").next).toMatch(/^Next on Tue 27 Apr, /);
    expect(quarterlyWords({ routine_slot: "FR-night", routine_rule: "quarter-last" }, "2026-12-30").who).toBe("Whoever's on duty on the night of the last Friday of Jan, Apr, Jul and Oct");
  });

  it("gives a reference the same date as Watch references does, all year", () => {
    for (let day = 0; day < 365; day += 9) {
      const at = new Date(2027, 0, 1 + day, 12);
      const iso = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
      for (const ref of [1, 2, 3, 4, 5]) {
        const page = nextReferenceCard(ref, "quarterly", at)!;
        const words = quarterlyWords({ reference_no: ref, reference_cadence: "quarterly" }, iso);
        expect(words.who.startsWith(`${page.watch} Watch, `)).toBe(true);
        expect(words.next!.endsWith(page.date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))).toBe(true);
      }
    }
  });
});
