import { Hono, type Context } from "hono";
import { z } from "zod";
import { scoreSchema } from "../../../shared/judging";
import { getDb } from "../../db";
import type { AppEnv } from "../../env";
import { fail } from "../../lib/http";
import { logEvent } from "../../lib/log";
import { clientIp, requirePermission } from "../access/middleware";
import { eventForRequest, eventScope } from "../events/routes";
import { judgeView, resultsView, saveScore, setJudgingClosed, setShortlisted, type ScoreRefusal } from "./service";

/** Mounted at /api/events/:slug/judging. Judges score; organizers read results and close judging. */
export const judgingRoutes = new Hono<AppEnv>();

const actorOf = (c: Context<AppEnv>) => ({ ...c.get("user")!, ip: clientIp(c) });

const REFUSALS: Record<ScoreRefusal, { status: 403 | 404 | 409; message: string }> = {
  not_open: { status: 409, message: "Judging isn't open yet." },
  closed: { status: 409, message: "Judging is closed, so scores can't change now." },
  not_found: { status: 404, message: "That project isn't being judged." },
  own_team: { status: 403, message: "You're on this team, so you can't score it." },
};

judgingRoutes.get("/", requirePermission("project:score", eventScope), async (c) => {
  const event = (await eventForRequest(c))!;
  return c.json({ ok: true, ...(await judgeView(getDb(c.env), event, c.get("user")!.id, Date.now())) });
});

judgingRoutes.put("/:submissionId", requirePermission("project:score", eventScope), async (c) => {
  const event = (await eventForRequest(c))!;
  if (!event.rubric) return fail(c, 409, "conflict", REFUSALS.not_open.message);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 400, "invalid_input", "Give a score for every part.");
  }
  const parsed = scoreSchema(event.rubric).safeParse(body);
  if (!parsed.success) return fail(c, 400, "invalid_input", parsed.error.issues[0]?.message ?? "Give a score for every part.");

  const result = await saveScore(getDb(c.env), event, actorOf(c), c.req.param("submissionId"), parsed.data, c.get("receivedAt"));
  if (!result.ok) {
    logEvent("judging", "refused", { event: event.slug, reason: result.reason }, "warn");
    const r = REFUSALS[result.reason];
    return fail(c, r.status, r.status === 404 ? "not_found" : r.status === 403 ? "forbidden" : "conflict", r.message);
  }
  logEvent("judging", "scored", { event: event.slug });
  return c.json({ ok: true, total: result.total, updatedAt: result.updatedAt });
});

judgingRoutes.get("/results", requirePermission("judging:results", eventScope), async (c) => {
  const event = (await eventForRequest(c))!;
  return c.json({ ok: true, ...(await resultsView(getDb(c.env), event, Date.now())) });
});

const closeSchema = z.object({ closed: z.boolean() });

judgingRoutes.post("/state", requirePermission("judging:manage", eventScope), async (c) => {
  const event = (await eventForRequest(c))!;
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const parsed = closeSchema.safeParse(body);
  if (!parsed.success) return fail(c, 400, "invalid_input", "Say whether judging should be closed.");
  if (!event.rubric) return fail(c, 409, "conflict", "This event has no judging rubric yet.");
  await setJudgingClosed(getDb(c.env), event, actorOf(c), parsed.data.closed, Date.now());
  logEvent("judging", parsed.data.closed ? "closed" : "reopened", { event: event.slug });
  return c.json({ ok: true, closed: parsed.data.closed });
});

const shortlistSchema = z.object({ submissionId: z.string().min(1).max(64), shortlisted: z.boolean() });

/** Organizers put a final project on the judging shortlist or take it off. Judges only see shortlisted projects. */
judgingRoutes.post("/shortlist", requirePermission("judging:manage", eventScope), async (c) => {
  const event = (await eventForRequest(c))!;
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const parsed = shortlistSchema.safeParse(body);
  if (!parsed.success) return fail(c, 400, "invalid_input", "Pick a project and say whether it's on the shortlist.");
  const { submissionId, shortlisted } = parsed.data;
  const found = await setShortlisted(getDb(c.env), event, actorOf(c), submissionId, shortlisted, Date.now());
  if (!found) return fail(c, 404, "not_found", "That project isn't a final submission.");
  logEvent("judging", shortlisted ? "shortlisted" : "unshortlisted", { event: event.slug });
  return c.json({ ok: true, shortlisted });
});
