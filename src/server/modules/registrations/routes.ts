import { deadlineEnd } from "../../../shared/events";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { BULK_EMAILS, createTeamSchema, deadlineEmailSchema, joinTeamSchema, type BulkEmail, PROOF_MAX_BYTES, registerSchema, registrationProblem, reviewProofSchema } from "../../../shared/registrations";
import { getDb } from "../../db";
import type { AppEnv } from "../../env";
import { fail, readJson } from "../../lib/http";
import { safeImageHeaders } from "../../lib/images";
import { logEvent } from "../../lib/log";
import { clientIp, requirePermission } from "../access/middleware";
import { writeAudit } from "../access/service";
import { requireUser } from "../auth/middleware";
import { eventScope, visibleEventForRequest } from "../events/routes";
import { runInBackground } from "../../lib/background";
import { EmailSendError, isEmailConfigured, MAX_BATCH, sendEmails } from "../../lib/email";
import { cheerEmail, deadlineEmail, lastDayEmail, proofRejectedEmails, registeredEmail, registeredEmailKey, type EmailEvent } from "./emails";
import {
  createTeam,
  bulkEmailAction,
  DEADLINE_EMAIL_COOLDOWN_MS,
  deadlineEmailSentSince,
  deadlineRecipients,
  exportCsv,
  getInvitePreview,
  getMyRegistration,
  getStats,
  joinTeam,
  leaveTeam,
  listParticipants,
  readProofFor,
  rejectionRecipients,
  register,
  replaceProof,
  reviewProof,
  type Refusal,
} from "./service";
import { readProof } from "./proofs";

/** Mounted at /api/events/:slug/registration. */
export const registrationRoutes = new Hono<AppEnv>();

const REFUSALS: Record<Refusal, { status: 400 | 403 | 404 | 409; message: string }> = {
  registration_closed: { status: 403, message: "Registration isn't open right now." },
  already_registered: { status: 409, message: "You're already registered for this event." },
  partner_email_taken: { status: 409, message: "Someone already registered with that email. Use the email you signed up with." },
  not_registered: { status: 403, message: "Register for the event first." },
  already_in_team: { status: 409, message: "You're already in a team. Leave it first to join another." },
  team_name_taken: { status: 409, message: "That team name is taken. Try another." },
  team_not_found: { status: 404, message: "That invite link doesn't work. Ask your team leader for a new one." },
  team_full: { status: 409, message: "This invite link has expired. That team is already full." },
  not_in_team: { status: 400, message: "You're not in a team." },
  leader_has_members: { status: 409, message: "Your teammates need to leave before you can leave as leader." },
  proof_already_approved: { status: 409, message: "Your screenshot is already approved." },
  participant_not_found: { status: 404, message: "We couldn't find that person." },
  proof_required: { status: 400, message: "Add a screenshot of your account as a valid PNG or JPG image under 1 MB." },
  team_locked: { status: 409, message: "This team's project is final, so the team can't change anymore." },
  proof_changed: { status: 409, message: "They uploaded a new screenshot. Look at the new one, then decide." },
  own_proof: { status: 403, message: "Another organizer has to review your own screenshot." },
  uploads_closed: { status: 403, message: "The hackathon has ended, so screenshots can't change now." },
};

const BAD_PROOF = "Add a screenshot of your account as a valid PNG or JPG image under 1 MB.";

/** Forms with a screenshot are bigger than the API's normal limit, so these routes set their own. */
const proofBodyLimit = bodyLimit({
  maxSize: PROOF_MAX_BYTES + 64 * 1024,
  onError: (c) => fail(c, 413, "invalid_input", BAD_PROOF),
});

async function readForm(c: Context) {
  try {
    return await c.req.parseBody();
  } catch {
    return null;
  }
}

function refuse(c: Context, reason: Refusal) {
  const r = REFUSALS[reason];
  const code = r.status === 404 ? "not_found" : r.status === 409 ? "conflict" : r.status === 403 ? "forbidden" : "invalid_input";
  return fail(c, r.status, code, r.message);
}

const loadEvent = visibleEventForRequest;

/** Site and event details every email uses. Links come from BETTER_AUTH_URL only (SEC-5, SEC-14). */
function emailEvent(c: Context<AppEnv>, event: { name: string; content: { hostName: string; ogImagePath: string | null } }): EmailEvent {
  const site = c.env.BETTER_AUTH_URL.replace(/\/+$/, "");
  return {
    siteUrl: site,
    eventName: event.name,
    hostName: event.content.hostName,
    imageUrl: event.content.ogImagePath ? `${site}${event.content.ogImagePath}` : null,
  };
}

const NO_EVENT = "We couldn't find that event.";

registrationRoutes.get("/stats", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  c.header("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
  return c.json({ ok: true, stats: await getStats(getDb(c.env), event) });
});

registrationRoutes.use("*", requireUser);

registrationRoutes.get("/", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  return c.json({ ok: true, registration: await getMyRegistration(getDb(c.env), event, c.get("user")!) });
});

registrationRoutes.post("/", proofBodyLimit, async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const form = await readForm(c);
  if (!form) return fail(c, 400, "invalid_input", "Your form didn't reach us in full. Check your connection and try again.");
  const input = registerSchema.safeParse(form);
  if (!input.success) {
    // Only the field's name is logged, never what the person typed.
    const problem = registrationProblem(input.error);
    logEvent("registrations", "invalid_registration", { event: event.slug, field: problem.field }, "warn");
    return fail(c, 400, "invalid_input", problem.message);
  }
  const proof = await readProof(form.proof);
  const result = await register(getDb(c.env), c.env.PROOFS, event, c.get("user")!, input.data, proof);
  if (!result.ok) return refuse(c, result.reason);
  logEvent("registrations", "registered", { event: event.slug });
  const person = c.get("user")!;
  const welcome = registeredEmail({
    ...emailEvent(c, event),
    community: event.content.community ?? null,
    person: { name: input.data.fullName, email: person.email },
  });
  runInBackground(c, "email", () => sendEmails(c.env, [welcome], registeredEmailKey(event.id, person.id)));
  return c.json({ ok: true }, 201);
});

registrationRoutes.post("/proof", proofBodyLimit, async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const form = await readForm(c);
  if (!form) return fail(c, 400, "invalid_input", "Your form didn't reach us in full. Check your connection and try again.");
  const proof = await readProof(form.proof);
  if (!proof) return fail(c, 400, "invalid_input", BAD_PROOF);
  const result = await replaceProof(getDb(c.env), c.env.PROOFS, event, c.get("user")!, proof, c.get("receivedAt"));
  if (!result.ok) return refuse(c, result.reason);
  return c.json({ ok: true });
});

registrationRoutes.post("/team", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const input = await readJson(c, createTeamSchema);
  if (!input) return fail(c, 400, "invalid_input", "Team names are 2 to 40 characters.");
  const result = await createTeam(getDb(c.env), event, c.get("user")!, input.name);
  if (!result.ok) return refuse(c, result.reason);
  return c.json({ ok: true }, 201);
});

registrationRoutes.get("/invite/:code", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const code = joinTeamSchema.safeParse({ code: c.req.param("code") });
  const preview = code.success ? await getInvitePreview(getDb(c.env), event, code.data.code) : null;
  if (!preview) return refuse(c, "team_not_found");
  return c.json({ ok: true, invite: preview });
});

registrationRoutes.post("/join", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const input = await readJson(c, joinTeamSchema);
  if (!input) return refuse(c, "team_not_found");
  const result = await joinTeam(getDb(c.env), event, c.get("user")!, input.code);
  if (!result.ok) return refuse(c, result.reason);
  return c.json({ ok: true, teamName: result.value });
});

registrationRoutes.post("/leave", async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const result = await leaveTeam(getDb(c.env), event, c.get("user")!, (key) =>
    runInBackground(c, "registrations", () => c.env.PROOFS.delete(key)),
  );
  if (!result.ok) return refuse(c, result.reason);
  return c.json({ ok: true });
});

registrationRoutes.get("/participants", requirePermission("registration:read", eventScope), async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  c.header("Cache-Control", "private, no-store");
  return c.json({ ok: true, participants: await listParticipants(getDb(c.env), event) });
});

registrationRoutes.get("/export.csv", requirePermission("registration:export", eventScope), async (c) => {
  const db = getDb(c.env);
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const csv = await exportCsv(db, event);
  // Exports hold personal data, so every download is on the record.
  await writeAudit(db, { id: c.get("user")!.id, ip: clientIp(c) }, "registration.export", event.id, { type: "event", id: event.id });
  logEvent("registrations", "exported", { event: event.slug });
  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${event.slug}-registrations.csv"`,
    "Cache-Control": "no-store",
  });
});

registrationRoutes.get("/proofs/:participantId", requirePermission("proof:review", eventScope), async (c) => {
  const db = getDb(c.env);
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const object = await readProofFor(db, c.env.PROOFS, event, c.req.param("participantId"), c.req.query("v"));
  if (!object) return refuse(c, "participant_not_found");
  return new Response(object.body, { status: 200, headers: safeImageHeaders(object.httpMetadata?.contentType ?? "application/octet-stream") });
});

registrationRoutes.post("/proofs/:participantId/review", requirePermission("proof:review", eventScope), async (c) => {
  const db = getDb(c.env);
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const reviewer = { ...c.get("user")!, ip: clientIp(c) };
  const input = await readJson(c, reviewProofSchema);
  if (!input) return fail(c, 400, "invalid_input", "Choose approve or reject.");
  const participantId = c.req.param("participantId");
  const result = await reviewProof(db, event, reviewer, participantId, input.status, input.proofVersion);
  if (!result.ok) return refuse(c, result.reason);
  logEvent("registrations", "proof reviewed", { event: event.slug, status: input.status, reopened: result.value.reopened });
  // After the deadline the person can't fix it any more, so an email asking them to would only mislead.
  if (input.status === "rejected" && result.value.fixable) {
    // After the response, so a slow mail service never slows the review. The key stops a second click re-sending.
    runInBackground(c, "email", async () => {
      const people = await rejectionRecipients(db, event, participantId);
      if (!people) return;
      const emails = proofRejectedEmails({
        ...emailEvent(c, event),
        partner: event.partnerSignup,
        ...people,
        reopened: result.value.reopened,
      });
      await sendEmails(c.env, emails, `proof-rejected/${participantId}/${input.proofVersion ?? "none"}`);
    });
  }
  return c.json({ ok: true });
});

type EventRow = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;

/** Builds one bulk email for a person: the deadline countdown, the keep-building nudge or the last-day reminder. */
function bulkMessage(c: Context<AppEnv>, event: EventRow & { endsAt: Date }, kind: BulkEmail, now: Date) {
  // The end of the deadline minute, like submissions (SEC-16), so "hours left" matches what the site accepts.
  const base = { ...emailEvent(c, event), slug: event.slug, deadline: new Date(deadlineEnd(event.endsAt)), now };
  if (kind === "deadline") return (person: { name: string; email: string }) => deadlineEmail({ ...base, person });
  const item = event.content.schedule.find((s) => /winner/i.test(s.title));
  const winners = item ? { title: item.title, at: new Date(item.at), url: item.url } : null;
  const partnerName = event.partnerSignup?.name ?? null;
  const build = kind === "lastday" ? lastDayEmail : cheerEmail;
  return (person: { name: string; email: string }) => build({ ...base, partnerName, winners, person });
}

/** A bulk email as the person asking would get it, to check it before sending. `?kind=cheer` for the nudge, `?kind=lastday` for the last-day reminder. */
registrationRoutes.get("/deadline-email/preview", requirePermission("email:send", eventScope), async (c) => {
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  if (!event.endsAt) return fail(c, 409, "conflict", "This event has no deadline yet.");
  const kind: BulkEmail = BULK_EMAILS.find((k) => k === c.req.query("kind")) ?? "deadline";
  const message = bulkMessage(c, { ...event, endsAt: event.endsAt }, kind, new Date())(c.get("user")!);
  c.header("Cache-Control", "no-store");
  return c.html(message.html);
});

/**
 * Emails everyone registered, or with `test` only to the person asking. Super admins only. Each kind can go out
 * once every 12 hours. Sent while the request waits, so the admin sees whether it worked. Batches of 100 with a
 * key per batch and hour, so retrying a half-sent run within the hour skips the people who already got it.
 */
registrationRoutes.post("/deadline-email", requirePermission("email:send", eventScope), async (c) => {
  const db = getDb(c.env);
  const event = await loadEvent(c);
  if (!event) return fail(c, 404, "not_found", NO_EVENT);
  const input = await readJson(c, deadlineEmailSchema);
  if (!input) return fail(c, 400, "invalid_input", "That request doesn't look right.");
  const now = new Date();
  if (!event.endsAt || deadlineEnd(event.endsAt) <= now.getTime()) {
    return fail(c, 409, "conflict", "The deadline has passed, so there's nothing to count down to.");
  }
  if (!isEmailConfigured(c.env)) return fail(c, 503, "server_error", "Email isn't set up on this site yet.");

  const me = c.get("user")!;
  const build = bulkMessage(c, { ...event, endsAt: event.endsAt }, input.kind, now);
  if (input.test) {
    try {
      await sendEmails(c.env, [build(me)], `${input.kind}-test/${event.id}/${me.id}/${now.getTime()}`);
    } catch (err) {
      logEvent("registrations", "bulk email failed", { event: event.slug, kind: input.kind, test: true, status: err instanceof EmailSendError ? err.status : null }, "warn");
      return fail(c, 502, "server_error", "The test email didn't send. Try again in a minute.");
    }
    return c.json({ ok: true, sent: 1 });
  }

  const action = bulkEmailAction(input.kind);
  if (await deadlineEmailSentSince(db, event.id, new Date(now.getTime() - DEADLINE_EMAIL_COOLDOWN_MS), action)) {
    return fail(c, 409, "conflict", "This email already went out in the last 12 hours.");
  }
  const people = await deadlineRecipients(db, event.id);
  const hour = now.toISOString().slice(0, 13);
  let sent = 0;
  try {
    for (let i = 0; i < people.length; i += MAX_BATCH) {
      const batch = people.slice(i, i + MAX_BATCH).map(build);
      await sendEmails(c.env, batch, `${input.kind}/${event.id}/${hour}/${i / MAX_BATCH}`);
      sent += batch.length;
    }
  } catch (err) {
    logEvent("registrations", "bulk email failed", { event: event.slug, kind: input.kind, sent, total: people.length, status: err instanceof EmailSendError ? err.status : null }, "warn");
    return fail(c, 502, "server_error", `${sent} of ${people.length} sent. Try again in a minute; people who already got it won't get it twice.`);
  }
  await writeAudit(db, { id: me.id, ip: clientIp(c) }, action, event.id, { type: "event", id: event.id }, { count: sent });
  logEvent("registrations", "bulk email sent", { event: event.slug, kind: input.kind, count: sent });
  return c.json({ ok: true, sent });
});
