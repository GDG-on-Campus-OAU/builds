import { Hono, type Context } from "hono";
import { createEventSchema, deadlineEnd, replaceTracksSchema, updateEventSchema } from "../../../shared/events";
import { getDb } from "../../db";
import type { AppEnv } from "../../env";
import { countdownOptions, renderCountdown } from "../../lib/countdown";
import { fail, readJson } from "../../lib/http";
import { logEvent } from "../../lib/log";
import { clientIp, requirePermission } from "../access/middleware";
import { createEvent, currentEventSlug, findEventBySlug, getEventDetail, listPublicEvents, replaceTracks, updateEvent } from "./service";

export const eventRoutes = new Hono<AppEnv>();

/**
 * The event row for this request's :slug, read from D1 once per request and shared by the permission
 * check and the handler (SPEED-1). Drafts are included: organizers work on them.
 */
export function eventForRequest(c: Context<AppEnv>) {
  let row = c.get("eventRow");
  if (!row) {
    row = findEventBySlug(getDb(c.env), c.req.param("slug") ?? "").then((r) => r ?? null);
    c.set("eventRow", row);
  }
  return row;
}

/** The same event, but only when participants may see it (not a draft). */
export async function visibleEventForRequest(c: Context<AppEnv>) {
  const event = await eventForRequest(c);
  return event && event.status !== "draft" ? event : null;
}

/** The event a request is about, for permission checks. */
export const eventScope = async (c: Context<AppEnv>) => (await eventForRequest(c))?.id ?? null;

const actorOf = (c: Context<AppEnv>) => ({ ...c.get("user")!, ip: clientIp(c) });

function setPublicEventCache(c: Context<AppEnv>) {
  c.header("Vary", "Cookie");
  if (c.get("user") || c.req.header("cookie")) {
    c.header("Cache-Control", "private, no-store");
  } else {
    c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  }
}

eventRoutes.get("/", async (c) => {
  c.header("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  return c.json({ ok: true, events: await listPublicEvents(getDb(c.env)) });
});

/** The event the site's home page is about. Registered before "/:slug" so "current" isn't read as a slug. */
eventRoutes.get("/current", async (c) => {
  const db = getDb(c.env);
  const slug = await currentEventSlug(db);
  const event = slug ? await getEventDetail(db, slug, c.get("user")) : null;
  if (!event) return fail(c, 404, "not_found", "There's no event running right now.");
  setPublicEventCache(c);
  return c.json({ ok: true, event });
});

eventRoutes.get("/:slug", async (c) => {
  const event = await getEventDetail(getDb(c.env), c.req.param("slug"), c.get("user"));
  if (!event) return fail(c, 404, "not_found", "We couldn't find that event.");
  setPublicEventCache(c);
  return c.json({ ok: true, event });
});

eventRoutes.post("/", requirePermission("event:create"), async (c) => {
  const input = await readJson(c, createEventSchema);
  if (!input) return fail(c, 400, "invalid_input", "Check the event details and try again.");
  const result = await createEvent(getDb(c.env), actorOf(c), input);
  if (!result.ok) return fail(c, 409, "conflict", "That event link is already taken.");
  return c.json({ ok: true, slug: result.slug }, 201);
});

eventRoutes.patch("/:slug", requirePermission("event:edit", eventScope), async (c) => {
  const input = await readJson(c, updateEventSchema);
  if (!input) return fail(c, 400, "invalid_input", "Check the event details and try again.");
  await updateEvent(getDb(c.env), actorOf(c), c.get("eventId")!, input);
  return c.json({ ok: true });
});

eventRoutes.put("/:slug/tracks", requirePermission("event:edit", eventScope), async (c) => {
  const input = await readJson(c, replaceTracksSchema);
  if (!input) return fail(c, 400, "invalid_input", "Check the tracks and try again.");
  await replaceTracks(getDb(c.env), actorOf(c), c.get("eventId")!, input.tracks);
  return c.json({ ok: true });
});

/**
 * The submission countdown as an animated GIF, for emails. Public: it shows only the event's own deadline.
 * Never cached anywhere (browsers, email image proxies, Cloudflare), so each open shows the time left right then.
 * Options (all optional): w (240-640), scale (1-3), theme=dark, labels=0, sep=0, expired=closed, bg/box/ink/accent=RRGGBB.
 */
eventRoutes.get("/:slug/countdown.gif", async (c) => {
  const event = await visibleEventForRequest(c);
  if (!event?.endsAt) return fail(c, 404, "not_found", "We couldn't find that event.");
  const options = countdownOptions((name) => c.req.query(name));
  const started = performance.now();
  const { gif } = renderCountdown(deadlineEnd(event.endsAt), Date.now(), options);
  logEvent("events", "countdown drawn", { event: event.slug, ms: Math.round(performance.now() - started), bytes: gif.length });
  return new Response(gif, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Content-Length": String(gif.length),
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, private",
      "CDN-Cache-Control": "no-store",
      Pragma: "no-cache",
      Expires: "Thu, 01 Jan 1970 00:00:00 GMT",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
