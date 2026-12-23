import { describe, expect, it } from "vitest";
import { MOST_LETTERS, PAGE_SETTINGS, whyNotKept } from "./pageSettings";

describe("what a page may keep for someone", () => {
  it("keeps the pages' own settings", () => {
    for (const name of PAGE_SETTINGS) expect(whyNotKept(name, JSON.stringify({ watch: ["Blue"] }))).toBeNull();
    expect(whyNotKept("people-columns", "{}")).toBeNull();
  });
  it("won't keep a name no page uses", () => {
    expect(whyNotKept("anything-else", "{}")).toMatch(/No page/);
    expect(whyNotKept("", "{}")).toMatch(/No page/);
    expect(whyNotKept("constructor", "{}")).toMatch(/No page/);
  });
  it("won't keep something that isn't a page's settings", () => {
    for (const odd of ["", "not json", "null", "3", "\"Blue\"", "[]", "{"]) expect(whyNotKept("people-filters", odd)).toMatch(/isn't a page's settings/);
  });
  it("won't be used as a store for anything big", () => {
    const fits = JSON.stringify({ a: "x".repeat(MOST_LETTERS - 8) });
    expect(fits).toHaveLength(MOST_LETTERS);
    expect(whyNotKept("people-filters", fits)).toBeNull();
    expect(whyNotKept("people-filters", JSON.stringify({ a: "x".repeat(MOST_LETTERS) }))).toMatch(/too much/);
  });
});
