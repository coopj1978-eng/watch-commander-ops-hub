import { describe, it, expect } from "vitest";
import { shiftSlot, slotAfter, watchForSlot } from "~backend/lib/shiftRota";
import {
  crewingBoardShiftFor, crewingShiftFor, currentDayNight, getShiftForDate, getWatchShiftStatus, handoverShiftFor,
  rotaDayNight, shiftDisplay, shiftEnd, shiftOnNow, shiftStart, watchOnNext,
} from "./shiftRota";

// Blue Watch, Nov 2026: 9th 2nd Night, 10–13 rest, 14th 1st Day.
describe("Day or Night from the rota", () => {
  it("reads the watch's shift for a date", () => {
    expect(rotaDayNight("Blue", "2026-11-09")).toBe("Night");
    expect(rotaDayNight("Blue", "2026-11-14")).toBe("Day");
  });
  it("nothing on a rest day, a bad date or no watch", () => {
    expect(rotaDayNight("Blue", "2026-11-10")).toBeNull();
    expect(rotaDayNight("Blue", "")).toBeNull();
    expect(rotaDayNight(undefined, "2026-11-14")).toBeNull();
  });
  it("a check done now belongs to the shift on, or the next today", () => {
    expect(currentDayNight("Blue", new Date(2026, 10, 9, 20))).toBe("Night");   // on nights
    expect(currentDayNight("Blue", new Date(2026, 10, 9, 15))).toBe("Night");   // nights later today
    expect(currentDayNight("Blue", new Date(2026, 10, 14, 9))).toBe("Day");
  });
});

// Green is on nights on Sat 26 and Sun 27 Dec 2026; Amber works the day on both.
describe("the weekend's hours", () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
  it("a Saturday night runs until 10:00, when Sunday's day shift starts", () => {
    const night = getShiftForDate("Green", at(26, 12))!;
    expect(night).toMatchObject({ shiftType: "1st Night", startTime: "18:00", endTime: "10:00" });
    expect([shiftStart(night), shiftEnd(night)]).toEqual([at(26, 18), at(27, 10)]);
    const day = getShiftForDate("Amber", at(27, 12))!;
    expect(day).toMatchObject({ shiftType: "2nd Day", startTime: "10:00", endTime: "18:00" });
    expect([shiftStart(day), shiftEnd(day)]).toEqual([at(27, 10), at(27, 18)]);
    // Saturday's day and Sunday's night keep the usual hours.
    expect(getShiftForDate("Amber", at(26, 12))).toMatchObject({ startTime: "08:00", endTime: "18:00" });
    expect(getShiftForDate("Green", at(27, 12))).toMatchObject({ startTime: "18:00", endTime: "08:00" });
  });
  it("so Sunday morning is still the night watch's", () => {
    expect(shiftDisplay("Green", at(27, 9, 59))).toEqual({ main: "1st Night", sub: "18:00–10:00" });
    expect(shiftDisplay("Amber", at(27, 9, 59))).toEqual({ main: "Off now", sub: "2nd Day starts 10:00" });
    expect(shiftOnNow(at(27, 9, 59))).toEqual({ date: "2026-12-26", type: "night" });
    expect(getWatchShiftStatus("Green", at(27, 10))?.state).toBe("off");
    expect(shiftDisplay("Amber", at(27, 10))).toEqual({ main: "2nd Day", sub: "10:00–18:00" });
    expect(shiftOnNow(at(27, 10))).toEqual({ date: "2026-12-27", type: "day" });
  });
  it("a handover or a check at 09:30 on a Sunday is for the night", () => {
    expect(handoverShiftFor("Green", at(27, 9, 30))).toEqual({ date: "2026-12-26", type: "Night" });
    expect(currentDayNight("Green", at(27, 9, 30))).toBe("Night");
    // The day watch hasn't started: the last shift it worked was Saturday's day.
    expect(handoverShiftFor("Amber", at(27, 9, 30))).toEqual({ date: "2026-12-26", type: "Day" });
    expect(handoverShiftFor("Amber", at(27, 10))).toEqual({ date: "2026-12-27", type: "Day" });
  });
  it("and the crewing board says the night is still on duty until 10:00", () => {
    const running = { shiftDate: "2026-12-26", shiftType: "1st Night" };
    expect(crewingBoardShiftFor("Green", at(27, 9, 59))).toEqual({ shiftDate: "2026-12-27", shiftType: "2nd Night", upcoming: true, running });
    expect(crewingBoardShiftFor("Green", at(27, 10))).toEqual({ shiftDate: "2026-12-27", shiftType: "2nd Night", upcoming: true });
  });
});

describe("who a handover is for", () => {
  it("says the same as the server for every shift of a year", () => {
    for (let i = 0; i < 366; i++) {
      const iso = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
      for (const type of ["Day", "Night"] as const) {
        const server = watchForSlot(slotAfter(shiftSlot(iso, type === "Day" ? "day" : "night")))?.watch ?? null;
        expect(watchOnNext(iso, type), `${iso} ${type}`).toBe(server);
      }
    }
  });
  it("nobody, for a date that isn't one", () => {
    expect(watchOnNext("", "Day")).toBeNull();
  });
});

// Blue Watch: Mon 16 Nov 2026 1st Night, Tue 17 2nd Night, then rest; Sun 22 1st Day.
describe("the board the Crewing page opens on", () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);
  it("the night's own board until midnight", () => {
    expect(crewingBoardShiftFor("Blue", at(16, 23, 30))).toEqual({ shiftDate: "2026-11-16", shiftType: "1st Night", upcoming: false });
  });
  it("the next shift's board from midnight, while the night is still on", () => {
    expect(crewingBoardShiftFor("Blue", at(17, 0, 5))).toEqual({
      shiftDate: "2026-11-17", shiftType: "2nd Night", upcoming: true,
      running: { shiftDate: "2026-11-16", shiftType: "1st Night" },
    });
    // "Now" on Home and in alerts is still the night that's running.
    expect(crewingShiftFor("Blue", at(17, 6, 30))).toEqual({ shiftDate: "2026-11-16", shiftType: "1st Night", upcoming: false });
  });
  it("after the last night of a tour, the first day of the next", () => {
    expect(crewingBoardShiftFor("Blue", at(18, 6, 0))).toMatchObject({ shiftDate: "2026-11-22", shiftType: "1st Day", running: { shiftDate: "2026-11-17", shiftType: "2nd Night" } });
  });
  it("a day shift keeps its own board until 16:00, then the next shift's", () => {
    expect(crewingBoardShiftFor("Blue", at(14, 15, 59))).toEqual({ shiftDate: "2026-11-14", shiftType: "1st Day", upcoming: false });
    expect(crewingBoardShiftFor("Blue", at(14, 16, 0))).toEqual({
      shiftDate: "2026-11-15", shiftType: "2nd Day", upcoming: true,
      running: { shiftDate: "2026-11-14", shiftType: "1st Day" },
    });
    // After the 2nd Day, the next shift is that tour's 1st Night.
    expect(crewingBoardShiftFor("Blue", at(15, 16, 30))).toMatchObject({ shiftDate: "2026-11-16", shiftType: "1st Night", running: { shiftType: "2nd Day" } });
    // Once the day has finished there's nothing "still on duty".
    expect(crewingBoardShiftFor("Blue", at(14, 19, 0))).toEqual({ shiftDate: "2026-11-15", shiftType: "2nd Day", upcoming: true });
  });
  it("nothing on a rest day or with no rota", () => {
    expect(crewingBoardShiftFor("Blue", at(19, 12, 0))).toBeNull();
    expect(crewingBoardShiftFor(undefined)).toBeNull();
  });
});
