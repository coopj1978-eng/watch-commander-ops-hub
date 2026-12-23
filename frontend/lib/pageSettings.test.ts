import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterSending, changedNow, fromAccount, settingsKey, newest, readCopy, sendSoon } from "./pageSettings";

type Watches = { watch: string[] };
const read = (v: unknown): Watches | null => (v && typeof v === "object" && Array.isArray((v as Watches).watch) ? { watch: (v as Watches).watch } : null);
const blue = { watch: ["Blue"] }, red = { watch: ["Red"] };

describe("a stored copy", () => {
  it("is read back as it was stored", () => {
    expect(readCopy(JSON.stringify({ value: blue, at: "2026-12-23T09:00:00.000Z", unsent: true }), read)).toEqual({ value: blue, at: "2026-12-23T09:00:00.000Z", unsent: true });
  });
  it("from before 23 December, when only the filters were stored, still counts, as the oldest", () => {
    const old = readCopy(JSON.stringify(blue), read);
    expect(old).toEqual({ value: blue, at: "" });
    expect(newest(old, { value: red, at: "2026-12-23T09:00:00.000Z" })?.value).toEqual(red);
  });
  it("that makes no sense is no copy at all", () => {
    for (const odd of [null, undefined, "", "not json", "3", "null", "{\"value\":3}", "{\"value\":null}"]) expect(readCopy(odd, read)).toBeNull();
  });
  it("is per person", () => {
    expect(settingsKey("people-filters", "u1")).toBe("people-filters:u1");
    expect(settingsKey("people-filters", "u1")).not.toBe(settingsKey("people-filters", "u2"));
  });
});

describe("the account's copy", () => {
  const settings = [{ name: "people-columns", value: "{\"watch\":[]}", at: "a" }, { name: "people-filters", value: JSON.stringify(red), at: "2026-12-23T09:00:00.000Z" }];
  it("is found by name", () => {
    expect(fromAccount(settings, "people-filters", read)).toEqual({ value: red, at: "2026-12-23T09:00:00.000Z" });
  });
  it("is none when there isn't one, it hasn't come, or it can't be read", () => {
    expect(fromAccount(settings, "driver-pathway", read)).toBeNull();
    expect(fromAccount(undefined, "people-filters", read)).toBeNull();
    expect(fromAccount([{ name: "people-filters", value: "{", at: "" }], "people-filters", read)).toBeNull();
  });
});

describe("which copy a page opens on", () => {
  const at = (h: string) => `2026-12-23T${h}:00.000Z`;
  it("the only one there is", () => {
    expect(newest({ value: blue, at: at("09:00") }, null)?.value).toEqual(blue);
    expect(newest(null, { value: red, at: at("09:00") })?.value).toEqual(red);
    expect(newest(null, null)).toBeNull();
  });
  it("the newest, whichever device it was changed on", () => {
    expect(newest({ value: blue, at: at("09:00") }, { value: red, at: at("10:00") })?.value).toEqual(red);
    expect(newest({ value: blue, at: at("11:00"), unsent: true }, { value: red, at: at("10:00") })?.value).toEqual(blue);
  });
  it("this device's own when they're the same age", () => {
    const here = { value: blue, at: at("09:00") };
    expect(newest(here, { value: blue, at: at("09:00") })).toBe(here);
  });
  it("a change is never older than the copy it replaces, even if this device's clock is slow", () => {
    const before = { value: red, at: at("10:00") };
    const now = changedNow(blue, before, new Date(at("09:00")));
    expect(now).toEqual({ value: blue, at: at("10:00"), unsent: true });
    expect(newest(now, before)?.value).toEqual(blue);
    expect(changedNow(blue, null, new Date(at("09:00"))).at).toBe(at("09:00"));
  });
});

describe("once it's on the account", () => {
  it("this device's copy takes the hub's time and is no longer waiting", () => {
    expect(afterSending({ value: blue, at: "a", unsent: true }, JSON.stringify(blue), "b")).toEqual({ value: blue, at: "b" });
  });
  it("a change made since then is still waiting to go", () => {
    expect(afterSending({ value: red, at: "a", unsent: true }, JSON.stringify(blue), "b")).toEqual({ value: red, at: "b", unsent: true });
    expect(afterSending({ value: red, at: "c", unsent: true }, JSON.stringify(blue), "b").at).toBe("c");
  });
  it("an older copy that turned up meanwhile gives way to what was sent", () => {
    expect(afterSending({ value: red, at: "a" }, JSON.stringify(blue), "b")).toEqual({ value: blue, at: "b" });
    expect(afterSending(null, JSON.stringify(blue), "b")).toEqual({ value: blue, at: "b" });
  });
});

describe("sending", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it("waits for the last of a few quick taps, and sends once", async () => {
    const post = vi.fn(async () => "t1"), sent = vi.fn();
    for (const v of ["1", "2", "3"]) sendSoon("taps", v, post, sent);
    await vi.advanceTimersByTimeAsync(1000);
    expect(post.mock.calls).toEqual([["3"]]);
    expect(sent.mock.calls).toEqual([["3", "t1"]]);
  });
  it("one at a time: a change made while one is on its way goes after it, and it's the last one that stays", async () => {
    const order: string[] = [];
    let let1: () => void = () => undefined;
    const post = vi.fn((v: string) => { order.push(`go ${v}`); return v === "1" ? new Promise<string>((ok) => { let1 = () => ok("t1"); }) : Promise.resolve("t2"); });
    const sent = (v: string) => void order.push(`there ${v}`);
    sendSoon("slow", "1", post, sent);
    await vi.advanceTimersByTimeAsync(500);
    sendSoon("slow", "2", post, sent);
    await vi.advanceTimersByTimeAsync(5000);
    expect(order).toEqual(["go 1"]);
    let1();
    await vi.advanceTimersByTimeAsync(10);
    expect(order).toEqual(["go 1", "there 1", "go 2", "there 2"]);
  });
  it("with no signal nothing breaks, and the next change goes as usual", async () => {
    const sent = vi.fn();
    sendSoon("nosignal", "1", () => Promise.reject(new Error("no signal")), sent);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).not.toHaveBeenCalled();
    sendSoon("nosignal", "2", async () => "t2", sent);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.mock.calls).toEqual([["2", "t2"]]);
  });
  it("each setting goes on its own", async () => {
    const post = vi.fn(async (v: string) => v);
    sendSoon("filters", "f", post, () => undefined);
    sendSoon("columns", "c", post, () => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(post.mock.calls.flat().sort()).toEqual(["c", "f"]);
  });
});
