# Architecture

## What this is

GDG Builds is where students at GDG hackathons submit projects, vote, and follow live leaderboards. It started as the Builder Jam gallery for GDG on Campus OAU. It is built to be reused: every hackathon is an **event** in the database with its own tracks, dates, scoring and organizers, at `/e/<event-slug>`.

## Shape: a modular monolith on Cloudflare

One codebase, one Worker, one deploy.

| Part | Tech | Where |
|---|---|---|
| Entry | Cloudflare Worker | `src/server/worker.ts` |
| API | Hono under `/api/*` | `src/server/api/index.ts` |
| Database | D1 (SQLite) through Drizzle | `src/server/db`, `drizzle/` |
| Sign-in | Better Auth, Google only | `src/server/modules/auth` |
| Web app | React, React Router, TanStack Query, Tailwind v4 | `src/web` |
| Shared shapes | Zod schemas and types | `src/shared` |
| Dev server | Vite with the Cloudflare plugin (Worker and D1 run locally) | `vite.config.ts` |

### Modules

Each business area is a folder in `src/server/modules/` that owns its tables, rules and routes. Modules talk to each other only through their public files (`service`, `schema`, `routes`, `middleware`, `session`). `pnpm check` blocks anything else.

| Module | Owns | Status |
|---|---|---|
| `auth` | Google sign-in, sessions, `SessionUser`, `requireUser` | Built |
| `events` | Events, tracks, scoring settings | Built |
| `registrations` | Participants, teams of three, invite codes, signup screenshots (private R2), CSV export | Built |
| `access` | Roles, permissions, `requirePermission`, audit log, `/api/me` | Built |
| `projects` | Team project submissions (3 questions, links, private R2 screenshot), one per full team | Built |
| `votes` | One vote per project, daily caps, no self-votes | Next |
| `leaderboard` | Individual and track scores from the event's scoring | Next |
| `judging` | Judges' scores against the event's rubric, averages, screening, close and reopen | Built |

### Request flow

1. `worker.ts` sends `/api/*` to Hono. Anything else is a static asset; HTML pages get link-preview tags filled in by `pageMeta.ts`.
2. Hono adds a request id, timing log, security headers, a 256 KB body limit and a same-origin check on writes.
3. The session is loaded once. Routes not in `PUBLIC_ROUTES` need a signed-in person.
4. Routes check input with Zod, check permission, and call the module's service.
5. Errors no route handled are logged as safe JSON and answered with a plain message.

### Who can do what

- **Anyone:** see live and finished events, projects and leaderboards.
- **Signed-in person:** submit projects, vote (rules come with the `votes` module).
- **Judge** (per event): score final projects organizers haven't screened out against the event's rubric at `/judge`, see only their own scores, never their own team's project.
- **Organizer** (per event): change the event, see and export registrations, review signup screenshots, add judges and organizers, read the audit log, see every judge's score and the averages (read only), screen projects out of judging, close and reopen judging.
- **Super admin** (global): everything an organizer can do on every event, create events, add super admins, and email everyone registered (the deadline email).

Permissions are listed once in `src/shared/access.ts`. Roles are rows in `user_roles` with a scope of `global` or an event id. Routes ask `requirePermission("proof:review", eventScope)`; the access module never imports events (the API entry passes it the slug lookup). The audit log is append-only. The first super admin is added with `pnpm role:grant`, everyone after from the app.

## Decisions

- **2026-12-05** Rewrite from the Firebase and localStorage version into a modular monolith on Cloudflare (Workers, D1, Better Auth with Google). Old code stays in git history on `main`.
- **2026-12-05** One app, many events, instead of copying the repo per hackathon.
- **2026-12-05** Roles and permissions follow Lumo: permissions in code, roles in the database, one `requirePermission` gate, append-only audit log. No two-factor sign-in; Google only.
- **2026-12-05** No automatic check with the sponsor, so participants upload a screenshot of their partner account. Organizers approve or reject it. Files sit in a private R2 bucket.

- **2026-12-05** Rate limits use Workers Rate Limiting bindings (`RL_AUTH`, `RL_WRITE`, `RL_UPLOAD`, `RL_EXPORT`), keyed by user id. Better Auth's own limiter is off: it keys by IP, and one campus IP would lock out the whole venue at sign-in.
- **2026-12-05** Better Auth is built once per Worker instance (cached by `env`), and only the sign-in, callback, session, sign-out and error routes are exposed. OAuth tokens are stored encrypted.
- **2026-12-05** Every page runs through the Worker (`run_worker_first: ["/*", "!/assets/*"]`) so it gets security headers. Link-preview data is cached in the Worker for 30 seconds.
- **2026-12-07** Rejecting a signup screenshot holds the team's final submission (drafts still save) and emails the person and their teammates through Resend's HTTP API with `fetch`, no SDK. The email goes out after the response with an idempotency key, so a slow or repeated send never slows or doubles a review. A rejected screenshot can be replaced until the event ends, even after registration closes.
- **2026-12-05** The judging sheet has one tab per event (`<GOOGLE_SHEETS_TAB_NAME> <event slug>`), and new teams are appended by Google, not written to a row number we guessed.
- **2026-12-16** A deadline stored to the minute lasts the whole minute, because the site shows "11:59 pm". Deadlines count from when a request reached the Worker, not when its upload finished, with 5 minutes (`UPLOAD_GRACE_MS`, a minute less than the browser's upload limit) for the upload to finish. Students submit from phones on slow data near the deadline.
- **2026-12-16** The submit form keeps unsaved answers in the phone's `localStorage` (`src/web/lib/localDraft.ts`), tagged with the server version it was typed on. It comes back only if the server still has that version, so an old copy never replaces newer saved text that Final submission would then lock. Low-end phones reload the tab after the photo picker. Only project text is kept, never files or secrets; it is removed once saved, when the project locks, and on sign-out.
- **2026-12-17** Judging is built in the app. Each event stores its rubric (`events.rubric`, criteria with a max and the Strong to Weak bands) so the next hackathon can score differently. One row per judge per project (`scores`), half points allowed. A project's final score is the average of the judges who scored it, not of all judges. Judging opens when submissions close and organizers close it by hand (`events.judging_closed_at`). The organizers' own test team is marked `teams.is_demo` and left out. The Google Sheet stays as a backup for this event.
- **2026-12-17** Organizers screen projects out of judging (`submissions.screened_out_at`) from the Teams tab; the admin teams list carries each final project's judging state (removed, number of scores). Judges see and score every final project that isn't screened out; the score write checks it too. A project a judge has scored can't be screened out, checked in the same statement, so a score and a removal at the same moment can't both win.
- **2026-12-17** Judges' list follows `submissions.judging_order` (set by organizers, null last, then team name), so related projects are judged back to back.
- **2026-12-21** Ranking ties are broken by the middle judge score (median of the totals), then team name, in one shared `compareRanked`; `placesOf` gives a shared place only when the average and the middle score are both equal. Scores are never edited to break a tie.
- **2026-12-21** `submissions.organizer_note`: a note organizers attach to a project, shown in red on the public leaderboard and labelled as theirs, so an organizer remark is never passed off as a judge review. No UI to edit it yet; organizers set it in the database.

## Known gaps

- `votes` and `leaderboard` modules are not built yet.
- No organizer screens in the web app yet; events are created through the API.
- R2 files whose database row was removed without a cleanup callback (for example a failed background delete) stay in the bucket. Planned: a Cron Trigger that lists R2 keys and removes ones no row points at (SEC-8).
- `pnpm audit` flags esbuild (inside drizzle-kit) and `ws` (inside the Cloudflare Vite plugin). Both are dev tools only and never ship in the Worker. Left as is on 2026-12-05 (owner decision); they clear when those tools update.
- The ZIP export writes classic ZIP, not ZIP64: at most 65,535 files and 4 GB. Past that the download fails loudly instead of sending a broken file.
- The Sheets sync can add a team twice if two final submissions sync at the same moment (Google appends both). Judges see the duplicate; the next sync only updates the first.
- No cleanup job for expired sessions and verifications yet (SEC-8). Planned as a Cron Trigger.
- A team email that Resend refuses is logged, not retried. Resend keeps an idempotency key for 24 hours, so rejecting the same screenshot again within a day sends nothing new.
