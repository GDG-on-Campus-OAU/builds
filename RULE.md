# RULE.md

The rules for everyone who works on GDG Builds: people and coding agents alike. Every pull request is reviewed against it.

**How rules work**
- Each rule has a stable id like `SEC-3`. Ids are never reused or renumbered; a retired rule is marked *Retired* and stays.
- Change a rule through a pull request that says why. When rules seem to conflict, ask.
- A correction, a new kind of review finding or a lasting decision becomes a rule in the same pull request.
- If a script can catch a mistake, add the check to `scripts/check.ts` (or a type or test) instead of only writing a rule. Show it failing on the bad code first.

## WORK: How we work

- **WORK-1** Ask before product, architecture or design decisions. Never quietly decide something unclear.
- **WORK-2** Do only what the task asks. No extra features, no drive-by refactors.
- **WORK-3** Confirm before anything hard to undo: breaking an API, a URL or data, deleting things, production changes.
- **WORK-4** If you're blocked or unsure, say so early.
- **WORK-5** When you finish, say what changed, what you tested, and what you didn't do or couldn't check.

## GIT: Branches, commits and reviews

- **GIT-1** Never commit or push to `main`. Branch, commit, push, open a pull request, squash merge. The pre-push hook blocks pushes from `main`.
- **GIT-2** Branch names: `type/what-it-fixes`, lowercase with dashes, at most 50 characters. Never named after a tool, person or session (`claude/`, `agent-`).
- **GIT-3** Commit titles: `type: what changed`, 72 characters or fewer. Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, security. The commit-msg hook checks this.
- **GIT-4** One pull request does one thing. Merge only after CI is green.
- **GIT-5** No AI authors, co-authors or "Generated with" footers. The commit-msg hook blocks them.

## DOC: Docs and changelog

- **DOC-1** Every user-visible or developer-visible change gets a `CHANGELOG.md` entry under *Unreleased*.
- **DOC-2** Architecture decisions go in `docs/ARCHITECTURE.md`. Known gaps live there too, never as TODO comments.
- **DOC-3** `CLAUDE.md` stays short (under 60 lines): commands, map, traps.

## TEXT: Writing

- **TEXT-1** Text people read is plain, warm and short. No em dashes, no hype words. Run it through the humanizer skill.
- **TEXT-2** Error messages say what happened and what to do next, in plain words. Never show raw errors, codes or stack traces.

## ERR: Errors and logs

- **ERR-1** Every API error is `{ ok: false, error, message }` built with `fail()` from `src/server/lib/http.ts`, and every success reply is `{ ok: true, ... }`: the web app treats anything else as a failure. `pnpm check` enforces it. Unhandled errors are masked by `maskUnhandledError`.
- **ERR-2** Never swallow a failure silently. Handle it or let it reach the masker.
- **ERR-3** Server logs go through `logEvent` and `logServerError` (`src/server/lib/log.ts`): one JSON line, no error messages, no emails, no tokens. `pnpm check` blocks `console.*` elsewhere on the server.

## ARCH: Architecture

- **ARCH-1** One modular monolith: one codebase, one Cloudflare Worker that serves the API and the web app. No extra services without approval.
- **ARCH-2** Server code is split by business area in `src/server/modules/<name>`. A module's tables, service, routes and tests live together. Another module may import only its `service`, `schema`, `routes`, `middleware` or `session` files. No circular imports. `pnpm check` enforces this.
- **ARCH-3** The web app (`src/web`) never imports server code. Shared shapes and Zod schemas live in `src/shared`.
- **ARCH-4** Business logic lives in services, not in route handlers or React components.
- **ARCH-5** Only `modules/auth` uses Better Auth. Everyone else uses `SessionUser`, `loadSession` and `requireUser`.
- **ARCH-6** Nothing event-specific is hardcoded. Tracks, tools, dates, scoring and admins belong to an event in the database, so the same app runs every GDG hackathon.
- **ARCH-7** Keep shared code small. No abstraction without a real second use.

## CODE: Code quality

- **CODE-1** Simple, readable code with names that explain intent. Small focused functions. No duplicated logic.
- **CODE-2** Comments are rare: a security reason, a non-obvious constraint or a workaround. Never narrate code.
- **CODE-3** Follow the existing patterns before adding a new one.
- **CODE-4** Remove dead code and unused variables.
- **CODE-5** No TODOs, placeholders or fake implementations in merged code.
- **CODE-6** TypeScript stays strict. Never `any`, `@ts-ignore` or `@ts-nocheck`.

## DATA: Dependencies, data and migrations

- **DATA-1** Never add or upgrade a dependency without approval.
- **DATA-2** Validate everything from outside with Zod on the server: request bodies, params, OAuth replies, files.
- **DATA-3** Every database change is a Drizzle migration in `drizzle/` (`pnpm db:generate`), committed with its code. Never edit an applied migration; add a new one. Add before you remove; never drop data without approval.
- **DATA-4** Production migrations (`pnpm db:migrate:remote`) are applied on purpose, only after the owner approves, and the pull request says so.
- **DATA-5** Use D1 `batch()` when several writes must happen together.
- **DATA-6** D1 counts rows removed by `ON DELETE CASCADE` in `meta.changes`. Check `changes > 0` or `=== 0`, never `=== 1`. (`pnpm check` enforces it.)

## SEC: Security

- **SEC-1** Secrets live in `.dev.vars` locally and in Wrangler secrets in production. Never in code, logs, chat, issues or pull requests. If one leaks, rotate it and tell the owner.
- **SEC-2** Never trust the frontend. Votes, scores, roles, permissions and event settings are decided on the server. Hiding a button is only for looks.
- **SEC-3** Deny by default: every API route needs sign-in unless it is in `PUBLIC_ROUTES` (`src/server/api/index.ts`).
- **SEC-4** Every staff action is gated by `requirePermission(permission, eventScope)` from the access module. Permissions live in `src/shared/access.ts`; roles live in the `user_roles` table. No email lists or flags.
- **SEC-5** Every write must come from our own origin (`sameOrigin`). Allowed origins and links come from `BETTER_AUTH_URL`, never from request headers.
- **SEC-6** Every request body has a size limit. Every write, upload, export and sign-in call is rate limited by a Workers Rate Limiting binding, chosen in one place (`limiterFor` in `src/server/lib/rateLimit.ts`), so a new route is limited by default. Signed-in callers are keyed by user id, never IP: a whole venue shares one campus IP.
- **SEC-7** Sign-in is Google only, with no two-factor step (owner decision). Roles come only from `user_roles`. The audit log is append-only: grants, exports, screenshot reviews and setting changes each write one row, and nothing updates or deletes them. When an action may change nothing, its row is written in the same D1 batch with `auditEntryIfChanged`, so the action and its record commit together.
- **SEC-8** Every table that grows with traffic has a cleanup for expired rows.
- **SEC-9** Uploaded files (signup screenshots) go to the private R2 bucket, never a public one. The type is checked from the file's bytes, and only people with `proof:review` can open them. Every R2 key has a random part (`crypto.randomUUID()`), never a timestamp, so two saves can't share or delete each other's file. `pnpm check` enforces it.
- **SEC-10** Every uploaded image must be a real PNG or JPEG verified by full binary signature, structure, trailer and polyglot scan on the server, capped at 1 MB (`1_048_576` bytes), compressed client-side before upload, and served with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. `pnpm check` enforces safe file input types.
- **SEC-11** A team whose project is final is locked: nobody joins or leaves, and the team can't be deleted. A screenshot review names the exact file the organizer saw (`proofVersion`), and nobody reviews their own screenshot.
- **SEC-12** Only the Better Auth routes we use are reachable (`BETTER_AUTH_ROUTES` in `modules/auth/routes.ts`); profile edits and the rest answer 404. The web app never bundles a Better Auth client. `pnpm check` enforces it.
- **SEC-14** Email goes through `sendEmails` (`src/server/lib/email.ts`) only, after the response (`runInBackground`), with an idempotency key. The one exception is a super admin's bulk send (the deadline email), which runs while the request waits so they see whether it worked. Tests run with email off (`vitest.config.ts` blanks the Resend key, because Wrangler also loads `.dev.vars`), so they never send real email; `pnpm check` enforces it. Every user value in an email is escaped, subjects are one line, and logs keep counts, never addresses. Links and images in emails use `BETTER_AUTH_URL`, never request headers.
- **SEC-15** No hidden or obfuscated code: no `eval`, no `new Function`, no long encoded blobs decoded at runtime, nothing pushed off-screen by long runs of spaces. `pnpm check` enforces this. If main changes in a way nobody made through a pull request, read `git diff` before running anything from it: a stolen GitHub login rewrote main on 11 Dec 2026 to hide a payload in `scripts/`.
- **SEC-16** A deadline set to the minute lasts the whole minute (`deadlineEnd` in `src/shared/events.ts`), and it counts from when the request reached the Worker (`receivedAt`, set by the first API middleware before any body is read), not from when its upload finished, so a slow phone network can't cost a team that pressed Submit in time. The upload then has `UPLOAD_GRACE_MS` (5 minutes, a minute less than the browser's upload limit) to finish; after that it is refused, so a request held open can stretch the deadline by at most that much (an accepted, bounded risk) (`src/server/modules/projects/service.ts`). A final submission locks only a full team with no rejected screenshot, checked in the same statement that locks it. Use `beatDeadline`, `deadlineCheck` or `deadlineEnd` for every deadline check; `pnpm check` blocks comparing `endsAt.getTime()` directly. After the deadline, nothing an organizer does may unlock a final submission. Rejections made after the deadline are only recorded: they never hold a submission. A save sends the version it was opened on (`base`) and is refused if a teammate saved since, checked again in the write itself.
- **SEC-17** Judges score on their own. A judge's read returns only their own scores, never another judge's, and only final projects that aren't a demo team (`teams.is_demo`). Scores are written only by the judge who gave them, through one statement that also checks judging is still open, the project is still judged and the judge isn't on the team, so closing judging and a late save can't both win. Organizers see every score but no route lets them change one. The final score is the plain average of the judges who scored the project.
- **SEC-13** Every page gets security headers from the Worker (`src/server/lib/pageHeaders.ts`): a CSP that lists only the origins we use, no framing, HSTS. A new outside origin (fonts, images, scripts) is added there on purpose.

## SPEED: Speed

- **SPEED-1** Keep requests fast: no extra database round trips, independent reads run together, reuse what's loaded.
- **SPEED-2** Every API request logs its time (`timing` middleware). Check p50 and p95 for new hot paths and say the numbers.
- **SPEED-3** Data read on every page load (link previews) is cached in the Worker for a short time. Cache finished values only, never a promise another request started.

## UI: Product and design

- **UI-1** One design system: the Builders Jam campaign look (dark grid, gradient wordmark, glowing pills) from `src/web/styles.css`. Use its tokens and classes (`panel`, `btn-primary`, `field`), never one-off colours. Text and buttons pass WCAG AA on the dark background.
- **UI-2** Fonts are Google Sans and Roboto Mono. Icons are Hugeicons only. No Inter, no Lucide, no emoji as icons, no purple gradients, no glassmorphism. Run the anti-slop-design skill.
- **UI-3** Every screen works at phone and desktop widths with no sideways scrolling.
- **UI-4** Accessible: real buttons and labels, keyboard support, visible focus, enough contrast.
- **UI-5** Never use native browser dialogs (`window.confirm`, `window.alert`, `window.prompt`) or native `<select>` dropdowns. Always use `ConfirmDialog` (`src/web/components/ConfirmDialog.tsx`) and `CustomSelect` (`src/web/components/CustomSelect.tsx`). `pnpm check` enforces this.
- **UI-6** Design for small phones first (320px wide): phone sizes are the base classes and desktop sizes sit behind `sm:`. Keep phone text, padding and header controls compact. Short phrases (links like "Privacy Policy", badges, dates, prices) never split across lines: use `whitespace-nowrap`. Headings use balanced wrapping and body text avoids a single word on its last line (set in `styles.css`). Dropdowns and popups open toward the side with room, so they stay on a 320px screen (a menu under a left-side button opens from the left on phones).
- **UI-7** No AI slop in copy. Say each fact once, in the one place people look for it (team size in the rules, dates in the schedule, the deadline in the schedule), and don't repeat it in intros, badges, FAQs or closing lines. No subtitle that restates its heading, no intro that lists what the section below already shows, no sentence that says the same thing twice ("must integrate ... submissions without it will not be evaluated"). No filler words ("just", "actually", "completely", "seamless"). Notices and dialogs are one short line. A confirm dialog never asks "Are you sure…" under a title that already asks: give it no line, or only the consequence ("Your invite link will stop working."). Read the whole page top to bottom before adding text, including the event data in `events/*.json`.
- **UI-8** Eyebrows are the small caps line above a heading ("FAQ", "Details", "How to enter", the event name above a page title). They are plain text with the `eyebrow` class: no pill, border, background or shadow. Pills are only for state (Registration open, Draft, Team complete). Date ranges are short: `7–19 Dec`, through `formatRange`.
- **UI-9** One frame per page: a form page is one white panel, and its sections are split by a thin line, never boxes inside boxes. Status is plain text ("1 of 3 joined"), not a pill or coloured box, unless it sits in a list. List rows (team members) are plain rows, and links to a project are small text links, not big buttons. Before calling a screen done, check it signed in at phone width with `pnpm dev:seed` test people.
- **UI-10** A field's error sits inside its `Field`, never after it: `Field` fills its grid cell, so anything placed after it spills onto the next row. Image uploads go through `prepareImageUpload`, which never blocks a small PNG or JPG just because the phone couldn't open it; the server is the real check (SEC-10).
- **UI-11** Built for low-end phones on slow networks. A button that sends something is busy from the tap, before any slow step such as shrinking a screenshot, so a double tap can't send twice. Uploads give up after `UPLOAD_TIMEOUT_MS` (`api()` does this for every FormData body) with a plain message. A long form keeps what people typed on the device until the server has it (`src/web/lib/localDraft.ts`), because phones reload the tab after the photo picker. After a "locked", "closed" or "on hold" reply, reload the real state instead of leaving a stale form on screen.

## TEST: Testing and done

- **TEST-1** Every changed behaviour gets tests, including edge cases. A bug fix comes with a test that would have caught it.
- **TEST-2** Tests run inside the Workers runtime against a throwaway local D1 (`pnpm test`). They never touch production data or call real Google.
- **TEST-3** Before review, `pnpm verify` passes (types, code rules, lint, tests, build). Say in the pull request what ran.
- **TEST-4** Check UI changes in a real browser at phone and desktop widths.

## OPS: Deploying

- **OPS-1** Deploy only from `main` after review, following `docs/DEPLOY.md`.
- **OPS-2** After a deploy, check the live site. If something is broken, roll back first (`wrangler rollback`) and investigate after.

## AGENT: Coding agents

- **AGENT-1** Agents follow every rule here, the same as people.
- **AGENT-2** Agents never commit, push, deploy or change production settings unless a person asks in that conversation.

**Done means:** it follows these rules, fits the architecture, `pnpm verify` passes, the changelog and docs are updated, and nothing unrelated is in the change.
