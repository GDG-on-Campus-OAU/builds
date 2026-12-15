import { z } from "zod";

/** Project submission shapes shared by the API and web app. Server validates again. */

export const SUBMISSION_MAX_BYTES = 1024 * 1024;

/** Longest answer to each of the three project questions. */
export const ANSWER_MAX = 1000;

/**
 * Browsers send each line break as two characters (\r\n) but count it as one in the text box, so answers are
 * counted with plain \n line breaks. Otherwise a long answer with paragraphs fits on screen and fails here.
 */
export const normalizeLineBreaks = (s: string) => s.replace(/\r\n?/g, "\n");

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `Fill in ${label}.` })
    .transform(normalizeLineBreaks)
    .pipe(
      z
        .string()
        .trim()
        .min(min, { error: `${label} needs at least ${min} characters.` })
        .max(max, { error: `${label} is too long. Keep it under ${max} characters.` }),
    );

const httpsLink = (label: string) =>
  z
    .url({ protocol: /^https$/, error: `${label} must be a full link that starts with https://` })
    .max(500, { error: `${label} is too long. Use a shorter share link.` });

const link = (label: string) => z.string({ error: `Add ${label}.` }).trim().pipe(httpsLink(label));

const optionalLink = (label: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(httpsLink(label).nullable());

export const submissionSchema = z.object({
  projectName: text("Your project name", 2, 80),
  about: text("Question 1 (About your project)", 10, ANSWER_MAX),
  why: text("Question 2 (Why this project)", 10, ANSWER_MAX),
  partnerIntegration: text("Question 3 (How you used the partner)", 10, ANSWER_MAX),
  liveUrl: link("Your project link"),
  presentationUrl: link("Your project demo link"),
  githubUrl: optionalLink("Your GitHub link").default(null),
});

export type SubmissionInput = z.infer<typeof submissionSchema>;

/** The first problem with a submission, in words a team can act on ("Your project link must ... https://"). */
export function submissionProblem(error: z.ZodError): { field: string; message: string } {
  const issue = error.issues[0];
  return { field: String(issue?.path[0] ?? "form"), message: issue?.message ?? "Check your project details and links, then try again." };
}

export type TeamSubmission = {
  id: string;
  teamId: string;
  teamName: string;
  projectName: string;
  about: string;
  why: string;
  partnerIntegration: string;
  liveUrl: string;
  presentationUrl: string;
  githubUrl: string | null;
  hasScreenshot: boolean;
  finalizedAt: string | null;
  submittedAt: string;
  updatedAt: string;
};

export type MySubmissionResponse = {
  submission: TeamSubmission | null;
  teamName: string | null;
  canSubmit: boolean;
  reason: "not_in_team" | "team_not_full" | "submissions_closed" | "already_finalized" | null;
  /**
   * Set while an organizer has rejected a member's signup screenshot: drafts still save, the final submission waits.
   * `you` is true when it's the caller's own screenshot; `others` names the teammates.
   */
  onHold: { you: boolean; others: string[] } | null;
};

export type AdminTeamMember = {
  id: string;
  userId: string;
  fullName: string;
  googleEmail: string;
  phone: string;
  partnerEmail: string;
  isLeader: boolean;
  proofStatus: "pending" | "approved" | "rejected";
  hasProof: boolean;
  /** Which screenshot this member has now. Send it back when reviewing. */
  proofVersion: string | null;
};

export type AdminTeamOverview = {
  id: string;
  name: string;
  inviteCode: string;
  createdAt: string;
  isFull: boolean;
  members: AdminTeamMember[];
  submission: TeamSubmission | null;
};

export type AdminOverviewStats = {
  participants: number;
  teams: number;
  fullTeams: number;
  submittedTeams: number;
  finalizedTeams: number;
  pendingProofs: number;
};

export type AdminTeamsResponse = {
  stats: AdminOverviewStats;
  teams: AdminTeamOverview[];
};
