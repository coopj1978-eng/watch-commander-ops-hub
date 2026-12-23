import { describe, expect, it } from "vitest";
import { APIError, ErrCode } from "~backend/client";
import { saidSignedOut } from "./signedOut";
import { OFFLINE_MESSAGE } from "./friendlyFetch";

const refusal = (status: number, code = ErrCode.Unauthenticated) => new APIError(status, { code, message: "no" });

describe("saidSignedOut", () => {
  it("is true when the hub refuses the login", () => {
    expect(saidSignedOut(refusal(401))).toBe(true);
    expect(saidSignedOut(refusal(403, ErrCode.PermissionDenied))).toBe(true);
    expect(saidSignedOut(refusal(404, ErrCode.NotFound))).toBe(true);
  });

  it("is false when the hub didn't answer, or is restarting or busy", () => {
    expect(saidSignedOut(new Error(OFFLINE_MESSAGE))).toBe(false);
    expect(saidSignedOut(refusal(500, ErrCode.Internal))).toBe(false);
    expect(saidSignedOut(refusal(503, ErrCode.Unavailable))).toBe(false);
    expect(saidSignedOut(refusal(429, ErrCode.ResourceExhausted))).toBe(false);
  });
});
