import { describe, expect, it } from "vitest";
import { editDistance, emailTypoHint, looksLikeEmail, nearestEmail, normaliseEmail } from "./emailCheck";

describe("email checks", () => {
  it("tidies an email the way the hub keeps it", () => {
    expect(normaliseEmail("  Neil.Lawson@FireScotland.gov.uk ")).toBe("neil.lawson@firescotland.gov.uk");
  });

  it("spots something that isn't an email", () => {
    expect(looksLikeEmail("neil.lawson@firescotland.gov.uk")).toBe(true);
    expect(looksLikeEmail("neil lawson@firescotland.gov.uk")).toBe(false);
    expect(looksLikeEmail("neil.lawson")).toBe(false);
    expect(looksLikeEmail("neil@firescotland")).toBe(false);
  });

  it("counts letters out", () => {
    expect(editDistance("gov.yk", "gov.uk")).toBe(1);
    expect(editDistance("abc", "abc")).toBe(0);
    expect(editDistance("firescotlnd", "firescotland")).toBe(1);
  });

  it("suggests the right domain for a typo", () => {
    expect(emailTypoHint("neil.lawson@firescotland.gov.yk")).toBe("neil.lawson@firescotland.gov.uk");
    expect(emailTypoHint("a.b@firescotlnd.gov.uk")).toBe("a.b@firescotland.gov.uk");
    expect(emailTypoHint("someone@gmial.com")).toBe("someone@gmail.com");
    expect(emailTypoHint("someone@hotmail.con")).toBe("someone@hotmail.com");
  });

  it("leaves right and unfamiliar addresses alone", () => {
    expect(emailTypoHint("neil.lawson@firescotland.gov.uk")).toBeNull();
    expect(emailTypoHint("me@flowershop.example")).toBeNull();
    expect(emailTypoHint("not-an-email")).toBeNull();
  });

  it("finds the saved email a typed one is a slip away from", () => {
    const saved = ["neil.lawson@firescotland.gov.yk", "evan.shaw@firescotland.gov.uk"];
    expect(nearestEmail("neil.lawson@firescotland.gov.uk", saved)).toBe("neil.lawson@firescotland.gov.yk");
    expect(nearestEmail("Evan.Shaw@firescotland.gov.uk", saved)).toBe("evan.shaw@firescotland.gov.uk");
    expect(nearestEmail("joe.barr@firescotland.gov.uk", saved)).toBeNull();
    // Two equally close: don't guess.
    expect(nearestEmail("a.b@x.com", ["a.c@x.com", "a.d@x.com"])).toBeNull();
  });
});
