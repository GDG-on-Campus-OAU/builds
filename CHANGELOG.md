# Changelog

## Unreleased

### Changed
- Organizers can attach a note to a project (`submissions.organizer_note`, set in the database). It shows in red under the project on the public leaderboard, as "Organizers' note", never as a judge's comment.
- A tie in the average score is now split by the middle judge score (the median of the judges' totals): the higher one ranks higher. Only projects equal on both share a place. Applies to the public leaderboard, Results and its CSV. No score is changed. The leaderboard says so under All projects: "Equal averages are split by the middle judge's score."
- Judges' list shows one word under each team for what the project is about (`submissions.judging_topic`), with a line under the page intro explaining it.
- Judges see projects in a running order organizers set (`submissions.judging_order`), so similar projects sit together. Projects without a place come after, by team name.
- Screening moved to the Teams tab. Each final project's card has a small box beside its Finalized badge: tap it to remove the project from judging, tap again to put it back. The team's popup has the same button. A project a judge has scored shows a scales mark instead and can't be removed. The Screening section in Results is gone; Results just says how many are removed.
- Judging screening. Every final project goes to the judges unless organizers remove it in the new Screening section of the Results tab (search, then Remove or Put back on each project). Removed projects stay in the admin dashboard but judges can't see or score them; the server refuses those scores too. Once a judge has scored a project it can't be removed: it shows "Being judged" and the server says "A judge has already scored this project, so it stays with the judges." Results rank only the projects with the judges.
- A judge's Scored tab ranks their own scores, highest first, with gold, silver and bronze crowns for their 1st, 2nd and 3rd. It moves as they score. They still see only their own scores.
- Results show places as judges score: a podium for 1st, 2nd and 3rd with gold, silver and bronze crowns, and the same crowns in the chart and the table. Equal scores share a place, and the CSV uses the same places. The Results tab no longer runs off the side of a phone screen.
- The admin dashboard is simpler: the Judging Sheet, Email everyone and Download (.zip) buttons, the "Judging open" line, the Final scores chart (the podium shows the top three) and the Judges row are hidden for now. Each is one switch in the code to bring back.
- The judge pages are wider and calmer. The project list shows a progress bar and one clean row per project, with links moved to the project page. The project page has more room for the answers, a score card that stays in view while you read, previous and next buttons, and a bar under each score.

### Added
- Judge invite email and `pnpm email:judges <event> --remote --to "email=Name"`. It greets each judge by the name given ("Hello Treasure,", "Hello Team Novac,"), shows the rubric and three steps to start, and links to Judging. It only emails people who already have the Judge role for that event, does nothing without `--send`, and never sends the same judge two invites within 24 hours.
- Judging. Judges sign in and open **Judging**: a table of every final project with its links, and a score form with the four parts of the rubric (Technical implementation /50, Creativity and Innovation /20, Campus impact /20, Presentation & Demo /10), each with its "What to look for" guide. Half points are allowed, the total adds up as they type, and they can change a score until judging closes. Judges never see each other's scores and can't score their own team. The organizers' demo team is left out.
- Results tab on the admin dashboard: a ranked chart of final scores, each project's average per part, how many judges scored it, and each judge's scores and notes. Projects where judges differ by 20 points or more are marked. Nobody can edit scores there. Organizers can close and reopen judging and download the results as a CSV file.

### Fixed
- A judge's score box can't go over its maximum: typing 99 in a /50 box shows 50, so the total can't add up to more than 100. Letters and minus signs are ignored, and a comma works as a decimal point.
- Project links: a box with two links pasted together is refused with "has two links stuck together. Put just one link here." The project link must open the live app, so Google Drive, Google Docs, YouTube, Loom and Vimeo links there are refused with a note to put them in the demo box.
- Deadline night on phones. A team whose submission reaches the site before the end of 11:59 pm is no longer refused because a slow network delivered the screenshot after it: the deadline counts from when the request reached us, and the upload then has 5 minutes to finish. The browser waits a minute longer than that, so if the upload still overruns, the team sees "You pressed the button in time, but your connection was too slow to finish before the deadline. Tell the organizers in the WhatsApp group." and the form keeps their answers.
- "11:59 pm" now means the whole minute: a deadline stored to the minute (23:59:00) stays open until 23:59:59, as the site says. Before, a team tapping Submit at 23:59:30 was refused. The same rule covers replacing a rejected signup screenshot, which is also judged by when the upload reached us.
- A final submission can no longer lock a team that lost a member, or had a screenshot rejected, at the same moment: both checks are now part of the statement that locks it.
- The FAQ shows the event's real deadline time instead of a fixed "11:59 PM", and the countdown image and deadline email count to the end of 11:59 too.
- Team member rows no longer mix up two teammates with the same name.
- A page left open can no longer overwrite a teammate's newer save (and then lock it with Final submission). The save is refused with "A teammate saved changes after you opened this page", and the typed answers stay on screen to copy, with a "Load their version" button that brings in the newer answers at once, so there is still time to submit. Coming back to the page also fetches the newest saved version. A person's own saves never block each other, so a save whose reply was lost doesn't stop the next one.
- Pressing reject again on an already rejected screenshot keeps the first review time, so a rejection from before the deadline still counts.
- A page left open from before a new version of the site reloads itself once instead of showing an error when you move to another page. If a page still can't load, it says so in plain words with a Try again button.
- The project form stays on screen, with everything typed, when a background refresh fails on a bad connection. If the page can't load the project at all, it offers a Try again button. Near the deadline, an upload that never got an answer says to try again if there is still time, and otherwise to tell the organizers in the WhatsApp group. After a save with no answer the page checks what landed, so a final submission that went through shows as submitted.
- While a teammate's rejected screenshot holds the team, the project page checks every 20 seconds, so Final submission opens soon after it is fixed.
- After the deadline, a rejected signup screenshot no longer offers an upload that would be refused.
- A save that is still uploading at 11:59 pm keeps its form on screen, even if the page refreshes and sees the deadline has passed.
- A screenshot rejection made after the deadline no longer blocks a final submission that was still uploading.
- If a registration, new team or join worked but the reply was lost, trying again now moves the page on instead of showing "already registered".
- Rejecting a signup screenshot after the deadline no longer turns the team's final submission back into a draft (which would have dropped it from judging for good, with no way to fix it). The rejection is recorded, the submission stays locked, and no "upload a new one" email goes out.
- Uploading a new signup screenshot over a dropped connection says "Your form didn't reach us in full" instead of asking for a valid image.
- Typed answers on the submit form are kept on the phone until they are saved. Low-end phones often reload the page after the photo picker, and a sign-in can run out while someone types; both used to wipe every answer. It comes back only if nobody has saved since, so an old phone copy can never replace newer saved text (from a teammate or the same person on a laptop). Text typed while a save is uploading is kept too. The copy is removed once saved, when the project locks, and on sign-out.
- Save draft can't send twice while a screenshot is being shrunk: both buttons are busy from the tap.
- Uploads give up after 6 minutes with "The upload is taking too long. Check your connection and try again." instead of spinning until the browser gives up.
- When a save is refused because a teammate locked the project, the deadline passed, or the team is on hold, the page reloads its real state. A final submission whose reply got lost on a bad connection now shows as submitted on retry, instead of "locked".
- A form that arrives cut off (lost signal mid-upload) now says "Your form didn't reach us in full. Check your connection and try again." instead of asking for the project name.
- Refused saves are logged with their reason only, so a team's "it won't submit" can be traced.
- Registration: phone numbers typed with spaces, dashes, dots or brackets (`0803-123-4567`, `+234 (0) 803 123 4567`) are accepted and stored as digits only, instead of failing, and an email with a stray space works. Errors name the field ("Check your phone number. Use digits only, like 0803 123 4567.") instead of "Check your details and try again", the page checks before uploading the screenshot, and the Register and Upload new screenshot buttons are busy from the tap so a double tap can't send twice. Invite codes typed in lower case work.

### Added
- Last day email, a third option in Email everyone: the countdown and a reminder in Pidgin that a draft does not submit itself, plus the hangout link. It goes only to people whose team hasn't submitted, with its own 12-hour window.

### Fixed
- Long project answers with line breaks no longer fail on submit. Browsers send each line break as two characters, so an answer under 1000 on screen arrived as over 1000. Line breaks now count as one.
- Submission errors say which field is wrong and why (for example "Your project link must be a full link that starts with https://"), instead of "Check your project details and links". The form checks this before sending, the three answers show a live count, and the logs record which field failed (the field name only).

### Added
- Schedule items can have a link (`url`). The Keep building email's winners line uses it: "Winners will be announced at the Community Hangout on Saturday 19 December. Win or not, let's get ready for the Community Hangout and celebrate together: hangout.gdgoau.com".

### Changed
- The Deadline and Keep building emails skip people whose team already made its final submission. Drafts still get them.
- The Keep building demo tip now says to run one sandbox payment, since teams build on the sandbox.

### Added
- A keep-building email for everyone registered: the live countdown, the deadline in bold, three quick tips and the day winners are announced (from the schedule). On the admin page, **Email everyone** now lets a super admin pick Deadline or Keep building, then Preview, Send me a test or Send. Each email has its own 12-hour window.

### Fixed
- The Deadline email buttons said "Something went wrong" even when the email had gone out: the reply was missing `ok: true`. `pnpm check` now catches a reply without it.

### Added
- Deadline email with a live countdown. Super admins send it from the admin page (Preview, Send me a test, then Send). It greets each person by name, shows a ticking Days, Hours, Minutes, Seconds clock to the submission deadline, then the deadline in Lagos time and a Submit button. It can go out once every 12 hours.
- The countdown is a public image at `/api/events/<slug>/countdown.gif`, drawn by the Worker with no new packages: one minute of ticking per open, never cached, readable on retina screens. Options: `w`, `scale`, `theme=dark`, `labels=0`, `sep=0`, `expired=closed` and colours. After the deadline it shows zeros or "SUBMISSIONS CLOSED".

### Security
- Tests could pick up a real Resend key from `.dev.vars` and send real email. They now run with email off, and `pnpm check` keeps it that way.
- Removed malicious code that a stolen GitHub login hid in five scripts on 11 Dec 2026 (a long run of spaces, then an encoded payload run with `eval`). It never ran in CI or reached the live site. `pnpm check` now refuses hidden or obfuscated code (SEC-15).

### Fixed
- Some phones showed "Couldn't read that image" for a real JPG screenshot and blocked registration. The browser now tries two more ways to open it, and a small PNG or JPG it still can't open is sent as it is for the server to check. Files with no type from some Android pickers are accepted by their bytes. JPGs are always re-encoded, which also drops photo location data.
- The screenshot error no longer lands on top of the "I signed up" checkbox or leaves a gap above "Choose file".

### Changed
- Rejecting a signup screenshot now also catches teams that already made their final submission: it goes back to a draft, kept as is, until that person sends a real screenshot. Their team gets the usual email, saying the submission is a draft again. The deadline still closes all submissions at its time.
- The repository moved to `GDG-on-Campus-OAU/builds`. Cloudflare Workers Builds deploys from it, and the deploy guide says how to reconnect it after a move.
- The FAQ and rules now say anyone can join a team, as long as the team lead is an OAU student. Before, they said OAU students only.
- Phones get a tighter layout: smaller header, sign-in button, footer, badges, headings, padding and shadows, checked down to a 320px screen. Desktop sizes are unchanged.
- Headings balance their lines and body text avoids a lonely last word. Short phrases like "Privacy Policy" and badge labels no longer split across lines.
- The sign-in popup is one line: signing in means you agree to the Privacy Policy. No checkbox.
- `pnpm dev:seed <slug>` sets up local staging: test people, teams, a draft and sign-in cookies, so signed-in screens can be checked on a laptop.
- Register, team and submit pages are one flat form: no boxes inside boxes, no step labels, no badge row. Team status is plain text ("1 of 3 joined", "All 3 members joined."). Smaller file picker and labels on phones.
- Admin on phones: team cards no longer run off the right edge, stats sit three across, tabs sit in one row, shorter search hints.
- Phone footer is one line: GDG OAU and Privacy.
- Eyebrows above headings are plain text now, with no pill around them.
- Date ranges read "7–19 Dec" instead of "7 Dec to 19 Dec".
- Judging criteria cards are smaller on phones.
- Cut repeated text across the site: section subtitles that restated their headings, team size said six times, Novac rules said three times, FAQ answers that copied the schedule, and long draft and invite notices.
- The merch card fills the row when the event has no bonus prizes.
- Second pass on every screen at phone width. The admin Download menu no longer runs off the left edge. Team members are plain rows, not boxes. A finished submission shows one line ("Submitted …. It's locked for judging.") instead of a green box, and its links are small text links. The admin team popup has no box inside it and no repeated member count. Confirm popups no longer ask "Are you sure…" under a title that already asks. Shorter sign-in and "team not full" notes, and no subtitle on the admin dashboard.
- Rewrote the app as a modular monolith on one Cloudflare Worker: Hono API, D1 database through Drizzle, Google sign-in through Better Auth, React with Tailwind v4.
- Events are now data. Each hackathon has its own tracks, dates, scoring and organizers. The home page shows the current event (the newest live one, else the last closed one), so there are no per-event links.
- Admin rights are checked on the server through roles (super admin, organizer, judge) and one permission gate, instead of a list in the frontend.

### Security
- Rate limits on every write, upload, export and sign-in call (Workers Rate Limiting, keyed by user id so a shared campus IP is fine). Over the limit answers 429 with a plain message.
- Only the Better Auth routes we use are reachable. Profile edits through Better Auth (like changing your name or picture) now answer 404. OAuth tokens are stored encrypted.
- A team whose project is final is locked: nobody can join, leave or delete it.
- Screenshot reviews approve the exact file the organizer looked at. If the participant uploads a new one meanwhile, the review is refused and the organizer sees the new file. Organizers can't review their own screenshot.
- Review, revoke and grant audit rows are written in the same transaction as the change. Two super admins removing each other at once can no longer leave none.
- Invites to a Gmail are only picked up by a Google-verified address. Event staff lists no longer show super admin emails to organizers.
- Every page now sends a Content Security Policy, no-framing and HSTS headers. API answers are `no-store` unless a route says otherwise.
- Stricter image checks: every PNG chunk CRC, JPEG segment lengths, nothing after the end marker. Metadata is scanned for HTML and scripts.
- Sign-in return paths reject backslashes and `//host` tricks. Event page paths reject `//`.
- R2 keys use random ids, so two saves never share or delete each other's file. Replacing a project screenshot reads and updates in one transaction.
- The judging sheet has one tab per event, and new teams are appended by Google, so two syncs can't overwrite each other's rows.

### Performance
- The ZIP export streams one file at a time (memory stays near one file), reads R2 four files ahead, and uses a CRC-32 that reads 8 bytes per step.
- Fewer D1 round trips: one query loads a team with its project, the event is looked up once per request, `/me` and event details run their reads in parallel, public reads skip the session lookup, and link previews are cached for 30 seconds.
- Smaller first load: pages other than the home page load on demand, and the Better Auth client library is gone from the browser bundle.

### Added
- Events can have an official chat group (`content.community`, a name and an https link). Registered people see a "Join the group" button on their team page.
- Everyone who registers gets a welcome email with a button to join the group and a link to their team page. Sent once per person per event.
- `pnpm email:registered <slug> --local|--remote [--send]` sends the welcome email to people who registered before it existed. Without `--send` it only prints the count. It never prints addresses.
- Rejecting a signup screenshot now holds the team's final submission until that person sends a new one. Drafts still save. The team page shows them a "Sign up on Novac" link and an "Upload new screenshot" button, and teammates see "Needs new screenshot" next to their name.
- The person and their teammates get an email when a screenshot is rejected: the event image on top, a short note and one button back to the team page. It is sent through Resend and only when `RESEND_API_KEY` and `EMAIL_FROM` are set.
- A rejected screenshot can be replaced until the hackathon ends, even after registration closes.
- Autonomous Google Sheets blind-judging sync (`src/server/lib/googleSheets.ts`, `docs/GOOGLE_SHEETS.md`, `.dev.vars.example`): zero-dependency Web Crypto RS256 service-account sync that auto-pushes in the background on Final submission (with a direct **Judging Sheet ↗** link on `/admin`). Writes team project columns `A-I` as `RAW` (no student PII, formula-injection safe) and installs `=SUM` Total (`/100`) formulas in `N` without ever overwriting judge grades in `J-O`.
- Made partner screenshot approval strictly optional and invisible in the participant UI (`Register.tsx`), so full teams can submit freely without waiting for screenshot approval.
- Simplified navbar (`src/web/components/Shell.tsx`): removed non-clickable avatar/name; shows clickable **Admin** pill for admins, clickable team name pill (to `/register`) for team members, and **My registration** for solo registrants, alongside Sign out.
- Layered caching: immutable cache for hashed `/assets/*`, 24h `stale-while-revalidate` for static brand/partner/OG images, `public, stale-while-revalidate` for anonymous event/stats APIs (`private, no-store` for signed-in users), and 5-minute TanStack Query `staleTime` for event details.
- Full error masking across the Worker (`src/server/worker.ts`), Better Auth routes (`src/server/modules/auth/routes.ts`), and client API (`safeErrorMessage` in `src/web/lib/api.ts`) so Cloudflare, D1, Drizzle, or OAuth provider errors never leak to users.
- Immediate logout revocation (`POST /api/auth/logout`): revokes every D1 session row for the user, wipes stored OAuth access/refresh/id tokens in one batch, clears the cookie immediately (zero grace window), and prunes expired sessions in the background via `waitUntil`.
- Optimistic instant UI updates for Sign out, Proof Approve/Reject, Admin Add/Remove, and Leave/Delete Team, plus `staleTime` caching, React 19 dialog ref callbacks (removing unnecessary `useEffect`s), and non-blocking `waitUntil` R2 cleanup for replaced screenshots.
- Strict image upload security (`SEC-10`): server validates genuine PNG/JPEG binary signature, structure (`IHDR`/`IEND`, `SOI`/`EOI`), and polyglot markers, enforces a 1 MB asset cap, and serves private images with sandbox CSP; browser fast-compresses uploads over 1 MB via `OffscreenCanvas` before sending.
- Hero polish: GDG 4-colour `2026` (red `2`, blue `0`, green `2`, yellow `6`), admin-only Hero & Closing CTAs (hides team registration prompts for admins), right-aligned numbers and uniform box sizing across the Admin Dashboard.
- Custom `CustomSelect` dropdown component (`src/web/components/CustomSelect.tsx`) enforced via `UI-5`, long search bar with right-aligned filter dropdown on `/admin`, unified Admins list (pre-added Gmail accounts appear immediately and update with their Google name on first sign-in), and role-scoped dashboard/ZIP export (Organizers see and export submitted projects only; Super Admins see everything and can download submitted-only or all teams `.zip`).
- Simple Admin Dashboard at `/admin` built for 300+ participants and 100+ teams: **Teams & projects** grid (click any team to inspect its full submission, links, project screenshot, and members/proofs), **Registrations** proof-review queue, **Admins** Gmail manager, and a streaming **Download all (.zip)** export (`/api/events/:slug/submission/export.zip`) structured folder-by-folder per team.
- Pre-granted admin Gmail invites (`pending_role_grants`, migration `0005`): add any Gmail before they've ever signed in, auto-claim their role on first Google sign-in, and automatically redirect admins straight to `/admin` via `/auth/done`.
- Draft vs. final project submission locking (`submissions.finalized_at`, migration `0004`): teams can save and edit drafts until the event deadline, then click **Final submission** (confirmed via `ConfirmDialog`) to permanently lock their submission in a read-only summary view.
- Reusable `ConfirmDialog` component (`src/web/components/ConfirmDialog.tsx`) used for Sign out, Delete team, and Leave team, plus code rule `UI-5` (`scripts/check.ts`) blocking native browser `alert`, `confirm`, and `prompt` dialogs across `src/web/`.
- `auth`, `events`, `registrations` and `access` modules with tests.
- Registration with teams of three: the leader creates a team and shares an invite link.
- A required screenshot of the sponsor account on registration, stored privately, approved or rejected by organizers.
- Roles and permissions with an append-only audit log, and `pnpm role:grant` for the first super admin.
- Organizer page at `/admin`: every registration, filtered by screenshot status, with search, a screenshot viewer that shows the email to match, approve or reject (keys A and R), and CSV download.
- URL-only team invite flow on `/register` and `/join/:code`: removed manual "Join a team" code entry, added single "Start a team" step that generates a copyable invite URL for 2 teammates, auto-joins invited teammates immediately after registration, and expires the link automatically once the team reaches 3 members.
- 3D GDG-coloured pushpin graphics on the Official Schedule, 3-across scaled mobile metallic prize podium, streamlined `/register` details (removed department and level, single Phone number field with "WhatsApp number preferred." aligned beside Full name), and a Yes/No confirmation modal on Sign out.
- NDPA 2023 compliant Privacy Policy page at `/privacy` (including non-confidential hackathon ideas clause) plus a mandatory Privacy Policy consent modal gating all Google sign-in buttons.
- `projects` module (`submissions` table, Drizzle migration `0001`, private R2 screenshot upload, API routes under `/api/events/:slug/submission`, and tests) plus `/submit` page for full teams of 3 (project name, 3 questions: About, Why, partner API integration, live link, presentation link, optional GitHub URL, and project screenshot).
- Signed-in team name badge in the navbar, `/register` (including invited team preview via `/join/:code`), and `/submit`.
- Shared official 4-colour Google G logo across navbar, `/register`, `/submit`, and `/join/:code` buttons, with plain error feedback when Google sign-in isn't configured.
- Landing page in the GDG on Campus OAU look: minimal hero with OAU hall artwork, About the challenge brief, 4-step registration flow, official Dec 7 to 19 schedule, judging criteria, numbered rules, metallic Gold/Silver/Bronze prize podium with merch strip, FAQ accordion and scaled mobile layout with static cards.
- `GET /api/events/current` for the event on the home page. The slug `current` is reserved.
- First database migration (`drizzle/0000`), Worker types and the test setup (`vitest.config.ts`).
- Code rule DATA-6: never compare D1 `meta.changes` to exactly 1.
- New link-preview images for the site, the gallery, the leaderboard and Builders Jam, with the GDG logo. Events can set their own with `content.ogImagePath`, rendered by `scripts/render-og.sh`.
- README in the same shape as our other projects: preview image, badges, quick start, scripts and docs.
- `RULE.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/DEPLOY.md`.
- `pnpm verify` (types, code rules, lint, tests, build), git hooks for branch and commit rules, CI on every pull request.

### Fixed
- A team leader leaving an empty team was told the team still had members, though the team was deleted. D1 counts the cascaded member row in `meta.changes`.

### Removed
- Firebase and browser-stored data. Projects, votes and leaderboards come back as server modules.
- Unused packages from the old site: canvas-confetti, framer-motion, clsx and tailwind-merge.
