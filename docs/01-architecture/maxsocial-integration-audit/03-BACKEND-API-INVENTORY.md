# 03 — Backend API Inventory

## 1. API architecture

The NestJS API is the authoritative control plane. Most endpoints require a bearer session and perform workspace membership/role checks in services. Shared Zod schemas provide request validation. The Web client wraps most calls in `apps/web/src/lib/api/client.ts`; creator-project code also has a smaller typed command/context layer.

The inventory below groups all current controller surfaces. It records implemented HTTP capability, not production readiness of an external provider.

## 2. Endpoint families

### Health and authentication

| Controller | Endpoints | Service / data |
| --- | --- | --- |
| Health | `GET /health`, `GET /health/db` | process and Prisma connectivity |
| Auth | `POST /auth/register`, `/login`, `/logout`, `/providers/google/mock-callback`; `GET /auth/me` | User, UserIdentity, Session, Workspace, WorkspaceMember, AuditEvent |

Email/password sessions are real. Google is explicitly a mock callback, not a production OAuth flow.

### Workspace and system settings

| Controller | Endpoints | Service / data |
| --- | --- | --- |
| Workspace | `GET /workspaces`; `PATCH /workspaces/:id`; `GET/POST /workspaces/:id/members`; `PATCH /workspaces/:id/members/:memberId` | Workspace, member RBAC, notifications, audit |
| System settings | `GET/PATCH /workspaces/:id/system-settings` | SystemSetting + AuditEvent |

### Channels and virtual teams

| Controller | Endpoints | Service / data |
| --- | --- | --- |
| Channels | `GET /channel-providers`, `/channel-provider-execution-queue`, `/workspaces/:id/channels`, `/workspaces/:id/channels/:channelId`; `POST /channels`; `PATCH /workspaces/:id/channels/:channelId` | Channel, credential posture, provider schemas |
| Channel operations | `POST .../credential/refresh`, `.../test`, `/telegram-connect/start`, `/telegram-connect/poll`, `.../virtual-team` | Channel, ChannelCredential, VirtualTeam, AuditEvent |

Provider metadata covers many platforms, but catalog breadth is not equivalent to working publish adapters. Telegram has the most explicit connection/delivery path.

### Discovery, inspiration and topics

| Area | Endpoints |
| --- | --- |
| Trending | `GET /workspaces/:id/social-trending`, `POST /social-trending/import`, `GET /workspaces/:id/github-trending`, `POST /github-trending/import` |
| Inspiration | `POST /inspiration-items`, `GET /workspaces/:id/inspiration-items`, `POST .../inspiration-items/:itemId/sources`, `PATCH .../archive` |
| Monitors | `POST /content-source-monitors`, `GET /workspaces/:id/content-source-monitors`, `PATCH .../:monitorId`, `POST .../:monitorId/run` |
| Recommendations | `POST /recommendation-runs`, `GET /workspaces/:id/recommendation-runs`, `PATCH .../:runId/archive`, `POST .../topic-candidates/:id/inspiration` |
| Performance | `GET /topic-performance`, `/weekly-review`, `/distribution-performance`, `/distribution-experiments` under workspace |
| Topics | `POST /topics/from-candidate`, `POST /topics`, `POST .../topics/extract-draft`, `POST .../topics/:id/evaluate`, `GET .../topics` |

GitHub/social source acquisition and persisted inspiration lineage are usable. Recommendation, draft extraction and evaluation include deterministic implementations; monitor runs are not a general durable crawler platform.

### Content operations and planning

| Area | Endpoints |
| --- | --- |
| Strategy | `GET /workspaces/:id/content-strategies`, `POST /content-strategies/upsert` |
| Series | `GET /workspaces/:id/content-series`, `POST /content-series`, `PATCH /content-series/:id` |
| Inventory/plans | `GET /content-inventory`, `GET /content-plans`, `POST /content-plans/generate`, `POST /content-plans/:id/confirm` |
| Project operations | `PATCH /content-projects/:id/operations`, `POST /content-projects/:id/seriesize` |

These APIs are mostly surfaced in older publishing/operations pages rather than the primary Creator workspace.

### Projects, variants and legacy AI runs

| Area | Endpoints |
| --- | --- |
| Project create/list/detail | `POST /content-projects`, `/content-projects/from-agent`, `/content-projects/from-inspiration`; `GET /workspaces/:id/content-projects`, `GET .../:projectId`, `GET .../:projectId/work-detail` |
| Lifecycle | `POST .../:projectId/archive`, `.../restore` |
| Legacy AI runs | `GET /workspaces/:id/ai-task-runs`, `GET .../:runId/diagnostics`, `POST .../:runId/retry` |
| Production | `GET .../:projectId/production-preflight`, `POST .../:projectId/preparation-checks`, `POST /content-project-media-tasks` |
| Variant/editor/review | `POST /content-projects/generate-variants`, `/content-versions`, `/content-variant-review` |
| Legacy asset review | `POST .../:projectId/assets/:assetId/review`, `GET .../:assetId/content` |

The service performs real persistence and state transitions, but live API-model invocation is not generally enabled; variant generation defaults to deterministic provider behavior.

### Creator project, Brief, execution and files

| Area | Endpoints |
| --- | --- |
| Conversation | `GET/POST /workspaces/:id/content-projects/:projectId/messages`; `POST .../copilot-proposals/:taskId/apply` |
| Intake/context | `POST /workspaces/:id/content-project-intakes`; `GET .../content-projects/:projectId/context` |
| Brief revisions | `POST .../:projectId/revisions`; `POST .../revisions/:revisionId/confirm` |
| Execution | `POST .../:projectId/execution-plans`; `POST .../native-production-plans`; `POST .../github-materials`; `POST .../github-preparations` |
| Grants | `POST /workspaces/:id/capability-grants`; `POST .../capability-grants/:grantId/revoke` |
| Library | `GET .../:projectId/library`; `POST .../:projectId/library/uploads`; `POST .../:projectId/library/actions`; `GET .../files/:fileId/versions/:versionId/content` |
| Review | `POST .../:projectId/review-decisions` |

This is the strongest foundation for the next integration phase: ProjectSource, versioned Brief, exact Skill/Template pins, execution plans, files, version references and exact-version review are already present.

### Agent Runtime and conversations

| Area | Endpoints |
| --- | --- |
| Runtime registry | `POST /agent-runtimes`; `GET /workspaces/:id/agent-runtimes`; `POST .../:runtimeId/disable` |
| Profiles/options | `GET /agent-profiles`, `/agent-profile-options`, `/agent-provider-options`; `POST /agent-profiles`; `PATCH/POST archive` |
| Conversations | `GET/POST /workspaces/:id/agent-conversations`; `GET/POST .../:conversationId/messages` |
| User task API | `POST /agent-tasks`; `POST /agent-input-attachments`; `GET /agent-tasks`; `GET .../:taskId/diagnostics`; `POST .../:taskId/cancel`, `/retry` |
| Readiness/support | `GET /workspaces/:id/local-runtime-readiness`; `POST .../support-bundle/export`; download endpoints |
| Runtime protocol | readiness, heartbeat, diagnostics, claim, lease renewal, attachment download, events, artifact metadata/content upload, complete |

Task leases, fenced runs, cancellation, retry lineage, event append, artifact content checks and canonical file import are implemented. A server-side general Checkpoint entity is not.

### Production queue and feedback

| Area | Endpoints |
| --- | --- |
| Queue | `GET /workspaces/:id/production-queue`, `/production-defaults`; `POST /production-defaults`, `/production-batches`, `/production-batches/preview`, `/production-queue/preparation-checks`, `/production-queue/recovery`, `/content-projects/:projectId/confirm-production-topic` |
| Feedback | `GET /workspaces/:id/feedback-candidates`, `/feedback-reviews`; `POST /feedback-reviews`; `POST /feedback-reviews/:id/proposals` |

These support batch selection, readiness, recovery and metric-driven proposals. The active Creator queue UI only uses a subset.

### Skill, Template and AI console

| Area | Endpoints |
| --- | --- |
| Skills | `POST /skills`; `GET /workspaces/:id/builtin-skills`, `/skills`, `/skills/:skillId`; `PATCH .../:skillId`; `POST .../virtual-team-roles/:roleId/skills` |
| AI console | summary, providers, routes, readiness, route/provider updates, health check, prompt templates, model catalog, cost ledger under `/workspaces/:id/ai-console` |

`SkillVersion`, `Template`, and `TemplateVersion` are currently driven mainly through creator execution services rather than a complete public CRUD controller. Legacy PromptTemplate has the visible AI-console API.

### Publishing, metrics, notification and audit

| Area | Endpoints |
| --- | --- |
| Validation/review | `POST /content-validations`; `GET /workspaces/:id/content-projects/:projectId/review-readiness` |
| Packages | `POST /publish-packages`; list/detail/archive/restore; offline export and download; package manual-handoff read/prepare |
| Jobs | `POST /publish-jobs`; list; `PATCH .../:jobId`; retry; per-job manual handoff |
| Delivery | provider preflight/run, real-delivery readiness, external-delivery run, job diagnostics |
| Metrics | list/summary; `POST .../:jobId/metrics` |
| Operations | publishing calendar, channel health, adapter checks/run, provider preflight list |
| Notifications | list/unread/read, preferences, suppression clear, routing preview, delivery jobs/diagnostics/retry/events/process, provider settings/readiness/test |
| Audit | `GET /workspaces/:id/audit-events` |

Manual handoff and evidence recording are real. External delivery explicitly supports mock and staged modes; provider catalogs/readiness must not be interpreted as every platform being live.

## 3. Service-to-database map

| Service domain | Main models |
| --- | --- |
| Auth/workspace | User, UserIdentity, Session, Workspace, WorkspaceMember, AuditEvent, Notification |
| Channels/team | Channel, ChannelCredential, VirtualTeam, VirtualTeamRole, Skill bindings |
| Discovery | InspirationItem, ContentSourceMonitor, RecommendationRun, TopicCandidate, Topic, metric snapshots |
| Content operations | ContentStrategy, ContentSeries, ContentPlan/Item, ContentProject |
| Project production | ContentProject, ContentVariant/Version, AiTaskRun, AgentTask, Asset, PublishPackage/Job |
| Creator project | ProjectSource, ProjectRevision, SkillVersion, TemplateVersion, CapabilityGrant, File/Version/Reference, ReviewDecision, CommandReceipt |
| Runtime | AgentRuntime/Profile/Task/Conversation/Message/Run/Event/Artifact, FileVersion import |
| Publishing | ContentValidation, PublishPackage, PublishJob, PublishMetricSnapshot, adapter/preflight records, Notification, AuditEvent |

## 4. Worker responsibilities

`apps/worker` currently provides a lightweight notification digest processing/scheduling boundary. It is not a general production workflow worker and does not replace Agent Runtime or a durable workflow engine. Root scripts can run digest once or as a scheduler. There are no worker unit tests beyond a placeholder command.

## 5. Provider and mock boundaries

- **AI:** provider registry, routes, readiness, health and cost records are real; default generation/evaluation is deterministic. OpenAI/Anthropic model entries are staged metadata until reviewed live invocation is enabled.
- **Discovery:** upstream GitHub/social fetch paths exist and report degradation; recommendation analysis is deterministic.
- **Runtime:** Codex/Claude/OpenCode, voice and render adapters exist. Their presence does not prove credentials, safe permissions or a successful current run.
- **Publishing:** manual package/handoff is the reliable path. Telegram has a real-send adapter path; `mock_success` and controlled mock publication are explicit. Other catalog platforms may be manual-only.
- **Notifications:** in-app is real; SMTP supports dry-run/staged posture and code explicitly notes real sending may not be enabled.
- **Storage:** files/artifacts are managed on local disk with database metadata, not production object storage.

## 6. API gaps relevant to the next phase

1. No canonical Project → Content collection contract or Content CRUD/aggregate endpoint.
2. No durable ChannelPost draft and Publication record separated from execution attempt.
3. No relational endpoint that binds publication to exact `ContentVersion` and `FileVersion` set.
4. Creator context endpoint should become the one read model for the workspace; currently UI still joins several APIs.
5. Skill/Template version catalog lacks a complete lifecycle API despite schema support.
6. Asset/File duality remains visible across project production and publishing.
7. Real provider calls, webhooks and metrics ingestion need capability-specific adapters and proof, not broader catalog metadata.
