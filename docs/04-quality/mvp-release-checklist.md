# MaxSocial MVP Release Checklist

Use this checklist before tagging or deploying an MVP build.

## Scope Gate

- The build still follows the documented core loop.
- No billing, marketplace, broad analytics, browser automation, media studio, or autonomous agent runtime is required for release.
- Platform publishing remains manual package plus controlled mock/provider boundaries unless a real provider has a separate reviewed rollout plan.
- The broader Postiz-inspired channel batches remain staged: Moltbook and most long-tail providers are registry/catalog/manual-package support only; Slack and Discord are controlled webhook adapter boundaries; X, LinkedIn, LinkedIn Page, Facebook Page, WordPress, and Medium are controlled dry-run adapter boundaries only.
- External publish delivery is dry-run/provider-boundary only unless a provider-specific real API rollout has been reviewed.
- Telegram non-dry-run delivery must fail safely until the reviewed real Telegram adapter is active.
- Telegram mock-success mode is allowed for rollout rehearsal only and must not include plaintext credentials.
- Telegram real-delivery readiness must use redacted credential posture plus env-var reference names, never plaintext token storage.
- Telegram Bot API network delivery must stay disabled unless `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true` is explicitly set in a reviewed rollout.
- Telegram live readiness smoke must pass in default safe-blocked mode before any reviewed real-send rollout, and in live-readiness mode before running the live send smoke.
- Telegram provider responses must expose category and retryability metadata so failed provider calls do not become opaque job errors.
- Slack incoming webhook delivery must stay disabled unless `MAXSOCIAL_SLACK_REAL_SEND_ENABLED=true` is explicitly set in a reviewed rollout.
- Slack webhook credentials must use redacted posture plus `slackWebhookUrlEnv` reference names; plaintext webhook URLs must not be stored or returned.
- Discord webhook delivery must stay disabled unless `MAXSOCIAL_DISCORD_REAL_SEND_ENABLED=true` is explicitly set in a reviewed rollout.
- Discord webhook credentials must use redacted posture plus `discordWebhookUrlEnv` reference names; plaintext webhook URLs must not be stored or returned.
- Real delivery rollout readiness must show only env reference names, booleans, blockers, and runbook steps; it must not return provider token or webhook values.
- The Publishing workbench may display rollout readiness, but it must not provide a one-click control that enables real network delivery.
- Real delivery rollout must follow `docs/02-domain/publishing-real-delivery-rollout.md`; enable only one reviewed provider gate at a time.
- `.env.example` must keep real-send gates disabled by default and must not include real provider token or webhook values.
- `.env.example` must keep Telegram live readiness and live smoke opt-in gates disabled by default.
- SMTP real-send must keep `MAXSOCIAL_SMTP_REAL_SEND_ENABLED=false` by default and must not persist or return `MAXSOCIAL_SMTP_PASSWORD`.
- SMTP rollout readiness must return env reference names and configured booleans only; it must not return SMTP host, username, or password values.
- Notification delivery diagnostics must not expose SMTP host, username, or password values, and must show actionable checks for skipped/failed delivery jobs.
- Notification delivery retry must create a new pending job instead of mutating the original skipped/failed job, and must write an audit event.
- Notification delivery provider responses must expose category and retryability metadata so skipped/failed email calls do not become opaque queue errors.
- Token refresh during publish delivery is local dry-run metadata only until remote provider refresh has a reviewed rollout.
- Notification email delivery remains no-op by default; SMTP is dry-run/provider-readiness only until a real sending rollout is reviewed.
- SMTP non-dry-run settings must skip safely unless a reviewed real-send adapter is active.
- Provider preflight records are allowed as readiness evidence; they must not perform real external publishing in the MVP gate.
- X, LinkedIn, LinkedIn Page, Facebook Page, WordPress, and Medium dry-run adapters must not perform real external publishing until each platform receives a reviewed real API rollout.
- Manual metrics snapshots are allowed for terminal publish jobs with release tracking; they must not imply real platform analytics API access.

## Local Environment

- `pnpm ports` reports web and API ports available before starting services.
- `docker compose up -d postgres redis` starts healthy local infrastructure.
- `pnpm db:migrate --name <name>` has already created and applied migrations for schema changes.
- `.env.example` is still enough for a new local setup.

## Static Gate

GitHub CI runs the static gate on `main` pushes and pull requests.

Run:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm test
pnpm smoke
```

Pass criteria:

- TypeScript has no errors.
- ESLint has no warnings.
- Next.js build includes the core routes.
- Package test scripts complete. In MVP these are placeholders until focused unit tests are introduced.
- Smoke scripts are run locally with API, web, PostgreSQL, and Redis started.

## Core Runtime Gate

Start API and web:

```bash
pnpm dev:api
pnpm dev:web
```

Run:

```bash
pnpm smoke:baseline
pnpm smoke:web-auth
pnpm smoke:mvp
pnpm smoke:web-mvp
```

Pass criteria:

- Health smoke confirms API, DB, and web render.
- Web auth smoke confirms login and registration pages render and still match the auth API contract.
- Web MVP smoke confirms core workspace routes render and still match the current API contracts.
- Core smoke runs registration through publish package and publish job.
- Workspace smoke proves owner/admin workspace settings can update safely.
- Permission smoke proves workspace isolation and credential redaction.
- Google mock smoke proves the third-party login path can create and reuse an identity.
- AI console smoke proves the first Post-MVP observability slice can read workspace-scoped task history.
- Notifications smoke proves the digest worker scheduler boundary can process delivery jobs through the API.

## Manual UI Gate

Open these routes:

- `/`
- `/dashboard`
- `/login`
- `/register`
- `/channels`
- `/virtual-teams`
- `/trend-radar`
- `/topics`
- `/projects`
- `/publishing`
- `/settings`

Pass criteria:

- `/` is a decoupled marketing entry page and `/dashboard` is the app workspace entry.
- Layout is stable in light and dark modes.
- Navigation labels are consistent in `zh-CN` and `en-US`.
- Empty states do not look broken.
- Text does not overlap at desktop width and a narrow mobile width.

## Demo Data

With API running, create local demo data:

```bash
pnpm seed:local
```

Default demo account:

```text
demo@maxsocial.local
MaxSocial123!
```

## Shutdown

After validation:

```bash
docker compose down
```

Do not leave local dev servers or containers running unless the next task explicitly needs them.
