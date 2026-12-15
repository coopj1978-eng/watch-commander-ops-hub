import { describe, expect, it } from "vitest";
import { editDistance, emailTypoHint, looksLikeEmail, nearestEmail, normaliseEmail } from "./emailCheck";

describe("email checks", () => {
  it("tidies an email the way the hub keeps it", () => {
    expect(normaliseEmail("  Mark.Thompson@FireScotland.gov.uk ")).toBe("mark.thompson@firescotland.gov.uk");
  });

  it("spots something that isn't an email", () => {
    expect(looksLikeEmail("mark.thompson@firescotland.gov.uk")).toBe(true);
    expect(looksLikeEmail("mark thompson@firescotland.gov.uk")).toBe(false);
    expect(looksLikeEmail("mark.thompson")).toBe(false);
    expect(looksLikeEmail("mark@firescotland")).toBe(false);
  });

  it("counts letters out", () => {
    expect(editDistance("gov.yk", "gov.uk")).toBe(1);
    expect(editDistance("abc", "abc")).toBe(0);
    expect(editDistance("firescotlnd", "firescotland")).toBe(1);
  });

  it("suggests the right domain for a typo", () => {
    expect(emailTypoHint("mark.thompson@firescotland.gov.yk")).toBe("mark.thompson@firescotland.gov.uk");
    expect(emailTypoHint("a.b@firescotlnd.gov.uk")).toBe("a.b@firescotland.gov.uk");
    expect(emailTypoHint("someone@gmial.com")).toBe("someone@gmail.com");
    expect(emailTypoHint("someone@hotmail.con")).toBe("someone@hotmail.com");
  });

  it("leaves right and unfamiliar addresses alone", () => {
    expect(emailTypoHint("mark.thompson@firescotland.gov.uk")).toBeNull();
    expect(emailTypoHint("me@coopersweddingcars.co.uk")).toBeNull();
    expect(emailTypoHint("not-an-email")).toBeNull();
  });

  it("finds the saved email a typed one is a slip away from", () => {
    const saved = ["mark.thompson@firescotland.gov.yk", "bryan.thomson@firescotland.gov.uk"];
    expect(nearestEmail("mark.thompson@firescotland.gov.uk", saved)).toBe("mark.thompson@firescotland.gov.yk");
    expect(nearestEmail("Bryan.Thomson@firescotland.gov.uk", saved)).toBe("bryan.thomson@firescotland.gov.uk");
    expect(nearestEmail("john.smith@firescotland.gov.uk", saved)).toBeNull();
    // Two equally close: don't guess.
    expect(nearestEmail("a.b@x.com", ["a.c@x.com", "a.d@x.com"])).toBeNull();
  });
});
