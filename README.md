# Hann

The client portal and back-office application for Hann Wellness — a [Nuxt 4](https://nuxt.com) app backed by PostgreSQL, covering referrals, clinical notes, billing/invoicing, file management, and transactional email.

## Tech stack

- **Framework:** Nuxt 4 / Vue 3 (Nitro server)
- **Database:** PostgreSQL via [Kysely](https://kysely.dev) (typed query builder + migrations)
- **Auth:** [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils) with bcrypt password hashing, protected by Cloudflare Turnstile
- **Styling:** Tailwind CSS
- **Email:** Postmark
- **PDF generation:** PDFKit
- **Validation:** Zod + vee-validate
- **Testing:** Vitest + happy-dom

## Prerequisites

- Node.js 20+
- [pnpm](https://pnpm.io) 10 (this repo pins `packageManager`; run `corepack enable pnpm` to use the pinned version)
- A PostgreSQL database

## Setup

Install dependencies:

```bash
pnpm install
```

Create a `.env` from the example and fill in the values:

```bash
cp .env.example .env
```

Key environment variables (see `nuxt.config.ts` for defaults):

| Variable                                                                                    | Description                                                            |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `DATABASE_HOST` / `DATABASE_PORT` / `DATABASE_USER` / `DATABASE_PASSWORD` / `DATABASE_NAME` | PostgreSQL connection                                                  |
| `DATABASE_CA_CERTIFICATE`                                                                   | Optional CA cert for TLS database connections                          |
| `NUXT_APP_SECRET`                                                                           | Secret used by nuxt-auth-utils to seal sessions (min 32 chars)         |
| `NUXT_TURNSTILE_SITE_KEY` / `NUXT_TURNSTILE_SECRET_KEY`                                     | Cloudflare Turnstile keys                                              |
| `NUXT_TURNSTILE_ENABLED`                                                                    | Set to `false` to disable Turnstile locally                            |
| `NUXT_PUBLIC_BASE_URL`                                                                      | Public base URL of the app                                             |
| `NUXT_PUBLIC_GOOGLE_MAPS_API_KEY`                                                           | Google Maps API key (see [GOOGLE_MAPS_SETUP.md](GOOGLE_MAPS_SETUP.md)) |
| `POSTMARK_SERVER_API_TOKEN`                                                                 | Postmark server token (email sending is disabled if unset)             |
| `POSTMARK_WEBHOOK_API_KEY`                                                                  | Key used to authenticate inbound Postmark webhooks                     |
| `EMAIL_FROM` / `EMAIL_TO`                                                                   | Default sender / recipient addresses for transactional email           |
| `ENCRYPTION_KEY`                                                                            | Key for encrypting sensitive data at rest                              |

Run database migrations and create an initial user:

```bash
pnpm db:migrate
pnpm create-user
```

See [AUTH_SETUP.md](AUTH_SETUP.md) and [scripts/README.md](scripts/README.md) for details.

## Development

Start the dev server on `http://localhost:3000`:

```bash
pnpm dev
```

## Scripts

| Command                                    | Description                                    |
| ------------------------------------------ | ---------------------------------------------- |
| `pnpm dev`                                 | Start the development server                   |
| `pnpm build`                               | Build for production                           |
| `pnpm preview`                             | Preview the production build locally           |
| `pnpm generate`                            | Generate a static build                        |
| `pnpm test`                                | Run the test suite (watch mode)                |
| `pnpm test:run`                            | Run tests once                                 |
| `pnpm test:ui`                             | Run tests with the Vitest UI                   |
| `pnpm lint` / `pnpm lint:fix`              | Lint with ESLint                               |
| `pnpm format`                              | Format with Prettier                           |
| `pnpm db:migrate` / `pnpm db:migrate:down` | Run / roll back database migrations            |
| `pnpm db:types`                            | Generate Kysely types from the database schema |
| `pnpm db:import-mysql`                     | Import data from a legacy MySQL database       |
| `pnpm create-user`                         | Create an application user                     |
| `pnpm change-password`                     | Change a user's password                       |

## Project structure

```
app.vue, error.vue     # Root app + error pages
pages/                 # Routed pages (referrals, clinical-notes, billing, files, ...)
components/            # Vue components
composables/           # Shared client composables
layouts/, middleware/  # Nuxt layouts and route middleware
server/                # Nitro backend (api/, service/, repository/, lib/, templates/)
db/                    # Kysely migrations and schema
scripts/               # CLI utilities (migrations, user management, MySQL import)
tests/                 # Vitest tests
```

See [SERVER_ARCHITECTURE.md](SERVER_ARCHITECTURE.md) for the backend layering, and [RULES.md](RULES.md) for project conventions.

## Production

The application is hosted on [DigitalOcean](https://www.digitalocean.com). Access the
DigitalOcean account by signing in with Google using `jamie@hannpsychologicalservices.com`.

Security-related environment variables:

- `POSTMARK_WEBHOOK_API_KEY` — required; Postmark webhooks are rejected when unset.
- `TRUSTED_PROXY_HOPS` — number of reverse proxies in front of the app that append to
  `X-Forwarded-For` (default `1`, e.g. the DigitalOcean load balancer). Used to determine
  the real client IP for rate limiting. Set to `0` if the app is exposed directly. With
  Cloudflare in front of the load balancer this is `2` (Cloudflare + load balancer).
- `CLOUDFLARE_ORIGIN_SECRET` — when set, every request except `GET /api/health` must carry
  this value in an `X-Origin-Secret` header, or it gets a 403 (see below). Unset = off.
- `NUXT_PUBLIC_BASE_URL` — used to build password reset links in emails.
- `NUXT_PUBLIC_SESSION_IDLE_MINUTES` — sign users out after this many minutes without
  activity (default `60`). Enforced on the server.
- `DORMANT_ACCOUNT_DAYS` — disable accounts unused for this many days (default `90`; `0`
  turns it off).
- `TWO_FACTOR_GRACE_DAYS` — days users have to set up two-factor authentication after their
  first login without it (default `7`; `0` requires it immediately).
- `NUXT_SESSION_MAX_AGE_HOURS` — sign users out this long after login, however active
  (default `12`, which is also the cookie's lifetime and so the upper limit).
- `NUXT_APP_SECRET` — required, 32+ characters (`openssl rand -base64 32`). Seals session
  cookies. Replaces `NUXT_SESSION_PASSWORD`, which nuxt-auth-utils 0.6 no longer reads:
  without it every signed-in request fails with a 500.

### Cloudflare Access

Put Cloudflare Access in front of the staff app so only staff can reach the login page;
see [CLOUDFLARE_ACCESS.md](CLOUDFLARE_ACCESS.md).

### Cloudflare-only origin

Requests that reach the server without going through Cloudflare skip its WAF, DDoS
protection and Turnstile. To refuse them:

1. Generate a secret: `openssl rand -hex 32`.
2. In Cloudflare: **Rules → Transform Rules → Modify Request Header** → create a rule for
   all incoming requests to the app's hostname that **sets** the static header
   `X-Origin-Secret` to the secret.
3. Set `CLOUDFLARE_ORIGIN_SECRET` to the same value in the app's environment and
   redeploy. Check the site still loads through Cloudflare, and that requests sent
   straight to the load balancer get a 403.

Also restrict the DigitalOcean load balancer/droplet firewall to
[Cloudflare's IP ranges](https://www.cloudflare.com/ips/) for defense in depth. To rotate
the secret, set `CLOUDFLARE_ORIGIN_SECRET` to `old,new`, switch Cloudflare to the new
value, then remove the old one.

### Accounts and sessions

- Users created from Settings get a temporary password and must choose their own at
  first login. Admins can set a temporary password for another user from Settings; users
  change their own from their profile (current password required).
- "Forgot password" on the login page emails a single-use link valid for 1 hour (sent via
  Postmark to the user's email address).
- Changing a password, disabling a user or changing their roles signs that user out
  everywhere. Each session stores the user's `session_version`, which is checked on every
  API request. Deploying migration 028 signs everyone out once.
- Roles are granted from Settings → Edit user. The available roles are listed in
  `types/roles.ts`:
  - **admin**: manage users and roles, delete referrals, files and clinical notes, merge
    referrals, edit email templates, view the audit log.
  - **billing**: view, reveal, save and delete stored credit cards; create and send
    payment links. Migration 032 gives it once to every active user so nobody loses
    access on deploy; remove it from people who don't handle payments.

  Everyone else can work with referrals, clinical notes, files and emails. An admin can't remove their own admin role or disable themselves, and
  the last active admin can't be removed or disabled.

- Five wrong passwords in a row lock an account for 15 minutes, after which it unlocks by
  itself (admins can unlock it sooner from Settings). Locks made before migration 029
  stay until an admin clears them.
- Users are emailed when their password is changed or reset, when an admin sets a
  temporary password, when their account is locked, and when their email address changes
  (both the old and new address).
- Changing your own username or email requires your current password.
- New passwords are checked against Have I Been Pwned's breached-password list. Only the
  first 5 characters of the password's SHA-1 hash are sent; if the service can't be
  reached the password is accepted. Turn it off with `BREACHED_PASSWORD_CHECK=false`.
- Two-factor authentication (an authenticator app such as Google Authenticator) is
  required for all staff. At their first login after migration 030, users without it get
  `TWO_FACTOR_GRACE_DAYS` (default 7) days to set it up; they're offered setup at each
  login, and after the deadline they can't do anything else until it's done. Logging in
  then takes the password and a 6-digit code (or one of 10 single-use recovery codes).
  Wrong codes count toward the 15-minute lockout. The secret is stored encrypted with
  `ENCRYPTION_KEY`; recovery codes are stored hashed.
- A user who loses their phone logs in with a recovery code, or asks an admin to use
  **Reset 2FA** in Settings (admins can't reset their own). Resetting signs them out and
  they set it up again at their next login. Confirm who is asking before resetting.
- **Account audit log** (Settings → Account audit log): logins and failed attempts,
  lockouts, logouts, expired and revoked sessions, password and two-factor changes, and
  admin changes to users (who did what, from which IP). It is append-only; the app never
  edits or deletes entries.
- **Inactive accounts**: accounts not used for `DORMANT_ACCOUNT_DAYS` (default 90) are
  disabled, both by a check every 6 hours and when someone tries to log in. "Used" means
  the latest of last login, account creation, and an admin re-enabling it. The last
  active admin is never disabled. Settings highlights accounts unused for 60 days.
- **Access review**: Settings → Export access review (CSV) lists every account with its
  roles, status, two-factor and last login, for a periodic check that everyone listed
  should still have access.

Build and preview locally:

```bash
pnpm build
pnpm preview
```

Refer to the [Nuxt deployment documentation](https://nuxt.com/docs/getting-started/deployment) for hosting options.
