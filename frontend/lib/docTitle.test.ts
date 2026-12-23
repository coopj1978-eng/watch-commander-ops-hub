import { describe, expect, it } from "vitest";
import { docKind, docTitle } from "./docTitle";

describe("docTitle", () => {
  it("tidies a title that's still the file's name", () => {
    expect(docTitle("attendance-management-policy")).toBe("Attendance management policy");
    expect(docTitle("drivers-handbook")).toBe("Drivers handbook");
    expect(docTitle("fire_contaminants_management")).toBe("Fire contaminants management");
  });

  it("keeps the service's initials in capitals", () => {
    expect(docTitle("sop-wildfires")).toBe("SOP wildfires");
    expect(docTitle("op-high-rise-buildings")).toBe("OP high rise buildings");
    expect(docTitle("eic-trauma-bag")).toBe("EIC trauma bag");
  });

  it("splits words run together", () => {
    expect(docTitle("ConfidentialMgtReferralForm")).toBe("Confidential mgt referral form");
  });

  it("leaves a title someone typed as it is", () => {
    expect(docTitle("TOIL Admin Guidance")).toBe("TOIL Admin Guidance");
    expect(docTitle("ICPOG - Incident Command POG")).toBe("ICPOG - Incident Command POG");
    expect(docTitle("Appendix")).toBe("Appendix");
    expect(docTitle("SFRS")).toBe("SFRS");
  });
});

describe("docKind", () => {
  it("reads the file's ending", () => {
    expect(docKind("a.PDF")).toBe("pdf");
    expect(docKind("ASM_Letter_Blank.docx")).toBe("word");
    expect(docKind("rota.xlsm")).toBe("excel");
  });
});
