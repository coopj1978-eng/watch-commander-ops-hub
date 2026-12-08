import { describe, expect, it } from "vitest";
import { isDriverSearch, matchesPathwayFilter, pathwayGroup, pathwayLabel } from "./driverPathway";

describe("driver pathway", () => {
  it("makes someone a Driver only once ERD is passed", () => {
    expect(pathwayGroup("passed")).toBe("driver");
    expect(pathwayGroup("awaiting_ERD")).toBe("pathway");
    expect(pathwayGroup("passed_LGV")).toBe("pathway");
    expect(pathwayGroup("medical_due")).toBe("pathway");
    expect(pathwayGroup(null)).toBe("none");
    expect(pathwayLabel("passed")).toBe("Driver (passed ERD)");
    expect(pathwayLabel("passed_LGV")).toBe("Passed LGV");
    expect(pathwayLabel(undefined)).toBe("Not on the pathway");
  });

  it("filters by Drivers, anyone on the pathway, one stage, or nobody on it", () => {
    expect(matchesPathwayFilter("passed", "passed")).toBe(true);
    expect(matchesPathwayFilter("passed_LGV", "passed")).toBe(false);
    expect(matchesPathwayFilter("awaiting_theory", "pathway")).toBe(true);
    expect(matchesPathwayFilter("passed", "pathway")).toBe(false);
    expect(matchesPathwayFilter("awaiting_ERD", "awaiting_ERD")).toBe(true);
    expect(matchesPathwayFilter(undefined, "none")).toBe(true);
    expect(matchesPathwayFilter("medical_due", "none")).toBe(false);
  });

  it("treats an empty or 'All' filter as everyone", () => {
    expect(matchesPathwayFilter(undefined, "")).toBe(true);
    expect(matchesPathwayFilter("passed_LGV", " ")).toBe(true);
  });

  it("reads 'driver' in the search as the Drivers", () => {
    expect(isDriverSearch("driver")).toBe(true);
    expect(isDriverSearch(" Drivers ")).toBe(true);
    expect(isDriverSearch("dri")).toBe(false);
    expect(isDriverSearch("driver smith")).toBe(false);
  });
});
