import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { SUBMISSION_MAX_BYTES, submissionProblem, submissionSchema } from "../../../shared/projects";
import { getDb } from "../../db";
import type { AppEnv } from "../../env";
import { runInBackground } from "../../lib/background";
import { judgingTabName, readSheetsConfig, spreadsheetUrl, syncJudgingSheet } from "../../lib/googleSheets";
import { fail } from "../../lib/http";
import { readUploadedImage, safeImageHeaders } from "../../lib/images";
import { logEvent } from "../../lib/log";
import { createZipStream } from "../../lib/zip";
import { clientIp, requirePermission } from "../access/middleware";
import { can, writeAudit } from "../access/service";
import { requireUser } from "../auth/middleware";
import { eventScope, visibleEventForRequest } from "../events/routes";
import {
  buildEventExportEntries,
  getMySubmission,
  listJudgingSheetRows,
  listSubmissions,
  listTeamsOverview,
  readMyScreenshot,
  readSubmissionScreenshot,
  upsertSubmission,
  type Refusal,
} from "./service";

/** Mounted at /api/events/:slug/submission. */
export const projectRoutes = new Hono<AppEnv>();

const BAD_SCREENSHOT = "Add a project screenshot as a valid PNG or JPG image under 1 MB.";

const submissionBodyLimit = bodyLimit({
  maxSize: SUBMISSION_MAX_BYTES + 64 * 1024,
  onError: (c) => fail(c, 413, "invalid_input", BAD_SCREENSHOT),
});

const finalizeField = z.enum(["true", "false"]).optional();

const REFUSALS: Record<Refusal, { status: 400 | 403 | 409; code: "invalid_input" | "forbidden" | "conflict"; message: string }> = {
  not_in_team: { status: 403, code: "forbidden", message: "Join or create a team before submitting a project." },
  team_not_full: { status: 403, code: "forbidden", message: "Your team must be full before you can submit a project." },
  submissions_closed: { status: 403, code: "forbidden", message: "Submissions are closed for this event." },
  screenshot_required: { status: 400, code: "invalid_input", message: BAD_SCREENSHOT },
  already_finalized: { status: 409, code: "conflict", message: "Your team's final submission is locked and can no longer be edited." },
  team_on_hold: {
    status: 409,
    code: "conflict",
    message: "A teammate's signup screenshot was rejected. Final submission opens again once they upload a new one. You can still save a draft.",
  },
};

async function readForm(c: Context) {
  try {
    return await c.req.parseBody();
  } catch {
    return null;
  }
}

const loadEvent = visibleEventForRequest;

const NO_EVENT = "We couldn't find that event.";

function serveImage(obj: R2ObjectBody): Response {
  return new Response(obj.body, {
    status: 200,
    headers: safeImageHeaders(obj.httpMetadata?.contentType ?? "application/octet-stream"),
  });
}

projectRoutes.use("*", requireUser);

projectRoutes.get("/", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const data = await getMySubmission(getDb(c.env), event, c.get("user")!);
  return c.json({ ok: true, ...data });
});

projectRoutes.post("/", submissionBodyLimit, async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const form = await readForm(c);
  const parsed = submissionSchema.safeParse(form ?? {});
  if (!parsed.success) {
    // Only the field's name is logged, never what the team typed.
    const problem = submissionProblem(parsed.error);
    logEvent("projects", "invalid_submission", { event: event.slug, field: problem.field }, "warn");
    return fail(c, 400, "invalid_input", problem.message);
  }

  const finalizeParsed = finalizeField.safeParse(form?.finalize);
  if (!finalizeParsed.success) return fail(c, 400, "invalid_input", "Check your project details and links, then try again.");
  const finalize = finalizeParsed.data === "true";

  const rawFile = form?.screenshot;
  const hasFile = rawFile instanceof File && rawFile.size > 0;
  const screenshot = hasFile ? await readUploadedImage(rawFile, SUBMISSION_MAX_BYTES) : null;
  if (hasFile && !screenshot) return fail(c, 400, "invalid_input", BAD_SCREENSHOT);

  const result = await upsertSubmission(
    getDb(c.env),
    c.env.PROOFS,
    event,
    c.get("user")!,
    parsed.data,
    screenshot,
    finalize,
    (staleKey) => runInBackground(c, "projects", () => c.env.PROOFS.delete(staleKey)),
  );
  if (!result.ok) {
    const r = REFUSALS[result.reason];
    return fail(c, r.status, r.code, r.message);
  }
  logEvent("projects", finalize ? "finalized" : result.value.created ? "draft_saved" : "draft_updated", { event: event.slug });
  const sheetsConfig = finalize ? readSheetsConfig(c.env) : null;
  if (sheetsConfig) {
    const partnerName = event.partnerSignup?.name ?? "Partner";
    runInBackground(c, "sheets", async () => {
      const rows = await listJudgingSheetRows(getDb(c.env), event.id);
      const config = { ...sheetsConfig, tabName: judgingTabName(sheetsConfig.tabName, event.slug) };
      const synced = await syncJudgingSheet(config, partnerName, rows);
      logEvent("sheets", "auto_synced", { event: event.slug, synced: synced.synced, added: synced.added, updated: synced.updated });
    });
  }
  return c.json({ ok: true, submission: result.value.submission }, result.value.created ? 201 : 200);
});

projectRoutes.get("/screenshot", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const obj = await readMyScreenshot(getDb(c.env), c.env.PROOFS, event.id, c.get("user")!);
  if (!obj) return fail(c, 404, "not_found", "No project screenshot uploaded yet.");
  return serveImage(obj);
});

projectRoutes.get("/all", requirePermission("registration:read", eventScope), async (c) => {
  const list = await listSubmissions(getDb(c.env), c.get("eventId")!);
  return c.json({ ok: true, submissions: list });
});

projectRoutes.get("/teams", requirePermission("registration:read", eventScope), async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const db = getDb(c.env);
  const canViewAll = await can(db, c.get("user")!, "role:grant_admin", null);
  c.header("Cache-Control", "private, no-store");
  return c.json({ ok: true, ...(await listTeamsOverview(db, event, { onlySubmitted: !canViewAll })) });
});

projectRoutes.get("/sheets", requirePermission("registration:export", eventScope), async (c) => {
  const cfg = readSheetsConfig(c.env);
  c.header("Cache-Control", "private, no-store");
  return c.json({ ok: true, configured: Boolean(cfg), sheetUrl: cfg ? spreadsheetUrl(cfg.spreadsheetId) : null });
});

projectRoutes.get("/export.zip", requirePermission("registration:export", eventScope), async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const db = getDb(c.env);
  const canViewAll = await can(db, c.get("user")!, "role:grant_admin", null);
  const onlySubmitted = !canViewAll || c.req.query("scope") === "submitted";
  await writeAudit(
    db,
    { id: c.get("user")!.id, ip: clientIp(c) },
    "export.zip",
    event.id,
    { type: "event", id: event.id },
    { scope: onlySubmitted ? "submitted" : "all" },
  );
  const stream = createZipStream(buildEventExportEntries(db, c.env.PROOFS, event, { onlySubmitted }));
  const filename = `${event.slug}-${onlySubmitted ? "submitted" : "all"}-export.zip`;
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

projectRoutes.get("/:id/screenshot", requirePermission("registration:read", eventScope), async (c) => {
  const obj = await readSubmissionScreenshot(getDb(c.env), c.env.PROOFS, c.get("eventId")!, c.req.param("id"));
  if (!obj) return fail(c, 404, "not_found", "We couldn't find that screenshot.");
  return serveImage(obj);
});
