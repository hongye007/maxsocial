# 05 — UI / API Integration Matrix

## 1. Classification

- **A** — real capability exists and the UI can directly use it.
- **B** — backend capability exists, but UI or data contract adaptation is required.
- **C** — UI exists, backend capability is absent.
- **D** — backend exists, current primary UI does not expose it.
- **E** — current behavior depends on mock, fixture, deterministic or static data.

A row may include a secondary marker where a real persistence path wraps deterministic or mock provider behavior.

## 2. Matrix

| Page / capability | UI | API | Service | Database | Class | Concrete gap |
| --- | --- | --- | --- | --- | --- | --- |
| Home projects/inbox/tasks | CreatorHome | project, inspiration, task lists | Project/Recommendation/Runtime | ContentProject, InspirationItem, AgentTask | A | Dedicated home read model and prioritization are absent |
| Home review/publish attention | summary links | scattered work/publish APIs | Project/Publishing | variants, packages/jobs | B | Home does not consume one actionable aggregate |
| GitHub trending | Discovery panel | GitHub trending/import | GithubTrendingService | InspirationItem/AuditEvent | A | Upstream reliability/rate evidence shown only as degradation |
| Social trending | Discovery panel | social trending/import | SocialTrendingService | InspirationItem/AuditEvent | A | Provider coverage and scheduled ingestion are limited |
| Recommendation run | research UI | recommendation-runs | RecommendationService | RecommendationRun/Candidate | E | Persistent run is real; analysis model is deterministic |
| Source monitors | Discovery settings | monitor CRUD/run | RecommendationService | ContentSourceMonitor | B | Run is not a durable crawler/scheduler pipeline |
| Topic performance/weekly review | Discovery panels | performance/review APIs | RecommendationService | metrics/topic/project | B | Derived from recorded data; incomplete when ingestion is sparse |
| Manual inspiration | Inbox drawer | inspiration create | RecommendationService | InspirationItem | A | Limited edit/dedupe workflow |
| Archive/restore inspiration | Inbox groups | archive patch | RecommendationService | archivedAt | A | None material |
| Multi-inspiration intake | Inbox → Projects | content-project-intakes | CreatorProjectService | ProjectSource/Revision/Project | A | Creates one current project/work aggregate |
| Project list/archive/restore | CreatorWorkspace | project list/archive/restore | ProjectService | ContentProject | A | pin/rename behavior is not consistently server-backed |
| Project contains many Contents | project list/workspace design | none canonical | none | no Content aggregate | C | Critical product/domain mismatch |
| Versioned Brief | forms/conversation | context/revisions/confirm | CreatorProjectService | ProjectRevision | A | Legacy `ContentProject.brief` remains |
| Structured clarification | chat form | project message/task/proposal | Creator project + Runtime | messages/tasks/revisions | B | Contract is embedded in agent response/task metadata |
| Project conversation | persistent chat | project messages | CreatorProjectService | AgentConversation/Message | A | Separate implementation from global chat |
| Global Copilot conversation | AgentChatPage | conversation/message APIs | LocalRuntimeService | AgentConversation/Message | A | No unified project binding/memory policy |
| Copilot controlled execution | task timeline/actions | AgentTask/Runtime protocol | LocalRuntimeService | Task/Run/Event/Artifact | B | Broad local CLI trust and directory/tool grants need hardening |
| Attachments | paste/drag/upload | input attachment APIs | LocalRuntimeService | artifact/storage metadata | A | Size/types and long-term canonicalization differ by flow |
| Create project from chat | chat action | from-agent | ProjectService | project/topic/task metadata | B | Creates current ContentProject, not Project + Content |
| Skill catalog | Assets/Settings | skill/builtin APIs | SkillService | Skill/SkillVersion | A | Built-in and workspace lifecycle UI is uneven |
| Skill multiple templates | Assets cards | no complete CRUD surface | creator execution internals | Template/TemplateVersion | D | Schema exists; authoring/selection UI/API is incomplete |
| Prompt templates | Assets/AI console | prompt-template APIs | AiConsoleService | PromptTemplate | A | Product naming overlaps production Template |
| Static creation presets | Assets/Project new | shared code | native-production helpers | none for catalog item | E | Version/rights/update lifecycle is code deployment |
| Project file library | workspace panels | library CRUD/content | ProjectLibraryService | File/Version/Reference/StorageObject | A | Local storage and reconciliation limitations |
| Cross-project exact-version share | file actions | library actions | ProjectLibraryService | FileReference | A | Discovery/rights UI is limited |
| Runtime artifact canonicalization | project/task artifacts | artifact upload/complete | LocalRuntimeService | Artifact + FileVersion + Asset | B | Legacy Asset and canonical File both remain |
| Exact-version review | workspace/review panels | review-decisions | CreatorReviewService | ReviewDecision | A | Older status fields still used by publishing gates |
| Production preflight | workspace/old work detail | preflight/check APIs | Project/Queue services | task/project metadata | A | Some checks require local prepared directory |
| Batch defaults/queue/recovery | legacy panels | queue/batch/recovery APIs | ProductionQueueService | ProductionDefault/Batch/Task | D | Active `/queue` exposes only part of this capability |
| Queue task detail | Creator queue | task list/diagnostics | LocalRuntimeService | Task/Run/Event/Artifact | A | Main queue has limited actions compared with backend |
| Variant generation | older work UI/API | generate-variants | ProjectService | Variant/Version/AiTaskRun | E | Real records, deterministic provider by default |
| Publishing directory by work | new publishing UI | packages/jobs | PublishingService | Package/Job | B | Visible work identity is package-derived |
| Add channel/account | channel drawer | channel list + job create | Channel/Publishing | Channel/PublishJob | B | No durable ChannelPost draft independent of job |
| Per-channel validation | channel form | content-validations | PublishingService | ContentValidation | B | local checks + variant validation; full platform rules/compliance incomplete |
| Manual handoff | publishing detail | handoff/export APIs | PublishingService | Package/Job/Audit | A | Reliable current release path |
| Automatic publishing | progress/action UI | preflight/external run | PublishingService/adapters | checks/preflights/jobs | E/B | Telegram/selected adapters only; mock modes explicit |
| Publication receipt | URL/external ID form | manual handoff/update | PublishingService | PublishJob | A | Attempt and Publication are conflated |
| Republish history | job history/retry UI | retry job | PublishingService | PublishJob retry lineage | B | Not bound to a first-class ContentVersion/publication supersession |
| Metrics display | publishing/analytics | metrics list/summary/write | PublishingService | MetricSnapshot | B | Ingestion is manual/provider-limited; semantic version link absent |
| Analytics comparison | ReleaseWorkspace | package/job/metric lists | PublishingService | package/job/metrics | B | Client-side and package-centric |
| Publishing calendar | CalendarPage | calendar/jobs/channels | PublishingService | PublishJob/Channel | A | Uses current job semantics |
| Channel management | Channels/Settings | channel CRUD/test | ChannelService | Channel/Credential | A | Real OAuth and adapter coverage varies |
| Notifications | message/settings pages | notification/provider APIs | Publishing + NotificationDelivery | notification models | A/B | in-app real; SMTP may be dry-run/staged |
| AI provider console | AI Console | provider/route/readiness APIs | AiConsoleService | provider/route/run/cost | E/B | Config real, general live invocation not enabled |
| Content strategy/series/plans | older operations UI | content-operations APIs | ContentOperationsService | strategy/series/plan | D | Not integrated into new Project/Copilot flow |
| Feedback proposal loop | old publishing panels | feedback APIs | FeedbackService | FeedbackReview/Decision | D | Backend and legacy UI exist, absent from primary IA |
| Workspace/member settings | Settings | workspace/member APIs | WorkspaceService | Workspace/Member | A | None material |
| Electron Runtime lifecycle | Desktop toolbar/settings | preload + API readiness | RuntimeManager/API | Runtime/Profile/Task | A | packaging/self-containment and trust remain incomplete |
| Native file picker/sync | expected desktop ergonomics | none | none | none | C | Desktop has no native file bridge or sync contract |

## 3. Distribution and reuse interpretation

The matrix is capability-oriented and intentionally includes multiple rows per page. It shows that the largest group is **B**, not C: most visible workflows have a backend foundation but need an identity, aggregate or DTO adaptation. **A** is concentrated in infrastructure and records (workspace, inspiration, tasks, files, review, channels, manual handoff), while **E** is concentrated at external intelligence and delivery boundaries.

Practical reuse estimate:

- **Directly reusable (A): approximately one third** of the audited capabilities.
- **Reusable after contract/UI adaptation (B): approximately two fifths.**
- **Missing UI or backend (C/D): approximately one fifth.**
- **Mock/static/deterministic provider boundary (E): approximately one tenth**, often layered on real persistence.

These categories should not be added as percentages to claim production readiness. A deterministic generation run can have excellent persistence, audit and failure handling while still not be a real AI result.

## 4. Page-specific connection priorities

| Page | First contract to connect |
| --- | --- |
| Home | one actionable workspace summary read model |
| Discovery | normalized `CreateContentIntake` and provider provenance |
| Inbox | same intake contract with immutable source snapshots |
| Projects | Project → Content collection and current Content context |
| Project conversation | conversation/task/proposal bound to Content and confirmed Brief revision |
| Assets | unified SkillVersion/TemplateVersion/FileVersion catalog projection |
| Queue | expose existing preflight/cancel/checkpoint/restart/batch APIs in active UI |
| Publishing | Content → ChannelPost → PublishAttempt/Publication projection with exact version refs |
| Analytics | Publication/ContentVersion dimensional read model |
| Settings | separate user, workspace admin, provider and local-runtime concerns |
