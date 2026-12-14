# 02 — UI Route Inventory

## 1. Active navigation and route aliases

The active `CreatorShell` sidebar exposes:

`/home`, `/discovery`, `/inbox`, `/projects`, `/assets`, `/calendar`, `/publishing`, `/analytics`, `/queue`, `/settings`.

Routes still present but hidden from the primary sidebar include `/agents`, `/messages`, `/notifications`, `/channels`, `/topics`, `/virtual-teams`, `/squads`, `/ai-console`, and `/logs`. These are not dead code: several remain reachable from settings, detail flows, or direct URLs.

Aliases and overlaps:

- `/` and `/dashboard` redirect to `/home`.
- `/works` redirects to `/projects`.
- `/projects`, `/projects/workspace`, and `/start` render the same `CreatorWorkspace`.
- `/discovery` and `/trend-radar` render the same `TrendRadarPage`.
- `/virtual-teams` and `/squads` render the same legacy squad content.
- `/publishing` uses the newer `PublishingWorkspacePage`; `/analytics` still uses `ReleaseWorkspace`.

## 2. Route inventory

| Route | Page / component | Data | Completion | Notes |
| --- | --- | --- | ---: | --- |
| `/`, `/dashboard` | redirect to `/home` | — | 100% alias | Old `DashboardPage` component still exists but is not routed |
| `/home` | `CreatorPages(home)` → `CreatorHome` | real Project/Inspiration/AgentTask | 85% | Operational personal workbench, not marketing page |
| `/discovery`, `/trend-radar` | `TrendRadarPage` | mixed real external fetch, DB, deterministic analysis | 75% | Deep feature surface; provider provenance needs clearer UI |
| `/inbox` | `CreatorPages(inbox)` → `InspirationInbox` | real DB | 80% | Manual create, archive/restore, source merge, multi-select project intake |
| `/projects` | `CreatorWorkspace` | real DB/API/Runtime | 75% | Main creation workspace; missing first-class multi-Content aggregate |
| `/projects/workspace`, `/start` | same as `/projects` | same | alias | Duplicate URL surface should be canonicalized later |
| `/works` | redirect to `/projects` | — | alias | Historical name |
| `/assets` | `CreatorPages(assets)` | mixed real Skill/Template/File + static presets | 60% | Catalog/library semantics are not unified |
| `/queue` | `CreatorPages(queue)` → `ProductionQueue` | real AgentTask | 55% | Current Creator UI is mainly list/detail; richer operations exist in legacy publishing panels |
| `/publishing` | `PublishingWorkspacePage` | real package/job/channel/metrics API | 70% | New UI; authority still package/job rather than Content/publication |
| `/analytics` | `ReleaseWorkspace(analytics)` | real jobs + metric snapshots | 55% | Aggregation is client-side and only covers recorded snapshots |
| `/calendar` | `CalendarPage` | real publishing calendar/jobs/channels | 70% | Schedule/filter/detail supported; tied to existing PublishJob semantics |
| `/agents` | `AgentChatPage` | real conversations/tasks/Runtime | 75% | Hidden from main nav; also mounted as global Copilot |
| `/messages` | `MessagesPage` | real notifications/messages projection | 65% | Overlaps `/notifications` product semantics |
| `/notifications` | `NotificationsPage` | real preferences/deliveries/providers | 75% | Operational notification console, not in primary nav |
| `/channels` | `ChannelListPage` | real DB/settings/readiness | 80% | Account CRUD/test/credential posture/virtual team |
| `/topics` | `TopicListPage` | real DB + deterministic extract/evaluate | 70% | Legacy explicit Topic surface; hidden in new shell |
| `/virtual-teams`, `/squads` | `VirtualTeamConfigPage` | real team/Skill/Runtime plus mock examples | 65% | Broad advanced console; not current primary workflow |
| `/ai-console` | `AiConsolePage` | real provider config/run/cost DB; deterministic default | 65% | Real provider invocation not generally enabled |
| `/settings` | `SettingsPage` | real workspace/channel/runtime/provider/preferences APIs | 80% | Large operational surface with hash-based subsections |
| `/logs` | `LogsPage` | real audit/events/task diagnostics | 65% | Useful operator page; hidden from primary nav |
| `/login`, `/register` | `AuthForm` | real email/password; mock Google callback | 75% | Google OAuth is not a real callback flow |

Completion percentages reflect implementation depth, not visual quality.

## 3. Detailed primary-page audit

### Dashboard / Creator Home (`/home`)

**Layout and components:** intro, icon shortcuts, four operational counters, recent projects, running/failed tasks, saved inspirations.

**Implemented:** reads current workspace, Projects, InspirationItems, AgentTasks; links to exact project/task/source flows.

**Gaps:** counters are client projections, not a dedicated home aggregate API; no due-date/prioritization model; publication/review alerts are indirect.

**Assessment:** correctly acts as a personal workbench. The unused legacy `DashboardPage` should not be mistaken for the current product.

### AI Discovery (`/discovery`)

**Layout:** GitHub and social trend panels, source detail drawer, research/recommendation tasks, source monitors, topic performance, weekly review, distribution experiments and saved inspiration section.

**Implemented:** query/filter/pagination; import/deduplicate; create work; create/update/run monitor; run/archive recommendation; save candidate; create Topic/project; weekly and distribution recommendation actions.

**Data:** GitHub/social services may fetch real upstream sources, with degradation metadata; analysis/recommendation/topic extraction currently uses deterministic providers in important paths. Performance and distribution use persisted PublishMetricSnapshot data.

**Gaps:** live-provider boundary is not obvious to the user; source monitor is synchronous/service-based rather than a durable ingestion platform; recommendation quality is deterministic; not all result actions converge on the new project intake contract.

### Inspiration Inbox (`/inbox`)

**Layout:** search, active/archive sections, source metadata, selection controls, creation drawer.

**Implemented:** create manual inspiration, add sources, archive/restore, select one or many, launch `/projects` with source IDs; source lineage persists through `ProjectSource`.

**Gaps:** tags/category editing and dedupe management are limited; no durable async enrichment status; selection intake produces one ContentProject rather than an explicit Project containing one or more Contents.

### Projects and Project Workspace (`/projects`)

**Layout:** grouped project list on left, persistent middle conversation, contextual right operation rail/library/production, new-project intake.

**Implemented:** active/published/archive grouping, pin state, archive/restore, multi-source/free intake, versioned Brief revisions, structured clarification, plan confirmation, proposal application, conversation messages and attachments, Runtime task polling/cancel/retry, Skill/Template version pins, capability grants, file library, native production plans and review actions.

**Data:** real project/revision/source/conversation/task/file records. Some pinning/list preferences are browser-local rather than server-persisted. Brief and execution metadata use structured JSON contracts.

**Gaps:** a Project cannot own multiple first-class Content records; `ContentProject` is both project and work. Project rename/pin/archive interactions are not consistently backed by dedicated server contracts. Content creation and production stages are distributed across components rather than exposed by one stable aggregate API. Some production modes depend on prepared local directories or fixed recipes.

### Content Creation

There is no separate `/content` route. Content creation is embedded in `CreatorWorkspace`, `ProjectConversation`, `CreatorProduction`, project files, and older publishing work-detail panels. This gives a coherent operator surface, but the domain identity is `ContentProject` + variants rather than a Content nested under a Project. A future route is optional; the missing requirement is the aggregate/API contract, not another screen.

### AI Copilot (`/agents` and global panel)

**Layout:** conversation list, persistent message thread, task progress/artifacts, composer with paste/drag/upload, agent/profile creation and work creation. Global Copilot mounts the same page in compact mode.

**Implemented:** persistent conversations/messages, AgentTask creation, runtime/profile/provider selection, attachment upload, polling, event timeline, cancel/retry, artifact download and “create project from conversation.” Project-scoped conversation is a separate implementation bound to project context.

**Gaps:** no single conversation abstraction across global and project chat; default model fallback can be static; conversation-to-project binding mostly relies on task/project metadata; permission policy for broad local CLI execution is not yet a product-grade controlled-execution boundary.

### Skill / Template / Library (`/assets`)

**Layout:** tabs for Skill, Template, image, video and audio; filters and cards; links into project creation.

**Implemented:** real workspace Skills, built-in Skill registry, PromptTemplate records, built-in `kvsCreationPresets`, and current-project File/FileVersion records.

**Gaps:** `Template`/`TemplateVersion` in the new creator domain and legacy `PromptTemplate` are both present; built-in presets are static shared code; media listing is project-context dependent; no unified catalog identity, license/rights policy, lifecycle, search or reusable cross-project asset contract. “Skill supports multiple Templates” exists in schema (`Template.skillId`) but is not a complete authoring/selection UI.

### Production (`/queue` and project workspace)

**Layout:** Creator queue list and task detail drawer; project workspace shows production setup and progress. Legacy `ProductionQueuePanel` additionally exposes batch defaults, preparation checks and recovery.

**Implemented:** task/run/event/artifact state, preflight, fixed recipe/native production plans, batch enqueue, cancel/checkpoint/restart APIs and exact artifact review.

**Gaps:** active `/queue` does not expose all existing recovery/batch operations; Checkpoint is a local journal rather than a server entity; some recipes require local prepared projects; there is no general workflow graph/template runner.

### File Management / Asset Library

**Layout:** project-scoped folders and files with preview/download/version/share/archive controls.

**Implemented:** upload, replacement version, folder move, exact-version cross-project reference, archive/restore/delete protection, artifact-to-FileVersion canonicalization and exact-version review.

**Gaps:** managed bytes are local-disk based; DB/file writes are not one atomic transaction; no reconciliation job, object-store lifecycle, cross-device sync, quota, virus scan or full rights metadata. Legacy `Asset` remains in production paths.

### My Publishing (`/publishing`)

**Layout:** works grouped by stage, nested platform items, horizontally scrollable channel selector, add-channel drawer, per-channel settings/validation/progress/receipt/history.

**Implemented:** load packages/jobs/channels/projects/metrics; bind account, choose manual/automatic mode, edit title/body/hashtags/content type, validate, create job, prepare/manual handoff, download media, open native platform, record published/failed receipt, view metrics and retry/history. Each platform job advances independently.

**Gaps:** list rows are still derived from `PublishPackage`; a work with multiple packages/retries can duplicate. Add-channel creates/configures a projection over existing package variants rather than a durable ChannelPost draft. Package items are JSON. Automatic publishing is capability/provider-dependent and often disabled/mock. Editing and republishing does not yet guarantee a new relational content/publication version chain.

### Analytics (`/analytics`)

**Layout:** compare by work/package or project, select multiple entries, aggregate impressions/engagements/rate.

**Implemented:** reads published jobs and latest stored metric snapshot; supports side-by-side selection.

**Gaps:** client-side grouping by package/project, no platform ingestion scheduler demonstrated, no immutable report definition, no version/content dimension, sparse-data quality indicators or cohort/time-series analysis. Current “work” means package.

### Settings (`/settings`)

**Layout:** account, preferences, channels, team, advanced team/Runtime, system, email, logs.

**Implemented:** locale/theme; workspace rename; member roles/disable; channel setup/test; system settings; notification preferences/provider test; Runtime setup/readiness/support bundle; agent profiles; AI/media/provider posture; Electron connect-this-Mac.

**Gaps:** page is very large and includes operator/admin concerns not relevant to every user; secrets are represented by posture rather than general secret-store management; real OAuth/provider setup is incomplete; local candidate assumptions leak into product setup.

## 4. Important inactive or legacy surfaces

- `DashboardPage`, `ProjectWorkbenchPage`, `PublishingPage` and `ReleaseWorkspace(publishing)` contain substantial older workflow UI but are no longer the active routes for their domains.
- `ReleaseWorkspace(analytics)` remains active, creating a split publishing implementation.
- Topic, Channel, Virtual Team, AI Console, notification and logs pages are functional but hidden from the new navigation.
- These should be classified before removal: some expose capabilities not yet promoted to the new UI. Deleting them now would remove operational access, while routing users to all of them would reintroduce the old information architecture.

## 5. UI consistency with product intent

| Product question | Finding |
| --- | --- |
| Dashboard is a workbench | Yes, active `/home` is operational |
| Discovery and Inbox are distinct | Mostly: discovery finds/analyzes, inbox curates; both can start creation |
| Project contains multiple Content | No first-class domain support |
| Content can produce independently | Only through project variants/files/tasks; identity is ambiguous |
| Skill is a production entry | Partially; pinned SkillVersion exists, but fixed recipes/presets still dominate |
| Skill supports multiple Templates | Schema supports it; full UI lifecycle does not |
| Copilot has conversation + controlled execution | Conversation/runtime are real; execution trust boundary is not sufficiently controlled for arbitrary Skills |
| Files span lifecycle | Strong partial: versions/references/review exist; publishing still depends on Asset/package JSON |
| Publishing is managed by Content | No; UI projects package data into work rows |
| One Content has independent platform publication | Job states are independent, but Content identity/version binding is incomplete |
| Publication history/metrics bind exact final version | Not reliably enforced relationally |
| Electron is a product capability | Yes for Runtime lifecycle; not yet distributable/self-contained enough for general release |
