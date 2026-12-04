import { readFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { fillDocx, readDocx, scanDocx } from "./docx";
import { checkValue, formatDate, parseDate } from "./forms";
import { fillXlsx, readXlsx, scanXlsx } from "./xlsx";
import { OfficeError, OfficePackage, kindOf } from "./zip";

// The test forms are made by a script with python-docx and openpyxl (Word's
// and Excel's own XML), plus hand-written content controls, old form fields
// and Wingdings boxes. Filled copies were also opened in LibreOffice.
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));
const parts = (bytes: Uint8Array) => unzipSync(bytes);
const box = (scan: { boxes: { id: string; label: string; type: string; value: string; options?: string[] }[] }, id: string) => scan.boxes.find((b) => b.id === id);

describe("what kind of file it is", () => {
  it("knows PDF, Word and Excel by their contents", () => {
    expect(kindOf(strToU8("%PDF-1.7 ..."), "x.pdf")).toBe("pdf");
    expect(kindOf(fixture("rtw-form.docx"), "anything.bin")).toBe("docx");
    expect(kindOf(fixture("overtime-claim.xlsx"), "claim.xlsx")).toBe("xlsx");
    expect(kindOf(zipSync({ "a.txt": strToU8("hi") }), "a.zip")).toBeNull();
    expect(kindOf(strToU8("hello"), "x.pdf")).toBeNull();
  });
  it("old .doc/.xls by name; a password-protected .docx says what to do", () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    expect(kindOf(ole, "Old Form.DOC")).toBe("doc");
    expect(kindOf(ole, "rota.xls")).toBe("xls");
    expect(kindOf(ole, "mail.msg")).toBeNull();
    expect(() => kindOf(ole, "locked.docx")).toThrow(/password/);
  });
  it("won't unpack a zip bomb", () => {
    const bomb = zipSync({ "word/document.xml": new Uint8Array(61 * 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(1_000_000);
    expect(() => OfficePackage.open(bomb)).toThrow(OfficeError);
  });
});

describe("dates and values", () => {
  it("reads UK and ISO dates, and refuses ones that don't exist", () => {
    expect(parseDate("2026-12-04")).toBe("2026-12-04");
    expect(parseDate("4/12/2026")).toBe("2026-12-04");
    expect(parseDate("04.12.26")).toBe("2026-12-04");
    expect(parseDate("Fri 4 Dec 2026")).toBe("2026-12-04");
    expect(parseDate("4th December 2026")).toBe("2026-12-04");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("next Tuesday")).toBeNull();
  });
  it("writes a date the way the form wants it", () => {
    expect(formatDate("2026-12-04")).toBe("04/12/2026");
    expect(formatDate("2026-12-04", "d MMMM yyyy")).toBe("4 December 2026");
    expect(formatDate("2026-12-04", "dddd, d MMM yy")).toBe("Friday, 4 Dec 26");
    expect(formatDate("2026-12-04", "[$-809]dd/mm/yyyy;@")).toBe("04/12/2026");
  });
  it("checks each kind of box", () => {
    const tick = { id: "b1", label: "Fit", type: "checkbox" as const, value: "no" };
    expect(checkValue(tick, "✓")).toMatchObject({ value: "yes", shown: "☒ Ticked" });
    expect(checkValue(tick, false)).toMatchObject({ value: "no" });
    expect(checkValue(tick, "maybe")).toMatch(/yes or no/);
    const choice = { id: "b2", label: "Watch", type: "choice" as const, value: "", options: ["Red", "Blue"] };
    expect(checkValue(choice, " blue ")).toMatchObject({ value: "Blue" });
    expect(checkValue(choice, "Green")).toMatch(/"Red", "Blue"/);
    const text = { id: "b3", label: "Item", type: "text" as const, value: "", max_length: 5, single_line: true };
    expect(checkValue(text, "TIC 2")).toMatchObject({ value: "TIC 2" });
    expect(checkValue(text, "TIC 22")).toMatch(/5 characters/);
    expect(checkValue({ ...text, max_length: undefined }, "a\nb")).toMatchObject({ value: "a; b" });
    expect(checkValue({ ...text, max_length: undefined }, "2026-11-28")).toMatchObject({ value: "28/11/2026" });
    expect(checkValue({ id: "n", label: "Hours", type: "number", value: "", min: 1, max: 24 }, "25")).toMatch(/no more than 24/);
  });
});

describe("a Word form made of tables, lines and ☐s", () => {
  const scan = scanDocx(fixture("rtw-form.docx"));

  it("finds every box and labels it from the words beside or above it", () => {
    expect(scan.boxes.map((b) => `${b.id} ${b.type} ${b.label}`)).toEqual([
      "b1 text Name", "b2 text Station", "b3 text Date of interview",
      "b4 checkbox Fit for duty? — Yes", "b5 checkbox Fit for duty? — No",
      "b6 text First day off (row 1)", "b7 text Last day off (row 1)", "b8 text Reason (row 1)",
      "b9 text First day off (row 2)", "b10 text Last day off (row 2)", "b11 text Reason (row 2)",
      "b12 text First day off (row 3)", "b13 text Last day off (row 3)", "b14 text Reason (row 3)",
      "b15 text Fit note received — Yes", "b16 text Fit note received — No",
      "b17 text OH referral needed — Yes", "b18 text OH referral needed — No",
      "b19 text Manager comments", "b20 text Signed", "b21 text Date",
      "b22 text Employee signature", "b23 text Manager signature",
    ]);
    expect(scan.layout).toContain("Row 1: Name: | ⟦b1⟧");
    expect(scan.layout).toContain("Fit for duty? ⟦b4 ☐⟧ Yes ⟦b5 ☐⟧ No");
    expect(scan.layout).toContain("Signed: ⟦b20⟧ Date: ⟦b21⟧");
  });

  it("fills only the boxes asked for, and leaves every other part of the file as it was", () => {
    const original = fixture("rtw-form.docx");
    const { file, values } = fillDocx(original, [
      { box: "b1", value: "John Cooper" }, { box: "b3", value: "2026-12-04" }, { box: "b4", value: "yes" },
      { box: "b8", value: "Chest infection" }, { box: "b15", value: "✓" },
      { box: "b19", value: "Fit to return.\nNo phased return." }, { box: "b20", value: "J Cooper" }, { box: "b22", value: "J Cooper" },
    ]);
    expect(values.find((v) => v.box === "b3")?.value).toBe("04/12/2026");
    const text = readDocx(file).join("\n");
    expect(text).toContain("Name: | John Cooper");
    expect(text).toContain("Fit for duty? ☒ Yes ☐ No");
    expect(text).toContain("Chest infection");
    expect(text).toContain("Fit note received | ✓");
    expect(text).toContain("Manager comments: Fit to return.\nNo phased return.");
    expect(text).toContain("Signed: J Cooper Date: ____");
    expect(text).toContain("Employee signature: J Cooper | Manager signature: ____");
    const before = parts(original), after = parts(file);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const name of Object.keys(before)) if (name !== "word/document.xml") expect(after[name]).toEqual(before[name]);
  });

  it("fills nothing if any value is wrong, and says what's wrong", () => {
    expect(() => fillDocx(fixture("rtw-form.docx"), [{ box: "b1", value: "x" }, { box: "b4", value: "perhaps" }, { box: "b99", value: "x" }]))
      .toThrow(/b4 \(Fit for duty\? — Yes\) is a tick box[\s\S]*no box b99/);
  });

  it("gives the text for searching, split at headings", () => {
    const sections = readDocx(fixture("rtw-form.docx"));
    expect(sections[0]).toMatch(/^## Return to Work Interview Record/);
    expect(sections.join("\n")).toContain("## Absence details");
  });
});

describe("a Word form with content controls and old form fields", () => {
  const scan = scanDocx(fixture("loan-form.docx"));

  it("knows each control's kind, choices and current value", () => {
    expect(box(scan, "b1")).toMatchObject({ type: "text", label: "Borrower (Borrower name)", value: "" });
    expect(box(scan, "b2")).toMatchObject({ type: "choice", label: "Watch", options: ["Red", "White", "Blue", "Amber", "Green"] });
    expect(box(scan, "b3")).toMatchObject({ type: "date", label: "Date out" });
    expect(box(scan, "b4")).toMatchObject({ type: "checkbox", label: "I will return it in working order", value: "no" });
    expect(box(scan, "b5")).toMatchObject({ type: "text", label: "Item", max_length: 40 });
    expect(box(scan, "b6")).toMatchObject({ type: "date", label: "Returned on (Return Date)" });
    expect(box(scan, "b7")).toMatchObject({ type: "checkbox", label: "Damaged on return" });
    expect(box(scan, "b8")).toMatchObject({ type: "choice", value: "B10P1", options: ["B10P1", "B10P2", "B10T1"] });
    expect(box(scan, "b9")).toMatchObject({ type: "checkbox", label: "Signed off by OIC" });
    expect(box(scan, "b10")).toMatchObject({ type: "checkbox", label: "Logged on the asset register" });
    expect(box(scan, "b11")).toMatchObject({ type: "text", label: "Reason for loan" });
    expect(scan.layout).toContain("Page 1");
  });

  it("fills them so Word shows the new values, and they read back the same", () => {
    const { file } = fillDocx(fixture("loan-form.docx"), [
      { box: "b1", value: "John Cooper" }, { box: "b2", value: "blue" }, { box: "b3", value: "4/12/2026" }, { box: "b4", value: "yes" },
      { box: "b5", value: "Thermal imaging camera" }, { box: "b6", value: "2026-12-11" }, { box: "b7", value: "yes" },
      { box: "b8", value: "B10P2" }, { box: "b9", value: "yes" }, { box: "b11", value: "Training at Cowcaddens" },
    ]);
    const again = scanDocx(file);
    expect(again.boxes.map((b) => b.value)).toEqual([
      "John Cooper", "Blue", "4 December 2026", "yes", "Thermal imaging camera", "11/12/2026", "yes", "B10P2", "yes", "no", "Training at Cowcaddens",
    ]);
    const xml = new TextDecoder().decode(parts(file)["word/document.xml"]);
    expect(xml).toContain('w:fullDate="2026-12-04T00:00:00Z"');
    expect(xml).toContain('w:lastValue="B"');
    expect(xml).not.toContain("Click or tap here");
    expect(xml).not.toMatch(/showingPlcHdr[\s\S]*Borrower/);
  });

  it("on a form protected for filling in, only the form fields count", () => {
    const p = scanDocx(fixture("loan-form-protected.docx"));
    expect(p.boxes).toHaveLength(9);
    expect(p.layout).toContain("Signed off by OIC ☐ Logged on the asset register ☐");
    expect(p.notes.join(" ")).toMatch(/protected/);
  });
});

describe("an Excel form", () => {
  const scan = scanXlsx(fixture("overtime-claim.xlsx"));

  it("finds boxes from borders, merges, drop-downs and headings", () => {
    expect(scan.boxes.map((b) => `${b.id} ${b.type} ${b.label}`)).toEqual([
      "Claim!B3 text Name", "Claim!B4 text Service number", "Claim!B6 choice Shift", "Claim!B7 date Date worked",
      "Claim!B8 number Hours", "Claim!B10 choice Approved by WC?",
      "Claim!A13 text Date (row 1)", "Claim!B13 text Incident no. (row 1)", "Claim!C13 text Hours (row 1)",
      "Claim!A14 text Date (row 2)", "Claim!B14 text Incident no. (row 2)", "Claim!C14 text Hours (row 2)",
      "Claim!A15 text Date (row 3)", "Claim!B15 text Incident no. (row 3)", "Claim!C15 text Hours (row 3)",
    ]);
    expect(box(scan, "Claim!B6")?.options).toEqual(["Day", "Night", "Standby"]);
    expect(box(scan, "Claim!B8")).toMatchObject({ min: 1, max: 24 });
    expect(scan.layout).toContain('Row 3: A3 "Name:" | B3:D3 ⟦Claim!B3⟧ | F3 "Total pay"');
    expect(scan.layout).toContain("F4 =B8*21.5");
    expect(scan.layout).not.toContain("Lists");
  });

  it("writes text, numbers and real dates, keeps leading zeros, and recalculates on open", () => {
    const original = fixture("overtime-claim.xlsx");
    const { file, values } = fillXlsx(original, [
      { box: "Claim!B3", value: "John Cooper" }, { box: "claim!b4", value: "012345" }, { box: "Claim!C6", value: "night" },
      { box: "Claim!B7", value: "28/11/2026" }, { box: "Claim!B8", value: "12" }, { box: "Claim!B13", value: "INC-4471" },
      { box: "Claim!E8", value: "Overnight at RTC" },
    ]);
    expect(values.map((v) => `${v.box}=${v.value}`)).toEqual([
      "Claim!B3=John Cooper", "Claim!B4=012345", "Claim!B6=Night", "Claim!B7=2026-11-28", "Claim!B8=12", "Claim!B13=INC-4471", "Claim!E8=Overnight at RTC",
    ]);
    expect(values[3].shown).toBe("Sat 28 Nov 2026");
    const p = parts(file);
    const sheet = new TextDecoder().decode(p["xl/worksheets/sheet1.xml"]);
    expect(sheet).toMatch(/<c r="B3"[^>]*t="inlineStr"><is><t>John Cooper<\/t><\/is><\/c>/);
    expect(sheet).toMatch(/<c r="B4"[^>]*t="inlineStr"><is><t>012345<\/t>/);
    expect(sheet).toMatch(/<c r="B7"[^>]*><v>46354<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="B8"[^>]*><v>12<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="E8" t="inlineStr">/);
    expect(new TextDecoder().decode(p["xl/workbook.xml"])).toContain('fullCalcOnLoad="1"');
    const back = readXlsx(file)[0];
    expect(back).toContain("Name: | John Cooper");
    expect(back).toContain("Date worked: | 28/11/2026");
    const before = parts(original);
    for (const name of Object.keys(before)) if (!["xl/worksheets/sheet1.xml", "xl/workbook.xml"].includes(name)) expect(p[name]).toEqual(before[name]);
  });

  it("refuses formulas, labels, hidden sheets, wrong choices and numbers out of range", () => {
    let message = "";
    try {
      fillXlsx(fixture("overtime-claim.xlsx"), [
        { box: "Claim!B6", value: "Weekend" }, { box: "Claim!B8", value: "30" }, { box: "Claim!F4", value: "1" },
        { box: "Claim!A3", value: "x" }, { box: "Lists!A1", value: "x" }, { box: "Nope!A1", value: "x" }, { box: "Claim!B10", value: "Yes" },
      ]);
    } catch (e) { message = (e as Error).message; }
    expect(message.split("\n")).toEqual([
      `"Weekend" isn't one of the choices for Claim!B6 (Shift). The choices are: "Day", "Night", "Standby".`,
      "Claim!B8 (Hours) must be no more than 24.",
      "Claim!F4 is worked out by a formula — it can't be filled.",
      `Claim!A3 already says "Name:" — that's part of the form, not a box.`,
      `The sheet "Lists" is hidden — it isn't part of the form.`,
      `There's no sheet called "Nope". The sheets are "Claim".`,
    ]);
  });

  it("on a protected sheet, only the unlocked cells", () => {
    const p = scanXlsx(fixture("overtime-claim-protected.xlsx"));
    expect(p.boxes.map((b) => b.id)).toEqual(["Claim!B3", "Claim!B4", "Claim!B5", "Claim!B6", "Claim!B7", "Claim!B8", "Claim!B10"]);
    expect(box(p, "Claim!B5")?.value).toBe("B10 Springburn");
    expect(() => fillXlsx(fixture("overtime-claim-protected.xlsx"), [{ box: "Claim!B13", value: "x" }])).toThrow(/locked/);
    const { file } = fillXlsx(fixture("overtime-claim-protected.xlsx"), [{ box: "Claim!B5", value: "B12 Cowcaddens" }]);
    expect(readXlsx(file)[0]).toContain("Station: | B12 Cowcaddens");
  });
});
