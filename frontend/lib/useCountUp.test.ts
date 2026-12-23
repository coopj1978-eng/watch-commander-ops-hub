import { describe, expect, it } from "vitest";
import { countAt } from "./useCountUp";

describe("a number that counts up", () => {
  it("ends on the exact figure: 12.5 hours isn't 13", () => {
    expect(countAt(0, 12.5, 1)).toBe(12.5);
    expect(countAt(0, 39.3, 1)).toBe(39.3);
    expect(countAt(20, -3.5, 1)).toBe(-3.5);
  });
  it("goes in whole numbers on the way, from where it was", () => {
    expect(countAt(5, 12.5, 0)).toBe(5);
    for (const t of [0.1, 0.4, 0.8, 0.99]) expect(Number.isInteger(countAt(0, 39.3, t))).toBe(true);
  });
});
