import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/**
 * Makes someone a super admin from the command line. The app can't do this for the very first one,
 * because only a super admin may grant the role. Everyone after that is added from the admin screens.
 *   pnpm role:grant someone@gmail.com --local
 *   pnpm role:grant someone@gmail.com --remote   (production: owner approval first)
 * If they've already signed in, the role applies immediately; otherwise it activates on their first Google sign-in.
 */

const [rawEmail, target] = process.argv.slice(2);
const email = z.email().safeParse(rawEmail?.trim().toLowerCase());
if (!email.success || (target !== "--local" && target !== "--remote")) {
  console.error("Usage: pnpm role:grant <google-email> --local|--remote");
  process.exit(1);
}

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const userId = `(SELECT id FROM user WHERE email = ${q(email.data)})`;

const sql = [
  `INSERT INTO user_roles (user_id, role, scope, granted_by)
   SELECT id, 'super_admin', 'global', 'cli' FROM user WHERE email = ${q(email.data)}
   ON CONFLICT DO NOTHING;`,
  `INSERT INTO audit_log (id, actor_id, action, scope, target_type, target_id, meta)
   SELECT ${q(crypto.randomUUID())}, 'cli', 'role.grant', 'global', 'user', ${userId}, '{"role":"super_admin"}'
   WHERE changes() > 0;`,
  `INSERT INTO pending_role_grants (email, role, scope, granted_by)
   SELECT ${q(email.data)}, 'super_admin', 'global', 'cli'
   WHERE NOT EXISTS (SELECT 1 FROM user WHERE email = ${q(email.data)})
   ON CONFLICT DO NOTHING;`,
  `INSERT INTO audit_log (id, actor_id, action, scope, target_type, target_id, meta)
   SELECT ${q(crypto.randomUUID())}, 'cli', 'role.invite', 'global', 'pending_email', NULL, '{"role":"super_admin"}'
   WHERE changes() > 0;`,
  `SELECT
     (SELECT COUNT(*) FROM user_roles WHERE role = 'super_admin' AND user_id = ${userId}) AS active_super_admin,
     (SELECT COUNT(*) FROM pending_role_grants WHERE role = 'super_admin' AND email = ${q(email.data)}) AS pending_super_admin;`,
].join("\n");

const sqlFile = join(mkdtempSync(join(tmpdir(), "role-")), "grant.sql");
writeFileSync(sqlFile, sql);
execFileSync("pnpm", ["wrangler", "d1", "execute", "DB", target, "--file", sqlFile], { stdio: "inherit" });
console.info("Done. If pending_super_admin is 1, they become super admin automatically on their first Google sign-in.");
