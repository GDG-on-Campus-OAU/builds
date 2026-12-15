import { z } from "zod";

export const PROOF_STATUSES = ["pending", "approved", "rejected"] as const;
export type ProofStatus = (typeof PROOF_STATUSES)[number];

/** Screenshot limits. The browser compresses photos under 1 MB before upload; the server checks again (SEC-10). */
export const PROOF_MAX_BYTES = 1024 * 1024;
export const PROOF_TYPES = ["image/jpeg", "image/png"] as const;

/** The emails a super admin can send to everyone registered: the deadline countdown, or the keep-building nudge. */
export const BULK_EMAILS = ["deadline", "cheer", "lastday"] as const;
export type BulkEmail = (typeof BULK_EMAILS)[number];

/** Send one of them. `test` sends it only to the person asking, to check how it looks. */
export const deadlineEmailSchema = z.object({ test: z.boolean().default(false), kind: z.enum(BULK_EMAILS).default("deadline") });

export const reviewProofSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  /** The screenshot the organizer looked at (`proofVersion` from the list). Null when there is none. */
  proofVersion: z.string().regex(/^[A-Za-z0-9._-]{1,120}$/).nullable(),
});

const phoneRegex = /^\+?[0-9 ]{10,16}$/;

/** Text fields of the registration form. The screenshot travels in the same multipart request as `proof`. */
export const registerSchema = z.object({
  fullName: z.string().trim().min(3).max(80),
  phone: z.string().trim().regex(phoneRegex, "Use a phone number like 0803 123 4567."),
  /** The email they used on the partner's site, so organizers can match signups. */
  partnerEmail: z.email().trim().toLowerCase().max(120),
  /** Required only when the event has a partner signup; the route checks that. */
  confirmedPartnerSignup: z.literal("true").optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(40),
});

export const joinTeamSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9]{8}$/),
});

export type TeamMember = { name: string; image: string | null; isLeader: boolean; isYou: boolean; proofStatus: ProofStatus };

export type MyTeam = {
  name: string;
  /** Only members see the invite code. */
  inviteCode: string;
  members: TeamMember[];
  isFull: boolean;
  isLeader: boolean;
};

export type MyRegistration = {
  registered: boolean;
  /** Null until registered. */
  proofStatus: ProofStatus | null;
  team: MyTeam | null;
};

export type RegistrationStats = { participants: number; teams: number; fullTeams: number };

export type InvitePreview = { teamName: string; members: number; teamSize: number };

/** One person in the organizer's list. Only people with `registration:read` get these. */
export type ParticipantRow = {
  id: string;
  fullName: string;
  googleEmail: string;
  partnerEmail: string;
  phone: string;
  proofStatus: ProofStatus;
  hasProof: boolean;
  /** Which screenshot this row shows. Send it back when reviewing. */
  proofVersion: string | null;
  team: string | null;
  teamComplete: boolean;
  isLeader: boolean;
  registeredAt: string;
};
