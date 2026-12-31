import { describe, expect, it } from "vitest";
import { inTurn } from "./inTurn";

/** Something to send that comes back when it's told to. What's gone so far is in `out`. */
function signal() {
  const out: string[] = [];
  const back = new Map<string, { ok: (v: string) => void; fail: (e: Error) => void }>();
  return {
    out,
    send: (name: string) => () => new Promise<string>((ok, fail) => { out.push(name); back.set(name, { ok, fail }); }),
    saved: async (name: string) => { back.get(name)!.ok(name); await settle(); },
    lost: async (name: string) => { back.get(name)!.fail(new Error("no signal")); await settle(); },
  };
}
const settle = () => new Promise((r) => setTimeout(r));
let card = 0;

describe("inTurn", () => {
  it("sends ticks on different lines at once, and gives each its own answer", async () => {
    const id = ++card, { out, send, saved } = signal();
    const flags = inTurn(id, "Flags", send("flags"));
    const keys = inTurn(id, "Keys", send("keys"));
    await settle();
    expect(out).toEqual(["flags", "keys"]);
    await saved("keys");
    await saved("flags");
    expect(await Promise.all([flags, keys])).toEqual(["flags", "keys"]);
  });

  it("keeps a line's untick behind its tick, and sends it even if that was lost", async () => {
    const id = ++card, { out, send, lost } = signal();
    const on = inTurn(id, "Flags", send("tick"));
    void inTurn(id, "Flags", send("untick"));
    await settle();
    expect(out).toEqual(["tick"]);
    void on.catch(() => {});
    await lost("tick");
    await expect(on).rejects.toThrow("no signal");
    expect(out).toEqual(["tick", "untick"]);
  });

  it("puts a change to the card after the ticks before it, and ahead of those since", async () => {
    const id = ++card, { out, send, saved } = signal();
    void inTurn(id, "Flags", send("flags"));
    void inTurn(id, "Keys", send("keys"));
    void inTurn(id, undefined, send("a new line"));
    void inTurn(id, "The new line", send("its tick"));
    void inTurn(id, "Flags", send("flags off"));
    await settle();
    expect(out).toEqual(["flags", "keys"]);
    await saved("flags");
    expect(out).toHaveLength(2);
    await saved("keys");
    expect(out).toEqual(["flags", "keys", "a new line"]);
    await saved("a new line");
    expect(out).toEqual(["flags", "keys", "a new line", "its tick", "flags off"]);
  });

  it("sends changes to the card itself one after another", async () => {
    const id = ++card, { out, send, lost } = signal();
    const first = inTurn(id, undefined, send("reworded"));
    void inTurn(id, undefined, send("reworded again"));
    await settle();
    expect(out).toEqual(["reworded"]);
    void first.catch(() => {});
    await lost("reworded");
    expect(out).toEqual(["reworded", "reworded again"]);
  });

  it("never holds one card up for another", async () => {
    const { out, send } = signal();
    void inTurn(++card, undefined, send("one"));
    void inTurn(++card, "Flags", send("the other"));
    await settle();
    expect(out.sort()).toEqual(["one", "the other"]);
  });
});
