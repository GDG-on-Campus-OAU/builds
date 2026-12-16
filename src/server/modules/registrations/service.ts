import type { BulkEmail } from "../../../shared/registrations";
import { and, asc, count, eq, gt, ne, sql } from "drizzle-orm";
import { beatDeadline, deadlineEnd } from "../../../shared/events";
import type { Db } from "../../db";
import type { InvitePreview, MyRegistration, ParticipantRow, RegisterInput, RegistrationStats } from "../../../shared/registrations";
import { user } from "../auth/schema";
import type { SessionUser } from "../auth/session";
import { auditLog } from "../access/schema";
import { auditEntryIfChanged, type Actor } from "../access/service";
import type { events } from "../events/schema";
import { proofKey, proofKeyFor, proofVersionOf, putProof, type ProofFile } from "./proofs";
import { participants, teamMembers, teams } from "./schema";

type Event = typeof events.$inferSelect;

export type Refusal =
  | "registration_closed"
  | "already_registered"
  | "partner_email_taken"
  | "not_registered"
  | "already_in_team"
  | "team_name_taken"
  | "team_not_found"
  | "team_full"
  | "not_in_team"
  | "leader_has_members"
  | "proof_already_approved"
  | "participant_not_found"
  | "proof_required"
  | "team_locked"
  | "proof_changed"
  | "own_proof"
  | "uploads_closed";

export type Outcome<T = void> = { ok: true; value: T } | { ok: false; reason: Refusal };
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const no = (reason: Refusal): Outcome<never> => ({ ok: false, reason });

const isOpen = (event: Event) => event.status === "live" && event.registrationOpen;

/** A rejected screenshot can be fixed until the hackathon ends, even after registration closes. Judged, like a
 * submission, by when the upload reached us, so a team on hold can still be freed at 11:59 pm on slow data. */
const canFixProof = (event: Event, startedAt: number) => event.status === "live" && beatDeadline(event.endsAt, startedAt);

/** No 0/O or 1/I, so codes read out loud or typed from a screenshot still work. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

function isUniqueViolation(err: unknown): boolean {
  const text = `${(err as { message?: unknown })?.message ?? ""} ${(err as { cause?: { message?: unknown } })?.cause?.message ?? ""}`;
  return /UNIQUE constraint failed|PRIMARY KEY/i.test(text);
}

async function findParticipant(db: Db, eventId: string, userId: string) {
  return db
    .select({ id: participants.id, proofStatus: participants.proofStatus })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), eq(participants.userId, userId)))
    .get();
}

async function findMembership(db: Db, eventId: string, userId: string) {
  return db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(and(eq(teamMembers.eventId, eventId), eq(teamMembers.userId, userId)))
    .get();
}

async function memberCount(db: Db, teamId: string): Promise<number> {
  const row = await db.select({ n: count() }).from(teamMembers).where(eq(teamMembers.teamId, teamId)).get();
  return row?.n ?? 0;
}

export async function register(
  db: Db,
  bucket: R2Bucket,
  event: Event,
  person: SessionUser,
  input: RegisterInput,
  proof: ProofFile | null,
): Promise<Outcome> {
  if (!isOpen(event)) return no("registration_closed");
  if (event.partnerSignup && (!proof || input.confirmedPartnerSignup !== "true")) return no("proof_required");
  if (await findParticipant(db, event.id, person.id)) return no("already_registered");

  const id = crypto.randomUUID();
  const key = event.partnerSignup && proof ? proofKey(event.id, id, proof) : null;
  // Store the screenshot first: a participant row never points at a missing file.
  if (key && proof) await putProof(bucket, key, proof);
  try {
    await db.insert(participants).values({
      id,
      eventId: event.id,
      userId: person.id,
      fullName: input.fullName,
      phone: input.phone,
      partnerEmail: input.partnerEmail,
      proofKey: key,
      // Nothing to check when the event has no partner signup.
      proofStatus: key ? "pending" : "approved",
    });
  } catch (err) {
    if (key) await bucket.delete(key);
    if (!isUniqueViolation(err)) throw err;
    return (await findParticipant(db, event.id, person.id)) ? no("already_registered") : no("partner_email_taken");
  }
  return ok(undefined);
}

/** A new screenshot goes back to "pending". An approved one can't be replaced. */
export async function replaceProof(
  db: Db,
  bucket: R2Bucket,
  event: Event,
  person: SessionUser,
  proof: ProofFile,
  startedAt = Date.now(),
): Promise<Outcome> {
  if (!canFixProof(event, startedAt)) return no("uploads_closed");
  const current = await db
    .select({ id: participants.id, key: participants.proofKey, status: participants.proofStatus })
    .from(participants)
    .where(and(eq(participants.eventId, event.id), eq(participants.userId, person.id)))
    .get();
  if (!current) return no("not_registered");
  if (!event.partnerSignup) return no("proof_required");
  if (current.status === "approved") return no("proof_already_approved");

  const key = proofKey(event.id, current.id, proof);
  await putProof(bucket, key, proof);
  // Only replace if it still isn't approved: an organizer may have approved it a moment ago.
  const result = await db
    .update(participants)
    .set({ proofKey: key, proofStatus: "pending", proofReviewedBy: null, proofReviewedAt: null })
    .where(and(eq(participants.id, current.id), ne(participants.proofStatus, "approved")))
    .run();
  if (result.meta.changes === 0) {
    await bucket.delete(key);
    return no("proof_already_approved");
  }
  if (current.key) await bucket.delete(current.key);
  return ok(undefined);
}

/**
 * Approves or rejects the exact screenshot the organizer saw (`proofVersion`). If the participant swapped it
 * in the meantime, nothing changes. Nobody reviews their own screenshot. The audit row commits with the change.
 */
export async function reviewProof(
  db: Db,
  event: Event,
  reviewer: SessionUser & Actor,
  participantId: string,
  status: "approved" | "rejected",
  proofVersion: string | null,
): Promise<Outcome<{ reopened: boolean; fixable: boolean }>> {
  const key = proofVersion === null ? null : proofKeyFor(event.id, proofVersion);
  // After the deadline nobody can send a new screenshot or submit again, so a rejection must not turn a final
  // submission back into a draft: that would drop the team from judging for good.
  const fixable = event.status === "live" && (!event.endsAt || Date.now() <= deadlineEnd(event.endsAt));
  const statements = [
    db.$client
      .prepare(
        // Pressing the same decision again keeps the first time: a rejection from before the deadline must
        // stay one, or it would stop holding the team (see holdCutoff in projects/service.ts).
        `UPDATE participants SET proof_reviewed_by = CASE WHEN proof_status = ? THEN proof_reviewed_by ELSE ? END,
           proof_reviewed_at = CASE WHEN proof_status = ? THEN proof_reviewed_at ELSE ? END, proof_status = ?
         WHERE id = ? AND event_id = ? AND user_id != ? AND proof_key IS ?`,
      )
      .bind(status, reviewer.id, status, Date.now(), status, participantId, event.id, reviewer.id, key),
    auditEntryIfChanged(db, reviewer, "proof.review", event.id, { type: "participant", id: participantId }, { status }),
  ];
  if (status === "rejected" && fixable) {
    // A team that made its final submission before anyone checked its screenshots goes back to a draft, kept as is,
    // until the person sends a real one. Runs in the same batch, and only if the review above matched.
    statements.push(
      db.$client
        .prepare(
          `UPDATE submissions SET finalized_at = NULL
           WHERE event_id = ? AND finalized_at IS NOT NULL AND team_id = (
             SELECT tm.team_id FROM team_members tm
             JOIN participants p ON p.user_id = tm.user_id AND p.event_id = tm.event_id
             WHERE p.id = ? AND p.event_id = ? AND p.proof_status = 'rejected' AND p.proof_key IS ?)`,
        )
        .bind(event.id, participantId, event.id, key),
    );
  }
  const [updated, , reopened] = await db.$client.batch(statements);
  if (updated!.meta.changes > 0) return ok({ reopened: (reopened?.meta.changes ?? 0) > 0, fixable });

  const row = await db
    .select({ userId: participants.userId })
    .from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, event.id)))
    .get();
  if (!row) return no("participant_not_found");
  return no(row.userId === reviewer.id ? "own_proof" : "proof_changed");
}

export type RejectionRecipients = {
  rejected: { name: string; email: string };
  teamName: string | null;
  teammates: { name: string; email: string }[];
};

/** The person whose screenshot was rejected and, if they're in a team, everyone else in it. Google emails, two reads. */
export async function rejectionRecipients(db: Db, event: Event, participantId: string): Promise<RejectionRecipients | null> {
  const person = await db
    .select({ userId: participants.userId, name: participants.fullName, email: user.email, teamId: teamMembers.teamId, teamName: teams.name })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .leftJoin(teamMembers, and(eq(teamMembers.userId, participants.userId), eq(teamMembers.eventId, participants.eventId)))
    .leftJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(and(eq(participants.id, participantId), eq(participants.eventId, event.id)))
    .get();
  if (!person) return null;

  const teammates = person.teamId
    ? await db
        .select({ name: participants.fullName, email: user.email })
        .from(teamMembers)
        .innerJoin(participants, and(eq(participants.userId, teamMembers.userId), eq(participants.eventId, teamMembers.eventId)))
        .innerJoin(user, eq(user.id, teamMembers.userId))
        .where(and(eq(teamMembers.teamId, person.teamId), ne(teamMembers.userId, person.userId)))
        .orderBy(asc(teamMembers.joinedAt))
    : [];
  return { rejected: { name: person.name, email: person.email }, teamName: person.teamName ?? null, teammates };
}

/** Returns the stored screenshot for an organizer, or null. The caller checks permission. */
export async function readProofFor(
  db: Db,
  bucket: R2Bucket,
  event: Event,
  participantId: string,
  version?: string,
): Promise<R2ObjectBody | null> {
  const row = await db
    .select({ key: participants.proofKey })
    .from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, event.id)))
    .get();
  if (!row?.key) return null;
  // Asked for one exact screenshot that has since been replaced: show nothing rather than the new one.
  if (version !== undefined && proofVersionOf(row.key) !== version) return null;
  return bucket.get(row.key);
}

export async function createTeam(db: Db, event: Event, person: SessionUser, name: string): Promise<Outcome> {
  if (!isOpen(event)) return no("registration_closed");
  const [participant, membership] = await Promise.all([
    findParticipant(db, event.id, person.id),
    findMembership(db, event.id, person.id),
  ]);
  if (!participant) return no("not_registered");
  if (membership) return no("already_in_team");

  const teamId = crypto.randomUUID();
  try {
    // One batch is one transaction: if the person joined a team meanwhile, the team isn't created either.
    await db.batch([
      db.insert(teams).values({
        id: teamId,
        eventId: event.id,
        name,
        nameKey: name.toLowerCase(),
        inviteCode: newInviteCode(),
        leaderUserId: person.id,
      }),
      db.insert(teamMembers).values({ eventId: event.id, userId: person.id, teamId }),
    ]);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return (await findMembership(db, event.id, person.id)) ? no("already_in_team") : no("team_name_taken");
  }
  return ok(undefined);
}

/**
 * A team whose project is finalized is locked: nobody joins or leaves, so the people credited for
 * the project stay the people who built it. (Submissions belong to the projects module; this only reads the table.)
 */
const isLocked = (teamId: string) =>
  sql`EXISTS (SELECT 1 FROM submissions WHERE team_id = ${teamId} AND finalized_at IS NOT NULL)`;

async function teamIsLocked(db: Db, teamId: string): Promise<boolean> {
  const row = await db.get<{ locked: number }>(sql`SELECT ${isLocked(teamId)} AS locked`);
  return Boolean(row?.locked);
}

export async function joinTeam(db: Db, event: Event, person: SessionUser, code: string): Promise<Outcome<string>> {
  if (!isOpen(event)) return no("registration_closed");
  const [participant, membership, team] = await Promise.all([
    findParticipant(db, event.id, person.id),
    findMembership(db, event.id, person.id),
    db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(and(eq(teams.eventId, event.id), eq(teams.inviteCode, code)))
      .get(),
  ]);
  if (!participant) return no("not_registered");
  if (membership) return no("already_in_team");
  if (!team) return no("team_not_found");

  // Count, lock check and insert in one statement, so two people joining at once can't make a team of four.
  let changes: number;
  try {
    const result = await db.run(sql`
      INSERT INTO team_members (event_id, user_id, team_id, joined_at)
      SELECT ${event.id}, ${person.id}, ${team.id}, ${Date.now()}
      WHERE (SELECT COUNT(*) FROM team_members WHERE team_id = ${team.id}) < ${event.teamSize}
      AND NOT ${isLocked(team.id)}`);
    changes = result.meta.changes;
  } catch (err) {
    // The leader deleted the team between our read and the insert.
    if (/FOREIGN KEY/i.test(String((err as { cause?: unknown })?.cause ?? err))) return no("team_not_found");
    if (!isUniqueViolation(err)) throw err;
    return no("already_in_team");
  }
  if (changes > 0) return ok(team.name);
  return no((await teamIsLocked(db, team.id)) ? "team_locked" : "team_full");
}

/**
 * A leader can only leave an empty team (which deletes it), so a team never loses its leader.
 * When that deletes a draft project, its screenshot is handed to `onRemovedFile` for cleanup.
 */
export async function leaveTeam(db: Db, event: Event, person: SessionUser, onRemovedFile?: (key: string) => void): Promise<Outcome> {
  if (!isOpen(event)) return no("registration_closed");
  const membership = await findMembership(db, event.id, person.id);
  if (!membership) return no("not_in_team");
  const teamId = membership.teamId;
  const [team, draft] = await Promise.all([
    db.select({ leader: teams.leaderUserId }).from(teams).where(eq(teams.id, teamId)).get(),
    db.get<{ key: string }>(sql`SELECT screenshot_key AS key FROM submissions WHERE team_id = ${teamId}`),
  ]);

  if (team?.leader === person.id) {
    // Delete only if the leader is still alone and the project isn't finalized, in one statement,
    // so someone joining at the same moment isn't silently removed with the team.
    const result = await db.run(sql`
      DELETE FROM teams WHERE id = ${teamId}
      AND (SELECT COUNT(*) FROM team_members WHERE team_id = ${teamId}) <= 1
      AND NOT ${isLocked(teamId)}`);
    // D1 counts the cascaded team_members row too, so a successful delete reports 2.
    if (result.meta.changes > 0) {
      if (draft?.key) onRemovedFile?.(draft.key);
      return ok(undefined);
    }
    return no((await teamIsLocked(db, teamId)) ? "team_locked" : "leader_has_members");
  }
  const result = await db.run(sql`
    DELETE FROM team_members WHERE event_id = ${event.id} AND user_id = ${person.id} AND NOT ${isLocked(teamId)}`);
  if (result.meta.changes > 0) return ok(undefined);
  return no((await teamIsLocked(db, teamId)) ? "team_locked" : "not_in_team");
}

export async function getMyRegistration(db: Db, event: Event, person: SessionUser): Promise<MyRegistration> {
  const [participant, membership] = await Promise.all([
    findParticipant(db, event.id, person.id),
    findMembership(db, event.id, person.id),
  ]);
  const proofStatus = participant?.proofStatus ?? null;
  if (!membership) return { registered: Boolean(participant), proofStatus, team: null };

  const [team, members] = await Promise.all([
    db.select().from(teams).where(eq(teams.id, membership.teamId)).get(),
    db
      .select({ userId: teamMembers.userId, name: participants.fullName, image: user.image, proofStatus: participants.proofStatus })
      .from(teamMembers)
      .innerJoin(participants, and(eq(participants.userId, teamMembers.userId), eq(participants.eventId, teamMembers.eventId)))
      .innerJoin(user, eq(user.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, membership.teamId))
      .orderBy(asc(teamMembers.joinedAt)),
  ]);
  if (!team) return { registered: Boolean(participant), proofStatus, team: null };

  return {
    registered: true,
    proofStatus,
    team: {
      name: team.name,
      inviteCode: team.inviteCode,
      isLeader: team.leaderUserId === person.id,
      isFull: members.length >= event.teamSize,
      members: members.map((m) => ({
        name: m.name,
        image: m.image,
        isLeader: m.userId === team.leaderUserId,
        isYou: m.userId === person.id,
        proofStatus: m.proofStatus,
      })),
    },
  };
}

export async function getInvitePreview(db: Db, event: Event, code: string): Promise<InvitePreview | null> {
  const team = await db
    .select({ id: teams.id, name: teams.name })
    .from(teams)
    .where(and(eq(teams.eventId, event.id), eq(teams.inviteCode, code)))
    .get();
  if (!team) return null;
  return { teamName: team.name, members: await memberCount(db, team.id), teamSize: event.teamSize };
}

export async function getStats(db: Db, event: Event): Promise<RegistrationStats> {
  const row = await db
    .select({
      participants: sql<number>`(SELECT COUNT(*) FROM participants WHERE event_id = ${event.id})`,
      teams: sql<number>`(SELECT COUNT(*) FROM teams WHERE event_id = ${event.id})`,
      fullTeams: sql<number>`(SELECT COUNT(*) FROM (SELECT team_id FROM team_members WHERE event_id = ${event.id} GROUP BY team_id HAVING COUNT(*) >= ${event.teamSize}))`,
    })
    .from(sql`(SELECT 1)`)
    .get();
  return { participants: row?.participants ?? 0, teams: row?.teams ?? 0, fullTeams: row?.fullTeams ?? 0 };
}

/** A cell that starts with = + - @ would run as a formula in Excel or Sheets. */
function csvCell(value: string | number | null): string {
  let text = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Everyone registered for an event, with their team, for organizers. Sorted by team, then signup time. */
export async function listParticipants(db: Db, event: Event): Promise<ParticipantRow[]> {
  const rows = await db
    .select({
      id: participants.id,
      userId: participants.userId,
      fullName: participants.fullName,
      googleEmail: user.email,
      partnerEmail: participants.partnerEmail,
      phone: participants.phone,
      proofStatus: participants.proofStatus,
      proofKey: participants.proofKey,
      registeredAt: participants.createdAt,
      team: teams.name,
      teamId: teams.id,
      leaderUserId: teams.leaderUserId,
    })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .leftJoin(teamMembers, and(eq(teamMembers.eventId, participants.eventId), eq(teamMembers.userId, participants.userId)))
    .leftJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(participants.eventId, event.id))
    .orderBy(asc(teams.name), asc(participants.createdAt));

  const sizes = new Map<string, number>();
  for (const r of rows) if (r.teamId) sizes.set(r.teamId, (sizes.get(r.teamId) ?? 0) + 1);

  return rows.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    googleEmail: r.googleEmail,
    partnerEmail: r.partnerEmail,
    phone: r.phone,
    proofStatus: r.proofStatus,
    hasProof: r.proofKey !== null,
    proofVersion: proofVersionOf(r.proofKey),
    team: r.team,
    teamComplete: r.teamId ? (sizes.get(r.teamId) ?? 0) >= event.teamSize : false,
    isLeader: r.teamId !== null && r.leaderUserId === r.userId,
    registeredAt: r.registeredAt.toISOString(),
  }));
}

export async function exportCsv(db: Db, event: Event): Promise<string> {
  const rows = await listParticipants(db, event);
  const header = ["Team", "Team complete", "Role", "Full name", "Google email", "Partner email", "Screenshot", "Participant id", "Phone", "Registered at"];
  const lines = rows.map((r) =>
    [
      r.team ?? "",
      r.team ? (r.teamComplete ? "yes" : "no") : "",
      r.team ? (r.isLeader ? "leader" : "member") : "no team",
      r.fullName,
      r.googleEmail,
      r.partnerEmail,
      r.proofStatus,
      r.id,
      r.phone,
      r.registeredAt,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\r\n");
}

/**
 * Everyone registered for an event who still has something to submit: people whose team already made its final
 * submission are left out. Oldest first, so batches come out the same on a retry.
 */
export async function deadlineRecipients(db: Db, eventId: string): Promise<Array<{ name: string; email: string }>> {
  return db
    .select({ name: participants.fullName, email: user.email })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .where(
      and(
        eq(participants.eventId, eventId),
        sql`NOT EXISTS (SELECT 1 FROM team_members tm JOIN submissions s ON s.team_id = tm.team_id AND s.event_id = tm.event_id
          WHERE tm.user_id = ${participants.userId} AND tm.event_id = ${participants.eventId} AND s.finalized_at IS NOT NULL)`,
      ),
    )
    .orderBy(asc(participants.createdAt), asc(participants.id));
}

export const DEADLINE_EMAIL_ACTION = "email.deadline";
/** Audit action per bulk email, so each kind has its own 12-hour window. */
export const bulkEmailAction = (kind: BulkEmail) => (kind === "deadline" ? DEADLINE_EMAIL_ACTION : `email.${kind}`);
/** One send per event in this window, so a double click or a second admin can't email everyone twice. */
export const DEADLINE_EMAIL_COOLDOWN_MS = 12 * 3_600_000;

export async function deadlineEmailSentSince(db: Db, eventId: string, since: Date, action: string = DEADLINE_EMAIL_ACTION): Promise<boolean> {
  const row = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.scope, eventId), eq(auditLog.action, action), gt(auditLog.createdAt, since)))
    .limit(1)
    .get();
  return Boolean(row);
}
