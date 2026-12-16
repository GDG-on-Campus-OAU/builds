import { describe, expect, it } from "vitest";
import { beatDeadline, deadlineEnd, UPLOAD_GRACE_MS } from "./events";

// Tonight's deadline as stored: 16 Dec 23:59 Lagos (UTC+1).
const ENDS = new Date("2026-12-16T22:59:00.000Z");
const at = (iso: string) => Date.parse(iso);

describe("the submission deadline", () => {
  it("lets the whole of 11:59 pm count, as the site says", () => {
    expect(deadlineEnd(ENDS)).toBe(at("2026-12-16T22:59:59.999Z"));
    expect(beatDeadline(ENDS, at("2026-12-16T22:59:30.000Z"), at("2026-12-16T22:59:31.000Z"))).toBe(true);
    expect(beatDeadline(ENDS, at("2026-12-16T23:00:00.000Z"), at("2026-12-16T23:00:00.500Z"))).toBe(false);
  });

  it("takes a deadline with seconds exactly", () => {
    const exact = new Date("2026-12-16T22:59:30.000Z");
    expect(deadlineEnd(exact)).toBe(exact.getTime());
  });

  it("gives an upload that started in time 5 minutes to finish, and no more", () => {
    const end = deadlineEnd(ENDS);
    expect(beatDeadline(ENDS, end - 5_000, end + UPLOAD_GRACE_MS)).toBe(true);
    expect(beatDeadline(ENDS, end - 5_000, end + UPLOAD_GRACE_MS + 1)).toBe(false);
  });

  it("is always open without a deadline", () => {
    expect(beatDeadline(null, Date.now())).toBe(true);
  });
});
