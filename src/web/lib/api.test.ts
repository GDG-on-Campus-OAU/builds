import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";

/** A connection that never answers, like a phone that lost signal mid-upload. */
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("api", () => {
  it("gives up on a dead upload with a plain message", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const err = await api("/x", { method: "POST", body: new FormData(), timeoutMs: 20 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("timeout");
    expect((err as ApiError).message).toBe("The upload is taking too long. Check your connection and try again.");
  });

  it("gives up on a stalled page load without calling it an upload", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const err = await api("/x", { timeoutMs: 20 }).catch((e: unknown) => e);
    expect((err as ApiError).code).toBe("timeout");
    expect((err as ApiError).message).toBe("This is taking too long. Check your connection and try again.");
  });

  it("gives every FormData upload a time limit by default", async () => {
    const fetch = hangingFetch();
    vi.stubGlobal("fetch", fetch);
    void api("/x", { method: "POST", body: new FormData() }).catch(() => undefined);
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    void api("/y");
    expect(fetch.mock.calls[1]?.[1]?.signal).toBeUndefined();
  });

  it("still says offline when the network fails outright", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const err = (await api("/x").catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe("network");
  });
});
