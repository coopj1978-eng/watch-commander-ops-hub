import { describe, expect, it } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { didntLoad, loadTrouble, noAnswer, type Asked } from "./loads";

const asked = (q: Partial<Asked>): Asked => ({ data: undefined, isError: false, isFetching: false, errorUpdateCount: 0, refetch: () => undefined, ...q });

describe("didntLoad: nothing to show because it didn't arrive", () => {
  it("not while it's asked for the first time, nor once it's in", () => {
    expect(didntLoad(asked({ isFetching: true }))).toBe(false);
    expect(didntLoad(asked({ data: [] }))).toBe(false);
  });
  it("once it has failed, and while it's asked again", () => {
    expect(didntLoad(asked({ isError: true, errorUpdateCount: 1 }))).toBe(true);
    expect(didntLoad(asked({ isFetching: true, errorUpdateCount: 1 }))).toBe(true);
  });
  it("never when only a refresh failed: what's on screen is still good", () => {
    expect(didntLoad(asked({ data: ["a number"], isError: true, errorUpdateCount: 3 }))).toBe(false);
  });
  it("any one of several is enough", () => {
    expect(didntLoad(asked({ data: [] }), asked({ isError: true, errorUpdateCount: 1 }))).toBe(true);
  });

  // The rule leans on how React Query behaves, so follow a real query through it.
  it("holds through a real failure, a second try and the answer", async () => {
    const client = new QueryClient();
    let answer: (() => Promise<string[]>) = () => Promise.reject(new Error("no signal"));
    const observer = new QueryObserver(client, { queryKey: ["x"], queryFn: () => answer(), retry: false, networkMode: "always" });
    const seen: boolean[] = [];
    const stop = observer.subscribe((r) => seen.push(didntLoad(r)));
    await new Promise((r) => setTimeout(r, 20));
    expect(didntLoad(observer.getCurrentResult())).toBe(true);

    seen.length = 0;
    await observer.refetch();
    expect(seen).not.toContain(false); // the words don't come and go

    answer = () => Promise.resolve(["here"]);
    await observer.refetch();
    expect(didntLoad(observer.getCurrentResult())).toBe(false);

    answer = () => Promise.reject(new Error("no signal"));
    await observer.refetch();
    expect(observer.getCurrentResult().isError).toBe(true);
    expect(observer.getCurrentResult().data).toEqual(["here"]);
    expect(didntLoad(observer.getCurrentResult())).toBe(false);
    stop();
  });
});

describe("noAnswer: no signal or trouble at the hub, not a refusal", () => {
  it("no status, the hub's own errors, and being asked to wait", () => {
    for (const e of [new Error("Failed to fetch"), null, { status: 500 }, { status: 503 }, { status: 408 }, { status: 429 }]) expect(noAnswer(e)).toBe(true);
  });
  it("gone, not theirs to see, or a bad question are answers", () => {
    for (const status of [400, 401, 403, 404, 409, 412]) expect(noAnswer({ status })).toBe(false);
  });
});

describe("loadTrouble: what the bar has to say", () => {
  const now = 1_000_000_000;
  const mins = (n: number) => now - n * 60_000;
  const kept = (state: object, options: object = {}) => ({
    state: { status: "error", fetchStatus: "idle", data: undefined, error: new Error("no signal"), errorUpdateCount: 1, dataUpdatedAt: 0, ...state },
    observers: [{ options }],
  });
  const nothing = { missing: false, oldSince: null, trying: false };

  it("nothing wrong", () => {
    expect(loadTrouble([], now)).toEqual(nothing);
    expect(loadTrouble([kept({ status: "success", data: [], error: null, errorUpdateCount: 0, dataUpdatedAt: mins(60) })], now)).toEqual(nothing);
    expect(loadTrouble([kept({ status: "pending", fetchStatus: "fetching", error: null, errorUpdateCount: 0 })], now)).toEqual(nothing);
  });
  it("something never arrived, and it's being asked again", () => {
    expect(loadTrouble([kept({})], now)).toEqual({ ...nothing, missing: true });
    expect(loadTrouble([kept({ status: "pending", fetchStatus: "fetching" })], now)).toEqual({ missing: true, oldSince: null, trying: true });
  });
  it("a failed refresh only counts once what's here is more than five minutes old, from the oldest", () => {
    expect(loadTrouble([kept({ data: [], dataUpdatedAt: mins(4) })], now)).toEqual(nothing);
    expect(loadTrouble([kept({ data: [], dataUpdatedAt: mins(6) }), kept({ data: [], dataUpdatedAt: mins(20) })], now)).toEqual({ ...nothing, oldSince: mins(20) });
  });
  it("leaves out what's an answer, what's switched off, what nobody is looking at and what the page is whole without", () => {
    expect(loadTrouble([
      kept({ error: { status: 403 } }),
      kept({}, { enabled: false }),
      kept({}, { meta: { extra: true } }),
      { ...kept({}), observers: [] },
    ], now)).toEqual(nothing);
  });
});
