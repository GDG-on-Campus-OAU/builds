import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { refreshAfterSubmitError } from "./events";

describe("after a refused save", () => {
  it("shows the sign-in card when the sign-in ran out", () => {
    expect(refreshAfterSubmitError(new ApiError(401, "unauthorized", "x"), "jam")).toEqual([["me"]]);
  });

  it("reloads the real state when locked, closed or on hold", () => {
    for (const status of [403, 409]) expect(refreshAfterSubmitError(new ApiError(status, "conflict", "x"), "jam")).toEqual([["submission", "jam"]]);
  });

  it("keeps the form as it is for problems the person can fix", () => {
    for (const status of [400, 429, 500]) expect(refreshAfterSubmitError(new ApiError(status, "x", "x"), "jam")).toEqual([]);
    // No answer at all: the save may have landed, so look.
    expect(refreshAfterSubmitError(new ApiError(0, "network", "x"), "jam")).toEqual([["submission", "jam"]]);
    expect(refreshAfterSubmitError(new Error("boom"), "jam")).toEqual([]);
  });
});
