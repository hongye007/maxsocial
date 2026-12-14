# MaxSocial MVP Backlog

> **Status: Superseded (2026-11-15).** Kept as delivery history. The current product and system
> design is [creation-system.md](creation-system.md) together with
> [current-state-and-productivity-plan.md](current-state-and-productivity-plan.md). Where this document conflicts with them or with the
> code, they win.

## Purpose

This backlog converts the MVP plan into executable delivery slices.

The rule is:

```text
Each slice must move the product closer to the core loop.
Do not add broad platform, agent, media, analytics, or billing work before the loop works.
```

Core loop:

```text
Workspace
-> Channel and virtual team
-> Trend radar / inspiration
-> Topic
-> Content project
-> Platform variants
-> Review and validation
-> Publish package or publish job
-> Audit and notifications
```

## Current Execution Focus

Status: integration and productivity closure

The product now has agent chat, local Runtime execution, trend discovery, project-bound media tasks,
artifact import, publishing packages, manual platform jobs, and archive support. These capabilities
were implemented across several roadmap phases, but the operator still performs too much manual
handoff between them.

The current source of truth is
[Current State And Productivity Plan](current-state-and-productivity-plan.md).

Current P0 integration acceptance: the single-work real-render/recovery/review/two-platform manual-handoff chain is verified with simulated evidence only. See [P0 full-chain acceptance](../04-quality/p0-e2e-acceptance.md). No live external publishing has been performed.

Historical initial 2026-11-04 baseline: workspace typecheck and existing tests passed; online smoke and real publishing remain unverified. Release success now requires every non-cancelled job in the current package to publish. Retry supersession and target-platform coverage remain open gates; see the verified baseline in the current-state plan.

Current delivery order:

1. One-click intake from trend, inspiration, agent conversation, or manual idea into a work.
2. A single work-detail production console with linked conversation, stage actions, Runtime tasks,
   artifacts, package, and platform jobs.
3. A versioned production-recipe and structured artifact-manifest contract, starting with the
   existing GitHub Trending video workflow.
4. A compact manual/controlled publish handoff with per-platform status and release evidence.
5. Long-task lease renewal, interruption recovery, cancellation, and safe retry.

Do not expand provider catalogs, agent templates, or top-level pages until this vertical path is
repeatable and measurably reduces manual work.

Completed slice:

- P1 evidence feedback: latest eligible metric observations → immutable review/human decisions → topic and new-series proposals → explicit confirmation → existing batch queue and production/review/handoff. Includes source metric/decision lineage through produced assets. See [Feedback Loop](../02-domain/performance-feedback-loop.md) and [Feedback acceptance](../04-quality/p1-feedback-acceptance.md); no live posting.

- P1 batch throughput: confirmed works/series → revisioned recipe defaults → atomic batch queue → existing review/handoff/recovery. Queue completion follows every work and required platform, not render termination. See [Batch Production](../02-domain/batch-production-queue.md) and [P1 acceptance](../04-quality/p1-batch-acceptance.md); no live posting.

- Two-platform manual publishing handoff (P0.4 first verified path, 2026-11-04).
- Work detail exposes exact platform copy, approved final downloads, native account entry, independent manual tasks and audited release evidence.
- Missing target coverage and partial success remain incomplete across detail/list/inventory; manual tasks cannot invoke adapters. Browser smoke uses real P0.3 media and explicitly simulated evidence, with all external navigation intercepted.

- Versioned GitHub Trending V2 production recipe and artifact review (P0.3 first real integration, 2026-11-04).
- Prepared project -> actual Skill validator/builder -> delivery render -> authenticated multi-artifact upload -> preview/final review -> approved-final-only package passed the real browser/Runtime smoke.
- No paid synthesis or external publishing; research/TTS preparation, non-video final roles and legacy classification remain separate work.

- Work-detail production dispatch slice (P0.2 first verified increment, 2026-11-04).
- Work detail now preflights Runtime freshness/capability/provider, dispatches project-bound production tasks and refreshes task progress/events/artifacts automatically.
- Server-side recheck, transactional duplicate-start rejection, archive/RBAC gates and explicit dry-run messaging are covered by `pnpm smoke:work-production`; recipe and artifact approval remain P0.3.

- One-click trend/inspiration intake slice (P0.1 first version).
- GitHub Trending and social trend rows can import or reuse a workspace-scoped `InspirationItem` and create a source-linked `Topic` + `ContentProject` without copying context.
- The created work preserves source URL, platform, title, and inspiration lineage, opens in Works, and starts at the `brief` stage with the `reach` goal by default.
- API smoke verifies the transaction path and workspace permission boundary. The next increment is the confirmation step for agent, series, goal, platforms, and deadline.

- Social trend discovery slice.
- Trend Radar exposes TL1 social velocity data as a native workspace view with time, follower, repeat-hot-author, quick-preset, status summary, pagination, and 30-second refresh controls.
- Ranked X posts preserve source metrics and can be explicitly saved as deduplicated, audited inspiration items before entering recommendations; no trend item is auto-promoted or auto-published.

- GitHub Trending discovery slice.
- Trend Radar combines current GitHub Trending rankings with TL1 history and Chinese project analysis, while exposing per-source degradation instead of failing the whole page.
- Operators can search, filter by language or AI relevance, switch daily/weekly/monthly periods, inspect historical dates, and explicitly save a repository as a workspace inspiration item.
- GitHub imports are deduplicated by repository URL, preserve ranking metrics and source provenance, enforce workspace roles, and create an audit event before entering the recommendation flow.

- Content rhythm operations slice.
- Workspace strategy persists positioning, audience promise, cadence, inventory target, and reach/trust/identity mix.
- Series and two-week proposals are real workspace-scoped records; explicit confirmation creates selected Topics and ContentProjects.
- Works exposes inventory coverage, goal/series filters, strategy and series drawers, and agent-attributed planning.
- Weekly publish metrics produce test/amplify/stabilize actions, and measured published works can be expanded into audited series.
- Content rhythm and Web publishing smoke cover validation, RBAC, confirmation, feedback, and seriesization gates.

- Workspace/company basics in Settings.
- Owner/admin can update the workspace name.
- Workspace update creates an audit event.
- Settings UI updates without leaving the page.
- Smoke coverage verifies the API contract.
- Workspace member boundary in Settings.
- Owner/admin can add registered users, update roles, and disable members.
- Member changes create audit events and invited users receive an in-app notification.
- Smoke coverage verifies member management and permission rejection.
- Channel detail management polish.
- Channel list can select a channel and edit account identity/status in place.
- Channel detail keeps credential posture, publishing mode, and virtual-team assignment visible.
- Channel creation/detail now use provider setup schema for destination IDs, webhook env references, native handoff URLs, and other non-secret settings.
- Smoke coverage verifies detail update persistence and audit visibility.
- Recommendation result to topic/project shortcuts in the product UI.
- Trend Radar candidates can create a Topic or create a Content Project through the product UI.
- The shortcut preserves the existing Topic -> Project boundary instead of inventing a separate flow.
- Smoke coverage verifies candidate -> topic -> project creation.
- Content variant review gate slice.
- Project variants can move from editing/draft into ready-for-review and then approved through explicit API/UI actions.
- Approving every variant moves the Content Project to approved, preserving the Topic -> Project -> Variant -> Review boundary before publishing.
- Review actions create audit events and in-app notifications, and smoke verifies outsider rejection.
- Publish package review readiness slice.
- Publish package creation now keeps packages in draft unless every selected variant is approved.
- Package checklist exposes the review blocker so operators can resolve approval before scheduling or running provider delivery.
- Core and publishing smoke paths approve variants before expecting ready packages, preserving `Review -> Publish` as a real product boundary.
- Notifications surface for core workflow events.
- App shell exposes a notifications entry and unread count.
- Notifications page lists recent workspace events and supports mark-one/all-as-read.
- Smoke coverage verifies unread count, read state, and outsider rejection.
- Notification email preference and digest routing preview slice.
- Users can store workspace-scoped email and weekly digest preferences.
- The API exposes routing preview for critical, success, failure, and review workflow events without sending email yet.
- Smoke coverage verifies preference defaults, updates, routing preview, audit visibility, and outsider rejection.
- Notification delivery queue slice.
- Routed notifications create persisted no-op email delivery jobs when email preferences allow it.
- The delivery processor can enqueue weekly digest jobs from recent notifications and mark pending jobs delivered through a no-op provider.
- Notifications page exposes the recent delivery queue without introducing a real email provider.
- Smoke coverage verifies pending email jobs, weekly digest enqueueing, no-op processing, role rejection, audit visibility, and outsider rejection.
- Notification provider abstraction and digest worker readiness slice.
- The API exposes the current delivery provider registry with no-op provider status, supported channels, external-delivery boundary, and digest worker readiness.
- Weekly digest jobs persist digest window, subject, preview text, and notification summaries before the provider marks them delivered.
- The Notifications page shows provider readiness above the delivery queue.
- Smoke coverage verifies provider registry visibility, digest summary, provider metadata, and outsider rejection.
- AI console provider settings, model catalog, prompt versions, and cost summary.
- AI Console page exposes workspace provider state, model capability catalog, prompt versions, recent runs, and total cost.
- Provider settings support MVP enable/disable control before real secret storage and routing.
- Smoke coverage verifies summary, provider settings, prompt versions, model catalog, cost totals, and permission rejection.
- AI console provider control plane second slice.
- Provider settings support default model selection and deterministic local health checks.
- Provider health checks create audit events and keep real credential verification/routing deferred.
- Smoke coverage verifies default model validation, health status changes, audit visibility, and permission rejection.
- AI console usage limit slice.
- Provider settings support optional daily run limits and monthly cost limits.
- Variant generation enforces provider usage limits before creating a new AI task run.
- Smoke coverage verifies limit persistence, generation blocking, audit visibility, and permission rejection.
- AI provider secret metadata slice.
- Provider settings expose redacted secret posture: not configured, configured, or rotation required.
- Secret metadata stores only status, label, and last-updated time; no plaintext provider secret is accepted or returned.
- Smoke coverage verifies configured, rotation-required, cleared, audit, and permission paths.
- AI provider routing and cost ledger slice.
- Variant generation resolves a workspace capability route before selecting provider/model.
- AI Console exposes provider routes and task-run cost ledger entries.
- Completed AI task runs create cost ledger rows tied to provider, model, capability, and project context.
- Smoke coverage verifies route visibility, route model update, routed generation, cost ledger rows, audit visibility, and permission rejection.
- AI provider production-readiness slice.
- AI Console now initializes staged OpenAI and Anthropic provider candidates alongside the deterministic MVP provider.
- The API exposes provider readiness with enabled state, model support, redacted secret posture, env reference availability, route state, health state, and live-invocation rollout blockers without returning secret values.
- External provider routes are accepted for setup but blocked from content generation until a reviewed real invocation adapter is active, preventing false OpenAI/Anthropic generation claims.
- Smoke coverage verifies readiness blockers, no env value leakage, staged route blocking, and route restoration to deterministic generation.
- OpenAI real-invocation adapter shell slice.
- OpenAI variant generation can now call the Responses API only when the provider route is selected, the provider is enabled, `MAXSOCIAL_OPENAI_API_KEY` exists in the API environment, and `MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED=true`.
- When the gate is disabled or credentials are missing, generation fails explicitly and records the failed AI task run instead of falling back to deterministic drafts or pretending the provider completed.
- Smoke keeps the external path network-disabled by routing to a disabled staged provider, proving staged provider routes cannot silently call or spoof live AI output.
- Anthropic real-invocation adapter shell slice.
- Anthropic variant generation can now call the Messages API only when the provider route is selected, the provider is enabled, `MAXSOCIAL_ANTHROPIC_API_KEY` exists in the API environment, and `MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED=true`.
- Anthropic shares the same explicit-failure behavior as OpenAI when the gate or credentials are not ready, keeping AI task run history honest before a reviewed rollout.
- Smoke verifies staged Anthropic routing is blocked before live invocation without requiring provider network access.
- AI prompt template version editing slice.
- AI Console now exposes a controlled append-only prompt version API for workspace prompt templates.
- Owner/admin users can create the next prompt version with an optional base-version guard; stale base versions are rejected to avoid accidental overwrites.
- Variant generation now uses the latest `variant_generation` prompt version, while old task runs keep their original prompt reference for auditability.
- Smoke coverage verifies v2 creation, stale base-version rejection, generation with the latest prompt, audit visibility, and outsider rejection.
- AI prompt template editor UI slice.
- AI Console now surfaces an inline prompt version editor beside the prompt history, using existing form/list primitives and preserving the dense workbench layout.
- The editor is visible to owner/admin users, shows the latest base version, creates the next append-only version, and keeps viewer/operator users on read-only prompt history.
- Web smoke verifies the AI Console route and prompt editing dependency without adding a browser interaction matrix.
- AI task run diagnostics slice.
- Failed AI task runs now expose diagnostics with project, provider, prompt, checks, rollout/provider recommendations, and related audit events.
- AI Console can load the diagnostics panel from recent runs so staged OpenAI/Anthropic failures are explainable without inspecting raw database rows or exposing provider secret values.
- Smoke coverage verifies failed run diagnostics, rollout recommendations, audit timeline, outsider rejection, and no provider secret leakage.
- AI task run retry slice.
- Failed variant-generation task runs can be retried after operators restore a safe provider route.
- Retry reuses the original task-run input, creates a new run through the current route, preserves the original failed run, and writes lineage audit.
- AI Console exposes a focused retry action only on failed recent runs.
- Smoke coverage verifies successful retry through the restored deterministic provider route, retry audit lineage, outsider rejection, and rejection for non-failed runs.
- Publishing reliability first slice.
- Scheduled publish jobs can be rescheduled or cancelled without deleting history.
- Reschedule/cancel creates audit events and notifications.
- Smoke coverage verifies scheduled job control, audit visibility, and notification visibility.
- Publishing retry and release tracking slice.
- Failed publish jobs can create a retry job while preserving the failed record.
- Published and failed jobs can store release URL and external platform ID.
- Retry and release tracking create audit events and notifications.
- Smoke coverage verifies retry creation, release tracking, audit visibility, and notification visibility.
- Publishing calendar and manual assistance slice.
- Publish jobs carry manual handoff notes and checklists.
- The API exposes a 30-day publishing calendar derived from publish jobs.
- Smoke coverage verifies default handoff creation, manual assist updates, calendar visibility, audit visibility, and notification visibility.
- Publishing diagnostics slice.
- Publish jobs expose diagnostics with readiness checks, recommended actions, related audit events, and related notifications.
- The Publishing page can load a lightweight diagnostics panel for failed and terminal jobs.
- Smoke coverage verifies failed job diagnostics, timeline visibility, recommendations, and outsider rejection.
- Publishing channel account health slice.
- The API exposes workspace publishing channel health derived from channel auth status, connection mode, publishing mode, and recent channel jobs.
- The Publishing page shows manual-ready, reconnect-required, disabled, and attention states before validation and package creation.
- Smoke coverage verifies manual, reconnect, disabled, failed-job attention, and outsider rejection paths.
- Publishing adapter readiness slice.
- Provider registry entries expose adapter posture for dry-run, external delivery, and token refresh readiness.
- The API can run workspace adapter dry-runs and records manual-only, reconnect-required, disabled, and unsupported states.
- The Publishing page shows recent adapter readiness results before real external delivery is enabled.
- Smoke coverage verifies dry-run states, permissions, readiness checks, and audit visibility.
- Publishing provider preflight slice.
- Publish jobs can run a task-level dry-run preflight that checks package payload, channel credential posture, token refresh readiness, and external delivery readiness.
- Preflight records persist provider runbooks and status for manual-only, reconnect-required, disabled, package-not-ready, ready, and unsupported paths.
- The Publishing page shows recent provider preflights beside publish jobs.
- Smoke coverage verifies manual-only, reconnect-required, package-not-ready, permission rejection, runbook metadata, and audit visibility.
- Postiz-inspired channel provider batch and credential refresh boundary.
- Provider registry now exposes the first broader publish-package batch: Instagram, Facebook, Threads, LinkedIn, Reddit, Mastodon, Bluesky, Pinterest, TikTok, WordPress, and Medium.
- LinkedIn, LinkedIn Page, Facebook Page, WordPress, Medium, and X have been promoted from catalog-only entries to controlled dry-run adapter boundaries so publish jobs can exercise provider preflight, dry-run delivery, release tracking, and provider response metadata before any real API rollout.
- Remaining added providers stay MaxSocial-native manual package boundaries for now; no Postiz AGPL source is copied and no real external delivery is implied.
- Non-manual channels can store redacted credential posture metadata and run a local token-refresh boundary check before real provider refresh is implemented.
- The Channels page shows credential posture and refresh status without accepting or returning plaintext secrets.
- Smoke coverage verifies provider batch visibility, manual credential rejection, redacted OAuth credential posture, refresh audit, and outsider rejection.
- Publishing platform package rules slice.
- Publishing validation now uses a platform rule matrix instead of one-off rules for only a few legacy platforms.
- Publish package items include platform display names and platform-specific manual handoff checklist items for the broader Postiz-inspired provider batch.
- Package-level checklist names the covered platforms so operators can see which platform-specific handoff rules were generated.
- Smoke coverage verifies representative Instagram and LinkedIn package handoff rules without expanding into a provider matrix.
- Postiz-inspired content provider dry-run adapter slice.
- The provider registry exposes a first content/social dry-run adapter batch: X, LinkedIn, LinkedIn Page, Facebook Page, WordPress, and Medium.
- These adapters prioritize the functional publishing path: connected channel, provider preflight, controlled dry-run delivery, release URL/external ID, audit event, notification, and provider response metadata.
- Smoke coverage runs one representative Medium end-to-end adapter path plus registry checks for the batch, avoiding a provider-by-provider matrix while preserving the core contract.
- Postiz-inspired article/campaign provider contract slice.
- DEV.to and Listmonk now run the same connected-channel, preflight, controlled dry-run delivery, provider request preview, release tracking, and provider response metadata path.
- Smoke coverage checks these two provider families as representative article/campaign adapters and keeps the rest of the expanded provider batch covered by registry and payload-plan checks instead of a broad platform matrix.
- Postiz provider identifier compatibility slice.
- Channel creation now accepts common Postiz-style provider IDs such as `linkedin-page`, `instagram-standalone`, `facebook-pages`, and `gmb`, normalizing them to MaxSocial canonical platform IDs before persistence.
- Provider registry alias metadata exposes the same compatibility layer so UI and operators can see which external/provider IDs are accepted without implying copied Postiz source or live external publishing.
- Smoke coverage adds one representative hyphen-alias channel creation path while keeping provider tests intentionally small.
- Publishing provider preflight payload-plan visibility slice.
- Provider preflight runbooks now include the same MaxSocial-native payload plan used by controlled dry-run delivery, including payload kind, endpoint hint, required fields, optional fields, media policy, preview byte sizes, and rollout notes.
- Preflight runbooks also include provider catalog summaries so operators can inspect content types, surfaces, asset requirements, limits, and rollout stage before running external delivery.
- Smoke coverage checks one representative preflight payload-plan contract rather than adding a provider matrix.
- Publishing preflight UI payload-plan slice.
- The Publishing workbench now surfaces the preflight payload plan beside readiness checks, showing the provider payload kind, required fields, and media policy before an operator runs external delivery.
- Web smoke checks that the Publishing surface renders and that its API dependency can load provider preflight payload-plan data without adding a browser interaction matrix.
- Publish package readiness visibility slice.
- The Publishing workbench now summarizes publish-package readiness before job creation, showing package status, passed checklist count, selected variants, failed checklist items, and review/validation blocked variants.
- Publish job creation actions are disabled for draft packages and the client reports an explicit package-not-ready message instead of waiting for a provider/job failure.
- Web smoke verifies the package dependency exposes review readiness through checklist and package item review status.
- Publishing metrics to next-topic handoff slice.
- The Publishing workbench now exposes a direct handoff from manual metrics to Trend Radar so operators can move from published performance back into weekly review, distribution experiments, and next-topic planning.
- Web smoke records one manual metrics snapshot after release tracking and verifies weekly review produces recommended actions, proving the UI handoff has a working data dependency without adding broad analytics coverage.
- Trend Radar feedback-source visibility slice.
- The Trend Radar latest recommendation run panel now shows whether the run was seeded from weekly review, topic performance, or distribution performance feedback, including action count and summary.
- Topic candidate rows now show their recommendation source so feedback-seeded candidates remain explainable even when multiple recommendation runs are listed together.
- Web Trend Radar smoke creates a weekly-review seeded recommendation run and verifies the feedback source is preserved in the run input and reflected in candidate angles.
- Notification external email provider readiness slice.
- Notification delivery provider settings now support an SMTP provider boundary with enabled state, dry-run mode, from/reply-to emails, redacted secret posture, and last test result.
- No-op delivery remains the default provider for new workspaces; SMTP only receives new delivery jobs after the workspace explicitly enables it.
- SMTP dry-run processing marks email and digest jobs delivered without external sending while preserving provider metadata.
- The Notifications page exposes SMTP configuration and provider test controls without accepting plaintext secrets.
- Smoke coverage verifies default no-op behavior, SMTP readiness, redacted settings, provider test, SMTP-routed delivery jobs, provider metadata, audit events, and outsider rejection.
- Publishing external delivery dry-run execution slice.
- Scheduled publish jobs with ready package payloads and connected automatic channels can run a controlled provider dry-run delivery.
- Dry-run delivery reuses the provider preflight readiness rules, updates the job with adapter provider, dry-run external ID, release URL, published timestamp, audit event, and notification.
- The Publishing page exposes a dry-run delivery action next to provider preflight for scheduled jobs.
- Smoke coverage verifies manual package rejection, ready Telegram adapter execution, outsider rejection, audit visibility, and notification visibility.
- Publishing token refresh dry-run integration slice.
- Provider preflight now treats token refresh readiness as requiring connected OAuth status and configured redacted credential metadata.
- External delivery dry-run updates channel credential refresh metadata before delivery for token-refresh providers such as YouTube.
- Smoke coverage verifies a YouTube/OAuth ready package path with token refresh success before dry-run delivery.
- Channel provider catalog expansion slice.
- Provider registry now exposes a second Postiz-inspired provider batch: Google Business Profile, Dribbble, Slack, Discord, Lemmy, Warpcast, Nostr, VK, DEV.to, Hashnode, Whop, Kick, MeWe, Twitch, Listmonk, and Skool.
- Each registry entry exposes MaxSocial-native catalog metadata for content types, publishing surfaces, asset requirements, limits, handoff checklist, and rollout stage.
- These providers remain manual package boundaries except Slack and Discord, which have been promoted to controlled dry-run webhook adapters; no Postiz AGPL source is copied and no real external delivery is implied by the batch itself.
- Smoke coverage verifies catalog metadata and the expanded provider list without creating a provider-by-provider test matrix.
- Postiz-inspired channel provider third catalog slice.
- Provider registry now exposes explicit Facebook Page, LinkedIn Page, and Farcaster manual-package entries, matching common Postiz-style publishing surfaces without turning broad API automation on.
- Postiz-inspired channel provider fourth catalog slice.
- Provider registry now exposes Moltbook as a manual-package boundary with submolt/community handoff metadata; it is coverage parity work only, not a real API adapter rollout.
- These entries share the same MaxSocial-native metadata boundary: content types, publishing surfaces, asset requirements, limits, handoff checklist, and publish-package validation rules.
- Smoke coverage adds these providers to the registry boundary assertion without expanding into a provider-by-provider test matrix.
- Notification digest worker execution boundary slice.
- The worker can run `notification-digest-once` for a single delivery processor pass or `notification-digest-scheduler` for configurable interval-based processing.
- Worker execution preserves API permission checks, notification delivery audit events, provider selection, digest idempotency, and dry-run SMTP/no-op behavior instead of duplicating business logic.
- Smoke coverage verifies the delivery queue and digest processing through the scheduler boundary with a single tick.
- SMTP real-send safety gate slice.
- SMTP provider tests and delivery processing no longer report delivered when dry-run is disabled but no real external SMTP adapter is active.
- Non-dry-run SMTP jobs are skipped safely with explicit metadata, preserving auditability without pretending to send externally.
- Smoke coverage verifies dry-run delivery, non-dry-run safe skipping, provider test status, and persisted delivery metadata.
- SMTP real-send adapter shell slice.
- SMTP non-dry-run jobs now pass through a guarded `smtp_email` adapter boundary. The adapter reads host/username/password only from env, requires `MAXSOCIAL_SMTP_REAL_SEND_ENABLED=true`, and stores request preview metadata without plaintext credentials.
- Smoke coverage keeps the gate disabled, verifies safe skipping, request preview metadata, and no secret leakage instead of sending external email.
- SMTP rollout readiness slice.
- The API exposes workspace SMTP real-send readiness with provider posture, dry-run state, rollout gate state, env-reference booleans, blockers, and runbook steps without returning SMTP secret values.
- The Notifications page surfaces the readiness panel next to provider settings and delivery queue so operators can see production blockers before disabling dry-run.
- Smoke coverage verifies default disabled, configured dry-run, blocked non-dry-run, permission rejection, and no secret leakage.
- Notification delivery diagnostics slice.
- The API exposes per-delivery diagnostics with provider state, processing checks, recommended actions, and timeline for pending, skipped, failed, or dry-run delivery jobs.
- The Notifications page surfaces the most relevant delivery diagnostics beside the queue so operators can resolve SMTP rollout blockers without inspecting raw metadata.
- Smoke coverage verifies skipped SMTP delivery diagnostics, external-send gate checks, recommended action text, outsider rejection, and no secret leakage.
- Notification delivery retry slice.
- Operators can create a new pending retry delivery from a skipped or failed delivery while preserving the original record, metadata lineage, and audit trail.
- The Notifications page exposes retry from delivery diagnostics so recovery stays attached to the observed failure.
- Smoke coverage verifies skipped SMTP retry creation, pending retry diagnostics, audit visibility, outsider rejection, and no secret leakage.
- Notification delivery provider response observability slice.
- Processed delivery jobs now record structured provider response metadata with category, retryability, optional message, optional status code, optional error code, and optional retry-after seconds.
- Delivery diagnostics expose provider response classification, and retry jobs preserve the original response as lineage while marking the new retry as not attempted.
- Smoke coverage verifies no-op delivered, SMTP dry-run delivered, SMTP rollout-disabled skipped, and retry-not-attempted categories without expanding into a broad provider matrix.
- Telegram publishing real-delivery safety gate slice.
- Telegram external delivery remains dry-run by default, but channel settings can now disable dry-run to exercise the reviewed real-delivery rollout path.
- When dry-run is disabled before a real Telegram adapter is active, the publish job fails safely with explicit metadata instead of pretending to publish.
- Smoke coverage verifies Telegram dry-run success and non-dry-run safe blocking without external network calls.
- Telegram mockable adapter contract slice.
- External delivery now runs through a provider adapter result contract with request preview metadata, explicit mode, dry-run flag, and plaintext-credential exclusion.
- Telegram can exercise a non-network `mock_success` adapter mode for rollout rehearsals before the real API call is enabled.
- Smoke coverage verifies dry-run success, non-dry-run safe blocking, and Telegram mock-success delivery without external network calls.
- Telegram credential reference readiness slice.
- Telegram non-dry-run delivery now checks for configured redacted channel credential metadata and a `telegramBotTokenEnv` reference before it can approach real external delivery.
- The adapter request preview records the env reference name and confirms plaintext credentials are not included.
- Smoke coverage verifies missing credential posture, missing env reference, and real-send-disabled states without external network calls.
- Telegram real-send function shell slice.
- The adapter now has a real `sendMessage` function boundary for Telegram Bot API delivery, guarded by `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true`.
- Without that explicit env gate, `real_send` mode skips safely and reports request preview metadata such as chat id, text size, and missing gate.
- Smoke coverage verifies the real-send-disabled path without external network calls.
- Telegram provider observability slice.
- External delivery responses now include retry-safe provider response metadata: category, retryability, optional status code, optional error code, and optional retry-after seconds.
- Telegram Bot API failures are classified into credential, validation, rate-limit, provider-unavailable, or provider-error categories instead of escaping as unstructured exceptions.
- Smoke coverage verifies credential-missing, rollout-disabled, and mock-delivered categories without expanding into a broad provider matrix.
- Slack webhook adapter slice.
- Slack is now the second controlled provider adapter sample, using an incoming webhook boundary with dry-run by default, mock-success rehearsal, redacted credential posture, and a `slackWebhookUrlEnv` reference.
- Real Slack webhook delivery is guarded by `MAXSOCIAL_SLACK_REAL_SEND_ENABLED=true`; without the gate, jobs fail safely with provider response metadata and no plaintext webhook exposure.
- Smoke coverage verifies Slack preflight readiness, dry-run delivery, real-send-disabled safety, and mock-success without broad provider matrix coverage.
- Discord webhook adapter slice.
- Discord now reuses the incoming-webhook adapter family with dry-run by default, mock-success rehearsal, redacted credential posture, and a `discordWebhookUrlEnv` reference.
- Real Discord webhook delivery is guarded by `MAXSOCIAL_DISCORD_REAL_SEND_ENABLED=true`; without the gate, jobs fail safely with provider response metadata and no plaintext webhook exposure.
- Smoke coverage verifies Discord preflight readiness, dry-run delivery, real-send-disabled safety, and mock-success without expanding into a broad provider matrix.
- Postiz-style provider payload plan slice.
- External delivery request previews now include a provider-specific payload plan for the broad Postiz-inspired channel batch: payload kind, endpoint hint, required/optional fields, media policy, byte-size preview, and rollout notes.
- The plan keeps real API work staged while making future provider implementation concrete and consistent across social posts, articles, community posts, webhooks, video handoffs, and email campaigns.
- Smoke coverage verifies representative Medium, Slack, and Discord payload plans without expanding into a provider matrix.
- Postiz-style provider implementation contract slice.
- Channel provider registry entries now expose MaxSocial-native implementation metadata: provider family, phase, implementation status, next action, and smoke strategy.
- This turns the broad Postiz-inspired provider batch into a staged execution contract instead of a loose platform list, while keeping all code MaxSocial-native and live API work behind provider-specific rollout gates.
- The Channels page surfaces provider family, implementation status, and next action so operators can distinguish manual package boundaries, controlled dry-run adapters, and real rollout candidates.
- Smoke coverage verifies representative webhook, article, campaign, video, and CN-manual families without expanding into a provider-by-provider matrix.
- Provider execution queue slice.
- The API now exposes a provider execution queue derived from the channel provider registry, ordered by real rollout candidates first, then controlled dry-run families, then manual package boundaries.
- The queue records current boundary, next milestone, recommended action, blockers, and smoke strategy for each provider so Postiz-style platform coverage stays tied to staged commercial rollout decisions.
- The Channels page shows the top queue items and rollout summary beside provider metadata without exposing credentials or enabling live delivery.
- Smoke coverage verifies queue summary, candidate ordering, representative family next actions, and Web dependency availability without adding a provider matrix.
- Publishing preflight execution-plan slice.
- Provider preflight runbooks now embed the provider implementation contract and execution-plan item from the channel provider queue, including current boundary, next milestone, recommended action, blockers, and smoke strategy.
- The Publishing page surfaces the provider boundary beside payload-plan data so operators can see whether a job is manual-package, controlled dry-run, or a real rollout candidate before external delivery.
- Smoke coverage verifies Telegram and Medium preflight runbooks expose execution-plan metadata, and Web publishing dependency checks include the same contract.
- Publishing external delivery execution-plan slice.
- External delivery request previews now carry the same provider implementation and execution-plan metadata as provider preflight, so dry-run, mock-success, real-send-disabled, and safe-skip paths stay tied to the staged provider queue in API responses and audit metadata.
- Smoke coverage verifies Telegram real-rollout candidates and representative article/campaign dry-run providers preserve execution-plan metadata through delivery results without adding a provider matrix.
- Publishing diagnostics provider-context slice.
- Publish job diagnostics now extract provider request, provider response, implementation metadata, and execution-plan metadata from external delivery audit events, so failed, skipped, and dry-run jobs explain which Postiz-inspired provider boundary they hit.
- The Publishing page shows a compact provider context block with adapter, platform, boundary, response category, next milestone, and first blocker without exposing plaintext credentials.
- Smoke coverage verifies one representative Telegram external delivery diagnostic path for execution context, response classification, and secret redaction without expanding into a provider matrix.
- Publishing provider-aware retry slice.
- Failed jobs created by external provider delivery now stage a provider retry job with the original channel/provider, preflight checklist, and provider diagnostic context instead of immediately converting the retry into a mock published job.
- Standard mock publish failures still support the fast retry path, preserving the MVP recovery loop while keeping real provider rollout honest.
- Smoke coverage verifies one representative Telegram rollout-disabled failure creates a scheduled provider retry job without release tracking or false published state.
- Real delivery rollout readiness slice.
- The API exposes workspace-level rollout readiness for Telegram, Slack, and Discord real external delivery without making provider network calls.
- Readiness records show provider adapter, rollout gate env name, gate state, channel credential posture, credential env reference name, env availability as a boolean, blockers, and provider runbook steps without returning token or webhook values.
- Smoke coverage verifies permission rejection, provider summary, rollout-gate blockers, env-reference visibility, and no broad provider matrix.
- Publishing workbench rollout readiness UI slice.
- The Publishing page now surfaces Telegram, Slack, and Discord real-delivery rollout gates beside adapter readiness, using the same operational section/table vocabulary as channel health and provider preflight.
- The UI shows ready channel counts, blocker counts, env reference names, gate state, channel blockers, and short runbook steps without exposing provider secrets.
- Web publishing smoke verifies the readiness contract is available for the publishing page.
- Real delivery rollout runbook slice.
- `docs/02-domain/publishing-real-delivery-rollout.md` now defines the staged Telegram, Slack, and Discord rollout process from default-safe state through preparation, readiness review, single-provider gate enablement, controlled live send, monitoring, and rollback.
- `.env.example` documents disabled-by-default real-send gates plus placeholder provider secret env vars while keeping real token/webhook values out of git.
- The runbook keeps smoke focused on core provider boundaries and explicitly avoids a broad provider matrix before the MVP loop is stable.
- Analytics loop lite slice.
- Terminal publish jobs with release tracking can now receive manual metric snapshots for impressions, engagements, clicks, shares, comments, and saves.
- The API exposes recent snapshots plus a latest-snapshot-per-job summary, and the Publishing page shows the first manual metrics panel beside jobs.
- Metrics summary now derives a variant comparison list from publish-package items and latest job snapshots so operators can compare published variants across platforms without a separate analytics warehouse.
- Smoke coverage verifies release tracking is required before metrics, snapshot creation, summary totals, audit/notification visibility, and outsider rejection without adding real platform analytics APIs.
- Topic performance feedback slice.
- Manual metric snapshots now roll up through publish job -> content project -> topic so Trend Radar can show topic performance and next-topic recommendation seeds.
- Smoke coverage verifies topic performance derives from published job metrics and rejects outsider access without adding a full analytics warehouse.
- Weekly review feedback slice.
- Trend Radar now exposes a 7-day review summary derived from latest manual metric snapshots per publish job, including totals, engagement rate, winning topics, weak signals, and recommended next actions.
- Smoke coverage verifies weekly review derives from tracked publishing metrics and rejects outsider access without adding scheduled reports or a reporting warehouse.
- Weekly review recommendation input slice.
- Recommendation runs can now accept a feedback seed from weekly review or topic performance actions, preserving the source, summary, actions, and topic ids in the run input.
- Trend Radar exposes a direct action to run the next recommendation batch from the weekly review, and deterministic candidates reflect the performance feedback in their angle/hook.
- Smoke coverage verifies weekly review actions feed a completed recommendation run and create audit metadata without adding a separate reporting workflow.
- Platform and channel performance feedback slice.
- Manual metric snapshots now roll up by publishing platform and connected channel so Trend Radar can show distribution fit alongside topic fit.
- The API exposes platform and channel totals, engagement rate, latest snapshot time, and distribution recommendation seeds without calling real platform analytics APIs.
- Smoke coverage verifies representative platform/channel aggregation from one tracked publish job and rejects outsider access without expanding into a provider matrix.
- Distribution experiment recommendation slice.
- Trend Radar now turns platform and channel performance into channel-specific style experiments and posting-time tests without adding an experiment management table.
- Recommendation runs can accept distribution performance feedback seeds so the next candidate batch can reflect channel fit and timing lessons.
- Smoke coverage verifies the experiment suggestions, permission rejection, and feedback-seeded recommendation audit metadata through one representative publishing metrics path.
- Content source monitor boundary slice.
- Trend Radar can create workspace source monitors for keyword, URL, or RSS-style sources, then run one monitor manually to create a reviewable inspiration item.
- Monitor execution records last-run state, links the created inspiration item, writes audit metadata, and keeps automatic recommendation/publishing gates unchanged.
- This is the first controlled Post-MVP source-monitor boundary only: no scheduler, no crawler, no browser automation, no external provider credentials, and no bypass of review/validation/publish audit.
- Smoke coverage verifies create, run-once, pause rejection, permission rejection, monitor-created inspiration reuse, and guardrails without building an automation matrix.
- SMTP hosted scheduler monitor slice.
- Notification delivery processing now records trigger, worker identity, tick, and scheduler timing metadata on the processing audit event.
- SMTP rollout readiness now includes a scheduler monitor with last processor run, recency status, due pending jobs, failed/skipped queue counts, stale threshold, and hosted-worker runbook steps.
- The Notifications page surfaces scheduler recency beside SMTP gate/env readiness so operators can verify hosted processing before disabling dry-run.
- Smoke coverage verifies the default not-seen state, worker-scheduler heartbeat, recent readiness state, and queue summary without requiring external SMTP credentials.
- SMTP provider event and bounce handling slice.
- SMTP delivery jobs can record provider callback events such as delivered, bounced, complained, deferred, and provider_error without storing provider secrets.
- Provider events update delivery status, providerResponse classification, diagnostics, recommended actions, and audit history so bounce/error handling is visible before a live SMTP webhook is wired.
- Smoke coverage verifies a representative bounced SMTP event, outsider rejection, diagnostics visibility, audit visibility, and no secret leakage.
- SMTP email suppression slice.
- Bounced or complained SMTP provider events now suppress future email and weekly digest routing for that workspace user.
- Notification preferences expose suppression reason/source/delivery metadata, and the Notifications page shows when email routing is suppressed.
- Smoke coverage verifies bounce-triggered suppression, routing preview shutdown, and that a later workflow notification does not enqueue another email delivery job for the suppressed recipient.
- Notification email suppression clear slice.
- Owner/admin/operator users can clear a workspace user's email suppression after mailbox/provider recovery, preserving the previous suppression source and delivery id in audit metadata.
- The Notifications page exposes a suppression clear action from the suppression banner while backend role checks remain authoritative.
- Smoke coverage verifies viewer rejection, owner clear, routing restoration, audit visibility, and that a later workflow notification enqueues email again without adding provider-specific webhook matrices.

Current baseline command:

```bash
pnpm smoke:baseline
```

Staged remaining slices:

1. SMTP production rollout with live credentials and provider-specific operations.
2. Real Telegram/Slack/Discord provider production rollout with live credentials, hosted operations, and monitored enablement, then real remote token refresh and additional provider calls platform by platform.
3. Real AI provider integration, remote credential checks, and richer cost accounting.

## Delivery Milestones

### M0: Repository And Planning Baseline

Status: done

Deliverables:

- Product planning docs.
- Architecture and data model docs.
- UI implementation plan.
- Testing and smoke strategy.
- Agent instructions.
- Prototype area.
- Private GitHub repository.

Exit criteria:

- New agents can start from `AGENTS.md` and `docs/README.md`.
- MVP boundaries are documented.
- UI replacement strategy is documented.

### M1: Engineering Skeleton

Status: done

Goal: create a runnable monorepo without implementing business depth.

Deliverables:

- `apps/web` Next.js app.
- `apps/api` NestJS app.
- `apps/worker` worker placeholder.
- `packages/db` Prisma package.
- `packages/shared` shared schemas/types.
- `packages/config` environment config.
- Local Docker Compose for PostgreSQL and Redis.
- Port plan and `.env.example`.
- Basic CI or local scripts for lint, typecheck, and test.

Acceptance:

- Web app starts on a documented port.
- API starts on a documented port.
- Database migration command runs against local PostgreSQL.
- Empty smoke placeholder can run.
- Ports are documented to avoid local/remote conflicts.

Smoke focus:

- Health endpoint.
- Web app loads.
- API can connect to database.

### M2: Auth, Session, And Workspace Boundary

Status: done

Goal: prove users, sessions, workspace isolation, and roles.

Deliverables:

- Email/password registration.
- Email/password login.
- Google auth provider interface and mocked/local callback path.
- User, UserIdentity, Session, Workspace, WorkspaceMember schema.
- Registration creates default workspace and owner membership.
- Current user and active workspace API.
- Server-side role guard.
- Basic audit events for auth/workspace actions.

Acceptance:

- User can register, log in, and land in a workspace.
- User cannot access another workspace's records.
- Google login flow can be smoke-tested with a mock provider.
- Session and auth errors are visible to UI.

Smoke focus:

- Register -> default workspace -> authenticated dashboard.
- Permission rejection for another workspace.

### M3: Design System And App Shell

Status: done

Goal: establish replaceable UI foundations before feature screens spread.

Deliverables:

- Token files for light, dark, and semantic aliases.
- Theme provider and persisted theme setting.
- I18n provider with `zh-CN` and `en-US`.
- Primitive components: Button, Input, Select, Dialog, Dropdown, Tabs, Table, Tooltip, Toast, Skeleton.
- AppShell, TopBar, Sidebar, PageHeader, RightPanel, SettingsLayout.
- Auth layout and workspace layout.

Acceptance:

- Feature screens use tokens and primitives.
- Light/dark/system mode works.
- User-facing strings use i18n keys.
- App shell is stable across desktop and mobile widths.

Smoke focus:

- Login screen renders.
- Workspace shell renders.
- Theme switch persists.

### M4: Channels And Virtual Teams

Status: done

Goal: let a workspace define a social account and its operating strategy.

Deliverables:

- Channel schema and API.
- ChannelCredential redaction model.
- Platform provider registry shell.
- Manual publish package providers for first platforms.
- Stable automatic provider candidate scaffold, initially controlled/mock if needed.
- VirtualTeam and VirtualTeamRole schema/API.
- Channel list, create flow, detail page, virtual team setup.
- Audit events for channel and virtual team changes.

Acceptance:

- User can create a manual channel.
- User can configure virtual team roles for that channel.
- Secrets are never returned in plaintext.
- Channel records are workspace-scoped.

Smoke focus:

- Create channel -> configure virtual team -> view channel detail.

### M5: Inspiration, Trend Radar Lite, And Recommendations

Status: done

Goal: create the input side of the content loop.

Deliverables:

- InspirationItem, TopicCategory, TopicCluster, TrendSignal, TopicCandidate, RecommendationRun schema.
- Inspiration library CRUD.
- Import source URL/notes/manual popular post.
- Recommendation workflow using a test AI provider first.
- Trend Radar lite page.
- Topic candidate list and create-topic action.
- Notifications for recommendation completed/failed.

Acceptance:

- User can add inspiration.
- User can run a recommendation.
- Recommendation produces topic candidates.
- User can create a Topic from a candidate.
- Recommendation run records provider/model/prompt/status/cost when available.

Smoke focus:

- Add inspiration -> run recommendation -> create topic.

### M6: Topics, Projects, Variants, And Editor

Status: done

Goal: produce platform-ready content variants from a topic.

Deliverables:

- Topic schema/API.
- ContentProject, ContentVariant, ContentVersion schema/API.
- Project creation from topic.
- AI provider abstraction with one test provider and one real-provider path.
- PromptTemplate and AITaskRun basics.
- Variant generation for selected platforms.
- Basic editor and version save.
- Lightweight variant review gate.
- Project workbench layout.
- Notifications for generation completed/failed.
- Notifications for review requested/approved.

Acceptance:

- User can create a project from a topic.
- User can generate variants for selected platforms.
- User can edit and save a version.
- User can send a variant to review and approve it before publishing.
- AITaskRun records provider, model, prompt version, status, duration, and failure reason.

Smoke focus:

- Topic -> project -> generate variants -> edit/save one variant -> send to review -> approve.

### M7: Validation, Publish Package, And Publish Job

Status: done

Goal: finish the MVP output side of the loop.

Deliverables:

- Platform validation service.
- PublishPackage schema/API.
- PublishJob schema/API.
- Publish attempt model if needed for automatic provider.
- Manual publish package generation.
- Scheduled publish job creation.
- One automatic provider or controlled mock provider.
- Audit events for package/job creation.
- Notifications for package created and job published/failed.

Acceptance:

- User can validate selected variants.
- User can create a publish package.
- User can create a scheduled publish job.
- Publish package contains platform-specific checklist and content.
- Publish job status and errors are visible.

Smoke focus:

- Validate variant -> create publish package/job -> notification -> audit event.

### M8: Core Smoke And MVP Hardening

Status: done

Goal: make the product's heartbeat repeatable.

Deliverables:

- Core smoke test.
- Permission rejection smoke test.
- Mocked Google login smoke path.
- Minimal seed data for local development.
- Error and empty states for core screens.
- Provider secret redaction checks.
- MVP release checklist.

Acceptance:

- Core smoke can run repeatedly from a clean database.
- Permission rejection path passes.
- Typecheck and lint pass.
- Empty database migration works.
- No known issue breaks topic-to-publish-package flow.

Smoke focus:

- Full path from registration to publish package/job.

## Task Policy

Each implementation task should include:

- User value.
- Files or modules touched.
- Data model impact.
- API impact.
- UI impact.
- Smoke/test impact.
- Acceptance criteria.

Avoid tasks that only say "build page" or "add backend." Split them around product outcomes.

## Initial Task Order

1. Create monorepo skeleton and package manager config.
2. Add Docker Compose with PostgreSQL and Redis.
3. Add Prisma package and initial empty migration workflow.
4. Add shared config and env validation.
5. Add web app shell placeholder.
6. Add API health endpoint and database health check.
7. Add smoke placeholder for health checks.
8. Implement auth/workspace schema.
9. Implement registration/login/session APIs.
10. Implement design tokens, theme, i18n, and UI primitives.

Do not start broad channel provider automation, browser publishing, autonomous agents, billing, or video generation before M2 and M3 are stable.

## P0.5 Runtime Reliability — 2026-11-04

已交付任务租约与独立心跳、取消确认、过期 run fencing、交付日志恢复、幂等重试及任务/产物血缘。验收使用真实进程与视频文件，未对外发布。协议、限制和故障测试见 [Runtime Recovery](../02-domain/runtime-recovery.md)。
