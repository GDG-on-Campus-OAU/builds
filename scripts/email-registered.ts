import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { sendEmails } from "../src/server/lib/email";
import { registeredEmail, registeredEmailKey } from "../src/server/modules/registrations/emails";
import { eventContentSchema } from "../src/shared/events";

/**
 * Sends the welcome email (with the chat group link) to everyone already registered for an event.
 * New registrations get it automatically; this is for people who registered before it existed.
 *   pnpm email:registered builders-jam-2026 --remote           (dry run: counts only, sends nothing)
 *   pnpm email:registered builders-jam-2026 --remote --send    (sends; owner approval first)
 * Needs RESEND_API_KEY and EMAIL_FROM in .dev.vars. Prints counts, never addresses.
 * Each email uses the same key as the live welcome email, so nobody gets two within 24 hours.
 */

const [slug, target] = process.argv.slice(2);
const send = process.argv.includes("--send");
if (!slug || (target !== "--local" && target !== "--remote")) {
  console.error("Usage: pnpm email:registered <event-slug> --local|--remote [--send]");
  process.exit(1);
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error("That event slug doesn't look right.");
  process.exit(1);
}

const devVars = readFileSync(".dev.vars", "utf8");
const devVar = (name: string) => new RegExp(`^${name}=(.*)$`, "m").exec(devVars)?.[1]?.trim().replace(/^"|"$/g, "") || undefined;
const env = { RESEND_API_KEY: devVar("RESEND_API_KEY"), EMAIL_FROM: devVar("EMAIL_FROM") };
// Links point at the site the people use: production's address for --remote, the local one otherwise.
const siteUrl =
  target === "--remote"
    ? /"BETTER_AUTH_URL":\s*"([^"]+)"/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1]
    : devVar("BETTER_AUTH_URL");
if (!siteUrl) {
  console.error("BETTER_AUTH_URL is missing (wrangler.jsonc vars for --remote, .dev.vars for --local).");
  process.exit(1);
}

function query<T>(sql: string): T[] {
  const out = execFileSync("pnpm", ["-s", "wrangler", "d1", "execute", "DB", target!, "--json", "--command", sql], { encoding: "utf8" });
  return (JSON.parse(out) as { results: T[] }[])[0]?.results ?? [];
}

const [event] = query<{ id: string; name: string; content: string }>(`SELECT id, name, content FROM events WHERE slug = '${slug}'`);
if (!event) {
  console.error(`No event called ${slug}.`);
  process.exit(1);
}
const content = eventContentSchema.parse(JSON.parse(event.content));
const people = query<{ userId: string; name: string; email: string }>(
  `SELECT p.user_id AS userId, p.full_name AS name, u.email AS email
   FROM participants p JOIN user u ON u.id = p.user_id
   WHERE p.event_id = '${event.id.replace(/'/g, "''")}' ORDER BY p.created_at`,
);

const site = siteUrl.replace(/\/+$/, "");
const base = {
  siteUrl: site,
  eventName: event.name,
  hostName: content.hostName,
  imageUrl: content.ogImagePath ? `${site}${content.ogImagePath}` : null,
  community: content.community,
};

console.info(`${event.name}: ${people.length} registered. Group link: ${content.community ? "set" : "not set"}.`);
if (!send) {
  console.info("Dry run. Nothing sent. Add --send to email them.");
  process.exit(0);
}
if (!content.community) {
  console.error("The event has no group link yet. Add content.community to the event file and apply it first.");
  process.exit(1);
}

let sent = 0;
let failed = 0;
for (const person of people) {
  try {
    const ok = await sendEmails(env, [registeredEmail({ ...base, person })], registeredEmailKey(event.id, person.userId));
    if (!ok) {
      console.error("RESEND_API_KEY or EMAIL_FROM is missing from .dev.vars. Stopped.");
      process.exit(1);
    }
    sent += 1;
  } catch {
    failed += 1;
  }
  // Resend allows a few requests a second; stay under it.
  await new Promise((r) => setTimeout(r, 600));
}
console.info(`Done: ${sent} sent, ${failed} failed.`);
