import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { cleanScopes, keyExpiry, keyMayCall } from "./keyScopes";

describe("keyMayCall", () => {
  it("lets a bookings key book, change and remove H4H, flexi, TOIL and orange days", () => {
    for (const [svc, ep] of [["shift_adjustments", "create"], ["shift_adjustments", "deleteAdjustment"], ["shift_adjustments", "saveRosterDay"], ["h4h", "settle"], ["toil", "deleteToil"]]) {
      expect(keyMayCall(["bookings"], svc, ep)).toBe(true);
    }
    expect(keyMayCall(["bookings"], "calendar", "create")).toBe(false);
  });
  it("lets a calendar key work the calendar only", () => {
    expect(keyMayCall(["calendar"], "calendar", "create")).toBe(true);
    expect(keyMayCall(["calendar"], "calendar", "deleteEvent")).toBe(true);
    expect(keyMayCall(["calendar"], "shift_adjustments", "create")).toBe(false);
  });
  it("lets any key see whose it is and find people by name", () => {
    expect(keyMayCall(["calendar"], "user", "get")).toBe(true);
    expect(keyMayCall(["bookings"], "user", "listBasic")).toBe(true);
  });
  it("never lets a key make keys, change accounts, or reach anything else", () => {
    expect(keyMayCall(["calendar", "bookings"], "calendar", "createKey")).toBe(false);
    expect(keyMayCall(["calendar", "bookings"], "calendar", "revokeKey")).toBe(false);
    expect(keyMayCall(["calendar", "bookings"], "user", "update")).toBe(false);
    expect(keyMayCall(["calendar", "bookings"], "localauth", "changePassword")).toBe(false);
    expect(keyMayCall(["calendar", "bookings"], "admin", "setAdmin")).toBe(false);
    expect(keyMayCall(["calendar", "bookings"], "absence", "create")).toBe(false);
    expect(keyMayCall([], "calendar", "create")).toBe(false);
    expect(keyMayCall(null, "user", "update")).toBe(false);
  });
});

describe("full access", () => {
  it("reaches Admin and everything else its owner can", () => {
    for (const [svc, ep] of [["admin", "deactivateUser"], ["admin", "setAdmin"], ["admin", "changeRole"], ["user", "update"], ["absence", "create"], ["task", "create"], ["calendar", "create"]]) {
      expect(keyMayCall(["full"], svc, ep)).toBe(true);
    }
  });
  it("still never touches keys, passwords or sign-in links", () => {
    for (const [svc, ep] of [["calendar", "createKey"], ["calendar", "updateKey"], ["calendar", "revokeKey"], ["admin", "getInviteLink"], ["admin", "getPasswordResetLink"], ["localauth", "changePassword"], ["localauth", "signIn"]]) {
      expect(keyMayCall(["full"], svc, ep)).toBe(false);
    }
  });
});

describe("cleanScopes / keyExpiry", () => {
  it("keeps known scopes only, and needs one", () => {
    expect(cleanScopes(["bookings", "calendar", "bookings", "everything"])).toEqual(["calendar", "bookings"]);
    expect(() => cleanScopes([])).toThrow(/at least one/);
    expect(() => cleanScopes("calendar")).toThrow();
  });
  it("runs out after 7, 30 or 90 days — 30 when not said", () => {
    const now = new Date("2026-12-03T12:00:00Z");
    expect(keyExpiry(7, now).toISOString()).toBe("2026-12-10T12:00:00.000Z");
    expect(keyExpiry(undefined, now).toISOString()).toBe("2027-01-02T12:00:00.000Z");
    expect(keyExpiry(365, now).toISOString()).toBe("2027-01-02T12:00:00.000Z");
  });
});

// Every part of the hub that a login can reach checks keys: a service missing
// the check would let a key do anything its owner can there.
describe("every service checks keys", () => {
  const root = join(__dirname, "..");
  const services = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "encore.service.ts")))
    .map((d) => d.name);
  it("has the key check on every service that has signed-in endpoints", () => {
    const missing = services.filter((svc) => {
      const dir = join(root, svc);
      const hasAuthEndpoints = readdirSync(dir).filter((f) => f.endsWith(".ts"))
        .some((f) => /auth:\s*true/.test(readFileSync(join(dir, f), "utf8")));
      const conf = readFileSync(join(dir, "encore.service.ts"), "utf8");
      return hasAuthEndpoints && !conf.includes("keyScopeMiddleware");
    });
    expect(missing).toEqual([]);
  });
});
