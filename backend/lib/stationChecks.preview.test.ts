import { describe, it, expect, vi } from "vitest";

vi.mock("../db", () => ({ default: {} }));
vi.mock("encore.dev/log", () => ({ default: { info: () => {}, error: () => {} } }));

const { cardPreview, comesUpAt } = await import("./stationChecks");

// John, Dec 2026: a shift looked at ahead lists its checks, but they couldn't
// be opened until they came up — "we should be able to view all the upcoming
// tasks we require". Each one still to come now carries what it will hold.

describe("when a card still to come comes up", () => {
  it("two hours before its shift", () => {
    // 22 Dec is GMT, so UK time = UTC: White's night from 18:00 comes up at 16:00.
    expect(comesUpAt("2026-12-22", "night").toISOString()).toBe("2026-12-22T16:00:00.000Z");
    expect(comesUpAt("2026-12-23", "day").toISOString()).toBe("2026-12-23T06:00:00.000Z");
  });

  it("with the day shift for a once-a-day card", () => {
    expect(comesUpAt("2026-12-23", "").toISOString()).toBe("2026-12-23T06:00:00.000Z");
  });

  it("in UK summer time too", () => {
    // 06:00 UK on 1 Jul = 05:00 UTC.
    expect(comesUpAt("2026-07-01", "day").toISOString()).toBe("2026-07-01T05:00:00.000Z");
  });
});

describe("what a card still to come will hold", () => {
  const at = new Date("2026-12-22T16:00:00Z");

  it("the template's checklist, links and description, nobody's ticks", () => {
    const p = cardPreview({
      task_description: "  Before the crew go out  ",
      checklist: [
        { label: "J4 check – B10P1", done: false },
        { label: "Smoke alarms", done: true, url: "https://example.sharepoint.com/sheet.xlsx", done_by_name: "Someone" },
      ],
      card_links: ["Fardap\nhttps://www.fardap.fire.gov.uk/app/login/"],
    }, at);
    expect(p).toEqual({
      comes_up_at: at,
      description: "Before the crew go out",
      checklist: [
        { label: "J4 check – B10P1" },
        { label: "Smoke alarms", url: "https://example.sharepoint.com/sheet.xlsx" },
      ],
      links: ["Fardap\nhttps://www.fardap.fire.gov.uk/app/login/"],
    });
  });

  it("reads a checklist kept as text, and older plain lines", () => {
    const p = cardPreview({ task_description: null, checklist: JSON.stringify(["Bins out", { label: "Radios" }]), card_links: null }, at);
    expect(p.checklist).toEqual([{ label: "Bins out" }, { label: "Radios" }]);
    expect(p.links).toEqual([]);
    expect(p.description).toBeNull();
  });

  it("leaves out empty lines and anything but a web link on a line", () => {
    const p = cardPreview({
      task_description: "   ",
      checklist: [
        { label: "  " },
        { label: "Open this", url: "javascript:alert(1)" },
        { label: "Spaced", url: "https://a.example/x y" },
        null,
        42,
      ],
      card_links: ["", "  ", 7 as unknown as string, "https://a.example/"],
    }, at);
    expect(p.checklist).toEqual([{ label: "Open this" }, { label: "Spaced" }]);
    expect(p.links).toEqual(["https://a.example/"]);
    expect(p.description).toBeNull();
  });

  it("copes with a checklist that isn't a list", () => {
    expect(cardPreview({ task_description: null, checklist: "not json", card_links: null }, at).checklist).toEqual([]);
    expect(cardPreview({ task_description: null, checklist: { label: "x" }, card_links: null }, at).checklist).toEqual([]);
  });
});
