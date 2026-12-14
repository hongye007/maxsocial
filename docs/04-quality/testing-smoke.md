# MaxSocial Testing And Smoke Strategy

## Testing Principle

Before product-market fit, tests should protect the core commercial chain without slowing product learning.

Do not overbuild tests for every UI detail in the early stage. Focus on correctness, permissions, workflow state, provider boundaries, and the happy path that proves the product works.

## Running The Suite

Start API and Web (any ports), export `API_URL` and `WEB_URL`, then run:

```bash
pnpm e2e:core     # core commercial chain: auth, workspace, channels, recommendations, projects, publishing, notifications
pnpm smoke:suite  # every hermetic smoke
```

Every smoke in the suite must be hermetic: no local file paths, no real media fixtures, no live third-party
services, and an isolated `MAXSOCIAL_HOME` (the runner sets one per smoke). Live or fixture-bound checks are
opt-in (`smoke:web-trend-radar`, `smoke:agent-input-attachments-e2e`, `smoke:telegram-live`). Retired milestone
acceptance scripts live in `scripts/archive/` and are referenced below only as history.

## Trend Discovery Smoke

```bash
pnpm smoke:web-trend-radar
```

The Trend Radar smoke verifies TL1 social trend velocity and GitHub ranking source contracts, ranked
post/repository fields, workspace-scoped inspiration imports, URL-based deduplication, metrics
provenance, and import audit events before continuing through the existing recommendation-to-topic
flow.

## Content Rhythm Smoke

```bash
pnpm smoke:content-rhythm
pnpm smoke:web-publishing
```

The first command verifies strategy persistence, content-mix validation, series creation, two-week
goal allocation, explicit confirmation, inventory aggregation, workspace RBAC, audit events, and
rejection of seriesization before publishing metrics exist.

The Web publishing smoke completes the publishing and metric path, verifies weekly
`test / amplify / stabilize` output, seriesizes an amplified work, and checks its audit event.

## Core Smoke Path

The first smoke test should cover one realistic path:

```text
Register or login with email/password
-> create workspace
-> create channel
-> configure virtual team
-> import or create inspiration item
-> run recommendation
-> create topic
-> create content project
-> generate platform variants through a test AI provider
-> edit and save one variant
-> validate content
-> create publish package or scheduled publish job
-> verify notification appears for the completed package/job
-> verify audit events
```

This is the product's heartbeat. If it breaks, the release is not healthy.

Add a mocked Google login smoke path once the auth provider abstraction exists:

```text
Start Google login
-> mocked OAuth callback
-> create or link user identity
-> open default workspace
```

## MVP Test Layers

### Unit Tests

Keep unit tests focused on:

- Status transitions
- Workspace permission checks
- Platform validation rules
- AI provider routing
- Publish job creation rules
- Cost/usage calculation when introduced

### API Integration Tests

Cover:

- Workspace isolation
- Channel CRUD
- Virtual team CRUD
- Content project and variant lifecycle
- Publish job creation
- Publishing channel health states
- Provider secret redaction
- Notification visibility and read state

### Smoke / E2E

One or two smoke paths are enough in MVP:

- Core happy path
- Permission rejection path

Avoid broad visual snapshot testing and fragile UI tests early.

## Current Smoke Commands

Run local infrastructure and services first:

```bash
docker compose up -d postgres redis
pnpm dev:api
pnpm dev:web
```

Focused commands:

```bash
pnpm smoke:baseline
pnpm smoke:health
pnpm smoke:web-auth
pnpm smoke:web-mvp
pnpm smoke:core
pnpm smoke:permissions
pnpm smoke:workspaces
pnpm smoke:notifications
pnpm smoke:ai-console
pnpm smoke:runtime-cli
pnpm smoke:google
pnpm smoke:telegram-live-readiness
pnpm smoke:telegram-v1
```

`pnpm smoke:workspaces` now protects the workspace/company and member-management boundary:

- Owner/admin workspace rename.
- Workspace update audit visibility.
- Add a registered user as a workspace member.
- Role update and member disable.
- Disabled member and outsider permission rejection.

`pnpm smoke:notifications` now protects the in-app notification surface:

- Workflow event creates an unread notification.
- Unread count increments.
- Mark-one-as-read clears the unread count.
- Read status and `readAt` are visible.
- Notification preference defaults are created.
- Email and weekly digest preferences can be updated.
- Routing preview reflects saved preferences.
- Routed notifications create pending no-op email delivery jobs.
- Scheduler-triggered worker processing enqueues weekly digest jobs and marks pending delivery jobs delivered.
- Delivery provider registry exposes the no-op provider, external-delivery boundary, supported channels, and digest worker readiness.
- SMTP provider settings expose disabled/default state, redacted credential posture, dry-run readiness, and last test result.
- SMTP can be enabled in dry-run mode and receives newly routed email and digest jobs without external sending.
- SMTP non-dry-run mode skips safely while `MAXSOCIAL_SMTP_REAL_SEND_ENABLED=false`, persists explicit skipped metadata, and exposes non-secret request preview fields.
- SMTP rollout readiness exposes default disabled, configured dry-run, and blocked non-dry-run states with env-reference booleans, permission rejection, and no password leakage.
- Notification delivery diagnostics expose skipped SMTP delivery checks, recommended actions, timeline/provider state, outsider rejection, and no password leakage.
- Notification delivery retry creates a new pending retry from skipped SMTP delivery, preserves retry lineage metadata, exposes pending retry diagnostics, writes audit, rejects outsiders, and avoids password leakage.
- Digest scheduler processing returns a focused summary and persists provider/digest metadata on delivery jobs.
- SMTP rollout readiness exposes scheduler monitor state, including default not-seen, worker-scheduler trigger, recent heartbeat, and queue counts without external SMTP credentials.
- SMTP provider event ingestion records a representative bounced event, updates providerResponse and diagnostics, writes audit, rejects outsiders, and avoids password leakage.
- Email suppression clear smoke verifies viewer rejection, owner restoration, routing preview recovery, audit visibility, and that future workflow notifications enqueue email again.
- SMTP bounce suppression disables future email and digest routing for the affected user and prevents new email delivery jobs from being enqueued after another workspace notification.
- Preference updates create audit events.
- Provider updates and provider tests create audit events.
- Outsider cannot read or update workspace notifications.

`pnpm smoke:runtime-cli` now protects the optional local runtime boundary:

- Runtime registration, heartbeat, doctor, LaunchAgent plist, foreground loop,
  and background loop stay token-redacted.
- Runtime CLI status exposes a safe local provider pointer summary with provider
  config path, config-file existence, provider summary status, provider count,
  configured provider count/id list, and missing credential count/id list
  without leaking runtime tokens or provider secret values.
- Runtime CLI doctor exposes and uploads the same safe provider pointer summary
  as runtime status, so support diagnostics can distinguish not-configured,
  incomplete, and ready local provider setup without leaking provider secret
  values or local provider setting values.
- Runtime CLI readiness can fetch a runtime-token read-only server readiness
  snapshot without exporting a support bundle or exposing support-bundle export
  policy, while preserving safe provider coverage, runtime health, recovery
  evidence, support summary, and recent task activity.
- Runtime CLI readiness summary prints the same state as short human-readable
  lines for demos and first-line support without dumping raw JSON, support
  bundle contents, runtime tokens, provider secrets, or skill content. Unit
  coverage verifies the formatter redacts runtime-token and secret-like text
  before printing.
- Local runtime readiness exposes safe recent task activity evidence for the
  latest claimed and terminal runtime tasks without leaking task inputs,
  runtime tokens, provider secrets, or artifact file contents.
- Local runtime readiness and support bundles expose safe runtime health
  evidence for no-runtime and ready-runtime states, including heartbeat
  freshness and stale threshold without leaking runtime tokens or local logs.
- Local runtime readiness and support bundles expose safe recovery evidence for
  no-runtime and ready-runtime states, including primary action, next runbook
  step, health status, and doctor/daemon/LaunchAgent report flags without
  leaking local logs, runtime tokens, or task payloads.
- Local runtime readiness exposes the backend-owned handoff runbook with
  placeholder-only command templates for registration, provider pointer
  configuration, daemon startup, LaunchAgent setup, and diagnostics.
- Runbook steps include safe status/detail evidence so blocked no-runtime,
  configured provider, uploaded diagnostics, and recently active daemon paths
  are visible without exposing local paths, runtime tokens, or provider secrets.
- Runbook summary exposes required-step progress and the next required step so
  setup completion can be verified from the API and rendered in the squads UI.
- Runbook provider configuration drafts expose only local env references and
  non-secret default settings for Doubao Voice, HyperFrames, and OpenMontage;
  real provider credential values remain local to the runtime CLI.
- Provider configuration drafts include local file, server-persistence, and
  secret-storage boundaries so the pointer-only storage contract is testable.
- Provider configuration drafts include safe `providers.json` previews matching
  the runtime CLI schema without live secret values or local write claims.
- Provider configuration drafts expose validation checks for CLI schema,
  plaintext-secret absence, credential reference mode, and pointer-only server
  persistence, and the squads UI renders those checks.
- Local runtime readiness exposes a share-safe support summary with overall
  status, runbook progress, first blocker, provider validation count, recent
  activity, and explicit no-secret redaction posture.
- Local runtime readiness exposes a share-safe support bundle for demos and
  support handoffs, including summary status, runbook progress, required command
  templates, provider validation status, recent activity evidence, and no
  runtime token or provider secret leakage.
- The support bundle exposes a schema version and passed redaction checks for
  runtime tokens, provider secret values, task inputs/results, and artifact
  local paths so the safe-to-share posture is testable.
- The support bundle includes a support-ticket triage summary that distinguishes
  setup-required blocked states from ready states and names the safe recommended
  action without exposing secrets.
- The support bundle includes a backend-owned handoff checklist for runbook,
  provider validation, redaction, recent activity, and support ticket gates.
- Support bundle provider entries include safe configuration status reason
  codes, covering both blocked `provider_not_configured` Web readiness and
  configured runtime CLI exports without exposing provider secret values.
- Local runtime readiness and support bundle exports include safe
  configuration evidence for squads, virtual employees, workspace skills, and
  role-skill bindings, while smoke verifies exported bundles do not include
  skill markdown/content or provider secrets.
- Configuration evidence includes recent safe audit summaries for virtual-team
  and skill configuration changes, without actor identity, skill content, or
  task payload leakage.
- The runtime CLI can export the same safe support bundle through a runtime-
  scoped endpoint without printing the user session token, runtime token, or
  provider secret values.
- Runtime CLI support bundle export creates a safe audit event with ticket and
  checklist summary counts, without leaking session tokens, runtime tokens, or
  provider secret values.
- Runtime CLI support bundle output includes safe export evidence that matches
  the persisted audit event id.
- Runtime CLI support bundle export creates an operator notification routed
  through the review notification category without leaking secret values.
- Runtime CLI support bundle export evidence includes safe operator
  notification ids/counts that match the persisted notification trail.
- Runtime CLI support bundle export evidence includes safe delivery job
  ids/counts that match the notification delivery queue.
- Runtime support bundle export audit metadata persists the same safe
  notification and delivery job evidence without leaking payloads.
- Runtime support bundle export evidence records whether the export came from
  runtime CLI or the Web squads surface and exposes the safe export entity
  type/id for audit matching.
- Runtime CLI duplicate support bundle export is cooldown-limited with a
  human-readable retry-after message and safe rate-limited audit event, without
  printing runtime tokens, provider secrets, local skill content, or raw support
  bundle payloads.
- Local runtime readiness support bundles expose the latest safe persisted
  export evidence after a support handoff refresh.
- Web squads support bundle export creates the same safe audit and operator
  notification and delivery queue evidence from a workspace-scoped
  owner/admin/operator action.
- Web squads support bundle export rejects viewer/editor-style members and
  records a safe denied audit event without creating export evidence.
- Web squads duplicate support bundle export is cooldown-limited with a safe
  rate-limited audit event and no support bundle, notification, delivery job, or
  secret leakage.
- Local runtime readiness support bundles expose the latest safe rate-limited
  export evidence, including audit id, entity type/id, export source, reason,
  requested action, retry-after seconds, and rate-limited timestamp without
  leaking passwords, runtime tokens, provider secrets, notification payloads,
  delivery payloads, or actor identity.
- Local runtime readiness exposes support bundle export policy so Web can
  disable export for roles outside owner/admin/operator and for active export
  cooldowns before submission.
- Local runtime readiness support bundles expose the latest safe denied Web
  export evidence, including audit id, denied role, reason, requested action,
  and denial timestamp without leaking passwords, runtime tokens, provider
  secrets, notification payloads, delivery payloads, or actor identity.
- Doubao Voice, HyperFrames, and OpenMontage local provider pointers use env
  references or no-secret mode plus dry-run gates without returning plaintext
  secrets.
- A skill-bound virtual employee task is claimed by the CLI and materialized
  into local `input/` files for the task, virtual employee, skill bundle, and
  skill markdown.
- Workspace skill smoke verifies configuration-role detail reads, playbook
  updates, duplicate slug conflict handling, editor-only redacted skill lists,
  role binding counts in redacted skill summaries, rejected editor skill-bound
  task creation, redacted editor task-list skill bundles, and runtime task
  bundles that use the updated skill content.
- Agent task diagnostics expose checks, recommendations, timeline, artifact
  metadata, and outsider rejection without leaking runtime tokens or provider
  secrets.
- Agent task cancellation requires confirmation, blocks stale runtime claims,
  writes audit evidence, and rejects outsiders.
- Agent task retry creates a claimable replacement from failed/cancelled tasks,
  rejects completed-task retry, writes audit lineage, and rejects outsiders.
- Concurrent retry requests for the same failed/cancelled source task serialize
  to one replacement and one rejected duplicate.
- Runtime task completion and failure create audit events with safe operational
  metadata, while avoiding task-result, runtime-token, and provider-secret
  leakage.
- Terminal runtime tasks reject duplicate completion, event append, and artifact
  append attempts so stale daemon callbacks cannot overwrite completed/failed/
  cancelled state, pollute diagnostics, or duplicate imported project assets.
- Concurrent runtime completion callbacks serialize to exactly one accepted
  terminal transition before run state, audit, notifications, and asset-import
  side effects are written.
- Concurrent runtime completion and append callbacks preserve the terminal
  boundary so accepted events and artifacts are not created after the task's
  completed timestamp.
- Concurrent operator cancellation and runtime completion callbacks serialize
  to exactly one accepted terminal transition without overwriting task state or
  returning server errors.
- Runtime task completion, failure, cancellation, and retry creation create
  owner/admin/operator notifications; failed runtime tasks also create a
  failure-routed delivery job through the existing notification queue.
- Web squads smoke verifies the runtime workbench has a diagnostics detail
  panel for checks, run history, timeline, artifact metadata, and recovery
  recommendations, backed by the existing task diagnostics API.
- Web squads smoke verifies the runtime workbench exposes a setup checklist
  derived from readiness, provider pointers, uploaded doctor output,
  LaunchAgent state, and task claimability.
- Local runtime smoke verifies a project-bound completed runtime artifact is
  registered as a `local_runtime` project asset, rejects outsider project
  access, creates `asset.imported_from_runtime` audit and notification events,
  and avoids runtime token leakage.
- Web projects smoke verifies the project workbench exposes imported project
  assets through the `project.assets` API contract.
- Runtime artifacts expose local access metadata without requiring server-side
  media execution.

MVP release gate:

```bash
pnpm smoke:mvp
pnpm smoke:web-mvp
```

Current execution baseline:

```bash
pnpm smoke:baseline
```

This runs the MVP health/workspace/notifications/core/permission/auth checks plus the first Post-MVP AI task history smoke. Keep it focused; add to it only when a slice becomes part of the expected product heartbeat.

Older milestone smoke scripts remain useful while developing a specific slice:

```bash
pnpm smoke:auth
pnpm smoke:workspaces
pnpm smoke:ai-console
pnpm smoke:channels
pnpm smoke:recommendations
pnpm smoke:projects
pnpm smoke:publishing
```

`pnpm smoke:channels` protects channel asset management while that slice is being developed:

- Provider registry visibility, including the expanded Postiz-inspired provider batches through Moltbook, promoted dry-run adapter batch, Slack/Discord adapter boundaries, alias metadata, and catalog metadata.
- Provider setup schema is checked through representative OAuth, webhook/API-key, and manual-package providers to prove env-reference-only credentials, platform setting fields, publish actions, and safety notes without building a provider matrix.
- Provider implementation contract metadata is checked through representative webhook, article, campaign, video, and CN-manual families to prove family/status/next-action/smoke-strategy coverage without testing every provider.
- Provider execution queue smoke verifies staged ordering, summary counts, representative family next actions, and Web dependency availability without turning provider coverage into a matrix.
- Postiz-style provider identifiers are smoke-tested through representative aliases (`gmb` -> `google_business`, `linkedin-page` -> `linkedin_page`) instead of a broad alias matrix.
- Publishing-channel smoke should stay representative, not exhaustive: verify provider discovery, one or two adapter boundaries, credential safety, workspace permission rejection, and the core publish feedback loop. Do not add a full platform matrix while the MVP loop is still moving.
- Manual channel creation without credential leakage.
- Manual channels reject credential metadata.
- OAuth/API-style channels expose redacted credential posture, refresh-boundary status, and refresh audit events without leaking plaintext or internal metadata.
- Virtual team assignment.
- Channel detail loading, editable field persistence, and audit visibility.
- Web channel smoke verifies provider setup metadata can drive the channel form and that representative channel settings persist through create/list without a provider matrix.
- Outsider cannot read workspace channels or refresh credentials.

`pnpm smoke:telegram-v1` protects the focused Telegram Postiz-subset chain:

- Configure a Telegram automatic channel from provider setup fields.
- Verify the minimum-fill Telegram path resolves the default `MAXSOCIAL_TELEGRAM_BOT_TOKEN` env reference when `telegramBotTokenEnv` is omitted.
- Verify the Postiz-inspired Telegram bot-command connect boundary: start returns `/connect <word>`, poll requires a command generated in the current workspace, poll reads only `getUpdates`, missing API bot token blocks safely, and outsider access is rejected.
- Run the read-only channel API test without requiring the real-send gate.
- Create a Telegram topic, content project, approved variant, ready publish package, and scheduled publish job.
- Run Telegram provider preflight with payload-plan and rollout context.
- Run controlled dry-run delivery and verify result persistence, diagnostics, audit, and notification evidence.
- Run gated non-dry-run real-send path safely with a missing smoke env reference, so no live Telegram message is sent.
- Create a provider-aware retry from the safe failure.
- Run Telegram mock-success delivery to prove the controlled publish completion path without external network delivery.

`pnpm smoke:telegram-live` protects the opt-in Telegram real-send chain:

- It is not part of default local or CI smoke because it sends one real Telegram message.
- It fails unless `MAXSOCIAL_TELEGRAM_LIVE_SMOKE_ENABLED=true`, `MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID`, and `MAXSOCIAL_TELEGRAM_LIVE_CONFIRM_SEND=send-one-telegram-message` are set in the command environment.
- The API process must already be running with `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true` and the referenced token env, normally `MAXSOCIAL_TELEGRAM_BOT_TOKEN`.
- It pins the approved variant to a `MaxSocial Telegram live smoke <id>` marker, then verifies Telegram `getMe/getChat`, ready package, scheduled job, provider preflight, real `sendMessage`, result persistence, delivered provider response, diagnostics, audit events, notifications, token redaction, and manual confirmation marker output.
- A green script exit proves the MaxSocial API and Telegram Bot API accepted the send. Rollout acceptance still requires an operator to confirm the destination received the printed `MaxSocial Telegram live smoke <id>` marker.

`pnpm smoke:telegram-live-readiness` protects the pre-live Telegram rollout handoff:

- In default mode it creates a Telegram real-send candidate and verifies readiness is safely blocked by missing API credential env and disabled rollout gate, without sending a Telegram message.
- With `MAXSOCIAL_TELEGRAM_LIVE_READINESS_ENABLED=true`, it requires an explicit `MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID`, verifies the API process can see `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true`, the referenced `telegramBotTokenEnv`, a ready Telegram channel, and successful read-only Telegram `getMe/getChat` checks before `pnpm smoke:telegram-live` is allowed to attempt a real send.
- It checks workspace permission rejection and token redaction on the readiness response.

`pnpm smoke:web-settings` protects the Settings-side channel configuration dependency:

- The Settings page renders in the default Chinese locale.
- The channel configuration dependency exposes Telegram setup metadata for the minimum-fill form.
- Telegram channel setup must keep the default form focused on the Bot `/connect <word>` flow; manual destination Chat ID, display name, handle, credential label, env-var override, dry-run, and adapter mode belong in advanced configuration.
- The smoke verifies the saved Telegram channel can be listed, tested safely, and represented in real-delivery readiness without plaintext token exposure.

`pnpm smoke:recommendations` protects the discovery-to-production handoff:

- Inspiration item creation.
- Content source monitor create/run-once/pause behavior, including monitor-created inspiration items and explicit guardrails against automatic recommendations or publishing.
- Recommendation run completion with candidates.
- Feedback-seeded recommendation runs preserve source metadata for Trend Radar explanation.
- Web Trend Radar smoke verifies feedback-seeded candidate source data is available for the candidate source column without adding a browser interaction matrix.
- Web Trend Radar smoke verifies source monitor dependencies can create and run a representative keyword monitor without adding scheduler or crawler coverage.
- Candidate to topic creation.
- Topic to content project creation.

`pnpm smoke:projects` protects the topic-to-review part of the core loop:

- Topic to content project creation.
- Variant generation through the configured AI provider route.
- Content version save with current-version tracking.
- Variant review gate: draft cannot be approved directly, edited variant can move to ready-for-review, ready variant can be approved, and all-approved variants move the project to approved.
- Review actions write audit events and notifications, while outsiders cannot update another workspace's variant review state.

`pnpm smoke:ai-console` protects the first Post-MVP AI console gate:

- AI task run history includes project, provider, prompt, status, and cost context.
- Summary exposes provider, prompt, run, and total cost totals.
- Provider enabled state can be updated by an allowed workspace user.
- Provider default model can be updated and rejects unsupported model ids.
- Deterministic provider health checks record healthy and disabled states.
- Provider daily run and monthly cost limits can be saved and daily run limits block new generation.
- Provider secret posture metadata can be configured, marked for rotation, and cleared without returning plaintext.
- Provider routes are visible, can update model selection, and affect the next generation run.
- Cost ledger rows are created for generated AI task runs.
- Provider readiness exposes staged OpenAI/Anthropic setup blockers, env reference booleans, live-invocation gate state, and no secret leakage.
- Staged external provider routes cannot generate variants before a reviewed real invocation rollout is active.
- OpenAI real-invocation shell remains network-disabled in smoke unless `MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED=true`; smoke verifies the staged route cannot silently produce content or leak `MAXSOCIAL_OPENAI_API_KEY`.
- Anthropic real-invocation shell remains network-disabled in smoke unless `MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED=true`; smoke verifies the staged route cannot silently produce content or leak `MAXSOCIAL_ANTHROPIC_API_KEY`.
- Failed AI task run diagnostics expose provider/project/prompt context, readiness checks, rollout-oriented recommendations, audit timeline, outsider rejection, and no provider secret leakage.
- Failed AI task run retry replays the original variant-generation input through the currently restored provider route, creates a completed retry run, writes retry lineage audit, rejects outsiders, and rejects retrying non-failed runs.
- Prompt template version editing creates an append-only v2, rejects stale base-version updates, uses the latest prompt in the next generation run, creates audit events, and rejects outsiders.
- Web AI Console smoke verifies the page renders and the prompt editing dependency can create/list prompt versions and audit events without expanding into browser-level form interaction coverage.
- Provider control actions create audit events.
- Prompt versions and model catalog are visible.
- Outsider cannot read or update another workspace AI console.

`pnpm smoke:publishing` protects publishing development slices:

- Variant validation and publish package creation.
- Publish package readiness requires selected variants to be approved; unapproved variants keep the package in draft with a review checklist blocker.
- Scheduled publish job creation.
- Scheduled job reschedule and cancellation.
- Controlled mock job terminal status.
- Retry creation for failed publish jobs.
- Release URL and external ID tracking for terminal publish jobs.
- Manual publish handoff defaults and updates.
- Publishing calendar visibility for scheduled jobs.
- Failed publish job diagnostics with checks, recommendations, audit timeline, and notification timeline.
- Publishing channel health for manual-ready, reconnect-required, disabled, and failed-job attention states.
- Publishing adapter dry-run readiness for manual-only, reconnect-required, disabled, unsupported, permission rejection, readiness checks, and audit visibility.
- Publishing provider preflight for job-level manual-only, reconnect-required, package-not-ready, runbook metadata, permission rejection, and audit visibility.
- Provider preflight runbooks expose one representative payload-plan contract and provider catalog summary before external delivery, keeping dry-run delivery inspectable without a provider matrix.
- Provider preflight runbooks expose provider execution-plan metadata from the channel provider queue, proving publish-job readiness remains tied to staged provider rollout boundaries.
- Publishing external delivery dry-run for ready Telegram automatic jobs, including manual-path rejection, adapter provider, dry-run release tracking, permission rejection, audit visibility, and notification visibility.
- External delivery request previews preserve provider execution-plan metadata through dry-run and safe-skip paths, proving publish results remain explainable without adding a provider matrix.
- Publish job diagnostics expose provider execution context, provider response classification, and plaintext-secret redaction for one representative external delivery path without creating a provider-by-provider matrix.
- Provider-aware publish retry verifies a representative rollout-disabled Telegram failure creates a scheduled provider retry job with the original adapter/channel and a preflight checklist instead of a false published retry.
- Telegram non-dry-run delivery blocks safely when the real external adapter is not active, proving MaxSocial does not mark unsent provider calls as published.
- Telegram mock adapter contract can complete non-network delivery with provider request preview metadata and no plaintext credential exposure.
- Telegram real-delivery readiness requires redacted credential posture and resolves the default or configured `telegramBotTokenEnv` reference before reaching the real-send-disabled gate.
- Telegram real-send function shell remains network-disabled in smoke unless `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true`, and exposes chat/text preview metadata without token leakage.
- Telegram provider response metadata classifies credential-missing, rollout-disabled, and mock-delivered paths with retryability flags, keeping queue semantics testable without a broad provider matrix.
- Slack and Discord incoming webhook adapter preflight, dry-run delivery, real-send-disabled safety, and mock-success rehearsal, proving webhook providers follow the same contract without adding a broad provider matrix.
- Representative Postiz-style content/provider adapter smoke verifies Medium, DEV.to, and Listmonk preflight plus dry-run delivery, while registry checks cover the promoted Postiz-inspired dry-run batch without a provider matrix.
- Publishing-side Postiz borrowing should stay contract-first: verify provider discovery, setup schema, payload-plan/preflight, dry-run result metadata, and one or two provider families; do not add smoke for every Postiz provider identifier before real demand.
- Representative payload-plan checks verify Medium, Slack, and Discord request previews include platform-specific payload kind and required provider fields without testing every channel.
- Real delivery rollout readiness for Telegram, Slack, and Discord, including permission rejection, rollout-gate blockers, env-reference names, env availability booleans, and runbook steps without provider network calls.
- Web publishing smoke verifies the Publishing page dependency can load the real-delivery rollout readiness provider list for the UI.
- Web publishing smoke verifies the Publishing page renders and its API dependency can load provider preflight payload-plan data for the table.
- Web publishing smoke verifies publish-package review readiness is available to the UI through checklist and package item review status.
- Web publishing smoke verifies release-tracked manual metrics feed variant comparison and weekly review actions, supporting the Publishing -> Trend Radar next-topic handoff.
- Real delivery rollout runbook and `.env.example` keep live provider gates disabled by default and document provider secret env placeholders without committing secret values.
- SMTP real-send adapter smoke keeps the live gate disabled, verifies request preview metadata, and checks that provider password values are not leaked.
- Notifications page now depends on the SMTP rollout readiness contract so operators can inspect blockers before disabling dry-run.
- Notifications page now surfaces delivery diagnostics for the most relevant queued, skipped, or failed delivery job.
- Notifications page can trigger retry from delivery diagnostics for skipped or failed delivery jobs.
- Notification delivery provider response metadata classifies no-op delivered, SMTP dry-run delivered, SMTP rollout-disabled skipped, and retry-not-attempted paths with retryability flags.
- Publishing token refresh dry-run for ready YouTube/OAuth jobs, proving configured redacted credentials are required before delivery and refresh audit is visible.
- Representative platform package rules for Instagram and LinkedIn, proving the provider batch creates useful handoff guidance without testing every platform.
- Manual publish metrics snapshots require release tracking, expose snapshot and summary data, write audit/notification events, and reject outsiders.
- Manual metrics summary exposes representative published variant comparisons by platform/channel without adding real analytics APIs or a provider matrix.
- Topic performance rolls manual publish metrics back into Trend Radar next-topic signals and rejects outsiders.
- Distribution experiments translate platform/channel metrics into style and posting-time tests, then feed one recommendation run without adding a broad analytics or provider matrix.
- Weekly review summarizes the last 7 days of tracked publish metrics into totals, winning topics, and next actions while rejecting outsiders.
- Weekly review actions can seed a recommendation run, and the smoke verifies completed candidates plus audit metadata for the feedback source.
- Platform and channel performance roll the same tracked publish metrics into distribution-fit signals and reject outsiders without adding a provider matrix.
- Publishing audit and notification visibility.

## What Not To Overdo Early

- Do not test every copy change.
- Do not snapshot every page.
- Do not build a huge mocked platform matrix.
- Do not test external provider behavior in normal CI.
- Do not block iteration on non-core UI polish tests.

## Release Gate For MVP

Before a release:

- Typecheck passes.
- Lint passes.
- CI static gate passes on the target commit.
- Public `/` marketing home and authenticated app `/dashboard` entry both render.
- Database migration applies from empty database.
- Core smoke path passes.
- Permission rejection path passes.
- Provider secrets are redacted in API responses.
- No known issue breaks the topic-to-publish-package loop.

## Later Expansion

Add broader tests when risk increases:

- Billing and ledger tests before paid plans.
- Webhook idempotency tests before payment or platform webhook launch.
- Temporal workflow tests before complex retries.
- Rendering regression tests before Media Studio becomes a paid feature.
- Provider contract tests before adding many platform adapters.


## Work Production Console Smoke

With the existing project database available and API/Web running on the configured ports:

```bash
pnpm smoke:work-production
```

Check service ownership and port conflicts before starting services. The smoke creates uniquely named
test users/workspaces and a registered test Runtime; it modifies only that Runtime heartbeat to verify
staleness, and archives its work at the end. It leaves test/audit records for inspection. It requires
Playwright Chromium to be installed. It invokes the existing OpenMontage dry-run executor through a
controlled Runtime protocol client; it does not send content externally or generate paid media.

Coverage: workspace/RBAC boundaries, missing and stale Runtime, render composition input,
concurrent start rejection, task linkage, claim/event/failure persistence, browser start and automatic
progress/artifact updates, preserved input during refresh, preflight network failure and recovery,
and archived-work rejection. Runtime eligibility unit tests also cover disabled machines, missing
capability/provider, unavailable credentials and coverage split across different machines.

This is acceptance for the work production dispatch surface. Real provider generation, daemon
recovery, artifact approval and publishing remain separate acceptance gates.


## Real GitHub Trending Recipe Acceptance

See [Production Recipes](../02-domain/production-recipes.md) for dependencies and the input contract.
Run `MAXSOCIAL_RECIPE_TEST_PROJECT=/absolute/prepared/v2/project pnpm smoke:production-recipe`
against local API/Web. This uses the production Runtime tick and pinned Skill scripts, renders the
full episode (not a placeholder/dry-run), uploads verified binaries and drives browser playback and
approval. It leaves test records and generated files for inspection; nothing is externally published.
The fixture must be clearly marked historical/test content unless it has separately verified facts.

Focused tests: `apps/api/src/projects/production-publishing.test.ts` verifies manifest and selection
constraints; `apps/runtime-cli/src/github-trending-recipe.test.ts` verifies explicit local directory
grants and rejects outside-root/symlink inputs. These run in the regular workspace test command.

2026-11-04 verified result: full browser start -> real render/upload -> preview and final playback ->
reject/approve -> browser rebuild of an existing draft package passed. Final media: approximately
83.97 s, 1440x1920, 30 fps, H.264 video and AAC audio. Preview was excluded in every package;
unapproved/rejected media produced draft packages, and explicit approval produced a ready package
containing exactly one final asset. Invalid version, dry-run/incomplete completion and fake MP4
uploads were rejected. Existing P0.2 work-production smoke also passed after these changes.


## Two-platform Manual Handoff Acceptance

`MAXSOCIAL_HANDOFF_TEST_VIDEO=/absolute/real-p03-final.mp4 pnpm smoke:manual-handoff` verifies the
approved-work -> two-platform handoff chain through real API and Chromium. See
[Manual Publish Handoff](../02-domain/manual-publish-handoff.md) for the input, state model and gates.
A real previously rendered file is imported/uploaded/approved; no new render or actual platform post
is claimed. Clipboard content and downloaded checksum must match the package. External native pages
are intercepted and replaced locally. All evidence is explicitly simulated in a test workspace.

Acceptance includes one success + one waiting, one success + one failure, explicit retry + two
reported successes, independent receipt persistence, required-platform coverage, list/inventory
agreement, duplicate/invalid-target atomicity, missing-evidence/permission rejection and blocking
external delivery for manual jobs. Shared release tests also cover a cancelled or missing required
target and evidence missing on an otherwise successful manual job.

## P0.5 Runtime Reliability — 2026-11-04

已交付任务租约与独立心跳、取消确认、过期 run fencing、交付日志恢复、幂等重试及任务/产物血缘。验收使用真实进程与视频文件，未对外发布。协议、限制和故障测试见 [Runtime Recovery](../02-domain/runtime-recovery.md)。

## P0 single-work acceptance

Run `MAXSOCIAL_RECIPE_TEST_PROJECT=/absolute/prepared-v2-project pnpm smoke:p0-e2e` to verify production → committed-upload response loss → separate-process checkpoint recovery → asset review → two-platform manual handoff on one work. It uses real rendering and locally intercepted native entries, with simulated release evidence only. The stage ledger and limitations are in [P0 Full-Chain Acceptance](p0-e2e-acceptance.md). Separate slice smokes remain diagnostic checks; they do not substitute for this chain.

## P1 batch / queue acceptance

`pnpm smoke:production-batches` checks atomic enrollment, confirmation, workspace isolation, revision/idempotency and retry races. `MAXSOCIAL_RECIPE_TEST_PROJECT=/absolute/prepared-v2-project pnpm smoke:p1-e2e` runs two real episode productions from a confirmed series, offline batch queue, default snapshots, lost-upload-response recovery, approval and two-platform manual handoff on both works. One completed work cannot complete the batch. See [P1 Batch Acceptance](p1-batch-acceptance.md). No live publishing is performed.

## P1 metric/review feedback acceptance

`MAXSOCIAL_FEEDBACK_TEST_VIDEO=/absolute/real.mp4 pnpm smoke:feedback-contract` validates frozen evidence, correction/coverage semantics, RBAC, request idempotency and confirmation. `MAXSOCIAL_RECIPE_TEST_PROJECT=/absolute/prepared-v2-project MAXSOCIAL_FEEDBACK_TEST_VIDEO=/absolute/real.mp4 pnpm smoke:feedback-e2e` follows source metrics through review, topic/new-series proposals, confirmation, two real productions, checkpoint recovery, approval and simulated handoff. `pnpm smoke:feedback-ui` then checks browser metric entry, read interruption and explicit review revision against the passed test workspace. No external publishing. See [P1 Feedback Acceptance](p1-feedback-acceptance.md).

## Prepared-project preflight

`MAXSOCIAL_PREPARATION_EPISODE_A=/absolute/episode-a MAXSOCIAL_PREPARATION_EPISODE_B=/absolute/episode-b pnpm smoke:preparation-preflight` checks grouped preparation failures in the work UI, server/batch gates, expiry and work/Runtime binding, post-check changes, and two real renders. It uses isolated copies of complete inputs, no paid generation and no publishing. See [Preparation Preflight Acceptance](preparation-preflight-acceptance.md). Existing recipe/recovery smokes now inspect complete fixtures before dispatch; offline recovery must retain the inspected Runtime identity.

## Queue mixed-state operations

`MAXSOCIAL_QUEUE_EPISODE_A=/absolute/episode-a MAXSOCIAL_QUEUE_EPISODE_B=/absolute/episode-b pnpm smoke:queue-operations` checks real bulk inspections, explicit eligible-only confirmation with exclusion reasons, stale selection rejection, cancellation and restart, and transport-loss checkpoint recovery. Two real renders only; no generation or publishing. See [Queue Operations Acceptance](queue-operations-acceptance.md).

## Current-version review and package

`MAXSOCIAL_REVIEW_EPISODE_A=/absolute/episode-a MAXSOCIAL_REVIEW_EPISODE_B=/absolute/episode-b MAXSOCIAL_REVIEW_VIDEO_A=/absolute/a.mp4 MAXSOCIAL_REVIEW_VIDEO_B=/absolute/b.mp4 pnpm smoke:work-review` imports two existing real media files, exercises explicit current-version review and package preparation, and actually renders one replacement production. It verifies stale copy/package/media fencing, role boundaries, rejection, read recovery and zero publish jobs. See [Work Review Acceptance](work-review-acceptance.md).

## P1 same-cohort full-chain acceptance

`MAXSOCIAL_P1_EPISODE_A=/absolute/episode-a MAXSOCIAL_P1_EPISODE_B=/absolute/episode-b pnpm smoke:p1-chain` follows the same two real prepared projects from mixed bulk preflight through eligible-only batches, cancellation/restart/checkpoint recovery, exact-version individual review and four manual handoff targets. Two real renders, actual clipboard/download verification and locally intercepted native entries; no actual publishing or fabricated successful receipts. Queue and batches remain incomplete. See [P1 Full-Chain Acceptance](p1-full-chain-acceptance.md).

## Offline handoff and service restart

After a passed P1 same-cohort run, `pnpm smoke:offline-handoff before` exports both current packages through the UI, checks independent extraction and integrity, records a persistence baseline, and temporarily hides original Runtime copies. Restart this repository’s API/Web only after checking listener ownership and port availability; `pnpm smoke:offline-handoff after` checks new process IDs, unchanged queue/review/lineage, old/new export downloads, final byte checksums and a fresh idle Runtime process, then restores the hidden copies. No publishing. See [Offline Handoff Acceptance](offline-handoff-acceptance.md).

## Database + server artifact recovery

`pnpm backup:store create /absolute/new-backup` creates a snapshot-consistent public-schema dump and all referenced managed bytes; `verify` and `restore` require the separately preserved manifest hash. Restore requires a new empty database and artifact directory. After an actual independent restore, `pnpm smoke:backup-recovery` compares the same real P1 works, queues, review/version/audit and task lineage, checks eight existing offline exports and real browser downloads against the recovered API, makes fresh exports and checks an idle Runtime. No publishing, no automatic Worker start. See [Backup Restore Acceptance](backup-restore-acceptance.md) for setup and retained evidence.

## Reproducible local candidate — 2026-11-05

Use `pnpm db:generate`, `db:deploy`, `db:status`, `db:check-schema`, then `check:static` from a frozen-lockfile install. `start:local` starts compiled API + production Web with port/send guards; `check:core` loads root configuration. `smoke:p1-chain` performs real two-project production/recovery/review/handoff and `smoke:candidate` checks startup guards, compiled Worker health and independently verified offline exports. See [Local Candidate Runbook](local-candidate.md).

## Real-work operator/content trial — 2026-11-05

`review-pilot-content.py` verifies frozen sources/SRT and stages date-labelled engineering copies. Against the retained candidate cohort, `pnpm smoke:operator-trial` exercises real in-work copy edits, stale-save preservation, explicit replacement production, re-review and downloaded offline exports, with logged UI actions and no direct DB writes. `review-render-output.py` checks actual new MP4 frames and local full-audio ASR. This is a stateful assistant-driven trial, not an independent human usability study; see [Operator Trial Acceptance](operator-trial-acceptance.md) for setup, limitations and preserved outputs.
