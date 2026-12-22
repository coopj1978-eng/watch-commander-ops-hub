import { describe, expect, it } from "vitest";
import { toilAfter, toilNumber } from "./toil";

describe("what a TOIL booking leaves", () => {
  it("enough on the hub", () => {
    expect(toilAfter(13.3, 10)).toEqual({ left: 3.3, short: false, text: "13.3 hours of TOIL on the hub, 3.3 left after this." });
    expect(toilAfter(10, 10)).toMatchObject({ left: 0, short: false });
  });
  it("none, some, or already below zero", () => {
    expect(toilAfter(0, 10).text).toBe("No TOIL hours on the hub, so this leaves −10 until the hours they've earned are added.");
    expect(toilAfter(1, 10, "you").text).toBe("Only 1 hour of TOIL on the hub, so this leaves −9 until the hours you've earned are added.");
    expect(toilAfter(-10, 10)).toMatchObject({ left: -20, short: true, text: "Already at −10 hours of TOIL on the hub, so this leaves −20 until the hours they've earned are added." });
  });
  it("numbers without float drift", () => {
    expect(toilNumber(16.15 - 8)).toBe("8.15");
    expect(toilNumber(-0.5)).toBe("−0.5");
  });
});
