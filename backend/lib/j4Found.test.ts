import { describe, expect, it } from "vitest";
import { foundLineIds, MAX_FOUND, stillOutItems } from "./j4Found";

describe("foundLineIds", () => {
  it("keeps whole positive ids, each once, in the order sent", () => {
    expect(foundLineIds([5, 12, 5, 7])).toEqual([5, 12, 7]);
  });

  it("drops anything that isn't a line id", () => {
    expect(foundLineIds([0, -3, 2.5, "9", null, NaN, 4])).toEqual([4]);
  });

  it("is empty when nothing (or not a list) was sent", () => {
    expect(foundLineIds(undefined)).toEqual([]);
    expect(foundLineIds(null)).toEqual([]);
    expect(foundLineIds("1,2")).toEqual([]);
    expect(foundLineIds([])).toEqual([]);
  });

  it("stops at the most one check can clear", () => {
    const many = Array.from({ length: MAX_FOUND + 50 }, (_, i) => i + 1);
    expect(foundLineIds(many)).toHaveLength(MAX_FOUND);
  });
});

describe("stillOutItems", () => {
  it("lists kit the check says is missing or defective, once each", () => {
    expect(
      stillOutItems([
        { equipment_item_id: 1, status: "OK" },
        { equipment_item_id: 2, status: "Missing" },
        { equipment_item_id: 3, status: "Defective" },
        { equipment_item_id: 2, status: "Missing" },
      ]),
    ).toEqual([2, 3]);
  });

  it("is empty when everything was OK", () => {
    expect(stillOutItems([{ equipment_item_id: 1, status: "OK" }])).toEqual([]);
  });
});
