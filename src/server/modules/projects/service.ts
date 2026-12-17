import { and, asc, desc, eq, getTableColumns, isNull, or, sql } from "drizzle-orm";
import type {
  AdminTeamMember,
  AdminTeamOverview,
  AdminTeamsResponse,
  MySubmissionResponse,
  SubmissionInput,
  TeamSubmission,
} from "../../../shared/projects";
import { deadlineCheck, deadlineEnd } from "../../../shared/events";
import type { Db } from "../../db";
import type { JudgingSheetRow } from "../../lib/googleSheets";
import { imageExtension, putUploadedImage, type UploadedImage } from "../../lib/images";
import type { ZipEntry } from "../../lib/zip";
import { user } from "../auth/schema";
import type { SessionUser } from "../auth/session";
import type { events } from "../events/schema";
import { scores } from "../judging/schema";
import { participants, teamMembers, teams } from "../registrations/schema";
import { submissions } from "./schema";

type Event = typeof events.$inferSelect;
type SubmissionRow = typeof submissions.$inferSelect;

export type Refusal =
  | "not_in_team"
  | "team_not_full"
  | "submissions_closed"
  | "upload_too_slow"
  | "screenshot_required"
  | "already_finalized"
  | "changed_since"
  | "save_raced"
  | "team_on_hold";
export type Outcome<T = void> = { ok: true; value: T } | { ok: false; reason: Refusal };

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const no = (reason: Refusal): Outcome<never> => ({ ok: false, reason });

/** `startedAt` is when the request reached us; the deadline is judged by that, not by when the upload ended. */
function submissionWindow(event: Event, startedAt = Date.now()): "open" | "closed" | "too_slow" {
  return event.status === "live" ? deadlineCheck(event.endsAt, startedAt) : "closed";
}

function toDto(row: SubmissionRow, teamName: string): TeamSubmission {
  return {
    id: row.id,
    teamId: row.teamId,
    teamName,
    projectName: row.projectName,
    about: row.about,
    why: row.why,
    partnerIntegration: row.partnerIntegration,
    liveUrl: row.liveUrl,
    presentationUrl: row.presentationUrl,
    githubUrl: row.githubUrl,
    hasScreenshot: Boolean(row.screenshotKey),
    finalizedAt: row.finalizedAt ? row.finalizedAt.toISOString() : null,
    submittedAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Rejections made after the deadline are only recorded (SEC-16): they can't be fixed any more, so they must not
 * hold a final submission that is still uploading. Only rejections up to this moment count.
 */
function holdCutoff(event: Event): number {
  return event.endsAt ? deadlineEnd(event.endsAt) : Number.MAX_SAFE_INTEGER;
}

/** The person's team, its size and its submission (if any) in one D1 round trip (SPEED-1). */
async function loadTeamForUser(db: Db, eventId: string, userId: string, cutoff = Number.MAX_SAFE_INTEGER) {
  const row = await db
    .select({
      teamId: teams.id,
      teamName: teams.name,
      memberCount: sql<number>`(SELECT COUNT(*) FROM team_members m WHERE m.team_id = ${teams.id})`,
      // Members whose signup screenshot an organizer rejected, as a JSON array of [userId, name].
      rejected: sql<string>`(SELECT json_group_array(json_array(p.user_id, p.full_name)) FROM team_members m
        JOIN participants p ON p.user_id = m.user_id AND p.event_id = m.event_id
        WHERE m.team_id = ${teams.id} AND p.proof_status = 'rejected'
          AND (p.proof_reviewed_at IS NULL OR p.proof_reviewed_at <= ${cutoff}))`,
      submission: getTableColumns(submissions),
    })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .leftJoin(submissions, eq(submissions.teamId, teams.id))
    .where(and(eq(teamMembers.eventId, eventId), eq(teamMembers.userId, userId)))
    .get();
  return row ?? null;
}

function isUniqueViolation(err: unknown): boolean {
  const text = `${(err as { message?: unknown })?.message ?? ""} ${(err as { cause?: { message?: unknown } })?.cause?.message ?? ""}`;
  return /UNIQUE constraint failed/i.test(text);
}

/** Who holds up the team's final submission: members whose signup screenshot was rejected. */
function holdOf(rejectedJson: string | null, userId: string): MySubmissionResponse["onHold"] {
  const rows = JSON.parse(rejectedJson ?? "[]") as [string, string][];
  if (rows.length === 0) return null;
  return { you: rows.some(([id]) => id === userId), others: rows.filter(([id]) => id !== userId).map(([, name]) => name) };
}

export async function getMySubmission(db: Db, event: Event, person: SessionUser): Promise<MySubmissionResponse> {
  const team = await loadTeamForUser(db, event.id, person.id, holdCutoff(event));
  if (!team) return { submission: null, teamName: null, canSubmit: false, reason: "not_in_team", onHold: null };

  const existing = team.submission;
  const isFull = team.memberCount >= event.teamSize;
  const open = submissionWindow(event) === "open";
  const finalized = Boolean(existing?.finalizedAt);
  const reason = !isFull ? "team_not_full" : finalized ? "already_finalized" : !open ? "submissions_closed" : null;

  return {
    submission: existing ? toDto(existing, team.teamName) : null,
    teamName: team.teamName,
    canSubmit: isFull && open && !finalized,
    reason,
    onHold: finalized ? null : holdOf(team.rejected, person.id),
  };
}

export async function upsertSubmission(
  db: Db,
  bucket: R2Bucket,
  event: Event,
  person: SessionUser,
  input: SubmissionInput,
  screenshot: UploadedImage | null,
  finalize = false,
  onDeleteStaleKey?: (key: string) => void,
  startedAt = Date.now(),
  base?: string | null,
): Promise<Outcome<{ submission: TeamSubmission; created: boolean }>> {
  const cutoff = holdCutoff(event);
  const team = await loadTeamForUser(db, event.id, person.id, cutoff);
  if (!team) return no("not_in_team");
  if (team.memberCount < event.teamSize) return no("team_not_full");
  const when = submissionWindow(event, startedAt);
  if (when !== "open") return no(when === "too_slow" ? "upload_too_slow" : "submissions_closed");

  let existing = team.submission;
  if (existing?.finalizedAt) return no("already_finalized");
  // `base` is the saved version the form was opened on ("" for none). A form left open must not replace newer
  // text a teammate saved, which Final submission would then lock. If this person made the last save, it goes
  // through: their own save whose reply was lost on a bad network must never block their next one.
  // Older pages send no base and aren't checked.
  const seen = (v: Date | null | undefined) => (v ? v.toISOString() : "");
  const checkBase = base !== undefined && base !== null;
  const teammateSaved = (row: { updatedAt: Date; submittedByUserId: string } | null | undefined) =>
    Boolean(row) && row!.submittedByUserId !== person.id && seen(row!.updatedAt) !== base;
  if (checkBase && teammateSaved(existing)) return no("changed_since");
  if (!existing && !screenshot) return no("screenshot_required");
  // Drafts are fine; only the final submission waits for every screenshot to be fixed (SEC-2: checked here, not in the browser).
  if (finalize && holdOf(team.rejected, person.id)) return no("team_on_hold");

  // A random part in the key, so two saves can never share (and then delete) the same file.
  const newKey = screenshot ? `submissions/${event.id}/${team.teamId}-${crypto.randomUUID()}.${imageExtension(screenshot.type)}` : null;
  if (newKey && screenshot) await putUploadedImage(bucket, newKey, screenshot);
  const dropNewFile = async () => {
    if (newKey) await bucket.delete(newKey);
  };

  const now = new Date();
  const fields = {
    submittedByUserId: person.id,
    projectName: input.projectName,
    about: input.about,
    why: input.why,
    partnerIntegration: input.partnerIntegration,
    liveUrl: input.liveUrl,
    presentationUrl: input.presentationUrl,
    githubUrl: input.githubUrl,
    finalizedAt: finalize ? now : null,
    updatedAt: now,
  };

  let created = false;
  if (!existing) {
    try {
      // Saved as a draft first; a final submission then locks it below, where the full-team check is atomic.
      const [row] = await db
        .insert(submissions)
        .values({ id: crypto.randomUUID(), eventId: event.id, teamId: team.teamId, screenshotKey: newKey!, createdAt: now, ...fields, finalizedAt: null })
        .returning();
      if (!finalize) return ok({ submission: toDto(row!, team.teamName), created: true });
      existing = row!;
      created = true;
    } catch (err) {
      if (!isUniqueViolation(err)) {
        await dropNewFile();
        throw err;
      }
      // A teammate saved first. Carry on as an edit of their draft, unless this form never saw it.
      existing = (await db.select().from(submissions).where(and(eq(submissions.eventId, event.id), eq(submissions.teamId, team.teamId))).get()) ?? null;
      if (!existing) {
        await dropNewFile();
        throw err;
      }
      if (checkBase && teammateSaved(existing)) {
        await dropNewFile();
        return no("changed_since");
      }
    }
  }

  // Read the file being replaced in the same transaction as the update, so when two teammates save at
  // once each removes exactly the file it replaced and none is left behind in R2.
  const keyNow = db
    .select({
      key: submissions.screenshotKey,
      finalizedAt: submissions.finalizedAt,
      updatedAt: submissions.updatedAt,
      submittedByUserId: submissions.submittedByUserId,
    })
    .from(submissions)
    .where(eq(submissions.id, existing.id));
  // At the moment it locks, the team must still be full with no rejected screenshot: a member leaving or an
  // organizer rejecting at the same instant can't slip through. Drafts don't need either.
  const lockable = finalize
    ? sql`(SELECT COUNT(*) FROM team_members m WHERE m.team_id = ${team.teamId}) >= ${event.teamSize}
        AND NOT EXISTS (SELECT 1 FROM team_members m JOIN participants p ON p.user_id = m.user_id AND p.event_id = m.event_id
          WHERE m.team_id = ${team.teamId} AND p.proof_status = 'rejected'
            AND (p.proof_reviewed_at IS NULL OR p.proof_reviewed_at <= ${cutoff}))`
    : undefined;
  // Checked again in the write itself, so a teammate saving at the same moment can't be overwritten.
  // Opened on no draft (base ""): the row this save edits must still be this person's own.
  const unchanged =
    checkBase && !created
      ? base
        ? or(eq(submissions.updatedAt, new Date(base)), eq(submissions.submittedByUserId, person.id))
        : eq(submissions.submittedByUserId, person.id)
      : undefined;
  const update = db
    .update(submissions)
    .set(newKey ? { ...fields, screenshotKey: newKey } : fields)
    .where(and(eq(submissions.id, existing.id), isNull(submissions.finalizedAt), lockable, unchanged))
    .returning();
  const [[before], [row]] = await db.batch([keyNow, update]);

  if (!row) {
    // A new row still points at the new file, so keep it.
    if (!created) await dropNewFile();
    if (before?.finalizedAt) return no("already_finalized");
    if (unchanged && teammateSaved(before)) return no("changed_since");
    // Something changed after the first check; say what.
    const now = await loadTeamForUser(db, event.id, person.id, cutoff);
    if (!now || now.memberCount < event.teamSize) return no("team_not_full");
    return no(holdOf(now.rejected, person.id) ? "team_on_hold" : "save_raced");
  }

  const oldKey = before?.key;
  if (newKey && oldKey && oldKey !== newKey) {
    if (onDeleteStaleKey) onDeleteStaleKey(oldKey);
    else await bucket.delete(oldKey);
  }
  return ok({ submission: toDto(row, team.teamName), created });
}

export async function readMyScreenshot(db: Db, bucket: R2Bucket, eventId: string, person: SessionUser): Promise<R2ObjectBody | null> {
  const key = (await loadTeamForUser(db, eventId, person.id))?.submission?.screenshotKey;
  return key ? bucket.get(key) : null;
}

export async function readSubmissionScreenshot(db: Db, bucket: R2Bucket, eventId: string, submissionId: string): Promise<R2ObjectBody | null> {
  const row = await db
    .select({ screenshotKey: submissions.screenshotKey })
    .from(submissions)
    .where(and(eq(submissions.eventId, eventId), eq(submissions.id, submissionId)))
    .get();
  if (!row?.screenshotKey) return null;
  return bucket.get(row.screenshotKey);
}

export async function listSubmissions(db: Db, eventId: string): Promise<TeamSubmission[]> {
  const rows = await db
    .select({ submission: submissions, teamName: teams.name })
    .from(submissions)
    .innerJoin(teams, eq(teams.id, submissions.teamId))
    .where(eq(submissions.eventId, eventId))
    .orderBy(desc(submissions.updatedAt));
  return rows.map((r) => toDto(r.submission, r.teamName));
}

/** Blind-judging rows for Google Sheets export: project details and links only, no student PII. */
export async function listJudgingSheetRows(db: Db, eventId: string): Promise<JudgingSheetRow[]> {
  const list = await listSubmissions(db, eventId);
  list.sort((a, b) => Number(Boolean(b.finalizedAt)) - Number(Boolean(a.finalizedAt)) || a.teamName.localeCompare(b.teamName));
  return list.map((s) => ({
    teamName: s.teamName,
    projectName: s.projectName,
    about: s.about,
    why: s.why,
    partnerIntegration: s.partnerIntegration,
    liveUrl: s.liveUrl,
    demoUrl: s.presentationUrl,
    githubUrl: s.githubUrl ?? "",
    status: s.finalizedAt ? "Finalized" : "Draft",
  }));
}

function safeFilePart(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 48) || "item";
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function extensionFromKey(key: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(key);
  return match?.[1]?.toLowerCase() ?? "jpg";
}

const enc = new TextEncoder();

/** Everything an organizer view or export needs about one event, in 4 parallel queries (built for 300+ participants). */
async function loadRoster(db: Db, event: Event) {
  const [teamRows, participantRows, submissionRows, scoreRows] = await Promise.all([
    db.select().from(teams).where(eq(teams.eventId, event.id)).orderBy(asc(teams.name)),
    db
      .select({
        id: participants.id,
        userId: participants.userId,
        fullName: participants.fullName,
        googleEmail: user.email,
        phone: participants.phone,
        partnerEmail: participants.partnerEmail,
        proofStatus: participants.proofStatus,
        proofKey: participants.proofKey,
        createdAt: participants.createdAt,
        teamId: teamMembers.teamId,
        teamName: teams.name,
        leaderId: teams.leaderUserId,
      })
      .from(participants)
      .innerJoin(user, eq(user.id, participants.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.eventId, event.id), eq(teamMembers.userId, participants.userId)))
      .leftJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(eq(participants.eventId, event.id))
      .orderBy(asc(participants.createdAt)),
    db.select().from(submissions).where(eq(submissions.eventId, event.id)),
    db
      .select({ submissionId: scores.submissionId, count: sql<number>`count(*)` })
      .from(scores)
      .where(eq(scores.eventId, event.id))
      .groupBy(scores.submissionId),
  ]);
  return { teamRows, participantRows, submissionRows, scoreRows };
}

type Roster = Awaited<ReturnType<typeof loadRoster>>;

/** Last part of an R2 key: names one exact file, so a review applies to the screenshot that was seen. */
const versionOf = (key: string | null) => (key ? key.slice(key.lastIndexOf("/") + 1) : null);

function buildOverview(event: Event, roster: Roster, onlySubmitted: boolean): AdminTeamsResponse {
  const membersByTeam = new Map<string, AdminTeamMember[]>();
  let pendingProofs = 0;
  for (const p of roster.participantRows) {
    if (p.proofStatus === "pending") pendingProofs += 1;
    if (!p.teamId) continue;
    let list = membersByTeam.get(p.teamId);
    if (!list) membersByTeam.set(p.teamId, (list = []));
    list.push({
      id: p.id,
      userId: p.userId,
      fullName: p.fullName,
      googleEmail: p.googleEmail,
      phone: p.phone,
      partnerEmail: p.partnerEmail,
      isLeader: p.leaderId === p.userId,
      proofStatus: p.proofStatus,
      hasProof: Boolean(p.proofKey),
      proofVersion: versionOf(p.proofKey),
    });
  }

  const subByTeam = new Map(roster.submissionRows.map((s) => [s.teamId, s]));
  const scoredBySub = new Map(roster.scoreRows.map((r) => [r.submissionId, Number(r.count)]));
  let fullTeams = 0;
  let submittedTeams = 0;
  let finalizedTeams = 0;

  const overview: AdminTeamOverview[] = roster.teamRows.map((t) => {
    const members = (membersByTeam.get(t.id) ?? []).sort((a, b) => Number(b.isLeader) - Number(a.isLeader));
    const sub = subByTeam.get(t.id);
    const isFull = members.length >= event.teamSize;
    if (isFull) fullTeams += 1;
    if (sub) submittedTeams += 1;
    if (sub?.finalizedAt) finalizedTeams += 1;
    return {
      id: t.id,
      name: t.name,
      inviteCode: t.inviteCode,
      createdAt: t.createdAt.toISOString(),
      isFull,
      members,
      submission: sub ? toDto(sub, t.name) : null,
      judging: sub?.finalizedAt && !t.isDemo ? { removed: sub.screenedOutAt !== null, scored: scoredBySub.get(sub.id) ?? 0 } : null,
    };
  });

  // Finalized first, then drafts, then unsubmitted; alphabetical inside each group.
  const rank = (t: AdminTeamOverview) => (t.submission?.finalizedAt ? 0 : t.submission ? 1 : 2);
  overview.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  return {
    stats: {
      participants: roster.participantRows.length,
      teams: overview.length,
      fullTeams,
      submittedTeams,
      finalizedTeams,
      pendingProofs,
    },
    teams: onlySubmitted ? overview.filter((t) => t.submission !== null) : overview,
  };
}

export async function listTeamsOverview(db: Db, event: Event, options: { onlySubmitted?: boolean } = {}): Promise<AdminTeamsResponse> {
  return buildOverview(event, await loadRoster(db, event), Boolean(options.onlySubmitted));
}

/** One file of the export: its bytes now, or an R2 key to read just before it is written. */
type ExportItem = { name: string; data: Uint8Array } | { name: string; key: string };

/** How many R2 reads run ahead of the writer. Keeps memory near (window + 1) MB while hiding R2 latency. */
const PREFETCH_WINDOW = 4;

async function* prefetched(items: ExportItem[], bucket: R2Bucket, modified: Date): AsyncGenerator<ZipEntry> {
  const pending = new Map<number, Promise<Uint8Array | null>>();
  let started = 0;
  for (let i = 0; i < items.length; i++) {
    for (; started < items.length && started <= i + PREFETCH_WINDOW; started++) {
      const item = items[started]!;
      if (!("key" in item)) continue;
      const read = bucket.get(item.key).then(async (obj) => (obj ? new Uint8Array(await obj.arrayBuffer()) : null));
      // If the download is cancelled, reads still in flight must not end up as unhandled rejections.
      read.catch(() => undefined);
      pending.set(started, read);
    }
    const item = items[i]!;
    if (!("key" in item)) {
      yield { name: item.name, data: item.data, modified };
      continue;
    }
    const data = await pending.get(i)!;
    pending.delete(i);
    if (data) yield { name: item.name, data, modified };
  }
}

/** Streams a structured archive of teams, members, project submissions, and screenshots from R2. */
export async function* buildEventExportEntries(
  db: Db,
  bucket: R2Bucket,
  event: Event,
  options: { onlySubmitted?: boolean } = {},
): AsyncGenerator<ZipEntry> {
  const onlySubmitted = Boolean(options.onlySubmitted);
  const roster = await loadRoster(db, event);
  const overview = buildOverview(event, roster, onlySubmitted);

  const includedTeamIds = new Set(overview.teams.map((t) => t.id));
  const participantRows = onlySubmitted
    ? roster.participantRows.filter((p) => p.teamId !== null && includedTeamIds.has(p.teamId))
    : roster.participantRows;

  const root = `${safeFilePart(event.slug)}-${onlySubmitted ? "submitted" : "all"}-export`;
  const now = new Date();
  const partnerName = event.partnerSignup?.name ?? "Partner";
  const items: ExportItem[] = [];
  const text = (name: string, body: string) => items.push({ name, data: enc.encode(body) });

  text(
    `${root}/README.txt`,
    [
      `${event.name} (${event.slug})`,
      `Scope: ${onlySubmitted ? "Submitted projects only" : "All teams and participants"}`,
      `Exported: ${now.toISOString()}`,
      "",
      `Participants in archive: ${participantRows.length}`,
      `Teams in archive: ${overview.teams.length}`,
      `Projects submitted: ${overview.stats.submittedTeams} (${overview.stats.finalizedTeams} finalized)`,
      `Screenshots waiting review: ${overview.stats.pendingProofs}`,
      "",
      "Folders:",
      "- participants.csv: registered participants included in this export",
      "- teams-summary.csv: one row per team with project links and members",
      "- teams/<number>-<team-name>/: full details, project screenshot and member signup proofs",
      "",
    ].join("\n"),
  );

  const participantHeader = ["Full name", "Google email", "Phone", `${partnerName} email`, "Proof status", "Team", "Role", "Registered at"]
    .map(csvCell)
    .join(",");
  text(
    `${root}/participants.csv`,
    [
      participantHeader,
      ...participantRows.map((p) =>
        [
          p.fullName,
          p.googleEmail,
          p.phone,
          p.partnerEmail,
          p.proofStatus,
          p.teamName ?? "",
          p.teamId ? (p.leaderId === p.userId ? "Leader" : "Member") : "",
          p.createdAt.toISOString(),
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n"),
  );

  const teamHeader = ["Team name", "Members count", "Members", "Submission status", "Project name", "Project link", "Project demo link", "GitHub link", "Finalized at"]
    .map(csvCell)
    .join(",");
  text(
    `${root}/teams-summary.csv`,
    [
      teamHeader,
      ...overview.teams.map((t) => {
        const status = t.submission?.finalizedAt ? "Finalized" : t.submission ? "Draft" : "Not submitted";
        return [
          t.name,
          `${t.members.length}/${event.teamSize}`,
          t.members.map((m) => `${m.fullName} (${m.googleEmail})`).join("; "),
          status,
          t.submission?.projectName ?? "",
          t.submission?.liveUrl ?? "",
          t.submission?.presentationUrl ?? "",
          t.submission?.githubUrl ?? "",
          t.submission?.finalizedAt ?? "",
        ]
          .map(csvCell)
          .join(",");
      }),
    ].join("\r\n"),
  );

  const proofKeyByParticipant = new Map(participantRows.map((p) => [p.id, p.proofKey]));
  const screenshotKeyByTeam = new Map(roster.submissionRows.map((s) => [s.teamId, s.screenshotKey]));

  overview.teams.forEach((team, i) => {
    const folder = `${root}/teams/${String(i + 1).padStart(3, "0")}-${safeFilePart(team.name)}`;
    const sub = team.submission;
    const lines = [
      `TEAM: ${team.name}`,
      `Status: ${team.isFull ? "Complete" : "Incomplete"} (${team.members.length}/${event.teamSize} members)`,
      `Created: ${team.createdAt}`,
      "",
      "MEMBERS:",
      ...team.members.map(
        (m, idx) =>
          `  ${idx + 1}. ${m.fullName}${m.isLeader ? " (Leader)" : ""} | Email: ${m.googleEmail} | Phone: ${m.phone} | ${partnerName}: ${m.partnerEmail} | Proof: ${m.proofStatus}`,
      ),
      "",
    ];
    if (sub) {
      lines.push(
        `PROJECT SUBMISSION (${sub.finalizedAt ? `FINALIZED ${sub.finalizedAt}` : `DRAFT, updated ${sub.updatedAt}`}):`,
        `Project name: ${sub.projectName}`,
        `Project link: ${sub.liveUrl}`,
        `Project demo: ${sub.presentationUrl}`,
        `GitHub link: ${sub.githubUrl ?? "None"}`,
        "",
        "1. About the project:",
        sub.about,
        "",
        "2. Why this project:",
        sub.why,
        "",
        `3. How they used ${partnerName}:`,
        sub.partnerIntegration,
        "",
      );
    } else {
      lines.push("PROJECT SUBMISSION: Not submitted yet.", "");
    }
    text(`${folder}/team.txt`, lines.join("\n"));
    // The invite code is a join secret; an export file has no reason to carry it.
    const { inviteCode: _inviteCode, ...teamForFile } = team;
    text(`${folder}/team.json`, JSON.stringify(teamForFile, null, 2));

    const screenshotKey = screenshotKeyByTeam.get(team.id);
    if (screenshotKey) items.push({ name: `${folder}/project-screenshot.${extensionFromKey(screenshotKey)}`, key: screenshotKey });
    team.members.forEach((member, mIdx) => {
      const proofKey = proofKeyByParticipant.get(member.id);
      if (!proofKey) return;
      items.push({
        name: `${folder}/proofs/${String(mIdx + 1).padStart(2, "0")}-${safeFilePart(member.fullName)}-proof.${extensionFromKey(proofKey)}`,
        key: proofKey,
      });
    });
  });

  yield* prefetched(items, bucket, now);
}
