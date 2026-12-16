import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { uploadNearDeadline } from "./uploadHelp";

// 23:59 Lagos on 16 Dec 2026, stored to the minute, so it lasts until 23:59:59.999.
const ENDS = "2026-12-16T22:59:00.000Z";
const at = (iso: string) => Date.parse(iso);

describe("upload help near the deadline", () => {
  it("speaks up for an upload with no answer from 10 minutes before, through the whole last minute and after", () => {
    for (const code of ["network", "timeout"]) {
      const err = new ApiError(0, code, "x");
      expect(uploadNearDeadline(err, ENDS, at("2026-12-16T22:49:00.000Z"))).toBeNull();
      const inLastMinute = uploadNearDeadline(err, ENDS, at("2026-12-16T22:59:20.000Z"));
      expect(inLastMinute).toMatch(/or earlier, try again now/);
      expect(uploadNearDeadline(err, ENDS, at("2026-12-16T23:03:00.000Z"))).toMatch(/WhatsApp group/);
    }
  });

  it("leaves real answers from the server alone", () => {
    expect(uploadNearDeadline(new ApiError(403, "forbidden", "Submissions are closed."), ENDS, at("2026-12-16T23:03:00.000Z"))).toBeNull();
    expect(uploadNearDeadline(new ApiError(0, "network", "x"), null)).toBeNull();
  });
});
