# Setup and deploy

## 1. Google sign-in (once)

In Google Cloud Console, open **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**.

Authorized JavaScript origins:
- `http://localhost:5173`
- `https://build.gdgoau.com`

Authorized redirect URIs:
- `http://localhost:5173/api/auth/callback/google`
- `https://build.gdgoau.com/api/auth/callback/google`

Copy the client ID and secret. Never paste them in chat, issues or code.

## 2. Local development

```bash
cp .dev.vars.example .dev.vars
```

Fill in `.dev.vars` (secret from `openssl rand -base64 32`, the Google values, your admin emails). Then:

```bash
pnpm db:migrate:local
```

```bash
pnpm dev
```

## 3. Cloudflare (once)

```bash
pnpm wrangler d1 create gdg-builds
```

Put the `database_id` it prints into `wrangler.jsonc` under `d1_databases`. Then set the secrets, one at a time:

```bash
pnpm wrangler secret put BETTER_AUTH_SECRET
```

```bash
pnpm wrangler secret put GOOGLE_CLIENT_ID
```

```bash
pnpm wrangler secret put GOOGLE_CLIENT_SECRET
```

Create the private bucket for signup screenshots:

```bash
pnpm wrangler r2 bucket create gdg-builds-proofs
```

After the first deploy and migration, sign in once with Google, then make yourself the first super admin (owner approval, it touches production):

```bash
pnpm role:grant your-google-email@gmail.com --remote
```

### Team emails (Resend, optional)

Everyone who registers gets a welcome email (with the event's chat group link, if `content.community` is set). When an organizer rejects a signup screenshot, the person and their teammates get an email. Without these two secrets nothing is sent and the log says `skipped`.

1. In Resend, add and verify the sending domain (it gives DNS records to add for `gdgoau.com`).
2. Create an API key with "Sending access" only.
3. Set both secrets (the sender must use the verified domain, for example `GDG OAU Builds <builds@gdgoau.com>`):

```bash
pnpm wrangler secret put RESEND_API_KEY
```

```bash
pnpm wrangler secret put EMAIL_FROM
```

To send the welcome email to people who registered before it existed (needs both values in `.dev.vars` too, and the owner's OK). The first command only prints the count:

```bash
pnpm email:registered builders-jam-2026 --remote
```

```bash
pnpm email:registered builders-jam-2026 --remote --send
```

**Emails to everyone.** On the admin page a super admin clicks **Email everyone** and picks Deadline, Keep building or Last day: Preview opens it in a tab, Send me a test emails only them, and Send emails everyone registered, except people whose team already made its final submission. All three hold the countdown; Last day reminds teams in Pidgin that a draft does not submit itself and links the hangout; Keep building adds tips and the winners day from the schedule (the first item with "winner" in its title, and its `url` if it has one). It holds a live countdown image (`/api/events/<slug>/countdown.gif`), drawn on each open and never cached, so it shows the time left whenever someone opens it. Each email can go out once every 12 hours per event. Gmail and some other apps keep a copy of images, so a reader there may see the time from when they first opened it.

## 4. Each deploy (from `main` only)

Cloudflare Workers Builds deploys the `builds` worker on every merge to `main` of `GDG-on-Campus-OAU/builds`. A pull request shows a "Workers Builds" check when the connection works. If the repository moves or that check stops showing, reconnect it in the dashboard: Workers & Pages, `builds`, Settings, Build.

1. If the pull request added migrations and the owner approved: `pnpm db:migrate:remote`.
2. Merge to `main`. If Workers Builds isn't connected, run `pnpm run deploy` from `main`.
3. Open the live site, sign in, and check the pages you changed.
4. If something is broken: `pnpm wrangler rollback`, then investigate.
