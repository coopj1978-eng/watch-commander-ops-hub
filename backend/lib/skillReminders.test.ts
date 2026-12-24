import { describe, expect, it, vi } from "vitest";
vi.mock("../db", () => ({ default: {} }));
import { skillAlert, skillReminderGoesTo } from "./skillReminders";

const wc = { id: "wc", role: "WC" }, wc2 = { id: "wc2", role: "WC" };
const cc = { id: "cc", role: "CC" }, cc2 = { id: "cc2", role: "CC" };
const ff = { id: "ff", role: "FF" };

describe("who hears about a skill's reminder", () => {
  it("is the person and their Watch Commander, not the Crew Commander", () => {
    expect(skillReminderGoesTo(ff, [cc, wc])).toEqual(["ff", "wc"]);
    expect(skillReminderGoesTo(cc, [cc, wc])).toEqual(["cc", "wc"]);
  });

  it("is every Watch Commander on a watch with two", () => {
    expect(skillReminderGoesTo(ff, [wc, cc, wc2])).toEqual(["ff", "wc", "wc2"]);
  });

  it("is the Crew Commanders when the watch has no Watch Commander", () => {
    expect(skillReminderGoesTo(ff, [cc, cc2])).toEqual(["ff", "cc", "cc2"]);
    expect(skillReminderGoesTo(cc, [cc, cc2])).toEqual(["cc", "cc2"]);
  });

  it("is only the person when it's a Watch Commander's own, or there's nobody else", () => {
    expect(skillReminderGoesTo(wc, [wc, wc2, cc])).toEqual(["wc"]);
    expect(skillReminderGoesTo(ff, [])).toEqual(["ff"]);
  });
});

describe("what it says", () => {
  const today = "2027-01-01";
  const alert = (expires: string | null, about: string | null = null) => skillAlert({ name: "Water rescue", expires }, about, today);

  it("names the skill, and the person when it's to their Watch Commander", () => {
    expect(alert("2027-01-31")).toEqual({ title: "Water rescue expiring soon", message: "Your Water rescue expires on 31 Jan 2027, in 30 days." });
    expect(alert("2027-01-31", "Amy Reid")).toEqual({ title: "Water rescue expiring soon", message: "Amy Reid's Water rescue expires on 31 Jan 2027, in 30 days." });
  });

  it("has today, tomorrow and too late in words", () => {
    expect(alert("2027-01-01").message).toBe("Your Water rescue expires today.");
    expect(alert("2027-01-02").message).toBe("Your Water rescue expires tomorrow.");
    expect(alert("2026-12-31")).toEqual({ title: "Water rescue expired", message: "Your Water rescue expired on 31 Dec 2026." });
  });

  it("keeps the bell's usual title until it's more than a week ahead of that one", () => {
    expect(alert("2027-02-07").title).toBe("Water rescue expiring soon"); // 37 days
    expect(alert("2027-02-08").title).toBe("Water rescue needs renewing"); // 38
  });

  it("counts the days right over the clocks going forward", () => {
    expect(skillAlert({ name: "BA", expires: "2027-04-10" }, null, "2027-03-11").message).toBe("Your BA expires on 10 Apr 2027, in 30 days.");
  });

  it("says so when there's no expiry date", () => {
    expect(alert(null)).toEqual({ title: "Water rescue needs renewing", message: "The reminder set for your Water rescue is due. No expiry date is recorded." });
    expect(alert(null, "Amy Reid").message).toBe("The reminder set for Amy Reid's Water rescue is due. No expiry date is recorded.");
  });
});
