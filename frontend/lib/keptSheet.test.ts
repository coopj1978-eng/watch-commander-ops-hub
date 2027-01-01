import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { crewing } from "@/client";
import { firstKept, forgetSheets, keepSheet, keptSheet } from "./keptSheet";
import { sheetShift } from "./rollCall";

const sheet = (o: Partial<crewing.CrewSheet> = {}): crewing.CrewSheet => ({
  watch: "Blue", shift_date: "2026-12-31", shift_type: "2nd Day", at: "2026-12-31T07:58:00Z",
  pumps: [], canteen: [], detached: [], not_placed: [], off: [{ id: "dan", name: "Dan Kerr" }], why: [{ id: "dan", why: "Sick" }],
  riding: 9, short: 0, total: 12, available: 10, ...o,
});
const today = sheetShift("2026-12-31", "2nd Day")!;
const next = sheetShift("2027-01-01", "1st Night")!;
const after = sheetShift("2027-01-02", "2nd Night")!;
const now = new Date("2026-12-31T08:00:00Z");

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the crew sheet kept on the phone", () => {
  it("is there for the same person and shift", () => {
    keepSheet("evan", today, sheet(), now);
    expect(keptSheet("evan", today, now)).toMatchObject({ riding: 9, at: "2026-12-31T07:58:00Z" });
    expect(keptSheet("evan", next, now)).toBeNull();
    expect(keptSheet("evan", { key: today.key, watch: "Red" }, now)).toBeNull();
    expect(keptSheet("joe", today, now)).toBeNull();
  });

  it("never keeps why somebody's off, or what people are qualified for", () => {
    const tom = { id: "tom", name: "Tom Weir", system_role: "FF", ba: true, driver_lgv: true, driver_erd: true, oic: false };
    keepSheet("evan", today, sheet({ picks: { riders: [tom], canteen: [{ id: "tom", last: "2026-12-01" }], detached: [], stations: ["Maryhill"] } }), now);
    expect(keptSheet("evan", today, now)!.off[0].name).toBe("Dan Kerr");
    expect([...store.values()].join()).not.toMatch(/Sick|driver|Maryhill/);
    expect(keptSheet("evan", today, now)!.picks).toBeUndefined();
  });

  it("keeps the two soonest, and lets go of one that's over", () => {
    keepSheet("evan", after, sheet({ shift_date: "2027-01-02" }), now);
    keepSheet("evan", today, sheet(), now);
    keepSheet("evan", next, sheet({ shift_date: "2027-01-01" }), now);
    expect(keptSheet("evan", after, now)).toBeNull();
    expect(firstKept(now)?.shift_date).toBe("2026-12-31");
    const evening = new Date("2026-12-31T18:00:00Z");
    expect(keptSheet("evan", today, evening)).toBeNull();
    expect(firstKept(evening)?.shift_date).toBe("2027-01-01");
  });

  it("takes the newest of the same shift", () => {
    keepSheet("evan", today, sheet({ riding: 8 }), now);
    keepSheet("evan", today, sheet({ riding: 9 }), now);
    expect(keptSheet("evan", today, now)!.riding).toBe(9);
  });

  it("goes when they sign out, or someone else signs in", () => {
    keepSheet("evan", today, sheet(), now);
    forgetSheets("evan");
    expect(firstKept(now)).not.toBeNull();
    forgetSheets("joe");
    expect(store.size).toBe(0);
    keepSheet("evan", today, sheet(), now);
    keepSheet("joe", today, sheet({ watch: "Red" }), now);
    expect(keptSheet("evan", today, now)).toBeNull();
    forgetSheets();
    expect(firstKept(now)).toBeNull();
  });

  it("does without when the phone won't keep anything", () => {
    const no = () => { throw new Error("no storage"); };
    vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
    expect(() => { keepSheet("evan", today, sheet(), now); forgetSheets(); forgetSheets("evan"); }).not.toThrow();
    expect(keptSheet("evan", today, now)).toBeNull();
    expect(firstKept(now)).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => "{oops", setItem: no, removeItem: no });
    expect(firstKept(now)).toBeNull();
  });
});
