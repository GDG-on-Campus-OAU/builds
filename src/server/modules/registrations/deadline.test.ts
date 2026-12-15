import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { actor, bucket, db, details, giveRole, makeEvent, makeUser, pngProof } from "../../../../test/helpers";
import { isPublicRoute } from "../../api";
import type { Bindings } from "../../env";
import { writeAudit } from "../access/service";
import { session } from "../auth/schema";
import type { SubmissionInput } from "../../../shared/projects";
import { upsertSubmission } from "../projects/service";
import { cheerEmail, deadlineEmail, lastDayEmail } from "./emails";
import { bulkEmailAction, createTeam, DEADLINE_EMAIL_ACTION, deadlineEmailSentSince, deadlineRecipients, getMyRegistration, joinTeam, register } from "./service";

const ORIGIN = "http://localhost:5173";
const DAY = 86_400_000;

async function cookieFor(userId: string): Promise<string> {
  const token = crypto.randomUUID().replaceAll("-", "");
  await db().insert(session).values({ id: crypto.randomUUID(), token, userId, expiresAt: new Date(Date.now() + DAY) });
  const secret = (env as unknown as Bindings).BETTER_AUTH_SECRET;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}

const send = (slug: string, cookie: string, body: object = {}) =>
  SELF.fetch(`${ORIGIN}/api/events/${slug}/registration/deadline-email`, {
    method: "POST",
    headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("countdown image", () => {
  it("is public, never cached, and loads inside emails on other sites", async () => {
    expect(isPublicRoute("GET", "/api/events/builder-jam/countdown.gif")).toBe(true);
    const event = await makeEvent({ endsAt: new Date(Date.now() + DAY) });
    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/countdown.gif?w=500`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/gif");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 6))).toBe("GIF89a");
    expect(bytes[6]! | (bytes[7]! << 8)).toBe(1000);
  });

  it("is not there for draft events or events with no deadline", async () => {
    const draft = await makeEvent({ status: "draft", endsAt: new Date(Date.now() + DAY) });
    const open = await makeEvent({ endsAt: null });
    expect((await SELF.fetch(`${ORIGIN}/api/events/${draft.slug}/countdown.gif`)).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/api/events/${open.slug}/countdown.gif`)).status).toBe(404);
  });
});

describe("deadline email", () => {
  it("greets the person, shows the live countdown and the deadline in Lagos time", () => {
    const deadline = new Date("2026-12-15T22:59:00Z");
    const message = deadlineEmail({
      siteUrl: "https://build.example.com/",
      eventName: "Builder Jam",
      hostName: "GDG on Campus OAU",
      imageUrl: null,
      slug: "builders-jam-2026",
      deadline,
      now: new Date(deadline.getTime() - 33.5 * 3_600_000),
      person: { name: "Ada <b>Obi</b>", email: "ada@example.com" },
    });
    expect(message.subject).toBe("33 hours left to submit to Builder Jam");
    expect(message.html).toContain("Hello Ada,");
    expect(message.html).toContain('src="https://build.example.com/api/events/builders-jam-2026/countdown.gif?w=500"');
    expect(message.html).toContain("Tuesday 15 December, 11:59");
    expect(message.html).toContain("https://build.example.com/submit");
    expect(message.html).not.toContain("<b>");
    expect(message.text).toContain("33 hours left to submit");
    expect(message.text).toContain("grace period");
  });

  it("has a last-day version that says drafts don't submit themselves", () => {
    const deadline = new Date("2026-12-16T22:59:00Z");
    const base = {
      siteUrl: "https://build.example.com",
      eventName: "Builder Jam",
      hostName: "GDG on Campus OAU",
      imageUrl: null,
      slug: "builders-jam-2026",
      deadline,
      now: new Date(deadline.getTime() - 15 * 3_600_000),
      person: { name: "Ada Obi", email: "ada@example.com" },
    };
    const message = lastDayEmail({ ...base, partnerName: "Novac", winners: { title: "Winners Announced at the Community Hangout", at: new Date("2026-12-19T09:00:00Z"), url: "https://hangout.example.com" } });
    expect(message.subject).toBe("15 hours left. Your draft won't submit itself");
    expect(message.html).toContain("countdown.gif");
    expect(message.text).toContain("your draft will not submit itself");
    expect(message.html).toContain("press <strong>Submit</strong>");
    expect(message.html).toContain(`See you at the Community Hangout on Saturday 19 December: <a href="https://hangout.example.com"`);
  });

  it("has a keep-building version with the deadline in bold, tips and the winners day", () => {
    const deadline = new Date("2026-12-16T22:59:00Z");
    const base = {
      siteUrl: "https://build.example.com",
      eventName: "Builder Jam",
      hostName: "GDG on Campus OAU",
      imageUrl: null,
      slug: "builders-jam-2026",
      deadline,
      now: new Date(deadline.getTime() - 40 * 3_600_000),
      person: { name: "Ada Obi", email: "ada@example.com" },
    };
    const message = cheerEmail({ ...base, partnerName: "Novac", winners: { title: "Winners Announced at the Community Hangout", at: new Date("2026-12-19T09:00:00Z"), url: "https://hangout.example.com" } });
    expect(message.subject).toBe("40 hours left. Keep building!");
    expect(message.html).toContain("Hello Ada,");
    expect(message.html).toContain("countdown.gif?w=500");
    expect(message.html).toContain("<strong>Wednesday 16 December, 11:59");
    expect(message.html).toContain("<li style=\"margin:0 0 4px;\">Run one Novac sandbox payment in your demo.</li>");
    expect(message.html).toContain("Winners will be announced at the Community Hangout on Saturday 19 December.");
    expect(message.html).toContain(`get ready for the Community Hangout and celebrate together: <a href="https://hangout.example.com"`);
    expect(message.text).toContain("(https://hangout.example.com)");

    const noLink = cheerEmail({ ...base, partnerName: "Novac", winners: { title: "Prize night", at: new Date("2026-12-19T09:00:00Z"), url: null } });
    expect(noLink.html).toContain("Prize night: Saturday 19 December. Come celebrate with us, whether you win or not.");
    expect(message.text).toContain("- Test your live link on your phone.");

    const plain = cheerEmail({ ...base, partnerName: null, winners: null });
    expect(plain.html).not.toContain("Winners");
    expect(plain.html).toContain("Show one real use of your project in your demo.");
  });

  it("goes to everyone registered, and remembers a send for 12 hours", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + DAY) });
    const people = [await makeUser({ name: "Ada Obi" }), await makeUser({ name: "Kemi Lawal" })];
    for (const p of people) expect((await register(db(), bucket(), event, p, details(p), pngProof())).ok).toBe(true);
    expect((await deadlineRecipients(db(), event.id)).map((r) => r.email).sort()).toEqual(people.map((p) => p.email).sort());

    expect(await deadlineEmailSentSince(db(), event.id, new Date(Date.now() - DAY))).toBe(false);
    await writeAudit(db(), actor(people[0]!), DEADLINE_EMAIL_ACTION, event.id, { type: "event", id: event.id }, { count: 2 });
    expect(await deadlineEmailSentSince(db(), event.id, new Date(Date.now() - DAY))).toBe(true);
    expect(await deadlineEmailSentSince(db(), event.id, new Date(Date.now() + 60_000))).toBe(false);
    // Each email has its own window: sending the deadline email doesn't block the keep-building one.
    expect(await deadlineEmailSentSince(db(), event.id, new Date(Date.now() - DAY), bulkEmailAction("cheer"))).toBe(false);
  });

  it("skips teams that already made their final submission, but not drafts", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + DAY), teamSize: 2 });
    const [done, mate, drafting, partner, solo] = [await makeUser(), await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    for (const p of [done, mate, drafting, partner, solo]) expect((await register(db(), bucket(), event, p, details(p), pngProof())).ok).toBe(true);
    expect((await createTeam(db(), event, done, "Finished")).ok).toBe(true);
    expect((await joinTeam(db(), event, mate, (await getMyRegistration(db(), event, done)).team!.inviteCode)).ok).toBe(true);
    expect((await createTeam(db(), event, drafting, "Still going")).ok).toBe(true);
    expect((await joinTeam(db(), event, partner, (await getMyRegistration(db(), event, drafting)).team!.inviteCode)).ok).toBe(true);
    const project: SubmissionInput = {
      projectName: "CampusPay",
      about: "A student checkout tool for campus vendors and departmental dues.",
      why: "Students queue for hours to pay dues and lose paper receipts every semester.",
      partnerIntegration: "Uses Novac checkout links and webhooks to confirm payments and issue instant receipts.",
      liveUrl: "https://campuspay.example.com",
      presentationUrl: "https://slides.example.com/campuspay",
      githubUrl: null,
    };
    expect((await upsertSubmission(db(), bucket(), event, done, project, pngProof(), true)).ok).toBe(true);
    expect((await upsertSubmission(db(), bucket(), event, drafting, project, pngProof(), false)).ok).toBe(true);
    const emails = (await deadlineRecipients(db(), event.id)).map((r) => r.email).sort();
    expect(emails).toEqual([drafting.email, partner.email, solo.email].sort());
  });

  it("can only be sent by a super admin, and only before the deadline", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + DAY) });
    const ended = await makeEvent({ endsAt: new Date(Date.now() - 60_000) });
    const participant = await makeUser();
    const organizer = await makeUser();
    const admin = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    await giveRole(admin, "super_admin");

    expect((await send(event.slug, "")).status).toBe(401);
    expect((await send(event.slug, await cookieFor(participant.id))).status).toBe(403);
    expect((await send(event.slug, await cookieFor(organizer.id))).status).toBe(403);
    expect((await send(ended.slug, await cookieFor(admin.id))).status).toBe(409);
    // Tests have no mail service, so an allowed send stops there, before any email or audit row.
    const allowed = await send(event.slug, await cookieFor(admin.id), { test: true });
    expect(allowed.status).toBe(503);
    expect((await send(event.slug, await cookieFor(admin.id), { kind: "cheer" })).status).toBe(503);
    expect((await send(event.slug, await cookieFor(admin.id), { kind: "spam" })).status).toBe(400);
    expect((await send(event.slug, await cookieFor(organizer.id), { kind: "cheer" })).status).toBe(403);
    expect(await deadlineEmailSentSince(db(), event.id, new Date(Date.now() - DAY))).toBe(false);
  });
});
