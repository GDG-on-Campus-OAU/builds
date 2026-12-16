import { describe, expect, it } from "vitest";
import { tapGuard } from "./tapGuard";

describe("tap guard", () => {
  it("lets one tap through until the send ends", () => {
    const guard = tapGuard();
    expect([guard.start(), guard.start(), guard.start()]).toEqual([true, false, false]);
    guard.end();
    expect(guard.start()).toBe(true);
  });
});
