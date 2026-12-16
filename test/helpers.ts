import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { getDb } from "../src/server/db";
import { session, user } from "../src/server/modules/auth/schema";
import type { SessionUser } from "../src/server/modules/auth/session";
import { GLOBAL_SCOPE } from "../src/server/modules/access/schema";
import { roleEntry } from "../src/server/modules/access/service";
import type { Role } from "../src/shared/access";
import { events } from "../src/server/modules/events/schema";
import type { ProofFile } from "../src/server/modules/registrations/proofs";
import { DEFAULT_SCORING, EMPTY_CONTENT } from "../src/shared/events";
import type { RegisterInput } from "../src/shared/registrations";

export const db = () => getDb(env);
export const bucket = () => env.PROOFS;

/** A real 1x1 PNG (signature + IHDR + IDAT + IEND) that passes strict SEC-10 binary validation. */
export function pngProof(): ProofFile {
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]);
  return { bytes: bytes.buffer, type: "image/png" };
}

let counter = 0;

export async function makeUser(overrides: Partial<SessionUser> = {}): Promise<SessionUser> {
  counter += 1;
  const person: SessionUser = {
    id: `user-${counter}-${crypto.randomUUID()}`,
    name: `Tester ${counter}`,
    email: `tester${counter}-${crypto.randomUUID().slice(0, 6)}@example.com`,
    image: null,
    emailVerified: true,
    ...overrides,
  };
  await db().insert(user).values({ id: person.id, name: person.name, email: person.email, emailVerified: person.emailVerified });
  return person;
}

export async function makeEvent(overrides: Partial<typeof events.$inferInsert> = {}) {
  const row = {
    id: crypto.randomUUID(),
    slug: `event-${crypto.randomUUID().slice(0, 8)}`,
    name: "Test Hackathon",
    status: "live" as const,
    registrationOpen: true,
    teamSize: 3,
    content: EMPTY_CONTENT,
    scoring: DEFAULT_SCORING,
    partnerSignup: { name: "Sponsor", url: "https://example.com/register" },
    ...overrides,
  };
  await db().insert(events).values(row);
  const saved = await db().select().from(events).where(eq(events.id, row.id)).get();
  return saved!;
}

export function details(person: SessionUser, overrides: Partial<RegisterInput> = {}): RegisterInput {
  return {
    fullName: person.name,
    phone: "08031234567",
    partnerEmail: person.email,
    confirmedPartnerSignup: "true",
    ...overrides,
  };
}

/** Gives a role directly, as the bootstrap script does. Pass an event id for event roles. */
export async function giveRole(person: SessionUser, role: Role, eventId?: string) {
  await roleEntry(db(), { userId: person.id, role, scope: eventId ?? GLOBAL_SCOPE, grantedBy: "test" });
}

export const actor = (person: SessionUser) => ({ ...person, ip: null });

/** A session cookie for `person`, signed the way Better Auth signs it, for tests that go through the real routes. */
export async function signedInCookie(person: SessionUser): Promise<string> {
  const token = crypto.randomUUID().replaceAll("-", "");
  await db().insert(session).values({ id: crypto.randomUUID(), token, userId: person.id, expiresAt: new Date(Date.now() + 86_400_000) });
  const secret = (env as unknown as { BETTER_AUTH_SECRET: string }).BETTER_AUTH_SECRET;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  return `better-auth.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`)}`;
}
