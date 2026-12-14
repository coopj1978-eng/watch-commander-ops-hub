import { describe, expect, it } from "vitest";
import { friendlyFetch, OFFLINE_MESSAGE } from "./friendlyFetch";

describe("friendlyFetch", () => {
  it("passes a response through", async () => {
    const res = new Response("ok");
    await expect(friendlyFetch(async () => res)("/x")).resolves.toBe(res);
  });
  it("turns a dropped connection into a plain message", async () => {
    const f = friendlyFetch(async () => { throw new TypeError("Failed to fetch"); });
    await expect(f("/x")).rejects.toThrow(OFFLINE_MESSAGE);
  });
  it("leaves a cancelled request alone", async () => {
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const f = friendlyFetch(async () => { throw abort; });
    await expect(f("/x")).rejects.toBe(abort);
  });
});
