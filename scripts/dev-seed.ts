import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Local staging data, so every signed-in screen can be checked on this laptop without Google or a deploy:
 *   pnpm dev:seed builders-jam-2026
 * Writes test people, teams, a draft submission and signed-in sessions to the LOCAL D1 only.
 * There is no --remote: this must never touch production. Running it again replaces the same test rows.
 * It prints one session cookie per test person. Paste it in the browser console on localhost:
 *   document.cookie = "better-auth.session_token=<value>; path=/"
 */

const slug = process.argv[2];
if (!slug || process.argv.includes("--remote")) {
  console.error("Usage: pnpm dev:seed <event-slug>   (local database only)");
  process.exit(1);
}

const vars = readFileSync(".dev.vars", "utf8");
const secret = /^BETTER_AUTH_SECRET=(.*)$/m.exec(vars)?.[1]?.trim().replace(/^"|"$/g, "");
if (!secret) {
  console.error("BETTER_AUTH_SECRET is missing from .dev.vars");
  process.exit(1);
}

const q = (v: string | number | null): string => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);
const eventId = `(SELECT id FROM events WHERE slug = ${q(slug)})`;
const now = Date.now();
const week = 7 * 24 * 60 * 60 * 1000;

type Person = { key: string; name: string; team?: string; leader?: boolean; registered?: boolean; proof?: "pending" | "approved" | "rejected" };
const people: Person[] = [
  { key: "admin", name: "Test Admin" },
  { key: "new", name: "Tolu Newcomer" },
  { key: "solo", name: "Kemi Lawal", team: "Night Owls", leader: true, registered: true, proof: "pending" },
  { key: "full", name: "Adaeze Okafor-Williamson", team: "Team Ogun", leader: true, registered: true, proof: "approved" },
  { key: "full2", name: "Tunde Bakare", team: "Team Ogun", registered: true, proof: "approved" },
  { key: "full3", name: "Ifeoluwa Adeyemi", team: "Team Ogun", registered: true, proof: "rejected" },
  { key: "extra1", name: "Chidi Eze", registered: true, proof: "pending" },
  { key: "extra2", name: "Zainab Musa", team: "Campus Movers", leader: true, registered: true, proof: "pending" },
  { key: "done", name: "Femi Ojo", team: "Ledger Crew", leader: true, registered: true, proof: "approved" },
  { key: "done2", name: "Bola Ade", team: "Ledger Crew", registered: true, proof: "approved" },
  { key: "done3", name: "Sade Ige", team: "Ledger Crew", registered: true, proof: "approved" },
  { key: "organizer", name: "Test Organizer" },
];
const uid = (p: Person) => `dev-${p.key}`;
const email = (p: Person) => `dev.${p.key}@example.test`;
const leaderOf = (team: string) => people.find((p) => p.team === team && p.leader)!;
const teamNames = [...new Set(people.flatMap((p) => (p.team ? [p.team] : [])))];
const teamId = (team: string) => `dev-team-${team.toLowerCase().replace(/\W+/g, "-")}`;

const tokens = new Map(people.map((p) => [p.key, crypto.randomUUID().replace(/-/g, "")]));

const sql = [
  // Clear earlier test rows first. Every test id starts with "dev-".
  `DELETE FROM submissions WHERE id LIKE 'dev-%';`,
  `DELETE FROM team_members WHERE user_id LIKE 'dev-%';`,
  `DELETE FROM teams WHERE id LIKE 'dev-%';`,
  `DELETE FROM participants WHERE id LIKE 'dev-%';`,
  `DELETE FROM user_roles WHERE user_id LIKE 'dev-%';`,
  `DELETE FROM session WHERE user_id LIKE 'dev-%';`,
  `DELETE FROM user WHERE id LIKE 'dev-%';`,
  ...people.map((p) => `INSERT INTO user (id, name, email, email_verified) VALUES (${q(uid(p))}, ${q(p.name)}, ${q(email(p))}, 1);`),
  ...people.map(
    (p) =>
      `INSERT INTO session (id, expires_at, token, user_id) VALUES (${q(`dev-s-${p.key}`)}, ${now + week}, ${q(tokens.get(p.key)!)}, ${q(uid(p))});`,
  ),
  `INSERT INTO user_roles (user_id, role, scope, granted_by) VALUES ('dev-admin', 'super_admin', 'global', 'dev-admin');`,
  `INSERT INTO user_roles (user_id, role, scope, granted_by) VALUES ('dev-organizer', 'organizer', ${eventId}, 'dev-admin');`,
  ...people
    .filter((p) => p.registered)
    .map(
      (p, i) =>
        `INSERT INTO participants (id, event_id, user_id, full_name, phone, partner_email, proof_status) VALUES (${q(`dev-p-${p.key}`)}, ${eventId}, ${q(uid(p))}, ${q(p.name)}, ${q(`0803000000${i}`)}, ${q(email(p))}, ${q(p.proof ?? "pending")});`,
    ),
  ...teamNames.map(
    (t, i) =>
      `INSERT INTO teams (id, event_id, name, name_key, invite_code, leader_user_id) VALUES (${q(teamId(t))}, ${eventId}, ${q(t)}, ${q(t.toLowerCase())}, ${q(`DEVTEAM${i}`)}, ${q(uid(leaderOf(t)))});`,
  ),
  ...people
    .filter((p) => p.team)
    .map((p) => `INSERT INTO team_members (event_id, user_id, team_id) VALUES (${eventId}, ${q(uid(p))}, ${q(teamId(p.team!))});`),
  `INSERT INTO submissions (id, event_id, team_id, submitted_by_user_id, project_name, about, why, partner_integration, live_url, presentation_url, github_url, screenshot_key)
   VALUES ('dev-sub-ogun', ${eventId}, ${q(teamId("Team Ogun"))}, 'dev-full', 'CampusPay', 'Pay for printing and snacks on campus from your phone.', 'Students queue for cash and change at every kiosk.', 'Novac checkout and payment webhooks.', 'https://example.test/campuspay', 'https://example.test/slides', 'https://github.com/example/campuspay', 'dev/none.png');`,
  `INSERT INTO submissions (id, event_id, team_id, submitted_by_user_id, project_name, about, why, partner_integration, live_url, presentation_url, github_url, screenshot_key, finalized_at)
   VALUES ('dev-sub-ledger', ${eventId}, ${q(teamId("Ledger Crew"))}, 'dev-done', 'Hostel Ledger', 'Track and split hostel bills with roommates.', 'Roommates argue over who paid for light and water.', 'Novac payment links for each share.', 'https://example.test/ledger', 'https://example.test/ledger-demo', NULL, 'dev/none.png', ${now});`,
].join("\n");

const dir = mkdtempSync(join(tmpdir(), "dev-seed-"));
const file = join(dir, "seed.sql");
writeFileSync(file, sql);
execFileSync("pnpm", ["wrangler", "d1", "execute", "DB", "--local", "--file", file], { stdio: "ignore" });

// Better Auth signs the session cookie: token + "." + base64(HMAC-SHA256(secret, token)).
async function sign(token: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  return encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`);
}

console.info(`Seeded local test data for ${slug}. Session cookies (local only, valid 7 days):`);
for (const key of ["admin", "organizer", "new", "extra1", "solo", "full", "full3", "done"]) {
  console.info(`  ${key.padEnd(6)} ${await sign(tokens.get(key)!)}`);
}
