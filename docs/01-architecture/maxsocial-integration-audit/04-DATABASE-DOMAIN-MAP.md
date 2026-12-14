# 04 — Database Domain Map

## 1. Schema and migration status

- Prisma schema: `packages/db/prisma/schema.prisma`.
- Database: PostgreSQL.
- Current schema contains 66 Prisma models.
- Migration history contains 53 migration directories through `20261106121000_creator_github_empty_project`.
- No migration or schema command was executed during this audit.

## 2. Domain inventory

| Domain | Models | Current role |
| --- | --- | --- |
| Identity/access | User, UserIdentity, Session, Workspace, WorkspaceMember | account, session, workspace RBAC |
| Governance | AuditEvent, SystemSetting | audit trail and workspace/global settings |
| Channels/team | Channel, ChannelCredential, VirtualTeam, VirtualTeamRole, VirtualTeamRoleSkill | platform account and controlled team setup |
| Discovery | InspirationItem, ContentSourceMonitor, RecommendationRun, TopicCandidate, Topic | source capture, analysis and topic funnel |
| Content planning | ContentStrategy, ContentSeries, ContentPlan, ContentPlanItem | cadence, series and plan proposals |
| Current production aggregate | ContentProject, ContentVariant, ContentVersion | current project/work, platform copy, copy version |
| Legacy/API AI | AiProvider, AiProviderRoute, PromptTemplate, AiTaskRun, AiCostLedgerEntry | model routing and deterministic/API generation trace |
| Local Runtime | AgentRuntime, AgentProfile, AgentTask, AgentConversation, AgentConversationMessage, AgentRun, AgentEvent, AgentArtifact | local execution control plane and history |
| Legacy media | Asset | task-produced project media and review projection |
| Publishing | ContentValidation, PublishPackage, PublishJob, PublishMetricSnapshot, PublishingAdapterCheck, PublishingProviderPreflight | package, delivery attempt/receipt and metrics |
| Notifications | Notification, NotificationDeliveryJob, NotificationDeliveryProviderSetting, NotificationPreference | in-app and staged external notification delivery |
| Queue/feedback | ProductionDefault, ProductionBatch, ProductionBatchItem, FeedbackReview, FeedbackDecision | batch execution defaults and human feedback loop |
| Creator 2.0 project | ProjectSource, ProjectRevision, CommandReceipt | source snapshots, versioned Brief and idempotent commands |
| Creator 2.0 execution | SkillVersion, Template, TemplateVersion, CapabilityGrant | exact execution pins and permission grants |
| Creator 2.0 files/review | File, StorageObject, FileVersion, FileReference, ReviewDecision | canonical files, versions, sharing and exact-version approval |

## 3. Requested business-object equivalence

| Requested object | Current equivalent | Fit | Finding |
| --- | --- | --- | --- |
| Project | `ContentProject` | Partial | It is project + work + execution container; requires one Topic |
| Content | `ContentVariant` / `ContentVersion` | Weak | Variant is platform-specific copy, not one reusable work under a project |
| Inspiration | `InspirationItem` + `ProjectSource` | Strong | Mutable inbox item is snapshotted into project lineage |
| Brief | `ProjectRevision.brief` JSON; legacy `ContentProject.brief` | Strong but dual | Revisioned structured Brief is correct target; legacy string remains |
| Skill | `Skill` + `SkillVersion` | Strong | Workspace/built-in identity and immutable version pins exist |
| Template | `Template` + `TemplateVersion`; legacy `PromptTemplate` | Partial/dual | New production template and AI prompt template are separate concepts but UI mixes them |
| Asset | `Asset`; `File` + `FileVersion` | Dual | File system is stronger canonical model; legacy Asset remains in production/publish paths |
| File | `File` | Strong | project-owned logical file |
| FileVersion | `FileVersion` + `StorageObject` | Strong | immutable metadata/content object and exact version |
| Task | `AgentTask`; legacy `AiTaskRun` | Strong/dual | Runtime task is preferred execution authority |
| Run | `AgentRun`; legacy `AiTaskRun` | Strong/dual | retries/runs are explicit in Runtime model |
| Event | `AgentEvent`, `AuditEvent` | Strong | execution event vs governance audit are correctly distinct |
| Artifact | `AgentArtifact` imported to `FileVersion`; legacy `Asset` | Strong but dual | canonicalization exists; consumers have not all migrated |
| Approval | `ReviewDecision`; legacy variant/Asset status | Strong but dual | exact target/version review exists |
| PublishPackage | `PublishPackage` | Strong as snapshot | Good immutable handoff concept, wrong primary UI identity |
| ChannelPost | closest: `PublishJob` | Weak | job is attempt/status/receipt, not durable per-channel draft |
| Publication | closest: successful `PublishJob` | Partial | release URL/external ID/time exist, but attempt and publication are conflated |
| Metrics | `PublishMetricSnapshot` | Strong | snapshot is immutable enough for observation; ingestion is limited |

No new model should be added until a compatibility contract proves that existing equivalents cannot satisfy the required identity and lineage.

## 4. Current aggregate relationships

```text
Workspace
├─ InspirationItem ──< ProjectSource >── ContentProject
├─ Topic ───────────────────────────────< ContentProject
├─ ContentProject
│  ├─ ProjectRevision (head / confirmed Brief)
│  ├─ ContentVariant ──< ContentVersion
│  ├─ AgentTask ──< AgentRun / AgentEvent / AgentArtifact
│  ├─ Asset
│  ├─ File ──< FileVersion ──< FileReference / ReviewDecision
│  ├─ AgentConversation ──< AgentConversationMessage
│  └─ PublishPackage ──< PublishJob ──< PublishMetricSnapshot
├─ Skill ──< SkillVersion ──< Template ──< TemplateVersion
└─ Channel ─────────────────────────────< PublishJob
```

Important constraints:

- `ContentProject.topicId` is required, even though free/GitHub-empty intake has been added through generated/placeholder topic handling.
- A Project can have many `ContentVariant`s, but those variants represent platforms, not multiple independent contents.
- `PublishPackage` points directly to `projectId` and stores package items as JSON.
- `PublishJob` points to `publishPackageId` and optional `channelId`; it owns release URL, external ID, actual publish time, retry lineage and metrics.
- ReviewDecision can target exact `ContentVersion` or `FileVersion`.
- AgentArtifact has task/run lineage and can be imported into canonical file storage.

## 5. Desired semantic projection without premature migration

The first implementation phase should define a read/write contract before changing schema:

| Desired term | Compatibility projection for current data |
| --- | --- |
| Project | `ContentProject` during transition, or a new logical grouping only after migration design approval |
| Content | stable projection key based on project + production intent/version lineage, not package title; legacy projects may map 1:1 |
| ContentVersion | current `ContentVersion` for copy plus approved `FileVersion` set and confirmed ProjectRevision |
| ChannelPost | per-content, per-platform draft state projected from variant + channel selection |
| PublishAttempt | `PublishJob`, including retry chain |
| Publication | successful attempt’s immutable receipt (`releaseUrl`, `externalId`, `publishedAt`) |
| PublicationMetric | `PublishMetricSnapshot` linked to successful attempt/publication |
| PublishPackage | immutable internal handoff snapshot, never the visible work identity |

The five-record duplicate scenario described in product feedback must be resolved by inspecting stable IDs and lineage, not by title. The audit found no safe basis to auto-merge records by display name.

## 6. Version and lineage audit

### Strong lineage already available

- Inspiration snapshots via ProjectSource.
- Brief revisions via ProjectRevision head/confirmed links.
- Exact SkillVersion and TemplateVersion pins in execution plans.
- AgentTask → AgentRun/Event/Artifact and retry lineage.
- AgentArtifact → canonical FileVersion import.
- FileVersion references across projects.
- ReviewDecision against exact ContentVersion/FileVersion.
- PublishJob retry lineage and immutable metric snapshots.

### Weak or implicit lineage

- Content identity below project.
- Package item → exact ContentVersion/FileVersion foreign keys (JSON only).
- Job/publication → exact final asset set.
- Edit-and-republish → explicit publication supersession/content version chain.
- Metrics → semantic ContentVersion (metrics link to job only).
- Legacy Asset → FileVersion canonical identity for all historical rows.

## 7. Storage and file lifecycle

File management supports folder organization, upload, replacement version, exact-version references, archive, restore, protected delete, preview/download and review. Runtime artifacts can be retained and canonicalized. This is enough to reuse for the next UI connection phase.

Production risks:

- StorageObject currently represents managed local storage rather than cloud object storage.
- Database metadata commit and filesystem byte write are not one atomic transaction.
- No general reconciliation/garbage-collection service was found.
- No cross-device sync, quota, malware scanning or complete rights/license record.
- Archived file protection is application-enforced; operational backup/restore remains essential.

## 8. Model convergence recommendations

1. Make `ProjectRevision.brief` the only forward-looking Brief authority; preserve legacy fields read-only during migration.
2. Make `File/FileVersion` the canonical material and output model; adapt legacy Asset consumers before considering removal.
3. Prefer `AgentTask/AgentRun` for execution; keep `AiTaskRun` as legacy/API provider history until all callers migrate.
4. Keep PublishPackage as immutable snapshot, but remove it from user-facing identity.
5. Define ChannelPost/Publication semantics in DTOs and read models first. Only add tables after testing legacy projection and the required multi-content/re-publish cases.
