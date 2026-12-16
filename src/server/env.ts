import type { SessionUser } from "./modules/auth/session";
import type { events } from "./modules/events/schema";

export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Private bucket for signup screenshots. Never public; served only to organizers through the API. */
  PROOFS: R2Bucket;
  /** The site's own address, e.g. https://build.gdgoau.com. Links and origin checks use only this. */
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Optional Google Sheets service-account sync for blind judging. */
  GOOGLE_SHEETS_CLIENT_EMAIL?: string;
  GOOGLE_SHEETS_PRIVATE_KEY?: string;
  GOOGLE_SHEETS_SPREADSHEET_ID?: string;
  GOOGLE_SHEETS_TAB_NAME?: string;
  /** Optional Resend email. Without both, nothing is emailed (local dev and tests). */
  RESEND_API_KEY?: string;
  /** Sender, e.g. "GDG OAU Builds <builds@gdgoau.com>". Its domain must be verified in Resend. */
  EMAIL_FROM?: string;
  /** Rate limiters (SEC-6), configured in wrangler.jsonc. See src/server/lib/rateLimit.ts. */
  RL_AUTH: RateLimit;
  RL_WRITE: RateLimit;
  RL_UPLOAD: RateLimit;
  RL_EXPORT: RateLimit;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    user: SessionUser | null;
    /** When the request reached the Worker, before any body was read (see the first middleware in api/index.ts). */
    receivedAt: number;
    /** Set by requirePermission when a route is about one event. */
    eventId: string | null;
    /** The event row for this request's :slug, loaded once and reused (see events/routes.ts `eventForRequest`). */
    eventRow: Promise<typeof events.$inferSelect | null> | undefined;
  };
};
