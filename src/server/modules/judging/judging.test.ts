import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { actor, db, giveRole, makeEvent, makeUser, signedInCookie } from "../../../../test/helpers";
import { BUILDERS_JAM_RUBRIC, type JudgingResponse, type LeaderboardResponse, type ResultsResponse } from "../../../shared/judging";
import type { AdminTeamsResponse } from "../../../shared/projects";
import type { SessionUser } from "../auth/session";
import { events } from "../events/schema";
import { submissions } from "../projects/schema";
import { teamMembers, teams } from "../registrations/schema";
import { scores } from "./schema";
import { averageOf, isDisagreement, saveScore, setJudgingClosed, setScreenedOut } from "./service";

const ORIGIN = "http://localhost:5173";
const PAST = new Date(Date.now() - 60 * 60 * 1000);
const FULL = { technical: 50, creativity: 20, impact: 20, demo: 10 };
const marks = (technical: number, creativity: number, impact: number, demo: number) => ({ technical, creativity, impact, demo });

type Event = Awaited<ReturnType<typeof makeEvent>>;

/** A team with one member and a submission, written straight to the database. */
async function project(event: Event, name: string, opts: { final?: boolean; demo?: boolean; member?: SessionUser; screenedOut?: boolean } = {}) {
  const member = opts.member ?? (await makeUser());
  const teamId = crypto.randomUUID();
  await db().insert(teams).values({ id: teamId, eventId: event.id, name, nameKey: name.toLowerCase(), inviteCode: crypto.randomUUID(), leaderUserId: member.id, isDemo: opts.demo ?? false });
  await db().insert(teamMembers).values({ eventId: event.id, userId: member.id, teamId });
  const id = crypto.randomUUID();
  await db().insert(submissions).values({
    id,
    eventId: event.id,
    teamId,
    submittedByUserId: member.id,
    projectName: `${name} app`,
    about: "About it.",
    why: "Why it matters.",
    partnerIntegration: "Checkout API with webhooks.",
    liveUrl: "https://example.com",
    presentationUrl: "https://example.com/demo",
    screenshotKey: "x.png",
    finalizedAt: opts.final === false ? null : new Date(),
    screenedOutAt: opts.screenedOut ? new Date() : null,
  });
  return id;
}

async function judgingEvent(overrides: Partial<typeof events.$inferInsert> = {}) {
  return makeEvent({ endsAt: PAST, rubric: BUILDERS_JAM_RUBRIC, ...overrides });
}

async function judge(event: Event) {
  const person = await makeUser();
  await giveRole(person, "judge", event.id);
  return { person, cookie: await signedInCookie(person) };
}

const call = (event: Event, cookie: string, path: string, init: RequestInit = {}) =>
  SELF.fetch(`${ORIGIN}/api/events/${event.slug}/judging${path}`, {
    ...init,
    headers: { cookie, origin: ORIGIN, "content-type": "application/json", ...(init.headers ?? {}) },
  });
const score = (event: Event, cookie: string, id: string, m: Record<string, number>, notes = "") =>
  call(event, cookie, `/${id}`, { method: "PUT", body: JSON.stringify({ marks: m, notes }) });
const fresh = async (event: Event) => (await db().select().from(events).where(eq(events.id, event.id)).get())!;

describe("judging", () => {
  it("averages each project over the judges who scored it", () => {
    const rows = [
      { marks: marks(40, 16, 16, 8), total: 80 },
      { marks: marks(35, 15, 12, 8), total: 70 },
      { marks: marks(45, 18, 18, 9), total: 90 },
    ];
    const r = averageOf(rows, Object.keys(FULL));
    expect(r.average).toBe(80); // (80 + 70 + 90) / 3
    expect(r.criteriaAverage).toEqual({ technical: 40, creativity: 16.33, impact: 15.33, demo: 8.33 });
    expect(r.spread).toBe(20);
    expect(isDisagreement({ judgeCount: 3, spread: 20 })).toBe(true);
    expect(averageOf([], Object.keys(FULL)).average).toBeNull();
  });

  it("keeps each judge's score apart and shows a judge only their own", async () => {
    const event = await judgingEvent();
    const a = await judge(event);
    const b = await judge(event);
    const id = await project(event, "Team Ada");

    expect((await score(event, a.cookie, id, marks(40, 16, 16, 8), "Clean webhooks")).status).toBe(200);
    expect((await score(event, b.cookie, id, marks(30, 10, 10, 5))).status).toBe(200);
    // Judge A changes their mind. Judge B's score must not move.
    expect((await score(event, a.cookie, id, marks(45, 18, 18, 9), "Clean webhooks")).status).toBe(200);

    const viewA = (await (await call(event, a.cookie, "")).json()) as JudgingResponse;
    const viewB = (await (await call(event, b.cookie, "")).json()) as JudgingResponse;
    expect(viewA.projects[0]!.myScore).toMatchObject({ total: 90, notes: "Clean webhooks" });
    expect(viewB.projects[0]!.myScore).toMatchObject({ total: 55, notes: "" });
    expect(JSON.stringify(viewB)).not.toContain("Clean webhooks");

    const rows = await db().select().from(scores).where(eq(scores.submissionId, id));
    expect(rows).toHaveLength(2);
  });

  it("gives organizers every score and the average, highest first, and only reads", async () => {
    const event = await judgingEvent();
    const organizer = await makeUser({ name: "Org" });
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const [a, b, c] = [await judge(event), await judge(event), await judge(event)];
    const low = await project(event, "Team Low");
    const high = await project(event, "Team High");
    await project(event, "Team Nobody");
    await project(event, "Team GDG", { demo: true });
    await project(event, "Team Draft", { final: false });

    await score(event, a.cookie, high, marks(40, 16, 16, 8)); // 80
    await score(event, b.cookie, high, marks(35, 15, 12, 8)); // 70
    await score(event, c.cookie, high, marks(45, 18, 18, 9)); // 90
    await score(event, a.cookie, low, marks(20, 10, 10, 5)); // 45, one judge only

    const res = await call(event, orgCookie, "/results");
    expect(res.status).toBe(200);
    const body = (await res.json()) as ResultsResponse;
    expect(body.projects.map((p) => p.teamName)).toEqual(["Team High", "Team Low", "Team Nobody"]);
    expect(body.projects[0]).toMatchObject({ average: 80, judgeCount: 3, spread: 20 });
    expect(body.projects[1]).toMatchObject({ average: 45, judgeCount: 1 });
    expect(body.projects[2]).toMatchObject({ average: null, judgeCount: 0 });
    expect(body.projects[0]!.scores).toHaveLength(3);
    expect(body.judges.map((j) => j.scored).sort()).toEqual([1, 1, 2]);

    // Organizers can't score or change a judge's score.
    expect((await score(event, orgCookie, high, FULL)).status).toBe(403);
    expect((await db().select().from(scores).where(eq(scores.submissionId, high))).map((s) => s.total).sort()).toEqual([70, 80, 90]);
  });

  it("refuses people who aren't judges, and judges asking for results", async () => {
    const event = await judgingEvent();
    const id = await project(event, "Team Ada");
    const stranger = await signedInCookie(await makeUser());
    const j = await judge(event);
    expect((await call(event, stranger, "")).status).toBe(403);
    expect((await score(event, stranger, id, FULL)).status).toBe(403);
    expect((await call(event, j.cookie, "/results")).status).toBe(403);
    expect((await call(event, j.cookie, "/state", { method: "POST", body: JSON.stringify({ closed: true }) })).status).toBe(403);

    // A judge of another event can't score here.
    const other = await judgingEvent();
    const otherJudge = await judge(other);
    expect((await score(event, otherJudge.cookie, id, FULL)).status).toBe(403);
  });

  it("checks every mark against the rubric", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const id = await project(event, "Team Ada");
    const problem = async (m: unknown) => {
      const res = await call(event, j.cookie, `/${id}`, { method: "PUT", body: JSON.stringify({ marks: m }) });
      return { status: res.status, message: ((await res.json()) as { message: string }).message };
    };
    expect(await problem({ ...FULL, technical: 51 })).toEqual({ status: 400, message: "Technical implementation is out of 50." });
    expect(await problem({ ...FULL, demo: -1 })).toEqual({ status: 400, message: "Presentation & Demo can't be below 0." });
    expect((await problem({ ...FULL, creativity: 7.25 })).message).toContain("half points");
    expect((await problem({ technical: 50, creativity: 20, impact: 20 })).status).toBe(400);
    expect((await problem({ ...FULL, bonus: 5 })).status).toBe(400);
    expect((await score(event, j.cookie, id, marks(39.5, 15.5, 12, 7.5))).status).toBe(200);
    const row = await db().select().from(scores).where(eq(scores.submissionId, id)).get();
    expect(row!.total).toBe(74.5);
  });

  it("leaves out drafts, the demo team and other events' projects", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const draft = await project(event, "Team Draft", { final: false });
    const demo = await project(event, "Team GDG", { demo: true });
    const real = await project(event, "Team Real");
    const elsewhere = await project(await judgingEvent(), "Team Elsewhere");

    const view = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(view.projects.map((p) => p.id)).toEqual([real]);
    for (const id of [draft, demo, elsewhere]) expect((await score(event, j.cookie, id, FULL)).status).toBe(404);
    expect(await db().select().from(scores).where(eq(scores.eventId, event.id))).toHaveLength(0);
  });

  it("stops a judge scoring their own team", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const own = await project(event, "Judge's Team", { member: j.person });
    const view = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(view.projects[0]).toMatchObject({ id: own, ownTeam: true });
    const res = await score(event, j.cookie, own, FULL);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toBe("You're on this team, so you can't score it.");
  });

  it("opens only after submissions close, and nothing changes once organizers close judging", async () => {
    const waiting = await judgingEvent({ endsAt: new Date(Date.now() + 60 * 60 * 1000) });
    const wj = await judge(waiting);
    const wid = await project(waiting, "Team Early");
    expect(((await (await call(waiting, wj.cookie, "")).json()) as JudgingResponse).state).toBe("waiting");
    expect((await score(waiting, wj.cookie, wid, FULL)).status).toBe(409);

    const event = await judgingEvent();
    const organizer = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const j = await judge(event);
    const id = await project(event, "Team Ada");
    expect((await score(event, j.cookie, id, FULL)).status).toBe(200);

    expect((await call(event, orgCookie, "/state", { method: "POST", body: JSON.stringify({ closed: true }) })).status).toBe(200);
    const closed = await score(event, j.cookie, id, marks(0, 0, 0, 0));
    expect(closed.status).toBe(409);
    expect((await db().select().from(scores).where(eq(scores.submissionId, id)).get())!.total).toBe(100);

    expect((await call(event, orgCookie, "/state", { method: "POST", body: JSON.stringify({ closed: false }) })).status).toBe(200);
    expect((await score(event, j.cookie, id, marks(0, 0, 0, 0))).status).toBe(200);
  });

  it("refuses a score that arrives just after judging closed, even from a request that started before", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const id = await project(event, "Team Ada");
    const before = await fresh(event); // read while judging was open
    await setJudgingClosed(db(), before, actor(j.person), true, Date.now());
    const r = await saveScore(db(), before, actor(j.person), id, { marks: FULL, notes: "" }, Date.now());
    expect(r).toEqual({ ok: false, reason: "closed" });
    expect(await db().select().from(scores).where(eq(scores.submissionId, id))).toHaveLength(0);
  });

  it("keeps one score per judge per project when the same judge saves many times at once", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const id = await project(event, "Team Ada");
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => saveScore(db(), event, actor(j.person), id, { marks: marks(i, 0, 0, 0), notes: "" }, Date.now())),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await db().select().from(scores).where(eq(scores.submissionId, id))).toHaveLength(1);
  });

  it("sends every final project to the judges except the ones organizers remove, and only organizers remove", async () => {
    const event = await judgingEvent();
    const organizer = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const j = await judge(event);
    const kept = await project(event, "Team Ada");
    const cut = await project(event, "Team Bo");
    const screen = (cookie: string, submissionId: string, removed: boolean) =>
      call(event, cookie, "/screening", { method: "POST", body: JSON.stringify({ submissionId, removed }) });

    const all = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(all.projects.map((p) => p.id).sort()).toEqual([kept, cut].sort());

    // A judge can't screen projects.
    expect((await screen(j.cookie, cut, true)).status).toBe(403);

    expect((await screen(orgCookie, cut, true)).status).toBe(200);
    const view = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(view.projects.map((p) => p.id)).toEqual([kept]);
    expect((await score(event, j.cookie, cut, FULL)).status).toBe(404);
    expect(await db().select().from(scores).where(eq(scores.submissionId, cut))).toHaveLength(0);

    const results = (await (await call(event, orgCookie, "/results")).json()) as ResultsResponse;
    expect(results.projects.map((p) => p.id)).toEqual([kept]);
    expect(results.screenedOut.map((p) => p.id)).toEqual([cut]);

    // Putting it back sends it to the judges again.
    expect((await screen(orgCookie, cut, false)).status).toBe(200);
    expect((await score(event, j.cookie, cut, FULL)).status).toBe(200);
  });

  it("tells the Teams tab which projects are removed and which are being judged", async () => {
    const event = await judgingEvent();
    const organizer = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const j = await judge(event);
    const scored = await project(event, "Team Ada");
    const removed = await project(event, "Team Bo");
    await project(event, "Team Draft", { final: false });
    await project(event, "Team Demo", { demo: true });
    expect((await score(event, j.cookie, scored, FULL)).status).toBe(200);
    expect((await call(event, orgCookie, "/screening", { method: "POST", body: JSON.stringify({ submissionId: removed, removed: true }) })).status).toBe(200);

    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/submission/teams`, { headers: { cookie: orgCookie, origin: ORIGIN } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AdminTeamsResponse;
    const byName = Object.fromEntries(body.teams.map((t) => [t.name, t.judging]));
    expect(byName["Team Ada"]).toEqual({ removed: false, scored: 1 });
    expect(byName["Team Bo"]).toEqual({ removed: true, scored: 0 });
    expect(byName["Team Draft"]).toBeNull();
    expect(byName["Team Demo"]).toBeNull();
  });

  it("lists projects for judges in the organizers' order, then the rest by team name", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const a = await project(event, "Team Ada");
    const b = await project(event, "Team Bo");
    const c = await project(event, "Team Cy");
    const d = await project(event, "Team Di");
    await db().update(submissions).set({ judgingOrder: 1 }).where(eq(submissions.id, c));
    await db().update(submissions).set({ judgingOrder: 2 }).where(eq(submissions.id, a));
    const view = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(view.projects.map((p) => p.id)).toEqual([c, a, b, d]);
    await db().update(submissions).set({ judgingTopic: "Housing" }).where(eq(submissions.id, c));
    const again = (await (await call(event, j.cookie, "")).json()) as JudgingResponse;
    expect(again.projects.map((p) => p.topic)).toEqual(["Housing", null, null, null]);
  });

  it("keeps a project with the judges once a judge has scored it", async () => {
    const event = await judgingEvent();
    const organizer = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const j = await judge(event);
    const id = await project(event, "Team Ada");
    expect((await score(event, j.cookie, id, FULL)).status).toBe(200);

    const r = await call(event, orgCookie, "/screening", { method: "POST", body: JSON.stringify({ submissionId: id, removed: true }) });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { message: string }).message).toBe("A judge has already scored this project, so it stays with the judges.");
    const row = await db().select({ out: submissions.screenedOutAt }).from(submissions).where(eq(submissions.id, id)).get();
    expect(row?.out).toBeNull();
    expect(((await (await call(event, j.cookie, "")).json()) as JudgingResponse).projects.map((p) => p.id)).toEqual([id]);
  });

  it("never ends up both removed and scored when a score and a removal race", async () => {
    for (let round = 0; round < 5; round++) {
      const event = await judgingEvent();
      const organizer = await makeUser();
      const j = await judge(event);
      const id = await project(event, `Team ${round}`);
      const [scored, screened] = await Promise.all([
        saveScore(db(), event, actor(j.person), id, { marks: FULL, notes: "" }, Date.now()),
        setScreenedOut(db(), event, actor(organizer), id, true, Date.now()),
      ]);
      const row = await db().select({ out: submissions.screenedOutAt }).from(submissions).where(eq(submissions.id, id)).get();
      const saved = await db().select().from(scores).where(eq(scores.submissionId, id));
      // Exactly one wins: either the score landed and the project stayed, or it was removed and no score exists.
      if (scored.ok) {
        expect(saved).toHaveLength(1);
        expect(row?.out).toBeNull();
        expect(screened).toBe("scored");
      } else {
        expect(saved).toHaveLength(0);
        expect(row?.out).not.toBeNull();
        expect(screened).toBe("ok");
      }
    }
  });

  it("refuses to screen drafts, the demo team and other events' projects", async () => {
    const event = await judgingEvent();
    const other = await judgingEvent();
    const organizer = await makeUser();
    await giveRole(organizer, "organizer", event.id);
    const orgCookie = await signedInCookie(organizer);
    const draft = await project(event, "Team Draft", { final: false });
    const demo = await project(event, "Team Demo", { demo: true });
    const elsewhere = await project(other, "Team Away");
    for (const submissionId of [draft, demo, elsewhere, "nope"]) {
      const r = await call(event, orgCookie, "/screening", { method: "POST", body: JSON.stringify({ submissionId, removed: true }) });
      expect(r.status).toBe(404);
    }
    const rows = await db().select({ out: submissions.screenedOutAt }).from(submissions).where(eq(submissions.eventId, other.id));
    expect(rows.every((r) => r.out === null)).toBe(true);
    expect((await call(event, orgCookie, "/screening", { method: "POST", body: "{}" })).status).toBe(400);
  });

  it("serves a public read-only leaderboard with project links and anonymous Judge A/B/C comments", async () => {
    const event = await judgingEvent();
    const draftEvent = await judgingEvent({ status: "draft" });
    const [a, b, c] = [await judge(event), await judge(event), await judge(event)];
    const high = await project(event, "Team High");
    const low = await project(event, "Team Low");
    await project(event, "Team Screened", { screenedOut: true });
    await project(event, "Team Draft", { final: false });
    await project(event, "Team Demo", { demo: true });

    await score(event, a.cookie, high, marks(45, 18, 18, 9), "Great Novac webhook verification.");
    await score(event, b.cookie, high, marks(40, 16, 16, 8), "Smooth demo and clear campus value.");
    await score(event, c.cookie, high, marks(35, 14, 14, 7), "Solid build overall.");
    await score(event, a.cookie, low, marks(20, 10, 10, 5), "Needs better error handling.");

    // Draft events stay hidden.
    expect((await SELF.fetch(`${ORIGIN}/api/events/${draftEvent.slug}/judging/leaderboard`)).status).toBe(404);

    // Public: no cookie required.
    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/judging/leaderboard`);
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const j of [a, b, c]) {
      expect(text).not.toContain(j.person.name);
      expect(text).not.toContain(j.person.id);
    }

    const body = JSON.parse(text) as LeaderboardResponse;
    expect(body.projects.map((p) => p.teamName)).toEqual(["Team High", "Team Low"]);
    expect(body.projects[0]).toMatchObject({
      projectName: "Team High app",
      liveUrl: "https://example.com",
      average: 80,
      judgeCount: 3,
    });
    expect(body.projects[0]!.reviews.map((r) => r.label)).toEqual(["Judge A", "Judge B", "Judge C"]);
    expect(body.projects[0]!.reviews.map((r) => r.notes).sort()).toEqual([
      "Great Novac webhook verification.",
      "Smooth demo and clear campus value.",
      "Solid build overall.",
    ]);
    expect(body.projects[1]!.reviews.map((r) => r.label)).toEqual(["Judge A"]);
  });

  it("shows an organizers' note on the public leaderboard only for the project it is set on", async () => {
    const event = await judgingEvent();
    const j = await judge(event);
    const noted = await project(event, "Team Noted");
    const plain = await project(event, "Team Plain");
    await score(event, j.cookie, noted, marks(40, 15, 15, 8), "ok");
    await score(event, j.cookie, plain, marks(30, 10, 10, 5), "ok");
    await db().update(submissions).set({ organizerNote: "Escrow is a database status only." }).where(eq(submissions.id, noted));

    const body = (await (await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/judging/leaderboard`)).json()) as LeaderboardResponse;
    const byTeam = Object.fromEntries(body.projects.map((p) => [p.teamName, p.organizerNote]));
    expect(byTeam).toEqual({ "Team Noted": "Escrow is a database status only.", "Team Plain": null });
  });
});
