import { describe, expect, it } from "vitest";
import { lastTourStart, nextReferenceCardUp, referenceCardPeriod, referenceCardPlans, referenceHolders } from "./referenceRota";
import { ukInstant } from "./shiftRota";

describe("reference rota (server)", () => {
  it("matches the planner for 2026–27", () => {
    expect(referenceHolders(1, 2026)).toEqual({ main: "Red", secondary: "White" });
    expect(referenceHolders(2, 2027)).toEqual({ main: "Amber", secondary: "Red" });
    expect(referenceHolders(4, 2026)).toEqual({ main: "Blue", secondary: "Green" });
    expect(referenceHolders(4, 2028)).toEqual({ main: "Green", secondary: "Amber" });
  });

  it("works out the period a card covers", () => {
    expect(referenceCardPeriod("monthly", "2026-11-02")).toEqual({ start: "2026-11-01", endDate: "2026-12-01" });
    expect(referenceCardPeriod("monthly", "2026-12-31")).toEqual({ start: "2026-12-01", endDate: "2027-01-01" });
    expect(referenceCardPeriod("quarterly", "2026-11-02")).toEqual({ start: "2026-10-01", endDate: "2027-01-01" });
    expect(referenceCardPeriod("quarterly", "2027-02-14")).toEqual({ start: "2027-01-01", endDate: "2027-04-01" });
    expect(referenceCardPeriod("annual", "2026-11-02")).toEqual({ start: "2026-01-01", endDate: "2027-01-01" });
  });

  it("finds the 1st Day of a watch's last tour in a period", () => {
    // Blue's November tours start 6, 14 and 22 Nov (then leave to 13 Dec).
    expect(lastTourStart("Blue", { start: "2026-11-01", endDate: "2026-12-01" })).toBe("2026-11-22");
    // Their last tour of 2026 starts 30 Dec and runs into January.
    expect(lastTourStart("Blue", { start: "2026-10-01", endDate: "2027-01-01" })).toBe("2026-12-30");
  });

  it("brings each card up on the main watch's last tour, due when its 2nd Night ends", () => {
    expect(referenceCardPlans(4, "monthly", "2026-11-02")).toEqual([{
      period: { start: "2026-11-01", endDate: "2026-12-01" }, watch: "Blue", tourStart: "2026-11-22", due: ukInstant("2026-11-26", 8),
    }]);
    const [annual] = referenceCardPlans(4, "annual", "2026-11-02");
    // That tour's 2nd Night is a Saturday, so it ends at 10:00 on the Sunday.
    expect([annual.watch, annual.tourStart, annual.due]).toEqual(["Blue", "2026-12-30", ukInstant("2027-01-03", 10)]);
    // A period's card is for that year's holder: Blue's 2027 annual card,
    // Green's from January 2028 when the references move on.
    expect(referenceCardPlans(4, "annual", "2027-06-01")[0].watch).toBe("Blue");
    expect(referenceCardPlans(4, "monthly", "2028-01-05")[0].watch).toBe("Green");
  });

  it("gives the SC report card (reference_no 0) to every watch on its own last tour", () => {
    const q3 = referenceCardPlans(0, "quarterly", "2026-11-02").map((p) => `${p.watch} ${p.tourStart}`);
    expect(q3).toEqual(["Green 2026-12-24", "Blue 2026-12-30", "White 2026-12-20", "Red 2026-12-28", "Amber 2026-12-26"]);
  });

  it("knows when the card after one has come up", () => {
    // Blue's November card: December's comes up on 30 Dec, their last tour of the month.
    const nov = (date: string) => nextReferenceCardUp(4, "monthly", "2026-11-01", "Blue", date);
    expect([nov("2026-11-30"), nov("2026-12-01"), nov("2026-12-29"), nov("2026-12-30"), nov("2027-02-01")]).toEqual([false, false, false, true, true]);
    // The last quarter's isn't followed until spring's.
    expect(nextReferenceCardUp(4, "quarterly", "2026-10-01", "Blue", "2027-01-10")).toBe(false);
    expect(nextReferenceCardUp(4, "quarterly", "2026-10-01", "Blue", "2027-04-01")).toBe(true);
  });

  it("counts only a watch's own next report to the SC", () => {
    // The spring reports: whichever watch's last tour of the quarter starts first doesn't retire the others'.
    const spring = referenceCardPlans(0, "quarterly", "2027-01-01").sort((a, b) => a.tourStart.localeCompare(b.tourStart));
    const first = spring[0], last = spring[spring.length - 1];
    expect(nextReferenceCardUp(0, "quarterly", "2026-10-01", first.watch, first.tourStart)).toBe(true);
    expect(nextReferenceCardUp(0, "quarterly", "2026-10-01", last.watch, first.tourStart)).toBe(false);
    expect(nextReferenceCardUp(0, "quarterly", "2026-10-01", last.watch, last.tourStart)).toBe(true);
  });
});
