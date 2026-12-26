import { describe, it, expect } from "vitest";
import { getWatchOnShift, slotAfter, slotAt, slotForWatch, tourEnd, ukInstant, watchForSlot } from "./shiftRota";

describe("tourEnd", () => {
  it("is 08:00 after the 2nd Night from any shift of the tour", () => {
    const end = "2026-11-10T08:00:00.000Z";
    expect(tourEnd("2026-11-06", "1st Day")?.toISOString()).toBe(end);
    expect(tourEnd("2026-11-07", "2nd Day")?.toISOString()).toBe(end);
    expect(tourEnd("2026-11-08", "1st Night")?.toISOString()).toBe(end);
    expect(tourEnd("2026-11-09", "2nd Night")?.toISOString()).toBe(end);
  });

  it("is 08:00 UK time in BST", () => {
    expect(tourEnd("2026-07-01", "2nd Night")?.toISOString()).toBe("2026-07-02T07:00:00.000Z");
  });

  it("is 10:00 when the 2nd Night is a Saturday, as it works on until Sunday's day shift", () => {
    // Blue's tour from Wed 30 Dec 2026: its 2nd Night is Sat 2 Jan 2027.
    const end = "2027-01-03T10:00:00.000Z";
    expect(tourEnd("2026-12-30", "1st Day")?.toISOString()).toBe(end);
    expect(tourEnd("2027-01-02", "2nd Night")?.toISOString()).toBe(end);
    // A 1st Night on a Saturday has another to go, and that one ends at 08:00.
    expect(tourEnd("2027-01-09", "1st Night")?.toISOString()).toBe("2027-01-11T08:00:00.000Z");
  });

  it("is null on rest days and leave", () => {
    expect(tourEnd("2026-11-10", "Rest")).toBeNull();
    expect(tourEnd("2026-11-10", "Annual Leave")).toBeNull();
  });

  it("matches the rota: Blue's Friday 6 Nov tour runs to Tuesday morning", () => {
    const friday = watchForSlot({ date: "2026-11-06", type: "day", start: new Date(), end: new Date() });
    expect(friday?.watch).toBe("Blue");
    expect(tourEnd("2026-11-06", friday!.label)?.toISOString()).toBe("2026-11-10T08:00:00.000Z");
  });
});

describe("shift slots (UK time)", () => {
  it("day shift runs 08:00–18:00 UK time in BST", () => {
    // 1 Jul 2026 07:30 UTC = 08:30 BST → day shift
    const s = slotAt(new Date("2026-07-01T07:30:00Z"));
    expect(s.type).toBe("day");
    expect(s.date).toBe("2026-07-01");
    expect(s.start.toISOString()).toBe("2026-07-01T07:00:00.000Z");
    expect(s.end.toISOString()).toBe("2026-07-01T17:00:00.000Z");
  });

  it("before 08:00 is still the previous day's night shift", () => {
    // 1 Jul 2026 06:30 UTC = 07:30 BST
    const s = slotAt(new Date("2026-07-01T06:30:00Z"));
    expect(s.type).toBe("night");
    expect(s.date).toBe("2026-06-30");
    expect(s.end.toISOString()).toBe("2026-07-01T07:00:00.000Z");
  });

  it("at the weekend Saturday's night works on until 10:00, when Sunday's day shift starts", () => {
    const at = (time: string) => {
      const s = slotAt(new Date(time));
      return `${s.date} ${s.type} ${s.start.toISOString().slice(8, 16)} to ${s.end.toISOString().slice(8, 16)}`;
    };
    const saturday = "2026-12-26 night 26T18:00 to 27T10:00";
    expect(["2026-12-26T18:00:00Z", "2026-12-27T07:59:00Z", "2026-12-27T08:00:00Z", "2026-12-27T09:59:59Z"].map(at)).toEqual(Array(4).fill(saturday));
    expect(at("2026-12-27T10:00:00Z")).toBe("2026-12-27 day 27T10:00 to 27T18:00");
    expect(at("2026-12-27T18:00:00Z")).toBe("2026-12-27 night 27T18:00 to 28T08:00");
    // Friday's night still hands over at 08:00 on the Saturday.
    expect(at("2026-12-26T08:00:00Z")).toBe("2026-12-26 day 26T08:00 to 26T18:00");
  });

  it("the watch on duty changes over at 10:00 on a Sunday", () => {
    // Green's 1st Night is Sat 26 Dec 2026 and Amber's 2nd Day the Sunday.
    expect(getWatchOnShift(new Date("2026-12-27T09:59:00Z"))).toBe("Green");
    expect(getWatchOnShift(new Date("2026-12-27T10:00:00Z"))).toBe("Amber");
    expect(slotForWatch("Green", new Date("2026-12-27T09:00:00Z"))).toMatchObject({ date: "2026-12-26", label: "1st Night", onDuty: true });
    expect(slotForWatch("Amber", new Date("2026-12-27T09:00:00Z"))).toMatchObject({ date: "2026-12-27", label: "2nd Day", onDuty: false });
  });

  it("one shift always starts as the last one ends", () => {
    let s = slotAt(new Date("2026-10-12T12:00:00Z"));
    for (let i = 0; i < 400; i++) {
      const next = slotAfter(s);
      expect(next.start.getTime()).toBe(s.end.getTime());
      s = next;
    }
  });

  it("handles the night the clocks go back (25 Oct 2026)", () => {
    const s = slotAt(new Date("2026-10-25T03:00:00Z"));
    expect(s.type).toBe("night");
    expect(s.date).toBe("2026-10-24");
    expect(s.start.toISOString()).toBe("2026-10-24T17:00:00.000Z"); // 18:00 BST
    expect(s.end.toISOString()).toBe("2026-10-25T10:00:00.000Z");   // 10:00 GMT, as it's a Saturday night
  });

  it("and the night they go forward (28 Mar 2027)", () => {
    const s = slotAt(new Date("2027-03-28T08:30:00Z")); // 09:30 BST
    expect([s.date, s.type]).toEqual(["2027-03-27", "night"]);
    expect(s.start.toISOString()).toBe("2027-03-27T18:00:00.000Z"); // 18:00 GMT
    expect(s.end.toISOString()).toBe("2027-03-28T09:00:00.000Z");   // 10:00 BST
  });

  it("ukInstant gives the UK wall-clock hour in winter", () => {
    expect(ukInstant("2026-12-01", 8).toISOString()).toBe("2026-12-01T08:00:00.000Z");
  });

  it("finds a watch's next shift past its rest days", () => {
    // Sun 25 Oct 2026 10:00 GMT: Blue is on a rest day; next is 1st Day Thu 29 Oct.
    const s = slotForWatch("blue", new Date("2026-10-25T10:00:00Z"));
    expect(s?.onDuty).toBe(false);
    expect(s?.date).toBe("2026-10-29");
    expect(s?.type).toBe("day");
    expect(s?.label).toBe("1st Day");
  });

  it("the watch on duty is on its own shift", () => {
    const now = new Date("2026-10-25T10:00:00Z");
    const onDuty = watchForSlot(slotAt(now));
    expect(onDuty).not.toBeNull();
    const s = slotForWatch(onDuty!.watch, now);
    expect(s?.onDuty).toBe(true);
    expect(s?.date).toBe("2026-10-25");
  });
});
