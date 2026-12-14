import { describe, expect, it } from "vitest";
import { documentKind, documentProblem, fileSizeLabel } from "./assistantFiles";

describe("documents added to an assistant message", () => {
  it("knows a PDF, Word or Excel file by its name, or its type", () => {
    expect(documentKind("Overtime claim.DOCX")).toBe("docx");
    expect(documentKind("rota.xlsm")).toBe("xlsx");
    expect(documentKind("SOP 4.pdf")).toBe("pdf");
    expect(documentKind("old.doc")).toBe("doc");
    expect(documentKind("old.xls")).toBe("xls");
    expect(documentKind("file", "application/pdf")).toBe("pdf");
    expect(documentKind("notes.txt", "text/plain")).toBeNull();
    expect(documentKind("photo.jpg", "image/jpeg")).toBeNull();
  });

  it("says why an old, empty or big file can't be added", () => {
    expect(documentProblem("doc", 100)).toMatch(/Save As → Word Document \(\.docx\)/);
    expect(documentProblem("xls", 100)).toMatch(/Excel Workbook \(\.xlsx\)/);
    expect(documentProblem("docx", 0)).toBe("That file is empty.");
    expect(documentProblem("pdf", 11 * 1024 * 1024)).toMatch(/up to 10 MB/);
    expect(documentProblem("docx", 50_000)).toBeNull();
  });

  it("sizes", () => {
    expect(fileSizeLabel(300)).toBe("1 KB");
    expect(fileSizeLabel(86_000)).toBe("84 KB");
    expect(fileSizeLabel(2.3 * 1024 * 1024)).toBe("2.3 MB");
  });
});
