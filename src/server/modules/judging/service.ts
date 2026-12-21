import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db";
import { deadlineEnd } from "../../../shared/events";
import {
  DISAGREEMENT_POINTS,
  judgeLabel,
  marksTotal,
  compareRanked,
  middleOf,
  round2,
  type JudgeProject,
  type JudgeScore,
  type JudgingResponse,
  type JudgingState,
  type LeaderboardResponse,
  type LeaderboardReview,
  type LeaderboardRow,
  type ResultRow,
  type ResultsResponse,
} from "../../../shared/judging";
import { user } from "../auth/schema";
import { events } from "../events/schema";
import { submissions } from "../projects/schema";
import { teamMembers, teams } from "../registrations/schema";
import { scores } from "./schema";
import { auditEntryIfChanged, type Actor } from "../access/service";
import { userRoles } from "../access/schema";

type EventRow = typeof events.$inferSelect;

/** Judging opens once submissions are over (the end of 11:59, SEC-16) and stays open until organizers close it. */
export function judgingState(event: EventRow, now: number): JudgingState {
  if (!event.rubric) return "not_ready";
  if (event.judgingClosedAt) return "closed";
  if (event.endsAt && now <= deadlineEnd(event.endsAt)) return "waiting";
  return "open";
}

/** Final submissions: locked, and not the organizers' demo team. Judges get the ones organizers haven't screened out. */
function finalProjects(db: Db, eventId: string) {
  return db
    .select({
      id: submissions.id,
      teamId: submissions.teamId,
      teamName: teams.name,
      projectName: submissions.projectName,
      about: submissions.about,
      why: submissions.why,
      partnerIntegration: submissions.partnerIntegration,
      liveUrl: submissions.liveUrl,
      presentationUrl: submissions.presentationUrl,
      githubUrl: submissions.githubUrl,
      screenedOutAt: submissions.screenedOutAt,
      topic: submissions.judgingTopic,
      organizerNote: submissions.organizerNote,
    })
    .from(submissions)
    .innerJoin(teams, eq(teams.id, submissions.teamId))
    .where(and(eq(submissions.eventId, eventId), isNotNull(submissions.finalizedAt), eq(teams.isDemo, false)))
    .orderBy(sql`${submissions.judgingOrder} IS NULL`, asc(submissions.judgingOrder), asc(teams.name));
}

/** What one judge sees: every project not screened out, and only their own score for it. Never another judge's. */
export async function judgeView(db: Db, event: EventRow, judgeId: string, now: number): Promise<JudgingResponse> {
  const state = judgingState(event, now);
  const base = {
    state,
    opensAt: event.endsAt ? new Date(deadlineEnd(event.endsAt) + 1).toISOString() : null,
    partnerName: event.partnerSignup?.name ?? "the partner",
    rubric: event.rubric ?? null,
  };
  if (state === "not_ready" || state === "waiting") return { ...base, projects: [] };

  const [all, mine, myTeam] = await Promise.all([
    finalProjects(db, event.id),
    db
      .select({ submissionId: scores.submissionId, marks: scores.marks, total: scores.total, notes: scores.notes, updatedAt: scores.updatedAt })
      .from(scores)
      .where(and(eq(scores.eventId, event.id), eq(scores.judgeUserId, judgeId))),
    db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(and(eq(teamMembers.eventId, event.id), eq(teamMembers.userId, judgeId))).get(),
  ]);
  const byProject = new Map(mine.map((s) => [s.submissionId, s]));
  return {
    ...base,
    projects: all.filter((p) => !p.screenedOutAt).map(({ teamId, screenedOutAt: _, ...p }): JudgeProject => {
      const s = byProject.get(p.id);
      return {
        ...p,
        ownTeam: teamId === myTeam?.teamId,
        myScore: s ? { marks: s.marks, total: s.total, notes: s.notes, updatedAt: s.updatedAt.toISOString() } : null,
      };
    }),
  };
}

export type ScoreRefusal = "not_open" | "closed" | "not_found" | "own_team";

/**
 * Saves (or changes) one judge's score for one project. The write itself re-checks that judging is still open and
 * the project is still a judged final submission, so a score can't land after organizers close judging, even
 * in the same instant. Only the judge's own row is touched: the unique (project, judge) key keeps scores apart.
 */
export async function saveScore(
  db: Db,
  event: EventRow,
  judge: Actor,
  submissionId: string,
  input: { marks: Record<string, number>; notes: string },
  now: number,
): Promise<{ ok: true; total: number; updatedAt: string } | { ok: false; reason: ScoreRefusal }> {
  const state = judgingState(event, now);
  if (state === "closed") return { ok: false, reason: "closed" };
  if (state !== "open") return { ok: false, reason: "not_open" };

  const project = await db
    .select({ teamId: submissions.teamId })
    .from(submissions)
    .innerJoin(teams, eq(teams.id, submissions.teamId))
    .where(
      and(
        eq(submissions.id, submissionId),
        eq(submissions.eventId, event.id),
        isNotNull(submissions.finalizedAt),
        isNull(submissions.screenedOutAt),
        eq(teams.isDemo, false),
      ),
    )
    .get();
  if (!project) return { ok: false, reason: "not_found" };

  const onTeam = await db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, project.teamId), eq(teamMembers.userId, judge.id)))
    .get();
  if (onTeam) return { ok: false, reason: "own_team" };

  const total = round2(marksTotal(input.marks));
  const marks = JSON.stringify(input.marks);
  // Raw statements so the "still open" check and the audit row share one batch with the write (see auditEntryIfChanged).
  const write = db.$client
    .prepare(
      `INSERT INTO scores (id, event_id, submission_id, judge_user_id, marks, total, notes, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM events WHERE id = ? AND judging_closed_at IS NULL AND rubric IS NOT NULL)
         AND EXISTS (SELECT 1 FROM submissions s JOIN teams t ON t.id = s.team_id
                     WHERE s.id = ? AND s.finalized_at IS NOT NULL AND s.screened_out_at IS NULL AND t.is_demo = 0)
         AND NOT EXISTS (SELECT 1 FROM team_members m JOIN submissions s ON s.team_id = m.team_id
                         WHERE s.id = ? AND m.user_id = ?)
       ON CONFLICT (submission_id, judge_user_id) DO UPDATE SET
         marks = excluded.marks, total = excluded.total, notes = excluded.notes, updated_at = excluded.updated_at`,
    )
    .bind(crypto.randomUUID(), event.id, submissionId, judge.id, marks, total, input.notes, now, now, event.id, submissionId, submissionId, judge.id);
  const [result] = await db.$client.batch([
    write,
    auditEntryIfChanged(db, judge, "judging.score", event.id, { type: "submission", id: submissionId }, { total }),
  ]);
  if (!result?.meta.changes) {
    // Lost a race with "Close judging" (or the project left judging): say which, from what is true now.
    const fresh = await db.select({ closedAt: events.judgingClosedAt }).from(events).where(eq(events.id, event.id)).get();
    return { ok: false, reason: fresh?.closedAt ? "closed" : "not_found" };
  }
  return { ok: true, total, updatedAt: new Date(now).toISOString() };
}

/** Plain average of the judges who scored a project: their totals added up, divided by how many they are. */
export function averageOf(rows: Array<{ marks: Record<string, number>; total: number }>, criteriaIds: string[]) {
  if (rows.length === 0) return { average: null, middle: null, criteriaAverage: {}, spread: 0 };
  const sum = rows.reduce((n, r) => n + r.total, 0);
  const criteriaAverage = Object.fromEntries(
    criteriaIds.map((id) => [id, round2(rows.reduce((n, r) => n + (r.marks[id] ?? 0), 0) / rows.length)]),
  );
  const totals = rows.map((r) => r.total);
  return { average: round2(sum / rows.length), middle: middleOf(totals), criteriaAverage, spread: round2(Math.max(...totals) - Math.min(...totals)) };
}

/** Organizers' read-only view of the projects with the judges: every judge's score and each average, highest first. */
export async function resultsView(db: Db, event: EventRow, now: number): Promise<ResultsResponse> {
  const [finals, all, judgeRows] = await Promise.all([
    finalProjects(db, event.id),
    db
      .select({
        submissionId: scores.submissionId,
        judgeId: scores.judgeUserId,
        judgeName: user.name,
        marks: scores.marks,
        total: scores.total,
        notes: scores.notes,
        updatedAt: scores.updatedAt,
      })
      .from(scores)
      .innerJoin(user, eq(user.id, scores.judgeUserId))
      .where(eq(scores.eventId, event.id))
      .orderBy(asc(user.name)),
    db
      .select({ id: user.id, name: user.name })
      .from(userRoles)
      .innerJoin(user, eq(user.id, userRoles.userId))
      .where(and(eq(userRoles.role, "judge"), eq(userRoles.scope, event.id)))
      .orderBy(asc(user.name)),
  ]);
  const ids = event.rubric?.criteria.map((c) => c.id) ?? [];
  const projects = finals.filter((p) => !p.screenedOutAt);
  const screenedOut = finals
    .filter((p) => p.screenedOutAt)
    .map((p) => ({ id: p.id, teamName: p.teamName, projectName: p.projectName, liveUrl: p.liveUrl }));
  const judged = new Set(projects.map((p) => p.id));
  const byProject = new Map<string, JudgeScore[]>();
  for (const s of all) {
    if (!judged.has(s.submissionId)) continue;
    const list = byProject.get(s.submissionId) ?? [];
    list.push({ judgeId: s.judgeId, judgeName: s.judgeName, marks: s.marks, total: s.total, notes: s.notes, updatedAt: s.updatedAt.toISOString() });
    byProject.set(s.submissionId, list);
  }
  const rows: ResultRow[] = projects.map((p) => {
    const list = byProject.get(p.id) ?? [];
    return { id: p.id, teamName: p.teamName, projectName: p.projectName, liveUrl: p.liveUrl, judgeCount: list.length, scores: list, ...averageOf(list, ids) };
  });
  rows.sort(compareRanked);

  // Anyone who scored counts as a judge here too, even if their role was later removed, so no score is hidden.
  const judges = new Map(judgeRows.map((j) => [j.id, { ...j, scored: 0 }]));
  for (const s of all) {
    if (!judged.has(s.submissionId)) continue;
    const j = judges.get(s.judgeId) ?? { id: s.judgeId, name: s.judgeName, scored: 0 };
    j.scored += 1;
    judges.set(s.judgeId, j);
  }
  return { state: judgingState(event, now), rubric: event.rubric ?? null, judges: [...judges.values()], projects: rows, screenedOut };
}

/**
 * Public read-only leaderboard: ranked final projects with their live links and anonymized judge reviews
 * ("Judge A", "Judge B", "Judge C", ...). Never reads or returns judge names or user IDs.
 */
export async function leaderboardView(db: Db, event: EventRow, now: number): Promise<LeaderboardResponse> {
  const [finals, all] = await Promise.all([
    finalProjects(db, event.id),
    db
      .select({
        submissionId: scores.submissionId,
        judgeId: scores.judgeUserId,
        marks: scores.marks,
        total: scores.total,
        notes: scores.notes,
      })
      .from(scores)
      .where(eq(scores.eventId, event.id))
      .orderBy(asc(scores.judgeUserId)),
  ]);
  const ids = event.rubric?.criteria.map((c) => c.id) ?? [];
  const projects = finals.filter((p) => !p.screenedOutAt);
  const judged = new Set(projects.map((p) => p.id));
  const byProject = new Map<string, Array<{ marks: Record<string, number>; total: number; notes: string }>>();
  for (const s of all) {
    if (!judged.has(s.submissionId)) continue;
    const list = byProject.get(s.submissionId) ?? [];
    list.push({ marks: s.marks, total: s.total, notes: s.notes });
    byProject.set(s.submissionId, list);
  }
  const rows: LeaderboardRow[] = projects.map((p) => {
    const list = byProject.get(p.id) ?? [];
    const { average, middle, criteriaAverage } = averageOf(list, ids);
    const reviews: LeaderboardReview[] = list.map((s, i) => ({
      label: judgeLabel(i),
      marks: s.marks,
      total: s.total,
      notes: s.notes,
    }));
    return {
      id: p.id,
      teamName: p.teamName,
      projectName: p.projectName,
      liveUrl: p.liveUrl,
      average,
      middle,
      criteriaAverage,
      judgeCount: list.length,
      reviews,
      organizerNote: p.organizerNote ?? null,
    };
  });
  rows.sort(compareRanked);
  return { state: judgingState(event, now), rubric: event.rubric ?? null, projects: rows };
}

export const isDisagreement = (row: Pick<ResultRow, "judgeCount" | "spread">) => row.judgeCount > 1 && row.spread >= DISAGREEMENT_POINTS;

/** Close or reopen judging. One statement plus its audit row, only when something changed. */
export async function setJudgingClosed(db: Db, event: EventRow, actor: Actor, closed: boolean, now: number) {
  const change = closed
    ? db.$client.prepare("UPDATE events SET judging_closed_at = ? WHERE id = ? AND judging_closed_at IS NULL").bind(now, event.id)
    : db.$client.prepare("UPDATE events SET judging_closed_at = NULL WHERE id = ? AND judging_closed_at IS NOT NULL").bind(event.id);
  await db.$client.batch([change, auditEntryIfChanged(db, actor, closed ? "judging.close" : "judging.reopen", event.id)]);
}


export type ScreeningResult = "ok" | "not_found" | "scored";

/**
 * Screen a final project out of judging, or put it back. Out, judges can't see or score it. A project a judge has
 * already scored can't be screened out: the statement itself checks, so a score that lands at the same moment wins
 * and the project stays. Putting one back always works. One statement plus its audit row, only when something changed.
 */
export async function setScreenedOut(db: Db, event: EventRow, actor: Actor, submissionId: string, out: boolean, now: number): Promise<ScreeningResult> {
  const judgeable = `id = ? AND event_id = ? AND finalized_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = submissions.team_id AND t.is_demo = 0)`;
  const change = out
    ? db.$client
        .prepare(
          `UPDATE submissions SET screened_out_at = ? WHERE ${judgeable} AND screened_out_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM scores WHERE scores.submission_id = submissions.id)`,
        )
        .bind(now, submissionId, event.id)
    : db.$client.prepare(`UPDATE submissions SET screened_out_at = NULL WHERE ${judgeable} AND screened_out_at IS NOT NULL`).bind(submissionId, event.id);
  await db.$client.batch([
    change,
    auditEntryIfChanged(db, actor, out ? "judging.screen_out" : "judging.screen_in", event.id, { type: "submission", id: submissionId }),
  ]);
  const found = await db
    .select({ screenedOutAt: submissions.screenedOutAt })
    .from(submissions)
    .innerJoin(teams, eq(teams.id, submissions.teamId))
    .where(and(eq(submissions.id, submissionId), eq(submissions.eventId, event.id), isNotNull(submissions.finalizedAt), eq(teams.isDemo, false)))
    .get();
  if (!found) return "not_found";
  if (out && !found.screenedOutAt) return "scored";
  return "ok";
}
