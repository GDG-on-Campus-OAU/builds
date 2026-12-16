import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bucket, db, details, makeEvent, makeUser, pngProof, signedInCookie } from "../../../../test/helpers";
import { eq } from "drizzle-orm";
import { events } from "../events/schema";
import { participants } from "../registrations/schema";
import { createTeam, getMyRegistration, joinTeam, register } from "../registrations/service";
import { getMySubmission, upsertSubmission } from "./service";

const ORIGIN = "http://localhost:5173";

async function fullTeamLeader(endsAt: Date) {
  const event = await makeEvent({ teamSize: 2, endsAt });
  const [leader, mate] = [await makeUser(), await makeUser()];
  for (const p of [leader, mate]) expect((await register(db(), bucket(), event, p, details(p), pngProof())).ok).toBe(true);
  expect((await createTeam(db(), event, leader, "Night Owls")).ok).toBe(true);
  const code = (await getMyRegistration(db(), event, leader)).team!.inviteCode;
  expect((await joinTeam(db(), event, mate, code)).ok).toBe(true);
  return { event, cookie: await signedInCookie(leader), mate };
}

/** A real multipart body, as the browser sends it. */
async function multipart(finalize: boolean, base?: string) {
  const form = new FormData();
  if (base !== undefined) form.set("base", base);
  form.set("projectName", "CampusPay");
  form.set("about", "A checkout tool for campus vendors.");
  form.set("why", "Students queue for hours to pay dues.");
  form.set("partnerIntegration", "Novac checkout links and webhooks.");
  form.set("liveUrl", "https://campuspay.example.com");
  form.set("presentationUrl", "https://slides.example.com/campuspay");
  form.set("githubUrl", "");
  form.set("finalize", finalize ? "true" : "false");
  form.set("screenshot", new File([pngProof().bytes], "shot.png", { type: "image/png" }));
  const req = new Request("http://x", { method: "POST", body: form });
  return { type: req.headers.get("content-type")!, bytes: new Uint8Array(await req.arrayBuffer()) };
}

/** Sends the first bytes now and the rest after `delayMs`, like a slow phone upload. */
function slowBody(bytes: Uint8Array, delayMs: number) {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(bytes.slice(0, 100));
      await new Promise((r) => setTimeout(r, delayMs));
      controller.enqueue(bytes.slice(100));
      controller.close();
    },
  });
}

const post = (slug: string, cookie: string, init: RequestInit) =>
  SELF.fetch(`${ORIGIN}/api/events/${slug}/submission`, { method: "POST", ...init, headers: { origin: ORIGIN, cookie, ...init.headers } });

describe("submission route", () => {
  it("refuses a save from a page opened before a teammate's newer save, with the code the page acts on", async () => {
    const { event, cookie, mate } = await fullTeamLeader(new Date(Date.now() + 86_400_000));
    const mateSave = { projectName: "CampusPay", about: "The teammate's newer answer, saved late.", why: "Students queue for hours to pay dues.", partnerIntegration: "Novac checkout links and webhooks.", liveUrl: "https://campuspay.example.com", presentationUrl: "https://slides.example.com/campuspay", githubUrl: null };
    expect((await upsertSubmission(db(), bucket(), event, mate, mateSave, pngProof(), false)).ok).toBe(true);
    // The leader's page was opened before any draft existed.
    const body = await multipart(true, "");
    const res = await post(event.slug, cookie, { body: body.bytes, headers: { "content-type": body.type } });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: "changed" });
    expect((await getMySubmission(db(), event, mate)).submission).toMatchObject({ about: mateSave.about, finalizedAt: null });
  });

  it("counts the deadline from when the upload started, even when it ends after", async () => {
    const { event: made, cookie } = await fullTeamLeader(new Date(Date.now() + 86_400_000));
    const body = await multipart(true);
    // Set the deadline only now, after the slow setup, so it falls during the upload. Off the minute, so it is exact.
    let endsAt = Date.now() + 1_000;
    if (endsAt % 60_000 === 0) endsAt += 1;
    await db().update(events).set({ endsAt: new Date(endsAt) }).where(eq(events.id, made.id));
    const event = { ...made, endsAt: new Date(endsAt) };
    // No content length, so the body is read (and the deadline passes) before the handler runs.
    const res = await post(event.slug, cookie, { body: slowBody(body.bytes, 1_500), headers: { "content-type": body.type } });
    expect(Date.now()).toBeGreaterThan(event.endsAt!.getTime());
    expect(res.status).toBe(201);
  });

  it("refuses an upload that started after the deadline", async () => {
    const { event, cookie } = await fullTeamLeader(new Date(Date.now() - 61_000));
    const body = await multipart(false);
    const res = await post(event.slug, cookie, { body: body.bytes, headers: { "content-type": body.type } });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ message: "Submissions are closed for this event." });
  });

  it("says when the form arrived cut off", async () => {
    const { event, cookie } = await fullTeamLeader(new Date(Date.now() + 86_400_000));
    const res = await post(event.slug, cookie, {
      body: '--XYZ\r\nContent-Disposition: form-data; name="projectName"\r\n\r\nHalf',
      headers: { "content-type": "multipart/form-data; boundary=XYZ" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "Your form didn't reach us in full. Check your connection and try again." });
  });
});

describe("registration route", () => {
  it("accepts a fixed screenshot whose slow upload ends after the deadline", async () => {
    const made = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const person = await makeUser();
    expect((await register(db(), bucket(), made, person, details(person), pngProof())).ok).toBe(true);
    await db().update(participants).set({ proofStatus: "rejected" }).where(eq(participants.userId, person.id));
    const cookie = await signedInCookie(person);
    const form = new FormData();
    form.set("proof", new File([pngProof().bytes], "proof.png", { type: "image/png" }));
    const req = new Request("http://x", { method: "POST", body: form });
    const bytes = new Uint8Array(await req.arrayBuffer());
    let endsAt = Date.now() + 1_000;
    if (endsAt % 60_000 === 0) endsAt += 1;
    await db().update(events).set({ endsAt: new Date(endsAt) }).where(eq(events.id, made.id));
    const res = await SELF.fetch(`${ORIGIN}/api/events/${made.slug}/registration/proof`, {
      method: "POST",
      body: slowBody(bytes, 1_500),
      headers: { origin: ORIGIN, cookie, "content-type": req.headers.get("content-type")! },
    });
    expect(Date.now()).toBeGreaterThan(endsAt);
    expect(res.status).toBe(200);
  });

  it("names the field that is wrong", async () => {
    const event = await makeEvent({ partnerSignup: null });
    const cookie = await signedInCookie(await makeUser());
    const form = new FormData();
    form.set("fullName", "Ada Obi");
    form.set("phone", "0803");
    form.set("partnerEmail", "ada@example.com");
    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/registration`, { method: "POST", body: form, headers: { origin: ORIGIN, cookie } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "Check your phone number. Use digits only, like 0803 123 4567." });
  });

  it("says when the form arrived cut off", async () => {
    const event = await makeEvent({ partnerSignup: null });
    const cookie = await signedInCookie(await makeUser());
    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/registration`, {
      method: "POST",
      body: '--XYZ\r\nContent-Disposition: form-data; name="fullName"\r\n\r\nAda',
      headers: { origin: ORIGIN, cookie, "content-type": "multipart/form-data; boundary=XYZ" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "Your form didn't reach us in full. Check your connection and try again." });
  });
});
