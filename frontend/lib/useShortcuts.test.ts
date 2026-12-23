import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backend", () => ({ default: {} }));

import { toBox, withBlanks } from "./useShortcuts";

/** The words picked out in the message box. */
const picked = (question: string) => {
  const { text, from, to } = toBox(question);
  return text.slice(from, to);
};

describe("a question put in the message box", () => {
  it("has its first blank picked out, so typing fills it in", () => {
    expect(picked("What's [name]'s TOIL balance on [date]?")).toBe("[name]");
    expect(picked("[date]: who's on?")).toBe("[date]");
  });
  it("has the cursor at the end when there's nothing to fill in", () => {
    const { text, from, to } = toBox("Who's on tonight?");
    expect([text, from, to]).toEqual(["Who's on tonight?", 17, 17]);
    expect(picked("What's in the [] or [ [?")).toBe("");
  });
  it("leaves a gap to paste into when it ends with a colon", () => {
    expect(toBox("Make this email short:")).toEqual({ text: "Make this email short:\n\n", from: 24, to: 24 });
    expect(picked("Write this up for [name]:")).toBe("[name]");
  });
});

describe("a question on its button", () => {
  it("comes in pieces, every second one a blank", () => {
    expect(withBlanks("Swap [name] with [name] on [date]")).toEqual(["Swap ", "[name]", " with ", "[name]", " on ", "[date]", ""]);
    expect(withBlanks("Who's on tonight?")).toEqual(["Who's on tonight?"]);
  });
});
