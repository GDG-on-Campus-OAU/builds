import { describe, expect, it } from "vitest";
import { ANSWER_MAX, submissionProblem, submissionSchema, type SubmissionInput } from "../../../shared/projects";
import { bucket, db, details, makeEvent, makeUser, pngProof } from "../../../../test/helpers";
import { createTeam, getMyRegistration, joinTeam, register } from "../registrations/service";
import { buildEventExportEntries, getMySubmission, listSubmissions, listTeamsOverview, readMyScreenshot, upsertSubmission } from "./service";

const SAMPLE: SubmissionInput = {
  projectName: "CampusPay",
  about: "A student checkout tool for campus vendors and departmental dues.",
  why: "Students queue for hours to pay dues and lose paper receipts every semester.",
  partnerIntegration: "Uses Novac checkout links and webhooks to confirm payments and issue instant receipts.",
  liveUrl: "https://campuspay.example.com",
  presentationUrl: "https://slides.example.com/campuspay",
  githubUrl: "https://github.com/oau-team/campuspay",
};

async function makeFullTeam(event: Awaited<ReturnType<typeof makeEvent>>) {
  const members = [await makeUser(), await makeUser(), await makeUser()];
  for (const person of members) {
    const r = await register(db(), bucket(), event, person, details(person), pngProof());
    expect(r.ok).toBe(true);
  }
  const created = await createTeam(db(), event, members[0]!, "Team Oduduwa");
  if (!created.ok) throw new Error("failed to create team");
  const leaderReg = await getMyRegistration(db(), event, members[0]!);
  const inviteCode = leaderReg.team!.inviteCode;
  for (const teammate of members.slice(1)) {
    const j = await joinTeam(db(), event, teammate, inviteCode);
    expect(j.ok).toBe(true);
  }
  return members;
}

describe("project submissions", () => {
  it("validates required 3 questions, links and optional githubUrl", () => {
    const withoutGithub = submissionSchema.safeParse({ ...SAMPLE, githubUrl: "" });
    expect(withoutGithub.success).toBe(true);
    if (withoutGithub.success) expect(withoutGithub.data.githubUrl).toBeNull();

    expect(submissionSchema.safeParse({ ...SAMPLE, liveUrl: "http://insecure.example" }).success).toBe(false);
    expect(submissionSchema.safeParse({ ...SAMPLE, about: "short" }).success).toBe(false);
  });

  it("counts a line break as one character, as the browser does", () => {
    // 990 characters typed with 19 line breaks: under the limit on screen, over it once the browser sends it.
    const typed = Array.from({ length: 20 }, () => "y".repeat(50)).join("\n").slice(0, 990);
    const sent = typed.replace(/\n/g, "\r\n");
    expect(typed.length).toBeLessThanOrEqual(ANSWER_MAX);
    expect(sent.length).toBeGreaterThan(ANSWER_MAX);
    const parsed = submissionSchema.safeParse({ ...SAMPLE, about: sent });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.about).toBe(typed);
  });

  it("says which field is wrong and why", () => {
    const problem = (input: Partial<Record<keyof SubmissionInput, string>>) => {
      const parsed = submissionSchema.safeParse({ ...SAMPLE, ...input });
      if (parsed.success) throw new Error("expected a problem");
      return submissionProblem(parsed.error);
    };
    expect(problem({ liveUrl: "http://insecure.example" })).toEqual({ field: "liveUrl", message: "Your project link must be a full link that starts with https://" });
    expect(problem({ githubUrl: "github.com/team/app" }).message).toBe("Your GitHub link must be a full link that starts with https://");
    expect(problem({ presentationUrl: `https://drive.google.com/${"a".repeat(600)}` }).message).toBe("Your project demo link is too long. Use a shorter share link.");
    expect(problem({ why: "y".repeat(ANSWER_MAX + 1) }).message).toBe("Question 2 (Why this project) is too long. Keep it under 1000 characters.");
    expect(problem({ about: "short" }).message).toBe("Question 1 (About your project) needs at least 10 characters.");
  });

  it("refuses users without a team or on an incomplete team", async () => {
    const event = await makeEvent({ teamSize: 3 });
    const solo = await makeUser();
    const stateBefore = await getMySubmission(db(), event, solo);
    expect(stateBefore).toMatchObject({ canSubmit: false, reason: "not_in_team", teamName: null });

    expect(await upsertSubmission(db(), bucket(), event, solo, SAMPLE, pngProof())).toEqual({
      ok: false,
      reason: "not_in_team",
    });

    await register(db(), bucket(), event, solo, details(solo), pngProof());
    await createTeam(db(), event, solo, "Incomplete Squad");

    const statePartial = await getMySubmission(db(), event, solo);
    expect(statePartial).toMatchObject({ canSubmit: false, reason: "team_not_full", teamName: "Incomplete Squad" });
    expect(await upsertSubmission(db(), bucket(), event, solo, SAMPLE, pngProof())).toEqual({
      ok: false,
      reason: "team_not_full",
    });
  });

  it("requires a screenshot on first submission, lets any teammate update, and serves the screenshot privately", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, memberTwo] = await makeFullTeam(event);
    const outsider = await makeUser();

    expect(await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, null)).toEqual({
      ok: false,
      reason: "screenshot_required",
    });

    const first = await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, pngProof());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.created).toBe(true);
    expect(first.value.submission).toMatchObject({
      teamName: "Team Oduduwa",
      projectName: "CampusPay",
      hasScreenshot: true,
      finalizedAt: null,
    });

    // Teammate can see the draft and update without re-uploading a screenshot.
    const seen = await getMySubmission(db(), event, memberTwo!);
    expect(seen.canSubmit).toBe(true);
    expect(seen.submission?.id).toBe(first.value.submission.id);
    expect(seen.submission?.finalizedAt).toBeNull();

    const updated = await upsertSubmission(
      db(),
      bucket(),
      event,
      memberTwo!,
      { ...SAMPLE, projectName: "CampusPay v2", githubUrl: null },
      null,
      false,
    );
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.value.created).toBe(false);
      expect(updated.value.submission.projectName).toBe("CampusPay v2");
      expect(updated.value.submission.githubUrl).toBeNull();
      expect(updated.value.submission.finalizedAt).toBeNull();
    }

    // Team members can read their screenshot; outsiders cannot.
    expect(await readMyScreenshot(db(), bucket(), event.id, memberTwo!)).not.toBeNull();
    expect(await readMyScreenshot(db(), bucket(), event.id, outsider)).toBeNull();

    // Organizers can list all submissions for the event.
    const all = await listSubmissions(db(), event.id);
    expect(all).toHaveLength(1);
    expect(all[0]?.teamName).toBe("Team Oduduwa");
  });

  it("locks a submission permanently once finalized", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() + 86_400_000) });
    const [leader, memberTwo] = await makeFullTeam(event);

    const draft = await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, pngProof(), false);
    expect(draft.ok).toBe(true);

    const finalized = await upsertSubmission(
      db(),
      bucket(),
      event,
      memberTwo!,
      { ...SAMPLE, projectName: "CampusPay Final" },
      null,
      true,
    );
    expect(finalized.ok).toBe(true);
    if (!finalized.ok) return;
    expect(finalized.value.submission.finalizedAt).not.toBeNull();
    expect(finalized.value.submission.projectName).toBe("CampusPay Final");

    const state = await getMySubmission(db(), event, leader!);
    expect(state.canSubmit).toBe(false);
    expect(state.reason).toBe("already_finalized");
    expect(state.submission?.finalizedAt).not.toBeNull();

    expect(await upsertSubmission(db(), bucket(), event, leader!, { ...SAMPLE, projectName: "Too Late" }, null, false)).toEqual({
      ok: false,
      reason: "already_finalized",
    });
    expect(await upsertSubmission(db(), bucket(), event, memberTwo!, SAMPLE, null, true)).toEqual({
      ok: false,
      reason: "already_finalized",
    });
  });

  it("allows finalizing directly on the first submission", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() + 86_400_000) });
    const [leader] = await makeFullTeam(event);

    const direct = await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, pngProof(), true);
    expect(direct.ok).toBe(true);
    if (!direct.ok) return;
    expect(direct.value.created).toBe(true);
    expect(direct.value.submission.finalizedAt).not.toBeNull();

    expect(await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, null, false)).toEqual({
      ok: false,
      reason: "already_finalized",
    });
  });

  it("returns team overview stats and streams a structured zip export", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() + 86_400_000) });
    const [leader] = await makeFullTeam(event);
    const saved = await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, pngProof(), true);
    expect(saved.ok).toBe(true);

    const overview = await listTeamsOverview(db(), event);
    expect(overview.stats).toMatchObject({
      participants: 3,
      teams: 1,
      fullTeams: 1,
      submittedTeams: 1,
      finalizedTeams: 1,
      pendingProofs: 3,
    });
    expect(overview.teams[0]?.name).toBe("Team Oduduwa");
    expect(overview.teams[0]?.submission?.projectName).toBe("CampusPay");

    const names: string[] = [];
    for await (const entry of buildEventExportEntries(db(), bucket(), event)) {
      names.push(entry.name);
      expect(entry.data.byteLength).toBeGreaterThan(0);
    }
    expect(names.some((n) => n.endsWith("/README.txt"))).toBe(true);
    expect(names.some((n) => n.endsWith("/participants.csv"))).toBe(true);
    expect(names.some((n) => n.endsWith("/teams-summary.csv"))).toBe(true);
    expect(names.some((n) => n.endsWith("/001-team-oduduwa/team.txt"))).toBe(true);
    expect(names.some((n) => n.endsWith("/001-team-oduduwa/team.json"))).toBe(true);
    expect(names.some((n) => n.endsWith("/001-team-oduduwa/project-screenshot.png"))).toBe(true);
    expect(names.filter((n) => n.includes("/proofs/")).length).toBe(3);
  });

  it("filters overview and zip export to submitted teams only when requested", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() + 86_400_000) });
    const [submittedLeader] = await makeFullTeam(event);
    await upsertSubmission(db(), bucket(), event, submittedLeader!, SAMPLE, pngProof(), false);

    // Second team registers and fills up, but never submits a project.
    const secondMembers = [await makeUser(), await makeUser(), await makeUser()];
    for (const p of secondMembers) await register(db(), bucket(), event, p, details(p), pngProof());
    await createTeam(db(), event, secondMembers[0]!, "Unsubmitted Crew");
    const code = (await getMyRegistration(db(), event, secondMembers[0]!)).team!.inviteCode;
    for (const p of secondMembers.slice(1)) await joinTeam(db(), event, p, code);

    const all = await listTeamsOverview(db(), event);
    expect(all.teams).toHaveLength(2);

    const submittedOnly = await listTeamsOverview(db(), event, { onlySubmitted: true });
    expect(submittedOnly.teams).toHaveLength(1);
    expect(submittedOnly.teams[0]?.name).toBe("Team Oduduwa");

    const zipNames: string[] = [];
    for await (const entry of buildEventExportEntries(db(), bucket(), event, { onlySubmitted: true })) {
      zipNames.push(entry.name);
    }
    expect(zipNames.some((n) => n.includes("team-oduduwa"))).toBe(true);
    expect(zipNames.some((n) => n.includes("unsubmitted-crew"))).toBe(false);
  });

  it("refuses submissions once the event deadline has passed", async () => {
    const event = await makeEvent({ teamSize: 3, endsAt: new Date(Date.now() - 60_000) });
    const [leader] = await makeFullTeam(event);
    const state = await getMySubmission(db(), event, leader!);
    expect(state).toMatchObject({ canSubmit: false, reason: "submissions_closed", teamName: "Team Oduduwa" });
    expect(await upsertSubmission(db(), bucket(), event, leader!, SAMPLE, pngProof())).toEqual({
      ok: false,
      reason: "submissions_closed",
    });
  });
});
