import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * Code rules a script can catch. Each finding names the RULE.md id it enforces.
 * Runs in `pnpm check`, before every push, in CI and when Claude Code finishes a turn.
 */

type Finding = { file: string; line?: number; rule: string; message: string };

const files = execSync("git ls-files -co --exclude-standard", { encoding: "utf8" })
  .split("\n")
  .filter(Boolean)
  .filter((file) => !file.startsWith("node_modules/"));

const FORBIDDEN_FILES: [RegExp, string][] = [
  [/^\.env$|^\.env\.[a-z]+$|^\.dev\.vars$/, "local env files hold secrets and are never committed"],
  [/^dist\/|^\.wrangler\//, "build output and tool state are never committed"],
  [/\.tsbuildinfo$/, "build caches are never committed"],
];

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "a Google API key"],
  [/\bGOCSPX-[A-Za-z0-9_-]{20,}/, "a Google OAuth client secret"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "a GitHub token"],
  [/sk-ant-[A-Za-z0-9_-]{20,}/, "an Anthropic API key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
];

const SOURCE = /^src\/.*\.(ts|tsx)$/;
const SERVER = /^src\/server\/.*\.ts$/;
const WEB = /^src\/web\//;
const TEST = /\.test\.tsx?$/;
const moduleOf = (file: string) => /^src\/server\/modules\/([^/]+)\//.exec(file)?.[1];

const CODE_RULES: { applies: (file: string) => boolean; pattern: RegExp; rule: string; message: string }[] = [
  { applies: (f) => SOURCE.test(f), pattern: /\b(TODO|FIXME|XXX)\b/, rule: "CODE-5", message: "no TODOs in merged code; track the work in docs/ARCHITECTURE.md" },
  {
    applies: (f) => SERVER.test(f) && !TEST.test(f),
    pattern: /\bc\.json\(\{(?!\s*ok\s*:)/,
    rule: "ERR-1",
    message: "every API reply starts with ok: the web app treats a reply without ok: true as a failure",
  },
  { applies: (f) => SOURCE.test(f), pattern: /\bdebugger\b/, rule: "CODE-5", message: "remove the debugger statement" },
  { applies: (f) => SOURCE.test(f), pattern: /@ts-(ignore|nocheck)|:\s*any\b|as any\b/, rule: "CODE-6", message: "don't silence the type checker" },
  { applies: (f) => SOURCE.test(f) && !TEST.test(f), pattern: /console\.log\(/, rule: "ERR-3", message: "use logEvent or logServerError from src/server/lib/log.ts" },
  { applies: (f) => SERVER.test(f) && f !== "src/server/lib/log.ts", pattern: /console\.(error|warn|info)\(/, rule: "ERR-3", message: "server logs go through src/server/lib/log.ts so they stay safe JSON" },
  { applies: (f) => SOURCE.test(f), pattern: /from ["'](lucide|lucide-react|@phosphor-icons|react-icons|@heroicons)/, rule: "UI-2", message: "icons come from Hugeicons only" },
  { applies: (f) => /^(src\/.*\.(css|tsx)|index\.html)$/.test(f), pattern: /\bInter\b/, rule: "UI-2", message: "the fonts are Google Sans and Roboto Mono" },
  { applies: (f) => SOURCE.test(f) && !TEST.test(f), pattern: /—/, rule: "TEXT-1", message: "no em dashes in text people read" },
  { applies: (f) => WEB.test(f), pattern: /from ["'][./]+(?:\.\.\/)*server\//, rule: "ARCH-3", message: "the web app talks to the server only through the API; share types via src/shared" },
  { applies: (f) => SERVER.test(f) && !f.startsWith("src/server/modules/auth/"), pattern: /from ["']better-auth/, rule: "ARCH-5", message: "only the auth module uses Better Auth; others use SessionUser and requireUser" },
  { applies: (f) => SERVER.test(f), pattern: /\b(update|delete)\(\s*auditLog\b|(UPDATE|DELETE FROM)\s+audit_log\b/i, rule: "SEC-7", message: "the audit log is append-only; never update or delete its rows" },
  { applies: (f) => SERVER.test(f) && !f.startsWith("src/server/modules/access/"), pattern: /\bisSuperAdmin\b|SUPER_ADMIN_EMAILS/, rule: "SEC-4", message: "permissions come from requirePermission and the access module, not a flag or email list" },
  { applies: (f) => SERVER.test(f), pattern: /changes\s*[!=]==?\s*1\b/, rule: "DATA-6", message: "D1 counts cascaded rows in meta.changes; check changes > 0 or === 0, never === 1" },
  { applies: (f) => SOURCE.test(f), pattern: /localStorage\.setItem\(["'][^"']*(vote|project|score)/i, rule: "SEC-2", message: "votes, scores and projects live on the server; the only browser copy is the unsaved form text in src/web/lib/localDraft.ts" },
  { applies: (f) => WEB.test(f) && !TEST.test(f), pattern: /\bwindow\.(alert|confirm|prompt)\s*\(|(?<![.\w$])(alert|confirm|prompt)\s*\(/, rule: "UI-5", message: "never use native browser dialogs (alert/confirm/prompt); use ConfirmDialog from src/web/components/ConfirmDialog.tsx" },
  { applies: (f) => WEB.test(f) && !TEST.test(f), pattern: /<select[\s>]/, rule: "UI-5", message: "never use native <select> dropdowns; use CustomSelect from src/web/components/CustomSelect.tsx" },
  { applies: (f) => (SERVER.test(f) || WEB.test(f)) && !TEST.test(f), pattern: /endsAt!?\??\.getTime\(\)/, rule: "SEC-16", message: "check deadlines with beatDeadline or deadlineEnd from src/shared/events.ts: 11:59 pm lasts the whole minute and a slow upload gets its grace" },
  { applies: (f) => SERVER.test(f) && !TEST.test(f), pattern: /`[^`]*\/[^`]*\$\{Date\.now\(\)\}/, rule: "SEC-9", message: "R2 keys need a random part (crypto.randomUUID()), not a timestamp" },
  { applies: (f) => WEB.test(f), pattern: /from ["']better-auth/, rule: "SEC-12", message: "the web app starts sign-in with fetch (src/web/lib/session.ts); no Better Auth client in the bundle" },
  { applies: (f) => WEB.test(f) && !TEST.test(f), pattern: /accept=["'][^"']*(?:image\/\*|svg)/i, rule: "SEC-10", message: "file uploads must accept only explicit PNG/JPEG types (image/png,image/jpeg)" },
];

/**
 * SEC-15: hidden or obfuscated code. On 11 Dec 2026 a stolen GitHub login rewrote main and hid a payload at the end
 * of five scripts: hundreds of spaces, then a runtime-decoded blob passed to eval. These patterns catch that family.
 */
const CODE_FILE = /\.(c|m)?(j|t)sx?$/;
const HIDDEN_CODE: [RegExp, string][] = [
  [/[ \t]{60,}\S/, "code pushed off-screen by a long run of spaces"],
  [/(^|[^\w.$])eval\s*\(|\bnew\s+Function\s*\(/, "runs a string as code"],
  [/atob\(\s*['"`][A-Za-z0-9+/=]{120,}/, "decodes a long hidden blob at runtime"],
  [/\bglobal\.o\s*=|\bglobal\[[^\]]{1,60}\]\s*=\s*require\b/, "matches a known injected-payload marker"],
];

/** ARCH-2: a module may import another module only through that module's public files. */
const PUBLIC_MODULE_FILES = new Set(["routes", "service", "schema", "session", "middleware"]);

const findings: Finding[] = [];

for (const file of files) {
  for (const [pattern, why] of FORBIDDEN_FILES) {
    if (pattern.test(file)) findings.push({ file, rule: "SEC-1", message: why });
  }

  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\u0000")) continue;

  text.split("\n").forEach((content, index) => {
    const line = index + 1;
    for (const [pattern, what] of SECRET_PATTERNS) {
      if (pattern.test(content)) findings.push({ file, line, rule: "SEC-1", message: `looks like ${what}; remove it and rotate it` });
    }
    if (CODE_FILE.test(file) || file.startsWith(".githooks/") || file.endsWith(".json")) {
      for (const [pattern, what] of HIDDEN_CODE) {
        if (pattern.test(content)) findings.push({ file, line, rule: "SEC-15", message: `${what}; this is how injected malware hides. Read the line, don't run it` });
      }
    }
    for (const check of CODE_RULES) {
      if (check.applies(file) && check.pattern.test(content)) findings.push({ file, line, rule: check.rule, message: check.message });
    }
    const own = moduleOf(file);
    const imported = /from ["']\.\.\/([a-z-]+)\/([A-Za-z]+)["']/.exec(content);
    if (own && imported && imported[1] !== own && !PUBLIC_MODULE_FILES.has(imported[2]!)) {
      findings.push({ file, line, rule: "ARCH-2", message: `reaches into ${imported[1]}/${imported[2]}; use that module's service, schema or middleware` });
    }
  });
}

/** SEC-14: Wrangler loads .dev.vars into tests too, so the test config must blank the mail key or tests send real email. */
if (!/RESEND_API_KEY:\s*""/.test(readFileSync("vitest.config.ts", "utf8"))) {
  findings.push({ file: "vitest.config.ts", rule: "SEC-14", message: 'set RESEND_API_KEY: "" in the test bindings so tests never send real email' });
}

if (findings.length > 0) {
  for (const f of findings) console.error(`${f.file}${f.line ? `:${f.line}` : ""}  [${f.rule}] ${f.message}`);
  console.error(`\n${findings.length} problem${findings.length === 1 ? "" : "s"}. See RULE.md.`);
  process.exit(1);
}
console.info("check: all rules pass");
