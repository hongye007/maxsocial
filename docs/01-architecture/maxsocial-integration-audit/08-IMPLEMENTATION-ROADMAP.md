# 08 — Implementation Roadmap

## Planning principles

1. Reuse current UI and control-plane capabilities.
2. Define compatibility contracts before schema migrations.
3. Stabilize identity and exact-version lineage before adding forms or providers.
4. Keep manual handoff as the safe baseline while automatic adapters mature.
5. Every slice must preserve workspace scope, server permission checks, audit and history.
6. No phase should require paid AI or real external publishing for deterministic acceptance.

## P0 — Contracts and core identity

### P0.1 Canonical repository and integration baseline

| Field | Plan |
| --- | --- |
| Goal | Confirm canonical GitHub repository/default branch; review and land or separate current dirty UI work; tag the integration baseline |
| Pages | All |
| APIs | None |
| Models | None |
| Dependencies | Product/engineering owner decision on `hongye007/maxsocial` vs `infranic/MaxSocial` |
| Acceptance | canonical URL is accessible; main SHA recorded; working tree baseline reproducible; stash and old branches classified; CI target documented |
| Expected scope | Git governance and documentation only; no product behavior change |

### P0.2 Project / Content compatibility contract

| Field | Plan |
| --- | --- |
| Goal | Define stable Project, Content, ContentVersion identities while preserving existing ContentProject data |
| Pages | Projects, Project Workspace, Home, Publishing, Analytics |
| APIs | new versioned aggregate DTO/read endpoint; adapt content-project intake/context, no migration in first slice |
| Models | map ContentProject, ProjectRevision, ContentVariant/Version, FileVersion; only propose new model after projection rehearsal |
| Dependencies | P0.1; product decision on Project vs Content definition and Brief ownership |
| Acceptance | fixture supports one Project with two Contents; legacy project maps deterministically; IDs never depend on title/package; workspace/RBAC negative tests pass |
| Expected scope | shared schemas, API read model, adapters, contract tests, Web client types; medium-large |

### P0.3 Publication compatibility contract and exact-version binding

| Field | Plan |
| --- | --- |
| Goal | Separate ChannelPost draft, PublishAttempt and Publication semantics; bind each to exact content/file versions |
| Pages | My Publishing, Project Workspace, Analytics, Calendar |
| APIs | package/job list/create/update/retry/handoff/metrics; introduce versioned publication aggregate DTO |
| Models | PublishPackage, PublishJob, PublishMetricSnapshot, ContentVersion, FileVersion, ReviewDecision; schema decision deferred until mapping report |
| Dependencies | P0.2; canonical file/approval authority |
| Acceptance | one Content has two independent channels; binding a valid URL publishes only one; republish creates new attempt/publication while old URL and metrics remain queryable; package is not visible identity |
| Expected scope | shared DTOs, PublishingService adapters, API/Web read paths, contract/smoke tests; large |

### P0.4 Asset/File and approval authority convergence

| Field | Plan |
| --- | --- |
| Goal | Make FileVersion + ReviewDecision the forward write/read authority while preserving legacy Asset/status history |
| Pages | Project files, production, review, publishing |
| APIs | library, Runtime artifact completion, asset review, work review, publish package preparation |
| Models | Asset, AgentArtifact, File, StorageObject, FileVersion, FileReference, ReviewDecision |
| Dependencies | P0.2; storage lineage report |
| Acceptance | every newly approved output resolves to exact FileVersion; package/publication records exact approved versions; legacy assets remain readable; conflicting legacy status cannot bypass review |
| Expected scope | service adapters and data-read compatibility; large, no destructive migration in first increment |

### P0.5 Target contract test and migration rehearsal

| Field | Plan |
| --- | --- |
| Goal | Prove the required one-project/two-content/two-platform/republish history scenario and classify existing records |
| Pages | Projects, Publishing, Analytics |
| APIs | aggregate contracts from P0.2–P0.4 |
| Models | all lineage models above |
| Dependencies | P0.2–P0.4 |
| Acceptance | deterministic fixture passes; dry-run report lists every project/package/job as auto-mappable or ambiguous; suspected five duplicate records are inspected by IDs/versions; no writes in rehearsal mode |
| Expected scope | tests, fixtures, read-only audit script/report; medium |

## P1 — Core UI connection

### P1.1 Project workspace aggregate integration

| Field | Plan |
| --- | --- |
| Goal | Drive current CreatorWorkspace from one project/content context instead of scattered joins |
| Pages | Projects, Project Workspace, Home |
| APIs | project aggregate/context, intake, revisions, conversation summaries, file/review/publish summaries |
| Models | Project/Content projection, ProjectRevision, ProjectSource, FileReference, tasks/publications |
| Dependencies | P0 contracts |
| Acceptance | selecting a Content changes conversation, Brief, files, production and publication context consistently; another Content remains unchanged; loading/error states are field-specific |
| Expected scope | API query composition, Web state/router changes; large but preserves visual design |

### P1.2 Copilot context and controlled execution

| Field | Plan |
| --- | --- |
| Goal | Unify global/project conversation binding and ensure tasks execute against confirmed Content context and grants |
| Pages | Global Copilot, Project conversation, Settings Runtime |
| APIs | agent conversations/messages/tasks, project messages/proposals, execution plans, capability grants |
| Models | AgentConversation/Message, AgentTask/Run/Event, ProjectRevision, CapabilityGrant |
| Dependencies | P1.1; Runtime threat model |
| Acceptance | task records project/content/brief/skill/template/file pins; cancel/retry preserves lineage; unauthorized directory/tool/network use is blocked; user can intervene without losing state |
| Expected scope | conversation adapter, task input contract, Runtime policy checks; large |

### P1.3 Skill and Template resolver

| Field | Plan |
| --- | --- |
| Goal | Make SkillVersion/TemplateVersion the core production selection path and clearly separate PromptTemplate and static preset roles |
| Pages | Assets, Project creation/production, Settings/AI console |
| APIs | skill catalog/detail, new template-version resolver/read APIs, execution plan |
| Models | Skill/Version, Template/Version, PromptTemplate, CapabilityGrant |
| Dependencies | confirmed Brief contract; trust/license vocabulary |
| Acceptance | a Skill lists eligible Templates; choice is pinned by version/digest/trust; static preset provenance is visible; execution cannot silently switch versions |
| Expected scope | API catalog/resolver + existing UI adaptation; medium-large |

### P1.4 Production queue capability promotion

| Field | Plan |
| --- | --- |
| Goal | Connect the active queue UI to existing preflight, batch, cancel, checkpoint/restart and diagnostics capabilities |
| Pages | Production Queue, Project Workspace |
| APIs | production-queue/defaults/batches/preparation/recovery; task diagnostics/cancel/retry |
| Models | ProductionDefault/Batch/Item, AgentTask/Run/Event/Artifact |
| Dependencies | P1.1; consistent Content task scope |
| Acceptance | operator can diagnose, cancel and safely retry from `/queue`; actions require reason/confirmation and create audit; stale/failed checks are explicit |
| Expected scope | mostly UI integration and contract normalization; medium |

### P1.5 Publishing workspace connection

| Field | Plan |
| --- | --- |
| Goal | Keep current design but list stable Contents and show direct per-channel form/state/history |
| Pages | My Publishing, Channel settings |
| APIs | publication aggregate, validation, channel account/capability, handoff, receipt, retry |
| Models | projected ChannelPost/Publication, Package/Job, Channel, exact versions |
| Dependencies | P0.3, P1.1 |
| Acceptance | no duplicate rows from old/retry packages; left platform and top channel tabs synchronize; field-level validation is actionable; published/active states remain independent; old receipts remain visible after republish |
| Expected scope | Web model/state, publishing service adapter; large |

### P1.6 Metrics lineage and coverage

| Field | Plan |
| --- | --- |
| Goal | Make Analytics compare Content/Project with version/publication provenance and data quality |
| Pages | Analytics, published detail, Discovery feedback |
| APIs | metrics aggregate/summary, provider ingestion for first supported platform |
| Models | Publication projection, PublishMetricSnapshot, FeedbackReview/Decision |
| Dependencies | P0.3; one verified provider or manual source contract |
| Acceptance | every metric shows source, snapshot time, coverage and publication/version; republished versions compare separately; missing data is not shown as zero |
| Expected scope | read models + UI tables; medium-large |

## P2 — Product experience and operational readiness

### P2.1 Discovery and intake normalization

| Field | Plan |
| --- | --- |
| Goal | Route discovery, inbox, free chat and external ideas through one intake contract |
| Pages | Discovery, Inbox, Copilot, Project new |
| APIs | inspiration/source monitor/recommendation + normalized content intake |
| Models | InspirationItem, ProjectSource, Project/Content projection |
| Dependencies | P1.1 |
| Acceptance | all entry points preserve source snapshots and allow new project/new content/attach choice; provenance and AI mode are visible |
| Expected scope | UI command reuse and service orchestration; medium |

### P2.2 Home actionable summary

| Field | Plan |
| --- | --- |
| Goal | Replace client-side joins with prioritized actions across creation, review, Runtime and publishing |
| Pages | Home |
| APIs | workspace action summary read model |
| Models | projects/contents/tasks/reviews/publications/notifications |
| Dependencies | P1 core integration |
| Acceptance | counts match source pages; each item deep-links to exact Content/channel/task; no stale package identity |
| Expected scope | one read model and current UI wiring; small-medium |

### P2.3 Route and legacy surface convergence

| Field | Plan |
| --- | --- |
| Goal | Promote unique capabilities, then redirect/remove duplicate UI implementations |
| Pages | dashboard, works/start/workspace aliases, old publishing/project pages, virtual-teams/squads, messages/notifications |
| APIs | none new unless parity gap found |
| Models | none |
| Dependencies | capability parity checklist from this audit |
| Acceptance | one canonical route per product capability; no operational function disappears; redirects and bookmarks tested |
| Expected scope | routing/component cleanup; medium |

### P2.4 Storage and desktop operational hardening

| Field | Plan |
| --- | --- |
| Goal | Add storage reconciliation/object adapter and make desktop install/lifecycle supportable |
| Pages | Files, Settings, Desktop setup/support |
| APIs | storage diagnostics/reconcile, support bundle, trusted API-origin setup |
| Models | StorageObject/FileVersion, Runtime |
| Dependencies | P0.4; deployment choice |
| Acceptance | orphan/missing bytes detected; restore drill passes; desktop works on a clean Mac, is signed/notarized, handles sleep/restart/update, and never exposes generic shell IPC |
| Expected scope | infrastructure + Electron; large |

### P2.5 Settings information architecture

| Field | Plan |
| --- | --- |
| Goal | Separate personal preferences, workspace administration, providers and local Runtime without changing existing behavior |
| Pages | Settings, Channels, AI Console, Notifications |
| APIs | existing APIs |
| Models | existing settings/provider/channel/runtime models |
| Dependencies | route convergence and permission matrix |
| Acceptance | members only see authorized controls; high-risk actions show confirmation/audit; provider state distinguishes mock/staged/live |
| Expected scope | UI composition and navigation; medium |

## P3 — Enhanced capabilities

### P3.1 Additional live AI and publishing adapters

| Field | Plan |
| --- | --- |
| Goal | Add providers one at a time behind the proven contracts |
| Pages | Copilot, Production, Publishing, Settings |
| APIs | provider-specific invoke/preflight/delivery/webhook |
| Models | provider/run/cost/preflight/publication/metrics |
| Dependencies | P1 contracts, security/cost/retry policy |
| Acceptance | live provider has sandbox/test account evidence, idempotency, retry classification, cost/usage record, audit and rollback to manual path |
| Expected scope | medium per adapter; never a catalog-wide batch |

### P3.2 General workflow/checkpoint orchestration

| Field | Plan |
| --- | --- |
| Goal | Support resumable multi-step workflows beyond fixed local recipes |
| Pages | Project Production, Queue, Copilot |
| APIs | workflow definition/run/checkpoint/approval gates |
| Models | only after ADR; reuse Task/Run/Event/Artifact first |
| Dependencies | stable core lifecycle and evidence from repeated workflows |
| Acceptance | pause/resume/wait-for-user/retry are server-observable; no duplicate side effects; exact inputs/outputs pinned |
| Expected scope | very large; post-core only |

### P3.3 Advanced analytics and feedback automation

| Field | Plan |
| --- | --- |
| Goal | Add time series, cohort/variant comparison and assisted strategy feedback |
| Pages | Analytics, Discovery, Planning |
| APIs | metrics time series, experiment and feedback proposal APIs |
| Models | MetricSnapshot, FeedbackReview/Decision, plans/series |
| Dependencies | reliable publication/version lineage and ingestion coverage |
| Acceptance | analysis reports coverage and confidence; suggestions require human confirmation; no metric overwrites historical evidence |
| Expected scope | large |

## Recommended delivery order

```text
P0.1 canonical baseline
→ P0.2 Content contract
→ P0.3 publication contract
→ P0.4 file/approval authority
→ P0.5 target fixture + migration rehearsal
→ P1.1 project aggregate
→ P1.2/P1.3 conversation and production pins
→ P1.4 queue
→ P1.5 publishing
→ P1.6 analytics
```

The first product-visible release should stop after P1.5 if necessary. It will already deliver a coherent Project → Content → controlled production → independent channel publication loop while preserving existing history. P2/P3 should not delay that loop.

## Review decisions required before implementation

1. Confirm canonical repository and handling of current dirty UI changes.
2. Approve Product/Content terminology and whether a legacy ContentProject maps 1:1 to Project or Content.
3. Decide whether Brief is project-level, content-level, or split into strategy brief and production brief.
4. Approve FileVersion and ReviewDecision as forward authorities.
5. Approve PublishPackage as internal snapshot, not visible work identity.
6. Choose the first real AI provider, first automatic publishing provider and first metric ingestion provider only after core contracts pass.

After these decisions, implementation can start without another UI redesign.
