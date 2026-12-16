import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";
import type { AppEnv } from "../env";

export type ErrorCode =
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "changed"
  | "bad_origin"
  | "rate_limited"
  | "server_error";

export function fail(c: Context, status: ContentfulStatusCode, error: ErrorCode, message: string) {
  return c.json({ ok: false as const, error, message }, status);
}

/** Reads and checks a JSON body. Returns null (and the caller answers 400) when it doesn't fit. */
export async function readJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return null;
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Writes must come from our own site. The allowed origin comes from config, never from the
 * request (a Host header can be anything).
 */
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!UNSAFE_METHODS.has(c.req.method)) return next();
  const origin = c.req.header("origin");
  const allowed = new URL(c.env.BETTER_AUTH_URL).origin;
  if (origin !== allowed) return fail(c, 403, "bad_origin", "This request came from somewhere we don't trust.");
  return next();
};
