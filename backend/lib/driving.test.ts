import { describe, expect, it, vi } from "vitest";
vi.mock("../db", () => ({ default: {} }));
import { drivingLabel, erdExpiry, furthestStep, isDriver, isDrivingSkill, pathwayFromTicks, pathwayView, ticksFromPathway } from "./driving";

describe("driving", () => {
  it("a Driver needs LGV and ERD", () => {
    expect(isDriver({ driver_lgv: true, driver_erd: true })).toBe(true);
    expect(isDriver({ driver_lgv: true, driver_erd: false })).toBe(false);
    expect(isDriver({ driver_lgv: false, driver_erd: true })).toBe(false);
  });

  it("the ticks follow the pathway", () => {
    expect(ticksFromPathway(null)).toEqual({ lgv: false, erd: false });
    expect(ticksFromPathway("awaiting_course")).toEqual({ lgv: false, erd: false });
    expect(ticksFromPathway("passed_LGV")).toEqual({ lgv: true, erd: false });
    expect(ticksFromPathway("awaiting_ERD")).toEqual({ lgv: true, erd: false });
    expect(ticksFromPathway("passed")).toEqual({ lgv: true, erd: true });
  });

  it("ticks given on their own move the pathway", () => {
    expect(pathwayFromTicks(null, true, true)).toBe("passed");
    expect(pathwayFromTicks("awaiting_theory", false, true)).toBe("passed"); // ERD can't be held without LGV
    expect(pathwayFromTicks(null, true, false)).toBe("passed_LGV");
    expect(pathwayFromTicks("awaiting_ERD", true, false)).toBe("awaiting_ERD");
    expect(pathwayFromTicks("passed", true, false)).toBe("passed_LGV"); // ERD taken off
    expect(pathwayFromTicks("awaiting_theory", false, false)).toBe("awaiting_theory");
    expect(pathwayFromTicks("passed_LGV", false, false)).toBeNull();
  });

  it("existing records keep whichever is further along", () => {
    expect(furthestStep("awaiting_course", true, false)).toBe("passed_LGV");
    expect(furthestStep("awaiting_ERD", true, false)).toBe("awaiting_ERD");
    expect(furthestStep("passed_LGV", true, true)).toBe("passed");
    expect(furthestStep(null, false, false)).toBeNull();
  });

  it("reads plainly", () => {
    expect(drivingLabel({ driver_lgv: true, driver_erd: true })).toBe("Driver (passed ERD)");
    expect(drivingLabel({ driver_lgv: true, driver_pathway_status: "awaiting_ERD" })).toBe("On the driver pathway: Awaiting ERD — not a Driver yet");
    expect(drivingLabel({ driver_lgv: true })).toBe("On the driver pathway: Passed LGV — not a Driver until ERD");
    expect(drivingLabel({ driver_pathway_status: "awaiting_theory" })).toBe("On the driver pathway: Awaiting theory");
    expect(drivingLabel({})).toBe("Not a driver");
  });

  it("the ERD refresher is 3 years after it was passed", () => {
    expect(erdExpiry("2026-03-15")).toBe("2029-03-15");
    expect(erdExpiry("2028-02-29")).toBe("2031-03-01");
  });

  it("LGV and ERD skills are recognised by their usual names", () => {
    for (const n of ["LGV", " lgv ", "Driver - LGV", "ERD", "Blue Lights", "ERD (blue lights)"]) expect(isDrivingSkill(n)).toBe(true);
    for (const n of ["Hooklift / Prime Mover", "BA", "Trauma"]) expect(isDrivingSkill(n)).toBe(false);
  });

  it("shows the pathway with day-only dates", () => {
    expect(pathwayView("passed", new Date("2025-06-01T00:00:00Z"), "2026-01-10")).toEqual({ status: "passed", lgvPassedDate: "2025-06-01", erdPassedDate: "2026-01-10" });
    expect(pathwayView("nonsense", null, null)).toBeUndefined();
  });
});
