import { describe, expect, it } from "vitest";
import { chatItems } from "./view";
import { PROPOSAL_TOOLS, SYSTEM_PROMPT, TOOLS, contextLine } from "./prompt";

describe("what the page shows of a chat", () => {
  const messages = [
    { role: "user", content: [
      { type: "text", text: "[Context] Thu 3 Dec 2026, 14:05 (UK). Asking: John Cooper (WC, Blue Watch). On duty now: Red (2nd Day)." },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
      { type: "text", text: "What's the RTW process? And add this appraisal." },
    ] },
    { role: "assistant", content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "tool_use", id: "tu1", name: "search_knowledge", input: { query: "return to work interview" } },
    ] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "…" }] },
    { role: "assistant", content: [
      { type: "text", text: "Hold the interview on the first shift back", citations: [
        { type: "search_result_location", source: "hub:document/12#page=4", title: "Attendance SOP — page 4 (document 12)", cited_text: "The RTW interview is held on the first shift back." },
      ] },
      { type: "text", text: " and record it the same day.", citations: [
        { type: "search_result_location", source: "hub:document/12#page=4", title: "Attendance SOP — page 4 (document 12)", cited_text: "…" },
        { type: "search_result_location", source: "hub:note/3", title: "Note: HR update (note 3)", cited_text: "Record it the same day." },
      ] },
      { type: "tool_use", id: "tu2", name: "propose_calendar_entry", input: { title: "Appraisal", date: "2026-11-27" } },
    ] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "tu2", content: "Card #7 …" }] },
    { role: "assistant", content: [{ type: "fallback", from: { model: "a" }, to: { model: "b" } }, { type: "text", text: "\n\nThe appraisal card is ready to confirm." }] },
    { role: "user", content: [
      { type: "text", text: "[Context] …" },
      { type: "text", text: "[What happened to your earlier suggestions]\n- #7 Appraisal: Confirmed and added" },
      { type: "text", text: "Thanks" },
    ] },
  ];
  const proposals = [{ id: 7, kind: "calendar", summary: "\"Appraisal\" — Fri 27 Nov 2026", status: "pending", payload: {}, tool_use_id: "tu2" }];

  it("hides the hub's own lines, counts screenshots, and joins one reply's rounds", () => {
    const items = chatItems(messages as any, proposals);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({ role: "user", text: "What's the RTW process? And add this appraisal.", images: 1 });
    expect(items[2]).toEqual({ role: "user", text: "Thanks" });
    const reply = items[1];
    expect(reply.role).toBe("assistant");
    expect(reply.text).toBe("Hold the interview on the first shift back[1] and record it the same day.[1][2]\n\nThe appraisal card is ready to confirm.");
    expect(reply.sources).toEqual([
      { n: 1, title: "Attendance SOP — page 4 (document 12)", source: "hub:document/12#page=4", quote: "The RTW interview is held on the first shift back." },
      { n: 2, title: "Note: HR update (note 3)", source: "hub:note/3", quote: "Record it the same day." },
    ]);
    expect(reply.activity).toEqual(["Searched the knowledge base for “return to work interview”"]);
    expect(reply.proposals?.map((p) => p.id)).toEqual([7]);
    expect(reply.backup_model).toBe(true);
  });
});

describe("files added to a message", () => {
  it("shows each file (and where it's kept), not the note or its text", () => {
    const items = chatItems([
      { role: "user", content: [
        { type: "text", text: "[Context] …" },
        { type: "text", text: '[Attached file] "Overtime claim.docx" (document 57) — a Word file, 2 sections. The person saved it…' },
        { type: "search_result", source: "hub:document/57", title: "Overtime claim — section 1 (document 57)", content: [{ type: "text", text: "Name" }], citations: { enabled: true } },
        { type: "text", text: '[Attached file] "Rota.xlsx" — an Excel file, 1 sheet. It\'s only in this chat…' },
        { type: "search_result", source: "chat:file/Rota.xlsx", title: "Rota.xlsx — sheet 1", content: [{ type: "text", text: "Blue" }], citations: { enabled: true } },
      ] },
    ] as any, []);
    expect(items).toEqual([{ role: "user", text: "", files: [{ name: "Overtime claim.docx", document: 57 }, { name: "Rota.xlsx", document: null }] }]);
  });
});

describe("the tools it's given", () => {
  it("each has a unique name and a closed, consistent schema", () => {
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of TOOLS) {
      const s = t.input_schema as { type: string; properties: Record<string, any>; required: string[]; additionalProperties: boolean };
      expect(s.type).toBe("object");
      expect(s.additionalProperties).toBe(false);
      for (const r of s.required) expect(Object.keys(s.properties)).toContain(r);
      expect(t.description.length).toBeGreaterThan(40);
    }
    for (const p of PROPOSAL_TOOLS) expect(names).toContain(p);
  });
  it("the standing instructions don't change from message to message", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(contextLine({ name: "John Cooper", role: "WC", watch: "Blue", nowLabel: "Thu 3 Dec 2026, 14:05", onDuty: "Red (2nd Day)" }))
      .toBe("[Context] Thu 3 Dec 2026, 14:05 (UK). Asking: John Cooper (WC, Blue Watch). On duty now: Red (2nd Day).");
  });
});
