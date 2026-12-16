import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { actor, bucket, db, details, makeEvent, makeUser, pngProof } from "../../../../test/helpers";
import { auditLog } from "../access/schema";
import { upsertSubmission } from "../projects/service";
import { joinTeamSchema, registerSchema, registrationProblem } from "../../../shared/registrations";
import { crc32 } from "../../lib/zip";
import { events } from "../events/schema";
import { sniffImage } from "./proofs";
import {
  createTeam,
  exportCsv,
  getMyRegistration,
  getStats,
  joinTeam,
  leaveTeam,
  listParticipants,
  newInviteCode,
  readProofFor,
  register as registerWithProof,
  replaceProof,
  reviewProof,
} from "./service";

type Ev = Parameters<typeof registerWithProof>[2];
type Person = Parameters<typeof registerWithProof>[3];
const register = (_db: unknown, event: Ev, person: Person, input: Parameters<typeof registerWithProof>[4]) =>
  registerWithProof(db(), bucket(), event, person, input, pngProof());

async function registered(event: Awaited<ReturnType<typeof makeEvent>>) {
  const person = await makeUser();
  expect(await register(db(), event, person, details(person))).toEqual({ ok: true, value: undefined });
  return person;
}

/** The participant id and current screenshot version, as an organizer's list shows them. */
async function proofRow(event: Awaited<ReturnType<typeof makeEvent>>, email: string) {
  const row = (await listParticipants(db(), event)).find((r) => r.googleEmail === email)!;
  return { id: row.id, version: row.proofVersion };
}

async function teamCode(event: Awaited<ReturnType<typeof makeEvent>>, leader: Awaited<ReturnType<typeof makeUser>>) {
  const mine = await getMyRegistration(db(), event, leader);
  return mine.team!.inviteCode;
}

describe("registration form", () => {
  const base = { fullName: "Ada Obi", phone: "0803 123 4567", partnerEmail: "ada@example.com" };
  const problem = (input: Record<string, string>) => {
    const parsed = registerSchema.safeParse({ ...base, ...input });
    if (parsed.success) throw new Error("expected a problem");
    return registrationProblem(parsed.error);
  };

  it("accepts phone numbers the way people type them", () => {
    const cases: Record<string, string> = {
      "0803-123-4567": "08031234567",
      "(0803) 123 4567": "08031234567",
      "0803.123.4567": "08031234567",
      "+234 803 123 4567": "+2348031234567",
      "+234 (0) 803 123 4567": "+2348031234567",
      "+234 0803 123 4567": "+2348031234567",
      "234 0803 123 4567": "2348031234567",
      "\u202a+234 803 123 4567\u202c": "+2348031234567",
      "\u200e0803 123 4567": "08031234567",
      "０８０３１２３４５６７": "08031234567",
      "08031234567": "08031234567",
    };
    for (const [typed, stored] of Object.entries(cases)) {
      const parsed = registerSchema.safeParse({ ...base, phone: typed });
      expect(parsed.success && parsed.data.phone, typed).toBe(stored);
    }
  });

  it("trims and lower-cases the email before checking it", () => {
    const parsed = registerSchema.safeParse({ ...base, partnerEmail: "  Ada@Example.com " });
    expect(parsed.success && parsed.data.partnerEmail).toBe("ada@example.com");
  });

  it("names the field that is wrong", () => {
    expect(problem({ phone: "0803" })).toEqual({ field: "phone", message: "Check your phone number. Use digits only, like 0803 123 4567." });
    expect(problem({ partnerEmail: "ada@" }).message).toBe("Check the email. It should look like name@example.com.");
    expect(problem({ fullName: "A" }).message).toBe("Your full name needs at least 3 characters.");
    expect(problem({ confirmedPartnerSignup: "yes" }).message).toBe("Tick the box to confirm you signed up with the link.");
  });

  it("accepts an invite code typed in lower case", () => {
    expect(joinTeamSchema.safeParse({ code: " 4cu6zkua " })).toEqual({ success: true, data: { code: "4CU6ZKUA" } });
  });
});

describe("register", () => {
  it("refuses when registration is closed or the event is a draft", async () => {
    const person = await makeUser();
    const closed = await makeEvent({ registrationOpen: false });
    const draft = await makeEvent({ status: "draft" });
    expect(await register(db(), closed, person, details(person))).toEqual({ ok: false, reason: "registration_closed" });
    expect(await register(db(), draft, person, details(person))).toEqual({ ok: false, reason: "registration_closed" });
  });

  it("registers a person once per event", async () => {
    const event = await makeEvent();
    const person = await registered(event);
    expect(await register(db(), event, person, details(person))).toEqual({ ok: false, reason: "already_registered" });
  });

  it("refuses a partner email someone else used", async () => {
    const event = await makeEvent();
    const first = await registered(event);
    const second = await makeUser();
    const result = await register(db(), event, second, details(second, { partnerEmail: first.email }));
    expect(result).toEqual({ ok: false, reason: "partner_email_taken" });
  });
});

describe("teams", () => {
  it("needs registration before creating a team", async () => {
    const event = await makeEvent();
    const person = await makeUser();
    expect(await createTeam(db(), event, person, "Ada")).toEqual({ ok: false, reason: "not_registered" });
  });

  it("makes the creator the leader and refuses a second team", async () => {
    const event = await makeEvent();
    const leader = await registered(event);
    expect((await createTeam(db(), event, leader, "Ada")).ok).toBe(true);
    expect(await createTeam(db(), event, leader, "Babbage")).toEqual({ ok: false, reason: "already_in_team" });
    const mine = await getMyRegistration(db(), event, leader);
    expect(mine.team).toMatchObject({ name: "Ada", isLeader: true, isFull: false });
  });

  it("refuses a team name that differs only in case", async () => {
    const event = await makeEvent();
    const a = await registered(event);
    const b = await registered(event);
    await createTeam(db(), event, a, "Team Ada");
    expect(await createTeam(db(), event, b, "team ada")).toEqual({ ok: false, reason: "team_name_taken" });
  });

  it("fills a team to its size and no further", async () => {
    const event = await makeEvent({ teamSize: 3 });
    const leader = await registered(event);
    await createTeam(db(), event, leader, "Full House");
    const code = await teamCode(event, leader);

    const [second, third, fourth] = [await registered(event), await registered(event), await registered(event)];
    expect((await joinTeam(db(), event, second, code)).ok).toBe(true);
    expect((await joinTeam(db(), event, third, code)).ok).toBe(true);
    expect(await joinTeam(db(), event, fourth, code)).toEqual({ ok: false, reason: "team_full" });

    const mine = await getMyRegistration(db(), event, third);
    expect(mine.team).toMatchObject({ isFull: true, isLeader: false });
    expect(mine.team!.members).toHaveLength(3);
    expect(await getStats(db(), event)).toEqual({ participants: 4, teams: 1, fullTeams: 1 });
  });

  it("never lets simultaneous joins overfill a team", async () => {
    const event = await makeEvent({ teamSize: 2 });
    const leader = await registered(event);
    await createTeam(db(), event, leader, "Race");
    const code = await teamCode(event, leader);
    const joiners = await Promise.all([registered(event), registered(event), registered(event)]);

    const results = await Promise.all(joiners.map((p) => joinTeam(db(), event, p, code)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("refuses unknown codes and people already in a team", async () => {
    const event = await makeEvent();
    const a = await registered(event);
    const b = await registered(event);
    await createTeam(db(), event, a, "A");
    await createTeam(db(), event, b, "B");
    const loner = await registered(event);
    expect(await joinTeam(db(), event, loner, newInviteCode())).toEqual({ ok: false, reason: "team_not_found" });
    expect(await joinTeam(db(), event, b, await teamCode(event, a))).toEqual({ ok: false, reason: "already_in_team" });
  });

  it("keeps codes from one event out of another", async () => {
    const first = await makeEvent();
    const second = await makeEvent();
    const leader = await registered(first);
    await createTeam(db(), first, leader, "Here");
    const outsider = await registered(second);
    expect(await joinTeam(db(), second, outsider, await teamCode(first, leader))).toEqual({ ok: false, reason: "team_not_found" });
  });

  it("lets members leave, and a leader only leave an empty team", async () => {
    const event = await makeEvent();
    const leader = await registered(event);
    await createTeam(db(), event, leader, "Leavers");
    const member = await registered(event);
    await joinTeam(db(), event, member, await teamCode(event, leader));

    expect(await leaveTeam(db(), event, leader)).toEqual({ ok: false, reason: "leader_has_members" });
    expect((await leaveTeam(db(), event, member)).ok).toBe(true);
    expect((await leaveTeam(db(), event, leader)).ok).toBe(true);
    expect((await getMyRegistration(db(), event, leader)).team).toBeNull();
    expect(await getStats(db(), event)).toMatchObject({ teams: 0 });
  });
});

describe("signup screenshots", () => {
  it("accepts only genuine PNG or JPEG bytes and rejects scripts, SVG, truncated headers, and polyglots", () => {
    expect(sniffImage(pngProof().bytes)).toBe("image/png");
    expect(sniffImage(jpeg().buffer)).toBe("image/jpeg");

    // Truncated / missing trailer / wrong types / polyglot attacks are rejected
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer)).toBeNull();
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>").buffer as ArrayBuffer)).toBeNull();
    expect(sniffImage(new TextEncoder().encode("<html>").buffer as ArrayBuffer)).toBeNull();
    const polyglotPng = new Uint8Array([...new Uint8Array(pngProof().bytes), ...new TextEncoder().encode("<script>alert(1)</script>")]);
    expect(sniffImage(polyglotPng.buffer)).toBeNull();
    const polyglotJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xfe, 0x00, 0x20, ...new TextEncoder().encode("<script>alert(1)</script>"), 0xff, 0xd9,
    ]);
    expect(sniffImage(polyglotJpeg.buffer)).toBeNull();
  });

  it("stores the screenshot privately and starts it as pending", async () => {
    const event = await makeEvent();
    const person = await registered(event);
    expect((await getMyRegistration(db(), event, person)).proofStatus).toBe("pending");
    const csv = await exportCsv(db(), event);
    const participantId = csv.split("\r\n")[1]!.split(",")[7]!;
    expect(await readProofFor(db(), bucket(), event, participantId)).not.toBeNull();
  });

  it("lets organizers approve or reject, and a rejected person upload again", async () => {
    const event = await makeEvent();
    const organizer = await makeUser();
    const person = await registered(event);
    const first = await proofRow(event, person.email);

    expect((await reviewProof(db(), event, actor(organizer), first.id, "rejected", first.version)).ok).toBe(true);
    expect((await getMyRegistration(db(), event, person)).proofStatus).toBe("rejected");

    expect((await replaceProof(db(), bucket(), event, person, pngProof())).ok).toBe(true);
    expect((await getMyRegistration(db(), event, person)).proofStatus).toBe("pending");

    const second = await proofRow(event, person.email);
    expect(second.version).not.toBe(first.version);
    expect((await reviewProof(db(), event, actor(organizer), second.id, "approved", second.version)).ok).toBe(true);
    expect(await replaceProof(db(), bucket(), event, person, pngProof())).toEqual({ ok: false, reason: "proof_already_approved" });
  });

  it("only approves the screenshot the organizer actually saw", async () => {
    const event = await makeEvent();
    const organizer = await makeUser();
    const person = await registered(event);
    const seen = await proofRow(event, person.email);
    await replaceProof(db(), bucket(), event, person, pngProof());

    expect(await reviewProof(db(), event, actor(organizer), seen.id, "approved", seen.version)).toEqual({ ok: false, reason: "proof_changed" });
    expect((await getMyRegistration(db(), event, person)).proofStatus).toBe("pending");
    expect(await readProofFor(db(), bucket(), event, seen.id, seen.version!)).toBeNull();
    const now = await proofRow(event, person.email);
    expect(await readProofFor(db(), bucket(), event, now.id, now.version!)).not.toBeNull();
  });

  it("never lets someone review their own screenshot", async () => {
    const event = await makeEvent();
    const person = await registered(event);
    const mine = await proofRow(event, person.email);
    expect(await reviewProof(db(), event, actor(person), mine.id, "approved", mine.version)).toEqual({ ok: false, reason: "own_proof" });
  });

  it("writes exactly one audit row per review, and none for a refused one", async () => {
    const event = await makeEvent();
    const organizer = await makeUser();
    const person = await registered(event);
    const row = await proofRow(event, person.email);
    const count = async () => (await db().select().from(auditLog).where(eq(auditLog.targetId, row.id))).length;

    await reviewProof(db(), event, actor(organizer), row.id, "rejected", "stale-version.png");
    expect(await count()).toBe(0);
    await reviewProof(db(), event, actor(organizer), row.id, "approved", row.version);
    expect(await count()).toBe(1);
  });

  it("keeps one event's organizers out of another event's people", async () => {
    const first = await makeEvent();
    const second = await makeEvent();
    const organizer = await makeUser();
    const person = await registered(first);
    const row = await proofRow(first, person.email);
    expect(await reviewProof(db(), second, actor(organizer), row.id, "approved", row.version)).toEqual({ ok: false, reason: "participant_not_found" });
    expect(await readProofFor(db(), bucket(), second, row.id)).toBeNull();
  });
});

describe("image checks", () => {
  it("rejects a PNG whose chunk checksum is wrong", () => {
    const bytes = new Uint8Array(pngProof().bytes.slice(0));
    bytes[29] = bytes[29]! ^ 0xff;
    expect(sniffImage(bytes.buffer)).toBeNull();
  });

  it("rejects HTML hidden in a PNG text chunk, even with a valid checksum", () => {
    expect(sniffImage(pngWithChunk("tEXt", "Comment\u0000<script>alert(1)</script>").buffer)).toBeNull();
    expect(sniffImage(pngWithChunk("tEXt", "Comment\u0000a normal caption").buffer)).toBe("image/png");
  });

  it("rejects HTML in JPEG metadata but not random bytes inside the image data", () => {
    expect(sniffImage(jpeg({ comment: "<SVG onload=alert(1)>" }).buffer)).toBeNull();
    // Compressed pixel bytes are random and can spell "<svg" by chance; that must not reject a real photo.
    expect(sniffImage(jpeg({ scan: "xx<svg<script<?phpxx" }).buffer)).toBe("image/jpeg");
  });

  it("rejects JPEGs with no frame, a broken segment length, or bytes after the end", () => {
    expect(sniffImage(jpeg({ noFrame: true }).buffer)).toBeNull();
    const broken = jpeg();
    broken[5] = 0xff;
    expect(sniffImage(broken.buffer)).toBeNull();
    expect(sniffImage(new Uint8Array([...jpeg(), ...new TextEncoder().encode("<html>")]).buffer)).toBeNull();
  });
});

describe("locked teams", () => {
  async function finalizedTeam(event: Awaited<ReturnType<typeof makeEvent>>) {
    const leader = await registered(event);
    await createTeam(db(), event, leader, `Locked ${crypto.randomUUID().slice(0, 6)}`);
    const code = await teamCode(event, leader);
    const member = await registered(event);
    await joinTeam(db(), event, member, code);
    const result = await upsertSubmission(db(), bucket(), event, leader, SUBMISSION, pngProof(), true);
    expect(result.ok).toBe(true);
    return { leader, member, code };
  }

  it("lets nobody join or leave once the project is final", async () => {
    const event = await makeEvent({ teamSize: 2 });
    const { leader, member } = await finalizedTeam(event);
    expect(await leaveTeam(db(), event, member)).toEqual({ ok: false, reason: "team_locked" });
    expect(await leaveTeam(db(), event, leader)).toEqual({ ok: false, reason: "team_locked" });
    expect((await getMyRegistration(db(), event, member)).team?.members).toHaveLength(2);
  });

  it("refuses a join to a final team that still has room", async () => {
    const event = await makeEvent({ teamSize: 2 });
    const { code } = await finalizedTeam(event);
    // An organizer raises the team size after the project was finalized.
    await db().update(events).set({ teamSize: 3 }).where(eq(events.id, event.id));
    const roomier = { ...event, teamSize: 3 };
    const stranger = await registered(roomier);
    expect(await joinTeam(db(), roomier, stranger, code)).toEqual({ ok: false, reason: "team_locked" });
  });

  it("removes a draft's screenshot when the leader deletes the team", async () => {
    const event = await makeEvent({ teamSize: 1 });
    const leader = await registered(event);
    await createTeam(db(), event, leader, "Solo");
    const saved = await upsertSubmission(db(), bucket(), event, leader, SUBMISSION, pngProof(), false);
    expect(saved.ok).toBe(true);
    const removed: string[] = [];
    expect((await leaveTeam(db(), event, leader, (key) => removed.push(key))).ok).toBe(true);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatch(/^submissions\//);
  });
});

describe("exportCsv", () => {
  it("escapes formulas and quotes so the file is safe to open in Sheets", async () => {
    const event = await makeEvent();
    const person = await makeUser();
    await register(db(), event, person, details(person, { fullName: '=HYPERLINK("x")' }));
    await createTeam(db(), event, person, "Math, Physics");
    const csv = await exportCsv(db(), event);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"Math, Physics"');
  });
});

describe("listParticipants", () => {
  it("shows each person's team, role and screenshot status, and only for this event", async () => {
    const event = await makeEvent({ teamSize: 2 });
    const other = await makeEvent();
    const leader = await registered(event);
    const member = await registered(event);
    const loner = await registered(event);
    await registered(other);
    await createTeam(db(), event, leader, "Ada Builders");
    await joinTeam(db(), event, member, await teamCode(event, leader));

    const rows = await listParticipants(db(), event);
    expect(rows).toHaveLength(3);
    const byEmail = new Map(rows.map((r) => [r.googleEmail, r]));
    expect(byEmail.get(leader.email)).toMatchObject({ team: "Ada Builders", isLeader: true, teamComplete: true, proofStatus: "pending", hasProof: true });
    expect(byEmail.get(member.email)).toMatchObject({ team: "Ada Builders", isLeader: false, teamComplete: true });
    expect(byEmail.get(loner.email)).toMatchObject({ team: null, isLeader: false, teamComplete: false });
  });
});

const SUBMISSION = {
  projectName: "Campus Map",
  about: "Finds free study rooms.",
  why: "Students waste time searching.",
  partnerIntegration: "Uses the partner API for search.",
  liveUrl: "https://example.com",
  presentationUrl: "https://example.com/demo",
  githubUrl: null,
};

/** A PNG with one extra chunk before IEND, with a correct checksum. */
function pngWithChunk(type: string, body: string): Uint8Array<ArrayBuffer> {
  const base = new Uint8Array(pngProof().bytes);
  const data = new TextEncoder().encode(body);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(type), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  const iend = base.length - 12;
  return new Uint8Array([...base.subarray(0, iend), ...chunk, ...base.subarray(iend)]);
}

/** A structurally valid baseline JPEG: SOI, optional COM, SOF0, SOS, image bytes, EOI. */
function jpeg(options: { comment?: string; scan?: string; noFrame?: boolean } = {}): Uint8Array<ArrayBuffer> {
  const parts: number[] = [0xff, 0xd8];
  if (options.comment) {
    const text = [...new TextEncoder().encode(options.comment)];
    parts.push(0xff, 0xfe, ((text.length + 2) >> 8) & 0xff, (text.length + 2) & 0xff, ...text);
  }
  if (!options.noFrame) parts.push(0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00);
  parts.push(0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00);
  parts.push(...new TextEncoder().encode(options.scan ?? "pixels"), 0xff, 0xd9);
  return new Uint8Array(parts);
}
