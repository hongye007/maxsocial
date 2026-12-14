# MaxSocial Roadmap

> **Status: Superseded (2026-11-15).** Kept as delivery history. The current product and system
> design is [creation-system.md](creation-system.md) together with
> [current-state-and-productivity-plan.md](current-state-and-productivity-plan.md). Where this document conflicts with them or with the
> code, they win.

## Roadmap Rule

Every phase must preserve the same product loop:

```text
Topic -> Content Project -> Variants -> Review -> Publish -> Metrics -> Next Topic
```

If a new feature does not strengthen this loop, it should wait.

## Current Status Correction

Implementation no longer follows the original phases sequentially. Parts of publishing
reliability, media Runtime, AI console, analytics feedback, local agents, and the macOS desktop shell
already exist. This is useful infrastructure, but it created capability islands before the main
operator flow was finished.

The active program is therefore a vertical integration pass, not another horizontal expansion:

```text
Trend or agent conversation
-> ContentProject
-> production recipe
-> Runtime task
-> reviewed artifacts
-> publish package
-> platform jobs
-> release evidence
-> archive and feedback
```

See [Current State And Productivity Plan](current-state-and-productivity-plan.md) for the current
capability matrix, gap analysis, delivery slices, and acceptance criteria. Until its P0 slices are
complete, later phase additions should be treated as deferred even if their supporting code exists.

## Current Delivery Scope

Validate the core workflow with one operator using the default workspace, from topic selection
through content creation, review, and a publish package or publish job. Workspace creation and
switching are deferred in the product interface.

- Defer collaboration between multiple human workspace members.
- Defer DuoAgent.
- Defer virtual team setup and role-based coordination.

These items are outside the current delivery and acceptance scope. The original MVP plan,
backlog, and phase descriptions below retain their historical scope. Existing membership and
permission checks still apply.

## Phase 0: Product Blueprint

Goal: lock the product direction before implementation.

Deliverables:

- Product plan
- Architecture plan
- Data model plan
- Postiz reference strategy
- Agent runtime strategy
- UI implementation strategy for future Figma/OpenDesign replacement
- MVP plan
- Testing and smoke strategy

Exit criteria:

- Product is named MaxSocial.
- MaxPost is defined as the publishing module.
- MVP scope is frozen.
- Post-MVP phases are documented.
- Core smoke path is documented.
- Multica-style agent runtime is positioned as post-MVP optional infrastructure.
- UI implementation boundaries are documented before frontend coding starts.

## Phase 1: Commercial MVP

Goal: prove the core content operation loop with minimal automation.

Must include:

- Workspace
- Basic user/session flow
- Workspace members and roles
- Channels
- Virtual team configuration
- Inspiration library
- Trend radar lite
- Topic recommendations
- Topic library
- Content project
- Multi-platform variants
- AI draft generation through configurable provider abstraction
- Controlled virtual team actions through API-based AI providers
- Editor and version history
- Publish package
- Basic scheduled publish job model
- Audit events for important actions
- In-app notifications for core workflow events
- Notification email preference, digest routing preview, and no-op delivery queue without real email sending
- Notification delivery provider registry and digest worker metadata without external email sending

First supported platform strategy:

- Telegram or another stable official API platform for automatic publishing.
- Other platforms can start as publish packages.

Exit criteria:

- A user can complete the full topic-to-publish-package loop.
- Owners/admins can add registered workspace members, update roles, and disable access.
- A user can create a topic manually or from a recommendation.
- Recommendation can retrieve popular examples and suggest usable topic candidates.
- One stable platform can publish automatically or through a controlled adapter.
- Core records are workspace-scoped.
- AI provider usage is visible enough to debug model, prompt, and cost.
- Content variants have an explicit review gate before publish package creation.
- Virtual team actions are traceable without requiring a local CLI runtime.
- Smoke test covers the full happy path.
- Core workflow failures create visible notifications.
- Users can preview email and digest routing decisions and inspect no-op delivery jobs before real delivery infrastructure is added.
- Operators can see which notification delivery provider is active and whether digest processing is ready.
- Operators can configure SMTP delivery readiness in dry-run mode before real external email sending is enabled.

## Phase 2: Publishing Reliability

Goal: make MaxPost a reliable publishing module.

Add:

- More platform providers
- Token refresh and account status checks
- Provider-specific validation
- Retry and failure handling
- Calendar view
- Release URL and external ID tracking
- Manual publish assistance for restricted platforms
- Notification events for publishing success, failure, and reconnect-required states

Current completed reliability slices:

- Scheduled publish jobs can be rescheduled.
- Scheduled publish jobs can be cancelled.
- Both actions preserve the job record and emit audit/notification events.
- Failed publish jobs can create a retry job without overwriting failure history.
- Published and failed jobs can track release URL and external platform ID.
- Retry and release tracking emit audit/notification events.
- Publish jobs can store manual handoff notes and checklists.
- The API and UI expose a 30-day publishing calendar summary.
- Publish jobs expose lightweight diagnostics with checks, recommendations, audit events, and notifications.
- Publish package readiness now respects the Review gate: selected variants must be approved before the package can become ready.
- Publishing channel health exposes manual-ready, reconnect-required, disabled, and attention states from existing channel/job records.
- Publishing adapter readiness exposes provider dry-run, token refresh readiness, external delivery readiness, and workspace-specific blockers without performing real external delivery.
- Publishing provider preflight records task-level package payload, token refresh, external delivery readiness, and provider runbook metadata before any real platform call.
- Channel provider registry includes a broader Postiz-inspired provider batch for Instagram, Facebook, Facebook Page, Threads, LinkedIn, LinkedIn Page, Reddit, Mastodon, Bluesky, Pinterest, TikTok, WordPress, Medium, Google Business Profile, Dribbble, Slack, Discord, Lemmy, Farcaster, Warpcast, Nostr, VK, DEV.to, Hashnode, Whop, Kick, MeWe, Twitch, Listmonk, Skool, and Moltbook without copying Postiz source.
- Channel provider catalog metadata records content types, publishing surfaces, asset requirements, limits, handoff checklist, and rollout stage for the first broad provider surface.
- Instagram, Threads, Reddit, Mastodon, Bluesky, Pinterest, TikTok, Google Business Profile, Dribbble, VK, DEV.to, Hashnode, and Listmonk have been promoted from catalog/manual-package support to controlled dry-run adapter boundaries.
- Postiz-style provider identifier aliases are accepted at channel creation so `gmb`, `twitter`, `facebook_pages`, `linkedin_company`, `instagram_standalone`, and `dev.to` can map to MaxSocial canonical platform IDs.
- Slack and Discord have been promoted from catalog-only support to controlled incoming-webhook dry-run adapters with env-reference credential posture, mock-success rehearsal, and real-send rollout gates.
- Channel credentials expose redacted posture and local refresh-boundary results, keeping real remote credential checks deferred.
- Publishing validation and package generation use a platform rule matrix so the broader provider batch gets useful manual handoff guidance before API delivery is enabled.
- Connected automatic publish jobs can run a controlled external delivery dry-run that records adapter provider, dry-run external ID, release URL, audit, and notification.
- Telegram non-dry-run delivery fails safely until a reviewed real Telegram adapter is active, preventing false published states.
- Telegram delivery now has a mockable adapter result contract with provider request preview metadata and no plaintext credential exposure.
- Telegram delivery readiness checks redacted credential posture plus a `telegramBotTokenEnv` reference before real external sending can be enabled.
- Telegram has a guarded Bot API `sendMessage` function shell; real network delivery requires `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true`.
- Telegram provider responses are now classified with retry-safe metadata, so skipped, mocked, delivered, rate-limited, validation, credential, and provider-unavailable paths can be handled consistently by jobs, audit, and future queues.
- Slack and Discord incoming webhook responses use the same provider response classification contract, including rollout-disabled, mock-delivered, rate-limited, validation, credential, and provider-unavailable paths.
- External delivery request previews include Postiz-style provider payload plans for the broad channel batch, covering payload kind, endpoint hint, required fields, optional fields, media policy, preview byte sizes, and rollout notes before real provider calls are enabled.
- Representative article and campaign providers, DEV.to and Listmonk, now exercise the same connected channel -> provider preflight -> controlled external delivery dry-run contract as Medium, proving the broader Postiz-inspired batch is functional without adding a provider matrix.
- Publishing-side channel work should keep following this Postiz-inspired contract-first approach: bring provider batches in as MaxSocial-native registry metadata, setup schema, payload plans, preflight, dry-run delivery, and rollout gates before any copied/live provider implementation. Representative smoke protects provider families; avoid a platform-by-platform matrix while the MVP loop is still moving.
- Channel provider entries now expose implementation contract metadata with provider family, phase, status, next action, and smoke strategy. This keeps broad Postiz-style provider coverage staged and inspectable instead of turning it into an unbounded automation list.
- A provider execution queue is now derived from the registry and exposed to the Channels page, ordering real rollout candidates, controlled dry-run adapters, and manual boundaries with next milestones, blockers, and smoke strategy.
- Publishing provider preflight runbooks now embed the provider execution-plan item, so queue status is visible inside the publish job readiness gate before controlled dry-run or live rollout.
- External delivery request previews now preserve the same execution-plan metadata through dry-run and safe-skip results, keeping audit/debug output aligned with staged rollout decisions.
- Publish job diagnostics now surface provider request, provider response, implementation contract, and execution-plan context from external delivery audit events, so broad Postiz-inspired provider coverage remains diagnosable without copying provider source or adding a platform matrix.
- Failed external-delivery jobs now create provider-aware retry jobs that preserve the original channel/provider and require another preflight/external-delivery pass, avoiding false published states during real rollout recovery.
- Workspace real-delivery rollout readiness now summarizes Telegram, Slack, and Discord gate state, env-reference posture, channel blockers, and runbook steps without exposing plaintext secrets or making provider calls.
- The Publishing workbench exposes this rollout readiness beside adapter readiness so operators can see production gates and blockers before enabling real external delivery.
- A provider rollout runbook and `.env.example` gates now document how Telegram, Slack, and Discord move from dry-run/mock-success to one-provider-at-a-time reviewed real delivery.
- Token-refresh providers require configured redacted channel credentials before preflight readiness and update credential refresh metadata during external delivery dry-run.

Notification reliability now includes:

- SMTP delivery provider settings with redacted secret posture and dry-run processing.
- No-op remains the default provider until a workspace explicitly enables SMTP.
- Provider testing and delivery processing record audit events without storing plaintext secrets.
- Worker one-shot and interval scheduler modes can process delivery jobs through the existing API boundary.
- SMTP non-dry-run delivery is safely skipped until a reviewed real external SMTP adapter is active, preventing false delivered states.
- SMTP now has a guarded real-send adapter shell that can send queued email only when `MAXSOCIAL_SMTP_REAL_SEND_ENABLED=true` and SMTP env values are present; smoke keeps this path network-disabled and checks request preview metadata.
- SMTP real-send readiness is visible through the API and Notifications page, including dry-run state, rollout gate, env-reference booleans, blockers, and runbook steps without exposing SMTP secrets.
- Notification delivery diagnostics expose provider state, processing checks, recommended actions, and timeline for delivery jobs so skipped/failed email paths are explainable before production rollout.
- Skipped or failed notification deliveries can create pending retry jobs with metadata lineage and audit events, preserving the original delivery record for investigation.
- Notification delivery provider responses are classified with retry-safe metadata so no-op, SMTP dry-run, rollout-disabled, misconfigured, validation, delivered, and provider-error paths can be diagnosed consistently.
- SMTP rollout readiness now includes hosted scheduler monitoring through the notification delivery processing audit trail, exposing last processor run, recency, queue counts, and worker runbook steps without storing extra secrets.
- SMTP provider callback events can now record delivered, bounced, complained, deferred, and provider-error outcomes on delivery jobs, updating diagnostics and audit history without exposing provider secrets.
- Email suppression caused by SMTP bounce/complaint events can now be cleared by owner/admin/operator users after mailbox recovery, with previous suppression metadata retained in audit events and routing restored for future notifications.

Still deferred:

- SMTP production rollout with live credentials and provider-specific operational runbooks. Generic bounce/complaint suppression and operator clear are implemented; provider-specific webhook signature verification and provider-native unblock workflows remain deferred.
- Real Telegram, Slack, and Discord external delivery production rollout with live credentials, hosted operations, monitored enablement, real remote provider token refresh execution, and remote credential checks.
- Additional external delivery integrations that call real platform APIs, rolled out one provider at a time.
- Scheduled source monitor automation and crawling remain deferred. The first implemented boundary is manual run-once source monitors that create reviewable inspiration items only, with audit/permission checks and no automatic publish path.

Exit criteria:

- Provider behavior is consistent across platforms.
- Failed publish jobs are diagnosable.
- Manual and automatic publish paths share validation and audit.

## Phase 3: Media Studio

Goal: produce low-cost reusable media assets.

Add:

- Cover templates
- Image card templates
- TTS
- Captions
- HyperFrames rendering
- Remotion rendering
- FFmpeg processing
- Render job status and output storage

Exit criteria:

- A content project can produce at least one usable visual or video asset.
- Rendering has predictable cost and failure states.
- Expensive AI video is optional, not the main path.

## Phase 4: AI Console And Cost Control

Goal: make AI usage configurable, observable, and commercially controllable.

Current completed slices:

- Expose workspace-level AI task run history.
- Show recent AI runs in the project workbench context panel.
- Add an AI Console page for provider state, model catalog, prompt versions, recent runs, and cost summary.
- Support MVP provider enable/disable control before real secret storage and routing.
- Support provider default model selection and deterministic local health checks.
- Support provider-level daily run limits and monthly cost limits, enforced before variant generation.
- Support redacted provider secret posture metadata without storing plaintext secrets.
- Support workspace provider routes for variant generation.
- Record task-run cost ledger entries tied to provider, model, capability, and route context.
- OpenAI and Anthropic now appear as staged provider candidates with readiness checks for enabled state, supported model, redacted secret posture, env availability, route state, health state, and live-invocation rollout blockers without storing or exposing provider secrets.
- AI Console surfaces provider readiness so operators can prepare production credentials while keeping deterministic test generation routed until a real provider rollout is reviewed.
- OpenAI has a guarded Responses API invocation shell for variant generation, but real network invocation requires `MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED=true` plus `MAXSOCIAL_OPENAI_API_KEY`; disabled or missing gates create explicit failed task-run evidence instead of silent fallback.
- Anthropic has a guarded Messages API invocation shell for variant generation, but real network invocation requires `MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED=true` plus `MAXSOCIAL_ANTHROPIC_API_KEY`; disabled or missing gates follow the same explicit failed task-run behavior.
- Failed AI task runs now expose diagnostics with checks, rollout/provider recommendations, and audit timeline so staged provider failures can be investigated without exposing provider secrets.
- Failed AI task runs can now be retried after a route/provider fix by replaying the original variant-generation input through the current provider route, preserving the original failed run and writing retry lineage audit.
- Prompt templates can be versioned through a controlled append-only API and AI Console UI. New versions require owner/admin access, can check the current base version to prevent stale edits, create audit events, and variant generation uses the latest `variant_generation` prompt version.
- Covered by `pnpm smoke:ai-console` and the current `pnpm smoke:baseline` execution gate.

Still deferred:

- Real provider secret value storage and rotation flow.
- Real provider health checks that verify remote credentials.
- Remote credential verification, provider response classification for AI vendors, prompt version diff/approval/rollback workflows, and vendor cost reconciliation.
- Cost ledger beyond task-run generated entries, including invoices and vendor reconciliation.

Add:

- Provider settings beyond enabled state
- Model/capability catalog with default model selection
- Prompt template version governance beyond the basic append-only editor
- Default model per capability
- Generation history
- Cost logs
- Usage limits
- Provider health checks

Exit criteria:

- Operators can see which model produced which output.
- Provider secrets are protected and redacted.
- Missing or broken model routes fail with actionable errors.

## Phase 5: Analytics Loop

Goal: turn published content into future content decisions.

Current completed slices:

- Manual publish metric snapshots can be recorded for terminal jobs after release tracking is present.
- Publishing exposes recent snapshots and a latest-snapshot-per-job summary for impressions, engagements, clicks, shares, comments, saves, and engagement rate.
- The Publishing page shows the first manual metrics panel without requiring real platform analytics APIs.
- Publishing metrics summary now includes published variant comparisons by platform/channel, derived from publish-package items and latest manual snapshots.
- Trend Radar now exposes topic performance derived from manual metric snapshots and turns topic signals into next-topic recommendation seeds.
- Trend Radar now exposes a 7-day weekly review summary with totals, engagement rate, winning/attention topics, and recommended next actions.
- Recommendation runs can now consume weekly review feedback seeds so performance actions directly influence the next candidate batch.
- Trend Radar now exposes platform and channel performance from the same manual metric snapshot boundary so distribution fit can inform planning.
- Trend Radar now turns distribution performance into channel-specific style and posting-time experiments, and recommendation runs can consume those experiment actions as the next planning seed.

Add:

- Metric snapshots
- Manual metric entry where APIs are unavailable
- Topic performance view
- Weekly review inputs for recommendation runs
- Inspiration library and analytics-driven recommendations

Exit criteria:

- Published variants can be compared across platforms through manual snapshot-derived metrics.
- Data influences the next planning cycle.

## Phase 5.5: Source And Automation Layer

Goal: add source monitors and provider-specific automations only after the core content loop is reliable.

Add:

- Content source monitors.
- RSS or URL source ingestion.
- Channel automation actions.
- Post-publish actions.
- Media provider integrations.

Exit criteria:

- Automations run through controlled workflows.
- Users can inspect and disable every automation.
- Automations do not bypass review, validation, or audit.

## Phase 6: Agent Team

Goal: add role-based agents after the deterministic workflow works.

Add:

- Agent task model
- Agent run progress events
- Agent capability registry
- Chief editor agent
- Copywriter agent
- Visual agent
- Video agent
- Operations agent
- Compliance agent
- Data analyst agent
- Optional managed runtime providers
- Optional local desktop runtime inspired by Multica
- Optional Codex/Claude/OpenCode CLI providers
- MCP exposure for controlled external automation

Exit criteria:

- Agents call controlled tools.
- Agents do not bypass validation, permissions, audit, or confirmations.
- High-risk actions remain confirmable.
- CLI runtimes are optional and never required for core SaaS workflows.

## Phase 7: Commercial Scale

Goal: harden the product for paid users and teams.

Add:

- Billing
- Plans
- Quotas
- Credit ledger
- Seat limits
- API keys
- Webhooks
- Admin settings
- Audit retention
- Notification retention, delivery, and routing
- Real external email provider credentials and production scheduled digest operations
- Self-hosting and cloud deployment paths

Exit criteria:

- Usage is enforceable by backend entitlements.
- Costs and quotas are visible.
- Deployment and operations are repeatable.
