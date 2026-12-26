import { describe, expect, it } from "vitest";
import { typedHours, typeInto, type Typed } from "./hoursTyping";

/**
 * Someone typing: each key goes on the end, as it does with the cursor there;
 * the first after going into a box is over what's selected, unless it's an
 * iPhone that didn't select it.
 */
function type(keys: string, start: Typed, { selects = true, box = "h" as "h" | "m" } = {}) {
  let now = start, fresh = true;
  for (const key of keys) {
    const text = fresh && selects ? key : now[box] + key;
    // The same text again isn't a change to the page, as with a 1 typed over a 1.
    if (text !== now[box]) {
      const next = typeInto(box, text, now, { fresh });
      if (next) now = next.typed;
      fresh = false;
      if (next?.onward) { box = "m"; fresh = true; }
    } else fresh = false;
  }
  return now;
}

const one: Typed = { h: "1", m: "00" };

describe("typing hours and minutes", () => {
  it.each([true, false])("a dot, a colon or an h moves on to the minutes (selects: %s)", (selects) => {
    expect(type("38.30", one, { selects })).toEqual({ h: "38", m: "30" });
    expect(type("9:05", one, { selects })).toEqual({ h: "9", m: "05" });
    expect(type("9h45", one, { selects })).toEqual({ h: "9", m: "45" });
    expect(type("16,15", one, { selects })).toEqual({ h: "16", m: "15" });
  });
  it.each([true, false])("the first digit replaces what's there, the same digit too (selects: %s)", (selects) => {
    expect(type("12", one, { selects })).toEqual({ h: "12", m: "00" });
    expect(type("1", one, { selects })).toEqual({ h: "1", m: "00" });
    expect(type("8", { h: "10", m: "15" }, { selects })).toEqual({ h: "8", m: "15" });
    expect(type("30", { h: "2", m: "00" }, { selects, box: "m" })).toEqual({ h: "2", m: "30" });
    expect(type("5", { h: "2", m: "30" }, { selects, box: "m" })).toEqual({ h: "2", m: "5" });
  });
  it("wherever an iPhone put the cursor", () => {
    for (const text of ["103", "310", "130"]) expect(typeInto("h", text, { h: "10", m: "00" }, { fresh: true })?.typed.h).toBe("3");
  });
  it("pasted whole", () => {
    for (const text of ["9:30", "9.30", "9h 30m", " 9h30 "]) {
      expect(typeInto("h", text, one, { fresh: true })).toEqual({ typed: { h: "9", m: "30" }, onward: true });
    }
  });
  it("no more than two digits, and nothing that isn't a time", () => {
    expect(type("123", one)).toEqual({ h: "12", m: "00" });
    expect(type("305", one, { box: "m" })).toEqual({ h: "1", m: "30" });
    expect(typeInto("h", "-", one, { fresh: true })).toBeNull();
    expect(typeInto("h", "ten", one, { fresh: true })).toBeNull();
    expect(typeInto("m", "9:30", one, { fresh: true })).toBeNull();
  });
  it("rubbing out empties a box, and an empty one is nothing", () => {
    expect(typeInto("h", "", one, { fresh: true })?.typed).toEqual({ h: "", m: "00" });
    expect(typeInto("h", "1", { h: "10", m: "00" }, { fresh: true })?.typed.h).toBe("1");
    expect(typedHours({ h: "", m: "" })).toBe(0);
    expect(typedHours({ h: "", m: "45" })).toBe(0.75);
  });
  it("comes out as hours are kept", () => {
    expect(typedHours({ h: "38", m: "30" })).toBe(38.5);
    expect(typedHours({ h: "4", m: "20" })).toBe(4.33);
    expect(typedHours({ h: "0", m: "90" })).toBe(1.5);
  });
});
