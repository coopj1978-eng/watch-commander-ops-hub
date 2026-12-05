import { describe, expect, it } from "vitest";
import { parseReply, replyInline, sourceTarget, sourceTitle } from "./assistantText";

describe("replyInline", () => {
  it("keeps citation marks as their own pieces", () => {
    expect(replyInline("Arrange the interview within 7 days.[1][2] Then log it.")).toEqual([
      { kind: "text", text: "Arrange the interview within 7 days." },
      { kind: "cite", n: 1 },
      { kind: "cite", n: 2 },
      { kind: "text", text: " Then log it." },
    ]);
  });
  it("bold and a link still work, and backticks go", () => {
    expect(replyInline("Use **form `RTW1`** at https://example.org/f")).toEqual([
      { kind: "text", text: "Use " },
      { kind: "bold", text: "form RTW1" },
      { kind: "text", text: " at " },
      { kind: "link", text: "https://example.org/f", href: "https://example.org/f" },
    ]);
  });
  it("never makes a javascript: link", () => {
    expect(replyInline("[click](javascript:alert(1))").some((x) => x.kind === "link")).toBe(false);
  });
});

describe("parseReply", () => {
  it("headings, steps, bullets and paragraphs", () => {
    const b = parseReply("## Return to work\n\n1. Contact them on day one.[1]\n2. Book the interview.\n   Within 7 days.\n\n- Keep notes\n- Copy to HR\n\nThat's it.");
    expect(b.map((x) => x.kind)).toEqual(["heading", "steps", "bullets", "para"]);
    const steps = b[1] as Extract<typeof b[number], { kind: "steps" }>;
    expect(steps.items).toHaveLength(2);
    expect(steps.start).toBe(1);
    expect(steps.items[1]).toEqual([{ kind: "text", text: "Book the interview." }, { kind: "text", text: " " }, { kind: "text", text: "Within 7 days." }]);
  });
  it("a table", () => {
    const b = parseReply("| Set | Appliance | Status |\n|---|---|---|\n| BA Set 193 | B10P1 | Defective |\n| BA Set 1032 | B10P1 | Defective |");
    expect(b).toHaveLength(1);
    const t = b[0] as Extract<typeof b[number], { kind: "table" }>;
    expect(t.head.map((c) => (c[0] as { text: string }).text)).toEqual(["Set", "Appliance", "Status"]);
    expect(t.rows).toHaveLength(2);
  });
  it("numbered steps keep their starting number", () => {
    const b = parseReply("3. Third\n4. Fourth");
    expect(b[0]).toMatchObject({ kind: "steps", start: 3 });
  });
});

describe("sources", () => {
  it("points at a document page or a note", () => {
    expect(sourceTarget("hub:document/12#page=4")).toEqual({ document: 12, page: 4 });
    expect(sourceTarget("hub:document/12")).toEqual({ document: 12, page: null });
    expect(sourceTarget("hub:note/3")).toEqual({ note: 3 });
    expect(sourceTarget("https://evil.example")).toBeNull();
    expect(sourceTitle("Return to Work SOP — page 4 (document 12)")).toBe("Return to Work SOP — page 4");
  });
});
