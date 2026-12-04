import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFormProposal, filledFileName, fillForm, type FormDocument, type FormPayload } from "./formProposal";
import { readXlsx } from "./office/xlsx";

const load = (name: string, kind: "docx" | "xlsx", title: string): FormDocument => ({
  id: 12, title, file_name: name, kind, bytes: new Uint8Array(readFileSync(join(__dirname, "office", "fixtures", name))),
});
const claim = load("overtime-claim.xlsx", "xlsx", "Overtime Claim Form");
const rtw = load("rtw-form.docx", "docx", "Return to Work Interview Record");
const ctx = { today: "2026-12-04", senderName: "John Cooper" };

describe("a form card", () => {
  it("lists each box and how its value will read, and who it goes to", () => {
    const p = checkFormProposal({
      document_id: 12,
      values: [{ box: "Claim!B3", value: "John Cooper" }, { box: "Claim!B6", value: "night" }, { box: "Claim!B7", value: "2026-11-28" }, { box: "Claim!B8", value: 12 }],
      email_to: ["Overtime@SFRS.example.uk"], email_subject: "Overtime claim — J Cooper, 28 Nov",
    }, claim, ctx);
    expect(p.kind).toBe("form");
    expect(p.summary).toBe(`Fill in "Overtime Claim Form" — 4 boxes, to email to overtime@sfrs.example.uk`);
    const pl = p.payload as unknown as FormPayload;
    expect(pl.file_name).toBe("overtime-claim - filled 04-12-2026.xlsx");
    expect(pl.values).toEqual([
      { box: "Claim!B3", label: "Name", type: "text", shown: "John Cooper" },
      { box: "Claim!B6", label: "Shift", type: "choice", shown: "Night" },
      { box: "Claim!B7", label: "Date worked", type: "date", shown: "Sat 28 Nov 2026" },
      { box: "Claim!B8", label: "Hours", type: "number", shown: "12" },
    ]);
    expect(pl.fill).toEqual([
      { box: "Claim!B3", value: "John Cooper" }, { box: "Claim!B6", value: "Night" }, { box: "Claim!B7", value: "2026-11-28" }, { box: "Claim!B8", value: "12" },
    ]);
    expect(pl.email).toEqual({
      to: ["overtime@sfrs.example.uk"], cc: [], subject: "Overtime claim — J Cooper, 28 Nov",
      message: "Hello,\n\nPlease find attached the completed Overtime Claim Form.\n\nThanks,\nJohn Cooper",
    });
    // The stored values make the same file again.
    expect(readXlsx(fillForm("xlsx", claim.bytes, pl.fill).file)[0]).toContain("Shift: | Night");
  });

  it("works for a Word form too, with no email address yet", () => {
    const p = checkFormProposal({ document_id: 12, values: [{ box: "b1", value: "John Cooper" }, { box: "b4", value: "yes" }] }, rtw, ctx);
    const pl = p.payload as unknown as FormPayload;
    expect(p.summary).toBe(`Fill in "Return to Work Interview Record" — 2 boxes`);
    expect(pl.values.map((v) => v.shown)).toEqual(["John Cooper", "☒ Ticked"]);
    expect(pl.email.to).toEqual([]);
    expect(pl.email.subject).toBe("Return to Work Interview Record — John Cooper");
  });

  it("makes no card when a value doesn't fit, and says what to fix", () => {
    expect(() => checkFormProposal({ values: [{ box: "Claim!B6", value: "Weekend" }, { box: "Claim!F4", value: "9" }] }, claim, ctx))
      .toThrow(/Nothing was shown — fix these and try again:\n"Weekend" isn't one of the choices[\s\S]*formula/);
    expect(() => checkFormProposal({ values: [] }, claim, ctx)).toThrow(/at least one box/);
    expect(() => checkFormProposal({ values: [{ box: "b1", value: "x" }], email_to: ["not an email"] }, rtw, ctx)).toThrow(/isn't an email address/);
  });

  it("names the filled copy", () => {
    expect(filledFileName("RTW form.docx", "2026-12-04")).toBe("RTW form - filled 04-12-2026.docx");
    expect(filledFileName("RTW form.docx", "2026-12-04", "RTW - J Cooper: 4/12")).toBe("RTW - J Cooper 4 12.docx");
    expect(filledFileName("claim.xlsm", "2026-12-04", "Claim.xlsx")).toBe("Claim.xlsm");
  });
});
