import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubmissionInput } from "../../../shared/projects";
import { actor, bucket, db, details, makeEvent, makeUser, pngProof } from "../../../../test/helpers";
import { EmailSendError, sendEmails } from "../../lib/email";
import { getMySubmission, upsertSubmission } from "../projects/service";
import { proofRejectedEmails, registeredEmail, registeredEmailKey } from "./emails";
import { eventContentSchema } from "../../../shared/events";
import {
  createTeam,
  getMyRegistration,
  joinTeam,
  listParticipants,
  register,
  rejectionRecipients,
  replaceProof,
  reviewProof,
} from "./service";

const SAMPLE: SubmissionInput = {
  projectName: "CampusPay",
  about: "A student checkout tool for campus vendors and departmental dues.",
  why: "Students queue for hours to pay dues and lose paper receipts every semester.",
  partnerIntegration: "Uses Novac checkout links and webhooks to confirm payments and issue instant receipts.",
  liveUrl: "https://campuspay.example.com",
  presentationUrl: "https://slides.example.com/campuspay",
  githubUrl: null,
};

type Ev = Awaited<ReturnType<typeof makeEvent>>;

async function fullTeam(event: Ev) {
  const members = [await makeUser({ name: "Ada Obi" }), await makeUser({ name: "Kemi Lawal" }), await makeUser({ name: "Tunde Bakare" })];
  for (const person of members) expect((await register(db(), bucket(), event, person, details(person), pngProof())).ok).toBe(true);
  expect((await createTeam(db(), event, members[0]!, "Night Owls")).ok).toBe(true);
  const code = (await getMyRegistration(db(), event, members[0]!)).team!.inviteCode;
  for (const mate of members.slice(1)) expect((await joinTeam(db(), event, mate, code)).ok).toBe(true);
  return members as [(typeof members)[0], (typeof members)[0], (typeof members)[0]];
}

async function reject(event: Ev, email: string) {
  const row = (await listParticipants(db(), event)).find((r) => r.googleEmail === email)!;
  expect((await reviewProof(db(), event, actor(await makeUser()), row.id, "rejected", row.proofVersion)).ok).toBe(true);
  return row.id;
}

describe("a rejected signup screenshot", () => {
  it("holds the team's final submission but still saves drafts, until a new screenshot is sent", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, kemi] = await fullTeam(event);
    await reject(event, kemi.email);

    expect((await getMySubmission(db(), event, leader)).onHold).toEqual({ you: false, others: ["Kemi Lawal"] });
    expect((await getMySubmission(db(), event, kemi)).onHold).toEqual({ you: true, others: [] });

    expect(await upsertSubmission(db(), bucket(), event, leader, SAMPLE, pngProof(), true)).toEqual({ ok: false, reason: "team_on_hold" });
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, pngProof(), false)).ok).toBe(true);

    expect((await replaceProof(db(), bucket(), event, kemi, pngProof())).ok).toBe(true);
    expect((await getMySubmission(db(), event, leader)).onHold).toBeNull();
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, null, true)).ok).toBe(true);
  });

  it("moves a final submission back to a draft, kept as is, until the person sends a real screenshot", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, kemi] = await fullTeam(event);
    // Nobody has checked the screenshots yet, so the team can submit straight away.
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, pngProof(), true)).ok).toBe(true);
    expect((await getMySubmission(db(), event, leader)).submission!.finalizedAt).not.toBeNull();

    const row = (await listParticipants(db(), event)).find((r) => r.googleEmail === kemi.email)!;
    expect(await reviewProof(db(), event, actor(await makeUser()), row.id, "rejected", row.proofVersion)).toEqual({ ok: true, value: { reopened: true, fixable: true } });

    const seen = await getMySubmission(db(), event, leader);
    expect(seen.submission).toMatchObject({ projectName: "CampusPay", finalizedAt: null });
    expect(seen.onHold).toEqual({ you: false, others: ["Kemi Lawal"] });
    expect(await upsertSubmission(db(), bucket(), event, leader, SAMPLE, null, true)).toEqual({ ok: false, reason: "team_on_hold" });

    expect((await replaceProof(db(), bucket(), event, kemi, pngProof())).ok).toBe(true);
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, null, true)).ok).toBe(true);
  });

  it("after the deadline, records a rejection but keeps the final submission locked", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, kemi] = await fullTeam(event);
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, pngProof(), true)).ok).toBe(true);
    // An organizer works through the backlog after 11:59 pm.
    const ended = { ...event, endsAt: new Date(Date.now() - 61_000) };
    const row = (await listParticipants(db(), event)).find((r) => r.googleEmail === kemi.email)!;
    expect(await reviewProof(db(), ended, actor(await makeUser()), row.id, "rejected", row.proofVersion)).toEqual({
      ok: true,
      value: { reopened: false, fixable: false },
    });
    expect((await listParticipants(db(), event)).find((r) => r.googleEmail === kemi.email)!.proofStatus).toBe("rejected");
    expect((await getMySubmission(db(), event, leader)).submission!.finalizedAt).not.toBeNull();
  });

  it("keeps a rejection from before the deadline holding the team when it is pressed again after", async () => {
    let endsAt = Date.now() + 86_400_000;
    const event = await makeEvent({ endsAt: new Date(endsAt) });
    const [leader, kemi] = await fullTeam(event);
    const kemiId = await reject(event, kemi.email);
    endsAt = Date.now() + 5;
    if (endsAt % 60_000 === 0) endsAt += 1;
    const ended = { ...event, endsAt: new Date(endsAt) };
    await new Promise((r) => setTimeout(r, 20));
    // A second organizer works through the backlog after the deadline and rejects it again.
    const row = (await listParticipants(db(), event)).find((r) => r.id === kemiId)!;
    expect((await reviewProof(db(), ended, actor(await makeUser()), kemiId, "rejected", row.proofVersion)).ok).toBe(true);
    // Still holds an upload that started before the deadline.
    expect(await upsertSubmission(db(), bucket(), ended, leader, SAMPLE, pngProof(), true, undefined, endsAt - 1)).toEqual({
      ok: false,
      reason: "team_on_hold",
    });
  });

  it("only reopens on a rejection, and never for a screenshot that was replaced meanwhile", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, kemi] = await fullTeam(event);
    expect((await upsertSubmission(db(), bucket(), event, leader, SAMPLE, pngProof(), true)).ok).toBe(true);
    const reviewer = actor(await makeUser());

    const row = (await listParticipants(db(), event)).find((r) => r.googleEmail === kemi.email)!;
    expect(await reviewProof(db(), event, reviewer, row.id, "approved", row.proofVersion)).toEqual({ ok: true, value: { reopened: false, fixable: true } });
    expect(await reviewProof(db(), event, reviewer, row.id, "rejected", "stale-version.png")).toMatchObject({ ok: false });
    expect((await getMySubmission(db(), event, leader)).submission!.finalizedAt).not.toBeNull();
  });

  it("shows the team who needs a new screenshot, without repeating it on your own row", async () => {
    const event = await makeEvent();
    const [leader, kemi] = await fullTeam(event);
    await reject(event, kemi.email);

    const seenByLeader = (await getMyRegistration(db(), event, leader)).team!.members;
    expect(seenByLeader.find((m) => m.name === "Kemi Lawal")).toMatchObject({ proofStatus: "rejected", isYou: false });
    const seenByKemi = await getMyRegistration(db(), event, kemi);
    expect(seenByKemi.proofStatus).toBe("rejected");
    expect(seenByKemi.team!.members.find((m) => m.name === "Kemi Lawal")!.isYou).toBe(true);
  });

  it("can be fixed after registration closes, but not after the hackathon ends", async () => {
    const event = await makeEvent({ endsAt: new Date(Date.now() + 86_400_000) });
    const [, kemi] = await fullTeam(event);
    await reject(event, kemi.email);

    const closed = { ...event, registrationOpen: false };
    expect((await replaceProof(db(), bucket(), closed, kemi, pngProof())).ok).toBe(true);

    await reject(event, kemi.email);
    const ended = { ...event, endsAt: new Date(Date.now() - 61_000) };
    expect(await replaceProof(db(), bucket(), ended, kemi, pngProof())).toEqual({ ok: false, reason: "uploads_closed" });
  });

  it("finds the person and every teammate to email", async () => {
    const event = await makeEvent();
    const [ada, kemi, tunde] = await fullTeam(event);
    const kemiId = await reject(event, kemi.email);

    expect(await rejectionRecipients(db(), event, kemiId)).toEqual({
      rejected: { name: "Kemi Lawal", email: kemi.email },
      teamName: "Night Owls",
      teammates: [
        { name: "Ada Obi", email: ada.email },
        { name: "Tunde Bakare", email: tunde.email },
      ],
    });

    const loner = await makeUser({ name: "Solo Person" });
    await register(db(), bucket(), event, loner, details(loner), pngProof());
    const lonerId = await reject(event, loner.email);
    expect(await rejectionRecipients(db(), event, lonerId)).toEqual({
      rejected: { name: "Solo Person", email: loner.email },
      teamName: null,
      teammates: [],
    });

    const other = await makeEvent();
    expect(await rejectionRecipients(db(), other, kemiId)).toBeNull();
  });
});

describe("proof rejected emails", () => {
  const input = {
    siteUrl: "https://build.example.com/",
    eventName: "Builders Jam 2026",
    hostName: "GDG on Campus OAU",
    imageUrl: "https://build.example.com/og/builders-jam.jpg",
    partner: { name: "Novac", url: "https://novac.example.com/register?utm_source=jam" },
    teamName: "Night Owls",
    rejected: { name: "Kemi Lawal", email: "kemi@example.com" },
    teammates: [{ name: "Ada <b>Obi</b>", email: "ada@example.com" }],
  };

  it("sends one email per person, with the header image and a button to the team page", () => {
    const [toKemi, toAda] = proofRejectedEmails(input);
    expect(toKemi).toMatchObject({ to: "kemi@example.com", subject: "Night Owls: final submission on hold" });
    expect(toKemi!.html).toContain('src="https://build.example.com/og/builders-jam.jpg"');
    expect(toKemi!.html).toContain('href="https://build.example.com/register"');
    expect(toKemi!.html).toContain("Upload a new screenshot");
    expect(toKemi!.html).toContain('href="https://novac.example.com/register?utm_source=jam"');
    expect(toKemi!.text).toContain("Hi Kemi,");
    expect(toAda).toMatchObject({ to: "ada@example.com" });
    expect(toAda!.html).toContain("Open your team");
    expect(toAda!.text).toContain("Kemi Lawal's Novac screenshot");
  });

  it("escapes names, so nobody can put HTML into someone else's inbox", () => {
    const [, toAda] = proofRejectedEmails(input);
    expect(toAda!.html).not.toContain("<b>Obi</b>");
    expect(toAda!.html).toContain("Hi Ada,");
    const odd = proofRejectedEmails({ ...input, teamName: `"><script>x</script>` });
    expect(odd[0]!.html).not.toContain("<script>");
  });

  it("tells a team whose final submission was sent that it is a draft again", () => {
    const [toKemi, toAda] = proofRejectedEmails({ ...input, reopened: true });
    expect(toKemi!.text).toContain("Night Owls's final submission is a draft again. Nothing was lost.");
    expect(toAda!.text).toContain("final submission is a draft again");
    expect(toAda!.text).not.toContain("on hold");
  });

  it("emails only the person when they have no team", () => {
    const only = proofRejectedEmails({ ...input, teamName: null, teammates: [] });
    expect(only).toHaveLength(1);
    expect(only[0]!.subject).toBe("Builders Jam 2026: send a new Novac screenshot");
    expect(only[0]!.text).not.toContain("final submission");
  });
});

describe("welcome email", () => {
  const input = {
    siteUrl: "https://build.example.com/",
    eventName: "Builders Jam 2026",
    hostName: "GDG on Campus OAU",
    imageUrl: "https://build.example.com/og/builders-jam.jpg",
    community: { name: "Builders Jam WhatsApp group", url: "https://chat.whatsapp.com/abc123" },
    person: { name: "Kemi <i>Lawal</i>", email: "kemi@example.com" },
  };

  it("sends the person to the group, with their team page linked", () => {
    const mail = registeredEmail(input);
    expect(mail).toMatchObject({ to: "kemi@example.com", subject: "You're registered for Builders Jam 2026" });
    expect(mail.html).toContain('href="https://chat.whatsapp.com/abc123"');
    expect(mail.html).toContain("Join the group");
    expect(mail.html).toContain('href="https://build.example.com/register"');
    expect(mail.text).toContain("Join the Builders Jam WhatsApp group");
    expect(mail.html).not.toContain("<i>");
  });

  it("points to the team page when the event has no group", () => {
    const mail = registeredEmail({ ...input, community: null });
    expect(mail.html).not.toContain("whatsapp");
    expect(mail.html).toContain("Open your team page");
  });

  it("uses one key per person per event, so a retry sends nothing new", () => {
    expect(registeredEmailKey("ev1", "u1")).toBe("registered/ev1/u1");
    expect(registeredEmailKey("ev1", "u1")).not.toBe(registeredEmailKey("ev2", "u1"));
  });
});

describe("event group link", () => {
  const base = eventContentSchema.parse({});

  it("is off by default and must be https", () => {
    expect(base.community).toBeNull();
    const ok = { ...base, community: { name: "Builders Jam WhatsApp group", url: "https://chat.whatsapp.com/abc123" } };
    expect(eventContentSchema.safeParse(ok).success).toBe(true);
    const plain = { ...base, community: { name: "Group", url: "http://chat.whatsapp.com/abc123" } };
    expect(eventContentSchema.safeParse(plain).success).toBe(false);
    const script = { ...base, community: { name: "Group", url: "javascript:alert(1)" } };
    expect(eventContentSchema.safeParse(script).success).toBe(false);
  });
});

describe("sendEmails", () => {
  afterEach(() => vi.restoreAllMocks());
  const message = { to: "kemi@example.com", subject: "Night Owls:\r\nBcc: someone", html: "<p>Hi</p>", text: "Hi" };

  it("sends nothing when Resend isn't set up", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await sendEmails({}, [message], "key")).toBe(false);
    expect(await sendEmails({ RESEND_API_KEY: "re_test" }, [message], "key")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("posts one batch with the idempotency key, one recipient per email and a single-line subject", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [{ id: "1" }] }));
    const env = { RESEND_API_KEY: "re_test", EMAIL_FROM: "GDG OAU <builds@example.com>" };
    expect(await sendEmails(env, [message], "proof-rejected/p1/v1")).toBe(true);

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails/batch");
    const headers = init!.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe("proof-rejected/p1/v1");
    expect(headers.Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init!.body as string)).toEqual([
      { from: env.EMAIL_FROM, to: ["kemi@example.com"], subject: "Night Owls: Bcc: someone", html: "<p>Hi</p>", text: "Hi" },
    ]);
  });

  it("throws with only the status when Resend refuses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("bad kemi@example.com", { status: 422 }));
    const err = await sendEmails({ RESEND_API_KEY: "re_test", EMAIL_FROM: "a@example.com" }, [message], "k").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EmailSendError);
    expect((err as EmailSendError).status).toBe(422);
    expect(String((err as Error).message)).not.toContain("@");
  });
});
