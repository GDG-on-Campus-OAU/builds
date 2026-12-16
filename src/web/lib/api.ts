/**
 * Every call to our API goes through here, so errors are masked and consistent everywhere.
 * Never surfaces raw provider, Cloudflare, Drizzle, Better Auth, or browser runtime error strings.
 */

import { UPLOAD_GRACE_MS } from "../../shared/events";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const FALLBACK = "Something went wrong. Try again in a moment.";
const RATE_LIMIT = "Too many requests right now. Wait a moment and try again.";
const UNAVAILABLE = "Our service is busy right now. Try again in a moment.";

/** Blocks accidental leakage of provider/runtime words even if a server error slipped through. */
const INTERNAL_LEAK = /cloudflare|wrangler|d1_error|sqlite|drizzle|better-auth|workers|r2bucket|stack|syntaxerror|typeerror|econn|enotfound/i;

function maskMessage(status: number, raw: unknown): string {
  if (status === 429) return RATE_LIMIT;
  if (status >= 500) return UNAVAILABLE;
  if (typeof raw !== "string") return FALLBACK;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240 || INTERNAL_LEAK.test(trimmed)) return FALLBACK;
  return trimmed;
}

/** Always use this when showing an unknown query/mutation error to the user. */
export function safeErrorMessage(error: unknown, fallback = FALLBACK): string {
  if (error instanceof ApiError) return maskMessage(error.status, error.message);
  return fallback;
}

const TOO_SLOW = "The upload is taking too long. Check your connection and try again.";

/** Long enough for a 1 MB screenshot on slow 2G (about 4 KB/s), short enough that a dead connection gives up.
 * A minute longer than the server's grace for an upload that started before the deadline, so near the deadline the
 * server's own answer ("you pressed in time...") reaches the person instead of a browser timeout. */
export const UPLOAD_TIMEOUT_MS = UPLOAD_GRACE_MS + 60_000;

export type ApiInit = RequestInit & {
  /** Gives up after this long, so a dropped phone connection doesn't leave the button spinning for minutes.
   * Every upload (a FormData body) gets UPLOAD_TIMEOUT_MS unless it says otherwise. */
  timeoutMs?: number;
};

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { timeoutMs = init.body instanceof FormData ? UPLOAD_TIMEOUT_MS : undefined, ...rest } = init;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        credentials: "same-origin",
        ...rest,
        signal: controller?.signal ?? rest.signal,
        // A FormData body sets its own multipart content type.
        headers: rest.body instanceof FormData ? rest.headers : { "content-type": "application/json", ...rest.headers },
      });
    } catch {
      if (controller?.signal.aborted) {
        throw new ApiError(0, "timeout", rest.body instanceof FormData ? TOO_SLOW : "This is taking too long. Check your connection and try again.");
      }
      throw new ApiError(0, "network", "You seem to be offline. Check your connection.");
    }
    // The server answered: from here, a slow read of a short reply must not turn a save that worked into an error.
    if (timer) clearTimeout(timer);
    const contentType = res.headers.get("content-type") ?? "";
    const body = contentType.includes("application/json")
      ? ((await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: string } | null)
      : null;
    if (!res.ok || !body?.ok) {
      throw new ApiError(res.status, body?.error ?? "server_error", maskMessage(res.status, body?.message));
    }
    return body as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
