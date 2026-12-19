# Cloudflare Access for the staff app

Cloudflare Access (Zero Trust) asks staff to prove who they are, with their
Google Workspace account or a one-time code sent to their email, **before** a
request reaches the app. Someone with a stolen app password but without the
staff member's mailbox never gets to the login page.

The public parts of the site (referral forms, payment links, the Postmark
webhook) must stay open, so they get a separate "bypass" application.

This is configured in the Cloudflare dashboard; there is no app code to deploy.
It relies on the [Cloudflare-only origin](README.md#cloudflare-only-origin)
being set up: otherwise someone could skip Access by connecting to the server
directly.

Access is free for up to 50 users.

## 1. Identity provider

**Zero Trust → Settings → Authentication → Login methods**

- **Google Workspace** (recommended): staff sign in with their
  `@hannpsychologicalservices.com` account, so leaving the organization also
  removes access here.
- Or **One-time PIN**: Cloudflare emails a code. No setup, but anyone who can
  read the staff member's email can get in.

## 2. Staff application (protected)

**Zero Trust → Access → Applications → Add an application → Self-hosted**

- Application name: `Hann staff`
- Session duration: `24 hours`
- Domain: `clients.hannwellness.com`, path empty (the whole site)
- Policy `Staff`: action **Allow**, include **Emails ending in**
  `@hannpsychologicalservices.com` (or **Emails** with an explicit list, if not
  everyone in the domain should have access)

## 3. Public application (bypass)

Cloudflare applies the application with the most specific matching path, so
these paths bypass the staff application. Add one self-hosted application,
`Hann public`, with a policy whose action is **Bypass**, include **Everyone**,
and these destinations on `clients.hannwellness.com`:

| Path                        | Why                                                                    |
| --------------------------- | ---------------------------------------------------------------------- |
| `referral/*`                | Public self/professional referral forms                                |
| `billing/*`                 | Payment links sent to clients                                          |
| `api/referral/self`         | Referral form submission                                               |
| `api/referral/professional` | Referral form submission                                               |
| `api/billing/*`             | Payment link page data and submission                                  |
| `api/webhooks/postmark`     | Postmark delivery webhooks (has its own key)                           |
| `api/_auth/session`         | Session check the public pages make; returns nothing without a session |
| `api/health`                | Health checks                                                          |
| `_nuxt/*`                   | JavaScript and CSS for the public pages                                |
| `images/*`                  | Images used by the public pages                                        |
| `robots.txt`                |                                                                        |

Don't add `login`, `forgot-password` or `reset-password`: staff reach those
after passing Access.

## 4. Check it

In a private browser window:

1. `https://clients.hannwellness.com/referral/self` loads and submits without
   any Cloudflare prompt.
2. `https://clients.hannwellness.com/login` shows the Cloudflare Access sign-in
   first, and the app's login page after it.
3. A payment link (`/billing/...`) opens without a prompt.
4. In Postmark, send a test webhook: it should still return 200.

## Notes

- Staff now sign in twice: Access (once a day), then the app (with its own
  password and authenticator code). That's intended: each guards against a
  different failure.
- To remove someone's access immediately, disable them in the app (Settings)
  **and** in Google Workspace; Access sessions last until their duration ends.
- Access logs every sign-in under **Zero Trust → Logs → Access**.
