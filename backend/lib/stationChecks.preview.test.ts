import { describe, it, expect, vi } from "vitest";

vi.mock("../db", () => ({ default: {} }));
vi.mock("encore.dev/log", () => ({ default: { info: () => {}, error: () => {} } }));

const { cardPreview, comesUpAt, retiredBy } = await import("./stationChecks");
const { shiftSlot } = await import("./shiftRota");

// John, Dec 2026: a shift looked at ahead lists its checks, but they couldn't
// be opened until they came up — "we should be able to view all the upcoming
// tasks we require". Each one still to come now carries what it will hold, and
// the page lays it out in full, header and all.

describe("when a card still to come comes up", () => {
  it("two hours before its shift", () => {
    // 22 Dec is GMT, so UK time = UTC: White's night from 18:00 comes up at 16:00.
    expect(comesUpAt("2026-12-22", "night").toISOString()).toBe("2026-12-22T16:00:00.000Z");
    expect(comesUpAt("2026-12-23", "day").toISOString()).toBe("2026-12-23T06:00:00.000Z");
  });

  it("with the day shift for a once-a-day card", () => {
    expect(comesUpAt("2026-12-23", "").toISOString()).toBe("2026-12-23T06:00:00.000Z");
  });

  it("08:00 on a Sunday, two hours before its later start", () => {
    expect(comesUpAt("2026-12-27", "day").toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(comesUpAt("2026-12-27", "").toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(comesUpAt("2026-12-26", "night").toISOString()).toBe("2026-12-26T16:00:00.000Z");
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
      priority: "Med",
      routine_slot: null,
      routine_rule: null,
      cover: null,
      link_url: null,
    });
  });

  it("what its header needs: the planner's slot and how often, its colour, its spreadsheet and its priority", () => {
    const bare = { task_description: null, checklist: [], card_links: null };
    expect(cardPreview({ ...bare, routine_slot: "WE-day", routine_rule: null, priority: "High" }, at))
      .toMatchObject({ routine_slot: "WE-day", routine_rule: "weekly", priority: "High" });
    expect(cardPreview({ ...bare, cover: "amber", link_url: "https://a.example/targets.xlsx" }, at))
      .toMatchObject({ cover: "amber", link_url: "https://a.example/targets.xlsx", routine_slot: null, routine_rule: null });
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

describe("which checks will be gone by a shift still to come", () => {
  const check = (over: object) => ({
    source_type: "template", status: "NotStarted", due_at: "2026-12-22T18:00:00Z", watch_unit: null,
    shift_key: "day", for_date: "2026-12-22", reference_no: null, reference_cadence: null, ...over,
  });
  const night = shiftSlot("2026-12-22", "night");
  const lastTour = shiftSlot("2026-12-30", "day");

  it("one whose time is up when the shift starts", () => {
    expect(retiredBy(check({}), night)).toBe(true); // the day's checks, due 18:00
    expect(retiredBy(check({ due_at: "2026-12-23T08:00:00Z" }), night)).toBe(false); // the night's own
    // A weekly card stays with its watch until its time's up.
    expect(retiredBy(check({ due_at: new Date("2026-12-26T08:00:00Z"), watch_unit: "Blue" }), shiftSlot("2026-12-25", "night"))).toBe(false);
  });

  it("not one that's done, nor anything that isn't a station check", () => {
    expect(retiredBy(check({ status: "Done" }), night)).toBe(false);
    expect(retiredBy(check({ source_type: "station_event" }), night)).toBe(false);
    expect(retiredBy(check({ source_type: null }), night)).toBe(false);
    expect(retiredBy(check({ due_at: null }), night)).toBe(false);
  });

  it("a reference card stays past its due date, until its next one comes up", () => {
    const nov = check({ due_at: "2026-11-26T08:00:00Z", watch_unit: "Blue", shift_key: "ref", for_date: "2026-11-01", reference_no: 4, reference_cadence: "monthly" });
    expect(retiredBy(nov, night)).toBe(false);
    expect(retiredBy(nov, shiftSlot("2026-12-25", "night"))).toBe(false);
    expect(retiredBy(nov, lastTour)).toBe(true); // December's comes up that morning
    expect(retiredBy({ ...nov, for_date: new Date("2026-11-01T00:00:00Z") }, lastTour)).toBe(true);
  });

  it("a quarterly card stays with its watch until that watch's next one, even if there's none to come", () => {
    // Autumn's, for a card kept for one watch, every watch, or since deleted: Blue's next last tour is in March.
    const autumn = check({ due_at: "2026-10-04T09:00:00Z", watch_unit: "Blue", shift_key: "ref-blue", for_date: "2026-07-01" });
    expect(retiredBy(autumn, shiftSlot("2026-12-28", "day"))).toBe(false); // another watch's last tour
    expect(retiredBy(autumn, lastTour)).toBe(true); // Blue's
    expect(retiredBy({ ...autumn, for_date: "2026-10-01" }, lastTour)).toBe(false); // the one that comes up then
    expect(retiredBy({ ...autumn, for_date: null }, lastTour)).toBe(false);
  });
});
