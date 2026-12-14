import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
  DEFAULT_SCORING,
  EVENT_STATUSES,
  eventContentSchema,
  partnerSignupSchema,
  scoringSchema,
  trackInputSchema,
} from "../src/shared/events";

/**
 * Creates or updates one event from a JSON file:
 *   pnpm event:apply events/builder-jam.json --local
 *   pnpm event:apply events/builder-jam.json --remote   (production: owner approval first)
 * Event files are gitignored, so prize amounts and dates stay private until announced.
 */

const fileSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(2).max(80),
  tagline: z.string().max(140).default(""),
  status: z.enum(EVENT_STATUSES).default("draft"),
  registrationOpen: z.boolean().default(false),
  teamSize: z.number().int().min(1).max(10).default(3),
  startsAt: z.iso.datetime().nullable().default(null),
  endsAt: z.iso.datetime().nullable().default(null),
  partnerSignup: partnerSignupSchema.nullable().default(null),
  content: eventContentSchema.default(eventContentSchema.parse({})),
  scoring: scoringSchema.default(DEFAULT_SCORING),
  tracks: z.array(trackInputSchema).default([]),
});

const [file, target] = process.argv.slice(2);
if (!file || (target !== "--local" && target !== "--remote")) {
  console.error("Usage: pnpm event:apply <file.json> --local|--remote");
  process.exit(1);
}

const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
if (!parsed.success) {
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}
const e = parsed.data;

const q = (v: string | number | boolean | null): string =>
  v === null ? "NULL" : typeof v === "number" ? String(v) : typeof v === "boolean" ? (v ? "1" : "0") : `'${v.replace(/'/g, "''")}'`;
const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

const eventId = `(SELECT id FROM events WHERE slug = ${q(e.slug)})`;
const sql = [
  `INSERT INTO events (id, slug, name, tagline, status, voting_open, registration_open, team_size, partner_signup, content, scoring, starts_at, ends_at)
   VALUES (${q(crypto.randomUUID())}, ${q(e.slug)}, ${q(e.name)}, ${q(e.tagline)}, ${q(e.status)}, 0, ${q(e.registrationOpen)}, ${e.teamSize},
     ${q(e.partnerSignup ? JSON.stringify(e.partnerSignup) : null)}, ${q(JSON.stringify(e.content))}, ${q(JSON.stringify(e.scoring))}, ${q(ms(e.startsAt))}, ${q(ms(e.endsAt))})
   ON CONFLICT (slug) DO UPDATE SET name = excluded.name, tagline = excluded.tagline, status = excluded.status,
     registration_open = excluded.registration_open, team_size = excluded.team_size, partner_signup = excluded.partner_signup,
     content = excluded.content, scoring = excluded.scoring, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
     updated_at = unixepoch() * 1000;`,
  `DELETE FROM event_tracks WHERE event_id = ${eventId};`,
  ...e.tracks.map(
    (t, i) =>
      `INSERT INTO event_tracks (id, event_id, slug, name, description, color, sort_order) VALUES (${q(crypto.randomUUID())}, ${eventId}, ${q(t.slug)}, ${q(t.name)}, ${q(t.description)}, ${q(t.color)}, ${i});`,
  ),
].join("\n");

const sqlFile = join(mkdtempSync(join(tmpdir(), "event-")), "apply.sql");
writeFileSync(sqlFile, sql);
execFileSync("pnpm", ["wrangler", "d1", "execute", "DB", target, "--file", sqlFile], { stdio: "inherit" });
console.info(`Applied ${e.slug} (${target.slice(2)}).`);
