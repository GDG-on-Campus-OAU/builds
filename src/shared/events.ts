import { z } from "zod";

/** Shapes shared by the API and the web app. The server always checks them again. */

const slug = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.");

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const EVENT_STATUSES = ["draft", "live", "closed"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const scoringSchema = z
  .object({
    completeness: z.number().min(0).max(1),
    projectCount: z.number().min(0).max(1),
    votes: z.number().min(0).max(1),
    projectCap: z.number().int().min(1).max(50),
    voteCap: z.number().int().min(1).max(10_000),
    maxDailyVotes: z.number().int().min(1).max(100),
  })
  .refine((s) => Math.abs(s.completeness + s.projectCount + s.votes - 1) < 0.001, {
    message: "The three weights must add up to 1.",
  });
export type Scoring = z.infer<typeof scoringSchema>;

export const DEFAULT_SCORING: Scoring = {
  completeness: 0.4,
  projectCount: 0.3,
  votes: 0.3,
  projectCap: 3,
  voteCap: 50,
  maxDailyVotes: 10,
};

const httpsUrl = z.url({ protocol: /^https$/ }).max(500);
/** A file in public/, like /og/builders-jam.jpg. No "..", and no "//" (which browsers read as another site). */
const sitePath = z.string().regex(/^\/(?!\/)(?!.*\.\.)(?!.*\/\/)[a-z0-9/_.-]+$/).max(120);

/** What the event page shows. Set by organizers, so nothing about one hackathon lives in code. */
export const eventContentSchema = z.object({
  hostName: z.string().trim().max(80).default("GDG on Campus OAU"),
  theme: z.string().trim().max(280).default(""),
  about: z.string().trim().max(2000).default(""),
  rules: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  prizes: z
    .array(z.object({ label: z.string().trim().min(1).max(60), amount: z.string().trim().min(1).max(40), note: z.string().trim().max(140).default("") }))
    .max(10)
    .default([]),
  schedule: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        at: z.iso.datetime(),
        endsAt: z.iso.datetime().nullable().default(null),
        description: z.string().trim().max(280).default(""),
        /** An optional page for this item, like the hangout's own site. Emails link to it. */
        url: httpsUrl.nullable().default(null),
      }),
    )
    .max(30)
    .default([]),
  sponsors: z
    .array(z.object({ name: z.string().trim().min(1).max(60), url: httpsUrl, logoPath: sitePath.nullable().default(null) }))
    .max(10)
    .default([]),
  /** The official chat group (WhatsApp, Discord...). Registered people see it on their team page and in the welcome email. */
  community: z.object({ name: z.string().trim().min(2).max(60), url: httpsUrl }).nullable().default(null),
  /** Link-preview image for this event (render one with scripts/render-og.sh). Null uses the site default. */
  ogImagePath: sitePath.nullable().default(null),
});
export type EventContent = z.infer<typeof eventContentSchema>;
export const EMPTY_CONTENT: EventContent = eventContentSchema.parse({});

/** Signup somewhere else (a sponsor's platform) that every participant must do before registering. */
export const partnerSignupSchema = z.object({
  name: z.string().trim().min(2).max(60),
  url: httpsUrl,
});
export type PartnerSignup = z.infer<typeof partnerSignupSchema>;

export const createEventSchema = z.object({
  // "current" is the API's name for the event the home page shows.
  slug: slug.refine((s) => s !== "current", "That link is reserved."),
  name: z.string().trim().min(2).max(80),
  tagline: z.string().trim().max(140).default(""),
  startsAt: z.iso.datetime().nullable().default(null),
  endsAt: z.iso.datetime().nullable().default(null),
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    tagline: z.string().trim().max(140),
    status: z.enum(EVENT_STATUSES),
    votingOpen: z.boolean(),
    registrationOpen: z.boolean(),
    teamSize: z.number().int().min(1).max(10),
    partnerSignup: partnerSignupSchema.nullable(),
    content: eventContentSchema,
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    scoring: scoringSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const trackInputSchema = z.object({
  slug,
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(280).default(""),
  color: hexColor.default("#4285F4"),
});
export const replaceTracksSchema = z.object({ tracks: z.array(trackInputSchema).max(40) }).refine(
  (v) => new Set(v.tracks.map((t) => t.slug)).size === v.tracks.length,
  { message: "Each track needs its own slug." },
);
export type TrackInput = z.infer<typeof trackInputSchema>;

export type Track = { slug: string; name: string; description: string; color: string };

export type EventSummary = {
  slug: string;
  name: string;
  tagline: string;
  status: EventStatus;
  startsAt: string | null;
  endsAt: string | null;
};

export type EventDetail = EventSummary & {
  votingOpen: boolean;
  registrationOpen: boolean;
  teamSize: number;
  partnerSignup: PartnerSignup | null;
  content: EventContent;
  scoring: Scoring;
  tracks: Track[];
  /** True when the person asking can manage this event. Only for showing buttons; the server checks again. */
  canManage: boolean;
};

/**
 * How long an upload that reached us before the deadline may take to finish. On slow 2G a 1 MB screenshot takes
 * about 4 minutes, and a team that pressed Submit in time must not lose to that. A minute less than the browser's own limit
 * (UPLOAD_TIMEOUT_MS in web/lib/api.ts), and still bounded, so a request can't be held open for long after.
 */
export const UPLOAD_GRACE_MS = 5 * 60_000;

/**
 * A deadline set to the minute ("11:59 pm", stored as 23:59:00.000) lasts to the end of that minute, as the site
 * promises: a tap at 23:59:30 still counts. A deadline with seconds is taken exactly.
 */
export const deadlineEnd = (endsAt: Date) => (endsAt.getTime() % 60_000 === 0 ? endsAt.getTime() + 59_999 : endsAt.getTime());

/** Whether a request that reached us at `startedAt` beat the deadline, and if so whether its upload overran the grace. */
export function deadlineCheck(endsAt: Date | null, startedAt: number, now = Date.now()): "open" | "closed" | "too_slow" {
  if (!endsAt) return "open";
  const end = deadlineEnd(endsAt);
  if (startedAt > end) return "closed";
  return now <= end + UPLOAD_GRACE_MS ? "open" : "too_slow";
}

/** True if a request that reached us at `startedAt` beat the deadline and its upload hasn't overrun the grace. */
export const beatDeadline = (endsAt: Date | null, startedAt: number, now = Date.now()) => deadlineCheck(endsAt, startedAt, now) === "open";
