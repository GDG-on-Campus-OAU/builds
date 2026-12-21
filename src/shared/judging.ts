import { z } from "zod";

/** Judging shapes shared by the API and web app. The server validates every score again. */

export type RubricBand = { label: string; points: string; text: string };
export type RubricCriterion = { id: string; label: string; max: number; lookFor: string; bands: RubricBand[] };
export type Rubric = { criteria: RubricCriterion[] };

const band = z.object({ label: z.string().min(1).max(40), points: z.string().max(40), text: z.string().max(600) });
export const rubricSchema = z.object({
  criteria: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/),
        label: z.string().min(1).max(80),
        max: z.number().int().min(1).max(100),
        lookFor: z.string().max(600),
        bands: z.array(band).max(6),
      }),
    )
    .min(1)
    .max(8),
});

export const rubricMax = (rubric: Rubric) => rubric.criteria.reduce((sum, c) => sum + c.max, 0);

export const NOTES_MAX = 1000;

/** A judge's marks for one project: every criterion, from 0 to its max, in half points. */
export function scoreSchema(rubric: Rubric) {
  const marks = Object.fromEntries(
    rubric.criteria.map((c) => [
      c.id,
      z
        .number({ error: `Give a score for ${c.label}.` })
        .min(0, { error: `${c.label} can't be below 0.` })
        .max(c.max, { error: `${c.label} is out of ${c.max}.` })
        .refine((n) => Number.isInteger(n * 2), { error: `${c.label} can use whole or half points, like 7 or 7.5.` }),
    ]),
  );
  return z.object({
    marks: z.strictObject(marks, { error: "Give a score for every part." }),
    notes: z
      .string()
      .trim()
      .max(NOTES_MAX, { error: `Notes are too long. Keep them under ${NOTES_MAX} characters.` })
      .default(""),
  });
}

export const marksTotal = (marks: Record<string, number>) => Object.values(marks).reduce((sum, n) => sum + n, 0);

/** Rounds to 2 decimal places so averages like 81.666… are stored and shown the same everywhere. */
export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What a score box keeps as the judge types: digits and one decimal point (a comma counts as one), one digit
 * after it, and never more than the criterion's max. "99" in a /50 box becomes "50". Half-typed values like "7."
 * stay so typing isn't interrupted. The server still checks every score.
 */
export function cleanMarkInput(raw: string, max: number): string {
  let s = raw.replace(/,/g, ".").replace(/[^0-9.]/g, "");
  const dot = s.indexOf(".");
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 1);
  if (s !== "" && s !== "." && Number(s) > max) return String(max);
  return s;
}

export type MyScore = { marks: Record<string, number>; total: number; notes: string; updatedAt: string };

export type JudgeProject = {
  id: string;
  teamName: string;
  projectName: string;
  about: string;
  why: string;
  partnerIntegration: string;
  liveUrl: string;
  presentationUrl: string;
  githubUrl: string | null;
  /** One word organizers set for what the project is about, such as "Housing". */
  topic: string | null;
  /** The judge is on this team, so they can't score it. */
  ownTeam: boolean;
  myScore: MyScore | null;
};

/** "not_ready": no rubric yet. "waiting": submissions still open. "open": judges can score. "closed": scores are final. */
export type JudgingState = "not_ready" | "waiting" | "open" | "closed";

export type JudgingResponse = {
  state: JudgingState;
  opensAt: string | null;
  partnerName: string;
  rubric: Rubric | null;
  projects: JudgeProject[];
};

export type JudgeScore = { judgeId: string; judgeName: string; marks: Record<string, number>; total: number; notes: string; updatedAt: string };

export type ResultRow = {
  id: string;
  teamName: string;
  projectName: string;
  liveUrl: string;
  /** Average of the judges who scored this project. Null until someone has. */
  average: number | null;
  /** Middle judge's total (the median). Breaks a tie in the average: the higher middle score ranks higher. */
  middle: number | null;
  criteriaAverage: Record<string, number>;
  judgeCount: number;
  /** Highest minus lowest total, so organizers can see where judges disagree. */
  spread: number;
  scores: JudgeScore[];
};

export type ResultsResponse = {
  state: JudgingState;
  rubric: Rubric | null;
  judges: Array<{ id: string; name: string; scored: number }>;
  /** Projects with the judges (every final one not screened out), ranked. */
  projects: ResultRow[];
  /** Projects organizers screened out. Judges don't see these; organizers can put them back. */
  screenedOut: ScreenedOutProject[];
};

export type ScreenedOutProject = { id: string; teamName: string; projectName: string; liveUrl: string };

/** One anonymized judge review on the public leaderboard (never carries a judge's name or user ID). */
export type LeaderboardReview = {
  label: string;
  marks: Record<string, number>;
  total: number;
  notes: string;
};

export type LeaderboardRow = {
  id: string;
  teamName: string;
  projectName: string;
  liveUrl: string;
  /** Average of the judges who scored this project. Null until someone has. */
  average: number | null;
  /** Middle judge's total (the median). Breaks a tie in the average: the higher middle score ranks higher. */
  middle: number | null;
  criteriaAverage: Record<string, number>;
  judgeCount: number;
  reviews: LeaderboardReview[];
  /** A note from the organizers about this project, shown in red. Null for most projects. */
  organizerNote: string | null;
};

export type LeaderboardResponse = {
  state: JudgingState;
  rubric: Rubric | null;
  projects: LeaderboardRow[];
};

/** Anonymous judge label: 0 -> "Judge A", 1 -> "Judge B", ..., 26 -> "Judge AA". */
export function judgeLabel(index: number): string {
  let n = index;
  let letters = "";
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Judge ${letters}`;
}

/** Judges are this far apart on one project's total before the results flag it. */
export const DISAGREEMENT_POINTS = 20;

/** The GDG OAU Builder's Jam × Novac rubric (judging PDF, 17 Dec 2026). */
export const BUILDERS_JAM_RUBRIC: Rubric = {
  criteria: [
    {
      id: "technical",
      label: "Technical implementation",
      max: 50,
      lookFor:
        "Code quality, system reliability, clean architecture, and genuine programmatic Novac payment integration (e.g., Checkout API, Virtual Accounts, Split Payments, Bills API, and server-side webhook or transaction verification).",
      bands: [
        {
          label: "Strong",
          points: "40–50",
          text: "Core features run reliably with clean, modular code and solid error handling; authentic programmatic Novac integration using Test Mode keys with proper server-side transaction verification or webhook handling.",
        },
        {
          label: "Good",
          points: "30–39.5",
          text: "Working Novac integration (checkout, virtual account, or payout flow) and functional codebase, with only minor bugs, edge-case gaps, or partial reliance on client-side status checks.",
        },
        {
          label: "Fair",
          points: "20–29.5",
          text: "Superficial or incomplete Novac integration (e.g., static payment link without programmatic API flow or verification); fragile prototype with noticeable bugs or mocked backend responses.",
        },
        {
          label: "Weak",
          points: "0–19.5",
          text: "No working Novac integration, hardcoded or non-functional payment screens, broken codebase, or non-working prototype.",
        },
      ],
    },
    {
      id: "creativity",
      label: "Creativity and Innovation",
      max: 20,
      lookFor:
        "Originality of the concept, thoughtful user experience, and smart use of technology (e.g., combining Novac APIs with AI, messaging bots, split-settlements, or automation in a fresh way).",
      bands: [
        {
          label: "Strong",
          points: "16–20",
          text: "Highly original approach that goes beyond a generic checkout clone; clever combination of Novac capabilities (e.g., split payments, virtual accounts, bills, or bot triggers) with intuitive UX.",
        },
        {
          label: "Good",
          points: "12–15.5",
          text: "Solid, well-executed twist on a familiar workflow; sensible tech stack choices and clean, usable interface with thoughtful touches.",
        },
        {
          label: "Fair",
          points: "8–11.5",
          text: "Standard or derivative e-commerce/payment template with minimal adaptation; functional but uninspired workflow or clunky UX.",
        },
        { label: "Weak", points: "0–7.5", text: "Direct copy of a boilerplate tutorial with no original value; confusing or unsuitable user experience." },
      ],
    },
    {
      id: "impact",
      label: "Campus impact",
      max: 20,
      lookFor:
        "How directly and practically the solution addresses a real pain point for students, student organizations, campus vendors, or the wider OAU community.",
      bands: [
        {
          label: "Strong",
          points: "16–20",
          text: "Tackles a specific, high-friction campus problem (e.g., hostel commerce, association dues, event ticketing, utilities, or group splits) with clear adoption potential and immediate practical value.",
        },
        {
          label: "Good",
          points: "12–15.5",
          text: "Addresses a genuine student or campus need with a believable use case, though adoption path or workflow fit has minor gaps.",
        },
        {
          label: "Fair",
          points: "8–11.5",
          text: "Broad or generic problem loosely tied to campus life; target users are vaguely defined or practical utility is limited.",
        },
        { label: "Weak", points: "0–7.5", text: "No clear campus relevance or defined user group; feels like a technical demo searching for a problem." },
      ],
    },
    {
      id: "demo",
      label: "Presentation & Demo",
      max: 10,
      lookFor:
        "Clarity of the pitch walkthrough, structured storytelling, and a working live demonstration of the end-to-end user and payment flow.",
      bands: [
        {
          label: "Strong",
          points: "8–10",
          text: "Crisp, well-paced walkthrough that clearly states the problem, architecture, and impact; smooth live end-to-end demo showing a real Novac test payment and confirmation without hiccups.",
        },
        {
          label: "Good",
          points: "6–7.5",
          text: "Clear explanation and working live demo covering the main path, with minor pacing issues or small demo recovery moments.",
        },
        {
          label: "Fair",
          points: "4–5.5",
          text: "Unstructured explanation or rushed pacing; demo is partly pre-recorded, heavily constrained to a narrow happy path, or skips live payment verification.",
        },
        {
          label: "Weak",
          points: "0–3.5",
          text: "Disorganized pitch with no working live demonstration (slides only) or inability to show the product in action.",
        },
      ],
    },
  ],
};

/** Middle value of the judges' totals (the median). Null when nobody has scored. */
export function middleOf(totals: readonly number[]): number | null {
  if (totals.length === 0) return null;
  const sorted = [...totals].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const mid = sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
  return Math.round(mid * 100) / 100;
}

type Ranked = { average: number | null; middle?: number | null; teamName: string };

/** Ranking order: higher average first; on an equal average, the higher middle judge score; then team name. */
export function compareRanked(a: Ranked, b: Ranked): number {
  return (b.average ?? -1) - (a.average ?? -1) || (b.middle ?? -1) - (a.middle ?? -1) || a.teamName.localeCompare(b.teamName);
}

/**
 * Places from rows already in ranking order. An equal average is split by the middle judge score; only rows equal
 * on both share a place (1, 1, 3). Unscored projects get none.
 */
export function placesOf(rows: readonly { id: string; average: number | null; middle?: number | null }[]): Map<string, number> {
  const places = new Map<string, number>();
  let prev: { average: number; middle: number | null } | null = null;
  let place = 0;
  rows.forEach((r, i) => {
    if (r.average === null) return;
    const middle = r.middle ?? null;
    if (!prev || r.average !== prev.average || middle !== prev.middle) place = i + 1;
    prev = { average: r.average, middle };
    places.set(r.id, place);
  });
  return places;
}
