import { describe, expect, it } from "vitest";
import { mayIssueResetLink, type ResetPerson } from "./resetRights";

const p = (id: string, role: string, watch: string | null, isAdmin = false): ResetPerson => ({ id, role, watch, isAdmin });

describe("who may make a reset link", () => {
  const wcBlue = p("wc", "WC", "Blue");
  const ccBlue = p("cc", "CC", "Blue");
  const ffBlue = p("ff", "FF", "Blue");
  const ffRed = p("ffr", "FF", "Red");
  const admin = p("adm", "WC", "Blue", true);

  it("lets the admin make one for anyone but themselves", () => {
    expect(mayIssueResetLink(admin, ffRed)).toBe(true);
    expect(mayIssueResetLink(admin, wcBlue)).toBe(true);
    expect(mayIssueResetLink(admin, admin)).toBe(false);
  });

  it("lets a WC make one for the CCs and firefighters on their watch", () => {
    expect(mayIssueResetLink(wcBlue, ccBlue)).toBe(true);
    expect(mayIssueResetLink(wcBlue, ffBlue)).toBe(true);
    expect(mayIssueResetLink(wcBlue, p("ff2", "FF", "blue"))).toBe(true);
  });

  it("lets a CC make one for the firefighters on their watch only", () => {
    expect(mayIssueResetLink(ccBlue, ffBlue)).toBe(true);
    expect(mayIssueResetLink(ccBlue, p("cc2", "CC", "Blue"))).toBe(false);
    expect(mayIssueResetLink(ccBlue, wcBlue)).toBe(false);
  });

  it("never another watch, an admin, or for a firefighter to use", () => {
    expect(mayIssueResetLink(wcBlue, ffRed)).toBe(false);
    expect(mayIssueResetLink(wcBlue, admin)).toBe(false);
    expect(mayIssueResetLink(ffBlue, p("ff3", "FF", "Blue"))).toBe(false);
    expect(mayIssueResetLink(p("wc0", "WC", null), p("ff0", "FF", null))).toBe(false);
  });
});
