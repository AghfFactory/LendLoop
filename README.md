# LendLoop

A neighborhood tool-lending board. Neighbors list the tools they own and borrow each other's for a few days. Owners approve or decline requests and mark loans returned. Two n8n workflows send the emails: one when a request is made or changes, and a daily reminder when a loan is overdue.

Built with Next.js (App Router), Clerk, Convex, n8n and TypeScript.

- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Roles and access control](#roles-and-access-control)
- [Security decisions](#security-decisions)
- [Data minimization](#data-minimization)
- [Reliability and idempotency](#reliability-and-idempotency)
- [Tests and what was verified](#tests-and-what-was-verified)
- [Running this in production](#running-this-in-production)
- [Assumptions](#assumptions)

## What it does

| Who | Can |
| --- | --- |
| Visitors | See the tagline and the tools on the board (name and category only), and sign in. |
| Signed-in neighbors | List tools (name, category, condition, description). Browse by category and see when each tool is free. Request a date range. Approve, decline and mark returned on their own listings. Cancel their own requests. Pages: **Browse**, **My listings**, **My requests**, **Incoming requests**. |
| Admins | Everything above, plus: remove any listing, see every loan, mark a neighbor as a **Trusted Lender**, and watch the n8n integration under **Admin > Automation**. Failed events can be retried and failed emails resent there. |

Each loan shows its automation activity, for example "Overdue reminder sent 2 days ago".

## Run it locally

You need Node.js 20.9 or later, Docker (for n8n and the Mailpit inbox), and a free [Clerk](https://clerk.com) account.

The n8n webhook runs on your machine, so Convex must be able to reach `localhost`. Use a **local Convex deployment**: when `npx convex dev` asks, choose to run Convex locally. Using a cloud dev deployment is covered [below](#using-a-cloud-convex-deployment-instead).

**1. Install**

```bash
npm install
```

**2. Create the Convex deployment**

```bash
npx convex dev
```

Choose a local deployment. This writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local` and keeps the backend running: leave it open in its own terminal. The first push fails until step 3 is done, because `convex/auth.config.ts` needs the Clerk issuer.

**3. Connect Clerk**

1. Create a Clerk application with email sign-in.
2. In the Clerk dashboard, activate the **Convex integration**. It creates the JWT template named `convex` that the app requests tokens from. The template needs the default `given_name`, `email` and `email_verified` claims.
3. Copy the **Frontend API URL** and give it to Convex:

   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
   ```

4. Copy the publishable and secret keys into `.env.local` (see `.env.example`):

   ```
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```

**4. Generate the shared secrets**

```bash
npm run setup:local
```

This creates `n8n/.env` with random values for `N8N_ENCRYPTION_KEY` and the two signing secrets. It then copies the signing secrets, the webhook URL, `APP_URL` and `APP_TIMEZONE` to the Convex deployment through a temporary file, so no secret appears on a command line. If `n8n/.env` already exists, its secrets are kept.

**5. Start n8n and Mailpit**

```bash
docker compose -f n8n/docker-compose.yml up -d
```

On start, a one-shot `n8n-provision` container stores the credentials in n8n's encrypted store, then imports and publishes the three workflows from `n8n/workflows/`.

- n8n editor: <http://localhost:5678>. On first visit, n8n asks you to create a local owner account.
- Mailpit inbox: <http://localhost:8025>. Every email the workflows send lands here, whatever the address, so real addresses are safe to use locally.

**6. Start the app**

```bash
npm run dev
```

Open <http://localhost:3000> and sign in.

**7. Optional: demo data and an admin**

```bash
npx convex run seed:demo
```

This loads three neighbors (Maya, Jonah, Priya) and nine tools. It also creates one overdue loan: Jonah has had Maya's ladder since last week. These seed users can't sign in; they give your own account something to browse and borrow.

To make your own account an admin, sign in once, then run:

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

Roles can only be changed this way: it is an internal function, which no browser can call. (In Windows PowerShell, escape the inner quotes: `'{\"email\":\"you@example.com\",\"role\":\"admin\"}'`.)

### Try the workflows

- **Request notification:** sign in, borrow a tool from the board, and the owner's email appears in Mailpit within a second or two. Approve, decline, cancel and return each send one too. With the seed data, the owners are seed users, so their emails also land in Mailpit.
- **Overdue reminders:** these run every day at 09:00 (`GENERIC_TIMEZONE`). To run one now, open **LendLoop · Overdue reminders** in the n8n editor and click *Execute workflow*. Or use the CLI:

  ```bash
  docker compose -f n8n/docker-compose.yml exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id llOverdueRemind1
  ```

  Jonah gets a reminder about the ladder. Run it again and nobody gets a second email the same day. To make any approved loan overdue:

  ```bash
  npx convex run seed:makeOverdue '{"loanId":"<loan id>"}'
  ```

- **Failures:** run `docker compose -f n8n/docker-compose.yml stop mailpit` and approve a request. n8n retries the email 3 times, records it in Convex as failed, and fails the run. The error workflow then records the failure, and both show under **Admin > Automation**, where **Resend** sends the email again once Mailpit is back (`docker compose -f n8n/docker-compose.yml start mailpit`).

### Using a cloud Convex deployment instead

A cloud deployment cannot reach `localhost:5678`, so expose n8n over HTTPS first (for example with `cloudflared tunnel --url http://localhost:5678`). Then:

1. Set `CONVEX_SITE_URL=https://<deployment>.convex.site` in `n8n/.env`.
2. Run `docker compose -f n8n/docker-compose.yml up -d --force-recreate`, so the workflows point at it.
3. Run setup with the public webhook URL:

   ```bash
   N8N_REQUEST_WEBHOOK_URL=https://<tunnel-host>/webhook/lendloop/request-events npm run setup:local
   ```

## Environment variables

No secret is in the code, the workflow JSON or git. `.env.local` and `n8n/.env` are git-ignored, and `.env.example` and `n8n/.env.example` list what goes in them.

| Variable | Where it lives | What it is for |
| --- | --- | --- |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` | `.env.local`, written by `npx convex dev` | Which Convex deployment the CLI and the app use. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk sign-in in the browser and in `proxy.ts`. |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex deployment | Clerk's Frontend API URL. Convex only accepts tokens from this issuer, with audience `convex`. |
| `CONVEX_TO_N8N_SIGNING_SECRET` | Convex deployment, and `n8n/.env` (stored as an encrypted n8n credential) | Signs events Convex sends to n8n. |
| `N8N_TO_CONVEX_SIGNING_SECRET` | Convex deployment, and `n8n/.env` (stored as an encrypted n8n credential) | Signs n8n's calls to Convex. It is a different secret from the one above. |
| `N8N_REQUEST_WEBHOOK_URL` | Convex deployment | The n8n webhook that Convex posts loan events to. |
| `APP_URL` | Convex deployment | Base URL for links in emails. |
| `APP_TIMEZONE` | Convex deployment | What "today" means for due dates. Keep it equal to `GENERIC_TIMEZONE`. |
| `N8N_ENCRYPTION_KEY` | `n8n/.env` | Encrypts n8n's credential store. Keep it: changing it makes stored credentials unreadable. |
| `CONVEX_SITE_URL` | `n8n/.env` | Where n8n reaches the Convex HTTP actions (`*.convex.site`, or port 3211 locally). |
| `ALERT_EMAIL` | `n8n/.env` | Who the error workflow emails. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | `n8n/.env` | Outgoing mail. Defaults to the bundled Mailpit. |
| `GENERIC_TIMEZONE` | `n8n/.env` | Timezone for the 09:00 schedule. |

Only the one-shot `n8n-provision` container receives the signing secrets and SMTP password, and it writes them straight into n8n's encrypted credential store. The long-running n8n container gets only `N8N_ENCRYPTION_KEY`. It also runs with `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, so no expression or Code node can read environment variables.

## Architecture

```mermaid
flowchart LR
  B[Browser] -->|Clerk session| N[Next.js app]
  B -->|queries and mutations, Clerk JWT| C[(Convex)]
  C -->|"POST, HS256 token (scope request-events:deliver)"| W1[n8n: Request notification]
  W2[n8n: Overdue reminders, daily 09:00] -->|"GET /n8n/overdue-loans (overdue-loans:read)"| C
  W1 -->|"POST /n8n/automation-events (automation-events:write)"| C
  W2 -->|"POST /n8n/automation-events"| C
  W1 --> M[SMTP / Mailpit]
  W2 --> M
  W1 -. failed run .-> E[n8n: Error handler]
  W2 -. failed run .-> E
  E -->|"POST /n8n/workflow-failures"| C
  E --> M
```

**Next.js** (`app/`, `components/`) is a thin client. The public page renders the tool list from the `tools:listPublic` query. Signed-in pages live under `app/(app)/` and talk to Convex directly with `ConvexProviderWithClerk`. `proxy.ts` sends signed-out visitors to sign in, but only as a convenience: every rule is enforced again in Convex.

**Convex** (`convex/`) holds the data and all the rules:

| Table | Holds |
| --- | --- |
| `users` | First name, verified email, role, Trusted Lender flag. |
| `tools` | Listings. Removing one is a soft delete. |
| `loans` | Requests and loans: `pending`, `approved`, `declined`, `cancelled`, `returned`. "Upcoming", "on loan" and "overdue" are worked out from the dates. |
| `webhookOutbox` | One row per event to deliver to n8n, written in the same transaction as the change. The row's id is the event id. |
| `automationEvents` | What n8n reported for each notification and reminder, keyed for idempotency. This feeds the activity on each loan. |
| `workflowFailures` | Failed n8n runs, reported by the error workflow. |
| `auditLog` | Admin actions: removals, Trusted Lender changes, role changes, retries, resends. |

**n8n** (`n8n/workflows/`, exported JSON):

1. **LendLoop · Request notification:** a webhook with JWT authentication. It checks the token's issuer, audience and scope, drops event ids it has already seen, composes a plain-text email for the event, sends it (3 tries), and writes the result back to Convex (3 tries). If the email failed, the run is then failed on purpose, so the error workflow runs.
2. **LendLoop · Overdue reminders:** runs daily at 09:00, and has a *Run now* trigger. It signs a request, fetches the loans that need a reminder today from Convex, emails each borrower, and writes each result back.
3. **LendLoop · Error handler:** the error workflow of the other two. It emails `ALERT_EMAIL` and records the failure in Convex. Each branch continues on error, so one failing channel does not silence the other.

## Roles and access control

Roles are checked in every Convex function, never in the client. Functions are built from wrappers in `convex/lib/auth.ts`:
- `userQuery` and `userMutation` require a signed-in user with a user row.
- `adminQuery` and `adminMutation` also require `role === "admin"`.

Ownership checks happen inside each function. The acting user always comes from the verified session, never from an argument.

| Action | Visitor | User | Admin |
| --- | --- | --- | --- |
| See tool names and categories | yes | yes | yes |
| Browse details and availability | no | yes | yes |
| List a tool, edit a listing | no | own only | own only |
| Remove a listing | no | own only | any (audited) |
| Request to borrow | no | others' tools | others' tools |
| Approve, decline, mark returned | no | as the owner | as the owner |
| Cancel a request | no | as the borrower | as the borrower |
| See all loans, set Trusted Lender, automation health | no | no | yes |
| Make someone an admin | no | no | no: CLI only (`users:setRole`) |

Admins can remove a listing but not edit someone else's, and they don't act on loans they aren't part of. Removing a listing cancels its pending and future loans and notifies those borrowers.

## Security decisions

**Signing in both directions.** Every call between Convex and n8n carries `Authorization: Bearer <token>`. The token is a compact JWS signed with HMAC-SHA256 (HS256), and each direction has its own secret.

- **Why a JWS rather than an HMAC header over the raw body:**
  - n8n's Webhook node verifies JWTs natively, before a workflow execution is even created. A bad or expired signature gets a 403 and never runs. The secret stays in an encrypted credential, instead of a Code node that would need access to it.
  - The payload is inside the signed claims, so there is no JSON canonicalization problem. There is also no separate timestamp header to forget: the signature covers the data and its metadata together.
  - n8n's JWT node signs the write-backs the same way, with no custom crypto.
- **What a token proves:**
  - `iss` and `aud` name the sender and receiver (`lendloop-convex`, `lendloop-n8n`).
  - `scope` names the one endpoint it is for, so a token for one endpoint is refused by another.
  - `iat` and `exp`: Convex rejects tokens that live longer than 5 minutes, with 30 seconds of clock skew.
  - `jti` is a unique id. On Convex events, it is the outbox row id.
  - On the n8n side, the workflow re-checks `iss`, `aud` and `scope` after the Webhook node verifies the signature.
- **Verification in Convex** (`convex/lib/signing.ts`) uses Web Crypto, with no dependency:
  - The algorithm is pinned to HS256: `none` and anything else are refused.
  - The signature is checked with constant-time `crypto.subtle.verify` before the claims are parsed.
  - Secrets shorter than 32 characters are refused.
  - Only data from the verified claims is used; the request body is ignored.
  - Failures return a bare `401 {"error":"unauthorized"}`. The reason is written to the server log, never sent to the caller.
- **Replay:**
  - Tokens expire within 5 minutes.
  - n8n drops any event id it has seen before (Remove Duplicates across executions).
  - The Convex endpoints are read-only or idempotent, so a replayed write-back changes nothing.

**Secrets.**
- Secrets live only in the Convex deployment's environment and in n8n's encrypted credentials, as described under [Environment variables](#environment-variables).
- The workflow JSON references credentials by id only.
- `n8n/provision.sh` validates the secrets before importing them: at least 32 characters, and different for each direction.

**Input validation.**
- Every Convex function declares argument validators. Lengths, dates and limits are checked on the server (`convex/lib/constants.ts`), for example a loan of at most 30 days, and at most 10 open requests per borrower.
- Every HTTP payload is validated against a schema.
- A write-back must name a key that matches its loan, so n8n cannot write activity onto an unrelated loan.
- Links reported by n8n must be `http` or `https` before the admin UI renders them.

**Other.**
- Users get role `user` on creation, and no client input or token claim can change a role.
- Admin actions are written to the audit log.
- Baseline security headers are set in `next.config.ts`.
- n8n and Mailpit bind to `127.0.0.1` only.

## Data minimization

- **Public page:** `tools:listPublic` returns `_id`, `name` and `category`, nothing else. Owner, condition and description need a sign-in.
- **Between neighbors:** users see each other's first names only. No query sends any email address to the browser; `users:me` returns only `hasEmail: true/false` for yourself.
- **Names never come from email addresses:** the name is taken from the Clerk profile. A sign-up by email alone has no name, so the app asks "What should neighbors call you?" once, instead of showing part of the address.
- **To n8n:** a request notification carries only what is needed to write one email:
  - the recipient's email and first name;
  - the other person's first name;
  - the tool name, the dates, and an optional status note;
  - a link back to the app.
  - It never carries the borrower's free-text message, user ids or anyone else's contact details.
- **The overdue endpoint** returns only loans that are overdue and not yet reminded today. For each loan it gives the borrower's email and first name, the tool name, the due date and days overdue.
- **Stored email:** Convex stores an email only if Clerk marks it verified, so nothing is ever sent to an unverified address.
- **Email and logs:**
  - Emails are plain text, with no tracking pixels or links to third parties.
  - n8n keeps execution data for 7 days (`EXECUTIONS_DATA_PRUNE`), because executions contain recipient addresses.
  - The activity shown on a loan is a status and a time, not the email's content.

## Reliability and idempotency

**Convex to n8n (transactional outbox).**
- **Same transaction:** a loan mutation writes its `webhookOutbox` row in the same transaction as the change. A committed change always has its event, and a rolled-back change never sends one.
- **Delivery:** a scheduled action claims the row with a 60-second lease, so two runs never send the same event at once. It signs the payload and posts it, with a 10-second timeout.
- **Retries:** network errors, timeouts, 408, 429 and 5xx are retried after 30 s, 2 min, 10 min, 30 min and 2 h.
- **Dead letter:** after 6 attempts, or on any other 4xx (such as a rejected signature), the row is marked `failed`. It then shows under **Admin > Automation** with a **Retry** button.
- **Sweep:** a cron job every 10 minutes picks up rows whose scheduled run was lost or whose lease expired.

**Inside n8n.**
- The email and HTTP nodes retry 3 times, 5 seconds apart.
- The email node continues on error, so a failure is still written back to Convex before the run is failed. Failing the run triggers the error workflow.
- The request workflow drops event ids it has already seen, so a delivery Convex retries (for example after a timeout) never sends a second email. Because of that, a failed email is resent as a new event: **Resend** in Admin > Automation creates one with its own id and key. The failed attempt stays in the loan's history.

**n8n to Convex (idempotent write-backs).**
- Each report carries a key:
  - `request_notification:<event id>` for notifications;
  - `overdue_reminder:<loan id>:<YYYY-MM-DD>` for reminders.
- Convex stores one row per key:
  - a repeat of the same status is counted as `duplicate`;
  - `failed` can become `sent`;
  - `sent` is final, so a late `failed` from an older retry cannot overwrite it.
- Failure reports are idempotent per n8n execution.
- The overdue endpoint skips loans already reminded today. Running the workflow twice, or retrying it after a partial failure, never emails anyone twice in a day. A reminder that failed is picked up again by the next run.

## Tests and what was verified

```bash
npm test            # 36 tests: Vitest + convex-test
npm run typecheck   # app and convex/
npm run lint
```

The tests cover:
- token signing and verification: tampering, wrong secret, `alg` confusion, expiry, lifetime, and issuer, audience and scope;
- access control for visitors, users and admins on every function;
- the borrowing rules;
- the HTTP endpoints: auth, payloads and idempotent write-backs;
- delivery to n8n: the exact signed payload, retries, dead-lettering, admin retry and resend.

These were also checked by hand against the running stack:
- a request email arrives in Mailpit, and its write-back shows `sent` on the loan;
- the overdue workflow emails the borrower once, and a second run sends nothing;
- the webhook rejects a missing token (401) and a forged one (403) without starting a run;
- with Mailpit stopped, the email fails after 3 tries, the result is recorded as `failed` in Convex, and the error workflow records the failed run;
- **Resend** then delivers it;
- with n8n stopped, the event waits in the outbox, and it is delivered on a later attempt once n8n is back.

## Running this in production

What I would change before real neighbors use it:

- **Hosting.**
  - Deploy the app on Vercel, run `npx convex deploy` for a production deployment, and use a Clerk production instance on your own domain.
  - Run n8n with Postgres instead of SQLite, behind HTTPS, with backups. Use queue mode with workers once volume grows.
  - Expose only the webhook path publicly. Keep the editor behind SSO or a VPN.
  - Drop `N8N_SECURE_COOKIE=false`.
- **Secrets.**
  - Keep them in a secret manager and provision them from CI: Convex env from CI, and n8n credentials through the same provisioning step or n8n's external secrets.
  - Support rotation: add a `kid` header to the tokens, and accept the current and the next secret during a changeover.
- **Abuse limits.**
  - Add rate limits per user on requests, listings and messages (the Convex rate-limiter component), and per IP on the public list.
  - Turn on Clerk's bot protection.
  - Add a full Content-Security-Policy with nonces, listing Clerk's and Convex's origins.
- **Email.**
  - Use a real provider (Postmark, SES or Resend) with SPF, DKIM and DMARC, and handle bounces.
  - Add per-user notification preferences and an unsubscribe link for reminders.
- **Monitoring.**
  - Stream Convex logs to Datadog or Axiom, and add Sentry to the app.
  - Alert when the outbox has `failed` rows or old `pending` ones, and when n8n reports a failed run. Send that to Slack or PagerDuty, not just email.
  - Add an uptime check on the n8n webhook.
- **Data lifecycle.**
  - Handle Clerk's `user.deleted` webhook to anonymize a user's rows.
  - Prune outbox and automation rows after a retention period, with a Convex cron.
  - Document what is kept and for how long.
- **Scale.**
  - Paginate the lists (they are capped at 100 rows today) and the overdue endpoint (capped at 200 per run), and add search.
  - Support per-neighborhood timezones instead of one `APP_TIMEZONE`.
- **Process.**
  - Run typecheck, lint and tests in CI.
  - Add end-to-end tests with Playwright and Clerk testing tokens.
  - Keep workflows in git and provision them from CI, never editing them by hand in production.
  - Manage admin roles through Clerk organizations, not the CLI.

## Assumptions

- Dates are whole days in `APP_TIMEZONE`.
  - A loan is at most 30 days and starts within 180 days.
  - A loan is overdue when it is approved, not returned, and its end date is before today.
- Several people can request the same dates. Approving one books the dates and declines the overlapping requests, with a note explaining why.
- A borrower has at most one open request per tool, and at most 10 open requests in total.
- The owner marks a loan returned. A borrower can cancel a pending request, or an approved one before it starts.
- Removing a listing hides it. Its loan history is kept.
- Email is the only notification channel. Each neighbor uses the address they signed up with, and it must be verified.

## Project layout

```
app/                    Next.js routes: public page, (app)/ signed-in pages
components/             UI, providers, loan and tool components
convex/                 Schema, queries, mutations, HTTP actions, crons
  lib/                  Auth wrappers, signing, dates, availability, outbox, validators
n8n/
  workflows/            Exported workflow JSON (no secrets)
  docker-compose.yml    n8n + Mailpit + one-shot provisioning
  provision.sh          Credentials and workflow import
scripts/setup-local.mjs Generates secrets and copies them to Convex
tests/                  Vitest + convex-test
```
