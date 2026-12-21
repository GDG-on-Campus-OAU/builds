import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv } from "../env";
import { fail, sameOrigin } from "../lib/http";
import { currentRequestId, logServerError, requestId, timing } from "../lib/log";
import { rateLimit } from "../lib/rateLimit";
import { loadSession, requireUser } from "../modules/auth/middleware";
import { meRoutes, staffRoutes, type EventLookup } from "../modules/access/routes";
import { authRoutes } from "../modules/auth/routes";
import { getDb } from "../db";
import { eventRoutes, eventScope } from "../modules/events/routes";
import { slugsForIds } from "../modules/events/service";
import { judgingRoutes } from "../modules/judging/routes";
import { projectRoutes } from "../modules/projects/routes";
import { registrationRoutes } from "../modules/registrations/routes";

/** The last line of defence: an error no route handled never reaches the person as raw text. */
export function maskUnhandledError(err: Error, c: Context) {
  logServerError("api", "unhandled error", err, { method: c.req.method, path: c.req.path });
  return c.json(
    { ok: false, error: "server_error", message: "Something went wrong. Try again in a moment.", ref: currentRequestId() },
    500,
  );
}

/**
 * Deny by default: every API route needs a signed-in person unless it is listed here.
 * A new route stays private until someone adds it on purpose.
 */
const PUBLIC_ROUTES: ReadonlyArray<{ method: string; path: RegExp }> = [
  { method: "GET", path: /^\/api\/health$/ },
  { method: "GET", path: /^\/api\/me$/ },
  // Better Auth guards its own routes (state, PKCE, origin checks).
  { method: "*", path: /^\/api\/auth(\/|$)/ },
  { method: "GET", path: /^\/api\/events(\/[^/]+)?\/?$/ },
  { method: "GET", path: /^\/api\/events\/[^/]+\/registration\/stats$/ },
  { method: "GET", path: /^\/api\/events\/[^/]+\/judging\/leaderboard$/ },
  { method: "GET", path: /^\/api\/events\/[^/]+\/countdown\.gif$/ },
];

export function isPublicRoute(method: string, path: string): boolean {
  return PUBLIC_ROUTES.some((r) => (r.method === "*" || r.method === method) && r.path.test(path));
}

/** Public reads that never look at who is asking, so they skip the session lookup (one less D1 query). */
const SESSIONLESS: ReadonlyArray<RegExp> = [
  /^\/api\/health$/,
  /^\/api\/events\/?$/,
  /^\/api\/events\/[^/]+\/registration\/stats$/,
  /^\/api\/events\/[^/]+\/judging\/leaderboard$/,
  /^\/api\/events\/[^/]+\/countdown\.gif$/,
];

export const api = new Hono<AppEnv>().basePath("/api");

// First, before anything reads the body: a deadline counts from when the request arrived (SEC-16).
api.use("*", (c, next) => {
  c.set("receivedAt", Date.now());
  return next();
});
api.use("*", requestId);
api.use("*", timing);
/**
 * The countdown image is shown inside emails, on other sites, so it may be loaded cross-origin. Registered before
 * secureHeaders so it runs after it on the way out and replaces its same-origin default for this one public image.
 */
api.use("/events/:slug/countdown.gif", async (c, next) => {
  await next();
  c.res.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
});
api.use("*", secureHeaders());
/** API answers are private by default. A route that is safe to cache says so itself. */
api.use("*", async (c, next) => {
  await next();
  if (c.res.headers.has("Cache-Control")) return;
  try {
    c.res.headers.set("Cache-Control", "no-store");
  } catch {
    // Some responses (like ones passed through from Better Auth) have locked headers.
    const res = new Response(c.res.body, c.res);
    res.headers.set("Cache-Control", "no-store");
    c.res = res;
  }
});
const defaultBodyLimit = bodyLimit({
  maxSize: 256 * 1024,
  onError: (c) => fail(c, 413, "invalid_input", "That request is too large."),
});
/** Forms with screenshot uploads set their own, larger limit in their module routes. */
const IMAGE_UPLOADS = /^\/api\/events\/[^/]+\/(registration(\/proof)?|submission)$/;
api.use("*", (c, next) => (c.req.method === "POST" && IMAGE_UPLOADS.test(c.req.path) ? next() : defaultBodyLimit(c, next)));
api.use("*", sameOrigin);
api.onError(maskUnhandledError);
api.notFound((c) => fail(c, 404, "not_found", "That page isn't here."));

api.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/auth") || (c.req.method === "GET" && SESSIONLESS.some((r) => r.test(c.req.path)))) {
    c.set("user", null);
    return next();
  }
  return loadSession(c, next);
});
api.use("*", rateLimit);
api.use("*", async (c, next) => {
  if (c.req.method === "OPTIONS" || isPublicRoute(c.req.method, c.req.path)) return next();
  return requireUser(c, next);
});

api.get("/health", (c) => c.json({ ok: true, service: "gdg-builds" }));
api.route("/auth", authRoutes);
/** Access must not import events (that would be a cycle), so the entry hands it these two lookups. */
const eventLookup: EventLookup = { idFromSlug: eventScope, slugsFor: (c, ids) => slugsForIds(getDb(c.env), ids) };

api.route("/me", meRoutes(eventLookup));
api.route("/events/:slug/staff", staffRoutes(eventLookup));
api.route("/events/:slug/registration", registrationRoutes);
api.route("/events/:slug/submission", projectRoutes);
api.route("/events/:slug/judging", judgingRoutes);
api.route("/events", eventRoutes);
