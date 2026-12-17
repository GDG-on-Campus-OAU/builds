import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { sendEmails } from "../src/server/lib/email";
import { judgeInviteEmail } from "../src/server/modules/judging/emails";
import { eventContentSchema } from "../src/shared/events";
import { rubricSchema } from "../src/shared/judging";

/**
 * Sends the judge invite to people who already hold the Judge role for an event (active or waiting for their
 * first sign-in). Anyone without the role is refused, so a typo can't invite a stranger.
 *   pnpm email:judges builders-jam-2026 --remote --to "treasure@example.com=Treasure" --to "team@novac.com=Team Novac"
 *   ...the same with --send at the end to send (owner approval first). Without it, nothing is sent.
 * Needs RESEND_API_KEY and EMAIL_FROM in .dev.vars. Prints counts and greeting names, never addresses.
 * One idempotency key per judge per event, so running it twice within 24 hours sends nothing new.
 */

const args = process.argv.slice(2);
const [slug, target] = args;
const send = args.includes("--send");
if (!slug || (target !== "--local" && target !== "--remote") || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error('Usage: pnpm email:judges <event-slug> --local|--remote --to "email=Greeting name" [--to ...] [--send]');
  process.exit(1);
}

const pairs = args.flatMap((a, i) => (a === "--to" && args[i + 1] ? [args[i + 1]!] : []));
const judges = pairs.map((p) => {
  const at = p.indexOf("=");
  const email = z.email().safeParse((at < 0 ? p : p.slice(0, at)).trim().toLowerCase());
  const name = at < 0 ? "" : p.slice(at + 1).trim();
  if (!email.success || name.length > 60) {
    console.error("One --to value isn't an email address with a short name after =.");
    process.exit(1);
  }
  return { email: email.data, greetingName: name || null };
});
if (judges.length === 0) {
  console.error("Give at least one --to.");
  process.exit(1);
}

const devVars = readFileSync(".dev.vars", "utf8");
const devVar = (name: string) => new RegExp(`^${name}=(.*)$`, "m").exec(devVars)?.[1]?.trim().replace(/^"|"$/g, "") || undefined;
const env = { RESEND_API_KEY: devVar("RESEND_API_KEY"), EMAIL_FROM: devVar("EMAIL_FROM") };
const siteUrl =
  target === "--remote" ? /"BETTER_AUTH_URL":\s*"([^"]+)"/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1] : devVar("BETTER_AUTH_URL");
if (!siteUrl) {
  console.error("BETTER_AUTH_URL is missing (wrangler.jsonc vars for --remote, .dev.vars for --local).");
  process.exit(1);
}

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
function query<T>(sql: string): T[] {
  const out = execFileSync("pnpm", ["-s", "wrangler", "d1", "execute", "DB", target!, "--json", "--command", sql], { encoding: "utf8" });
  return (JSON.parse(out) as { results: T[] }[])[0]?.results ?? [];
}

const [event] = query<{ id: string; name: string; content: string; rubric: string | null; partner: string | null }>(
  `SELECT id, name, content, rubric, partner_signup AS partner FROM events WHERE slug = ${q(slug)}`,
);
if (!event) {
  console.error(`No event called ${slug}.`);
  process.exit(1);
}
if (!event.rubric) {
  console.error("This event has no rubric yet, so there's nothing to judge.");
  process.exit(1);
}
const content = eventContentSchema.parse(JSON.parse(event.content));
const rubric = rubricSchema.parse(JSON.parse(event.rubric));
const partnerName = event.partner ? ((JSON.parse(event.partner) as { name?: string }).name ?? null) : null;

const [{ projects } = { projects: 0 }] = query<{ projects: number }>(
  `SELECT COUNT(*) AS projects FROM submissions s JOIN teams t ON t.id = s.team_id
   WHERE s.event_id = ${q(event.id)} AND s.finalized_at IS NOT NULL AND t.is_demo = 0`,
);

const holders = new Set(
  query<{ email: string }>(
    `SELECT lower(u.email) AS email FROM user_roles r JOIN user u ON u.id = r.user_id WHERE r.role = 'judge' AND r.scope = ${q(event.id)}
     UNION SELECT lower(email) AS email FROM pending_role_grants WHERE role = 'judge' AND scope = ${q(event.id)}`,
  ).map((r) => r.email),
);
const missing = judges.filter((j) => !holders.has(j.email));
if (missing.length > 0) {
  console.error(`${missing.length} of these don't have the Judge role for ${event.name}. Add it first. Nothing sent.`);
  process.exit(1);
}

const site = siteUrl.replace(/\/+$/, "");
const base = {
  siteUrl: site,
  eventName: event.name,
  hostName: content.hostName,
  partnerName,
  imageUrl: content.ogImagePath ? `${site}${content.ogImagePath}` : null,
  rubric,
  projectCount: projects,
};

console.info(`${event.name}: ${judges.length} judge invites, ${projects} projects, links to ${site}.`);
console.info(`Greetings: ${judges.map((j) => (j.greetingName ? `Hello ${j.greetingName},` : "Hello,")).join(" | ")}`);
if (!send) {
  console.info("Dry run. Nothing sent. Add --send to email them.");
  process.exit(0);
}

let sent = 0;
let failed = 0;
for (const judge of judges) {
  try {
    const ok = await sendEmails(env, [judgeInviteEmail({ ...base, judge })], `judge-invite/${event.id}/${judge.email}`);
    if (!ok) {
      console.error("RESEND_API_KEY or EMAIL_FROM is missing from .dev.vars. Stopped.");
      process.exit(1);
    }
    sent += 1;
  } catch {
    failed += 1;
  }
  await new Promise((r) => setTimeout(r, 600));
}
console.info(`Done: ${sent} sent, ${failed} failed.`);
