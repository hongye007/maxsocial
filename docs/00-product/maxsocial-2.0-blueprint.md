# MaxSocial 2.0 Product & System Blueprint

Last updated: 2026-11-05
Status: Proposed product baseline. Reconcile every implementation decision with the current code and the 2026-11-04 productivity plan.

## 1. Product definition

MaxSocial is a personal AI content creation workspace. It helps a creator move from opportunity discovery to a finished, reviewed, multi-platform release while keeping the creator in control.

It is not a scheduler with a thin AI layer, an autonomous multi-agent organization, a generic chat interface, or a collection of disconnected generation tools.

It is a discovery and research surface, a unified inspiration inbox, a project-centered creation workspace, a Skill-driven production system, a reusable asset and file management system, a controlled publishing and learning loop, and a Web + macOS desktop product sharing one business model.

Core loop:

Discover → Capture → Organize → Create Project → Collaborate → Produce → Review & Approve → Prepare Release → Publish / Handoff → Measure → Learn → Archive

## 2. Product principles

1. Project is the single production spine. Do not create separate video-project, agent-project or Skill-project entities.
2. Files are first-class lifecycle objects, not incidental paths or attachments.
3. Skills define capabilities and bounded workflows; templates define reusable production approaches; project configuration records user choices.
4. Human-in-the-loop is the default. AI may research, propose, draft, produce and validate, but decisions and release actions remain visible and controllable.
5. Reuse the existing Agent Runtime, local execution foundation and Electron shell. Do not rebuild a runtime or force every workflow to be an autonomous agent.
6. Do not build Virtual Teams or standalone Agent Management as primary product surfaces. Preserve useful legacy data and behavior only where it supports the new workflow.
7. Web and Electron macOS share domain contracts, project state, file metadata, permissions and task history.
8. UI is refined, restrained, professional and work-focused. Avoid marketing hero banners, development copy in production surfaces, excessive cards and ornamental dashboards.
9. Build vertical slices with real persistence and end-to-end acceptance, not static screens alone.
10. Never destroy or migrate user data without a verified migration and restore path.

## 3. Information architecture

Persistent sidebar order:

- 创作首页
- AI 发现
- 灵感收件箱
- 我的项目
- separator
- 素材库
- separator
- 发布与复盘
- 任务中心
- separator
- 工作区设置

Navigation rules: no visible group headings, no collapsible navigation groups, thin horizontal separators only, consistent icon/label/spacing, restrained green active state, semantic status colors only. Copilot is a global collapsible right-side panel, not a primary navigation item. Electron Runtime health appears in desktop status/settings, not an Agent Management page.

### 3.1 Creator Home

Purpose: answer what needs attention, what is moving and what should happen next.

Show real persisted data:
- Attention: failed/blocked tasks, approvals waiting, release blockers, disconnected channels, storage/sync issues.
- Active projects by lifecycle state with resume action.
- Upcoming releases with target platforms, readiness and blockers.
- Recent activity: task/run transitions, file outputs, approvals and release evidence.
- Discovery pulse from followed sources and completed scans.
- Quick actions: start project, open inbox, search, upload/import.

No oversized hero banner. No vanity metrics without source data. Empty states point to the next action. Every summary drills into source records.

### 3.2 AI Discovery

Purpose: find and evaluate opportunities before they become projects.

Capabilities:
- Platform hot lists and trending sources where supported.
- Trend radar with time, platform, topic and velocity filters.
- Scheduled AI mining based on user interests, exclusions and cadence.
- User-initiated active search.
- Trend analysis explaining what changed, why it matters, source quality and uncertainty.
- Creation opportunities: audience, angle, format, platform fit and freshness.
- Follow topics, keywords, creators, sources or search profiles.
- Save one item or a multi-source selection into Inspiration Inbox.

Discovery items preserve source URL/ID, platform, author, captured time, observed metrics and metric timestamp, retrieval method, reliability, summary, extracted angles and lineage. Never imply source/API coverage that is not implemented.

### 3.3 Inspiration Inbox

Purpose: triage and collection, not a second chat surface.

Sources: AI Discovery items, external URLs, notes, files, manual ideas, captured content and imported references.

Actions: save, tag, annotate, archive, dismiss, merge duplicates, combine references into named collections, analyze selected references with Copilot, create a project from one item or a collection.

Preserve source-to-project references after handoff. Discussion intended to produce work should create or attach to a project; do not duplicate generic chat functionality inside Inbox.

### 3.4 My Projects

Project is the canonical production workspace and source of truth.

Project list supports search, filters, sort, lifecycle status, Skill, source, platform, updated time and clear next action.

Project detail unifies:
- Brief, objective, audience and constraints.
- Linked discovery/inspiration sources.
- Project conversation and decisions.
- Selected Skill and pinned Template version.
- Inputs and referenced assets.
- Tasks, Runs, Events and checkpoints.
- Working files, generated artifacts and versions.
- Review comments, approvals and checkpoints.
- Platform-specific variants and release packages.
- Release evidence, metrics and learning notes.
- Archive and restore.

Suggested lifecycle:
captured → brief_pending → planning → producing → reviewing → release_preparation → ready_to_publish → publishing → published / partially_published → learning → archived

Support blocked/failed states and per-platform status. Do not collapse partial success into success.

Project workspace:
- Center: active creative surface (editor, storyboard, media preview, document or Skill-defined UI).
- Left: project navigation, outputs, variants or file tree, contextual to selected mode.
- Right: collapsible Copilot/context with conversation, brief, Skill guidance, validation and activity.
- Switch between conversation and artifact editing without losing state.
- Skill may define structured work steps or a custom surface, but cannot bypass common project/file/task/review/release contracts.

### 3.5 Asset Library

Types: Skills and Skill versions, Templates, images, videos, audio/music, voice/TTS, documents, scripts, subtitles, brand kits and reusable resources.

Capabilities: search, filters, tags, folders/collections, preview, provenance, rights/licence, creator/source, versioning, reusable references, promote project artifact to workspace asset, multi-project references without binary duplication, permissions, storage and sync state.

#### 创作与资产复用

- **Skill 与模板**在创作初期参与方案制定。AI 根据主题、交付形式和素材条件检索工作区已启用的 Skill 与模板。Skill 决定创作流程、工具和检查项，模板定义版式、画风、动效和设计规范。方案卡展示推荐及理由，并核对当前 Runtime 能否执行。执行时固定实际使用的版本，保留运行记录。用户可以只给一个想法，AI 先拟定方案供修改。
- **图片、视频和音频**支持收录已使用的网络素材、生成插图、配音试听、正式旁白及其他可复用产物。AI 有明确素材需求时优先检索库内已授权且适用的版本，只对缺口继续搜索、生成或采集。入库保留来源、作者、授权范围、生成记录和使用记录。跨项目引用同一文件版本，避免复制文件。试听标明用途和关联稿件，复用时核对音色授权和文稿是否匹配。
- **已发布作品**作为资产库独立入口，展示已经取得有效发布回执的图文和视频。每条记录保留发布平台、账号、时间、链接以及当时的文案和媒体版本。同一作品可以查看各平台的发布版本。复用时可引用原素材、复制为新草稿或参考历史结构，保留已发布版本和回执。发布待审包和失败任务继续在「我的发布」管理。

验收时从一句话启动作品，检查 AI 是否能从资产库推荐可执行的 Skill 和模板，实际按选中版本制作，并引用已入库的素材。完成后应能查看素材引用和制作记录。已有有效回执的作品应出现在「已发布作品」，并能复制为可编辑草稿。

### 3.6 Publishing & Analytics

Flow:
1. Select approved artifacts and copy.
2. Select one or more target channels/platforms.
3. Create platform-specific release variant/package.
4. Run automated preflight.
5. Resolve blockers and acknowledge warnings.
6. User confirms publish or manual handoff.
7. Track each platform independently.
8. Capture release evidence: external ID, URL, time, status, operator/provider response.
9. Sync metrics where supported.
10. Feed learnings back into project and future discovery.

Checks: required text/metadata, character limits, media type/dimensions/duration/codec/size, cover/subtitle requirements, channel permission, duplicate/stale package, approvals and rights/licence.

A failed platform must not block unrelated platforms. Manual handoff and API publishing share one package/release model. Partial success remains explicit.

### 3.7 Task Center

Operational view, not an Agent directory. Show queued/running/waiting/failed/completed/cancelled tasks, runtime/provider/capability, project and Skill, progress events, timestamps, cancel/retry/resume/operator intervention, artifact outputs and safe diagnostics.

### 3.8 Workspace Settings

Account/workspace, channels/publishing connections, AI providers/model routing, Skill/template governance, cloud/local Runtime connections, storage/sync, notifications, audit, backup/restore, desktop app and local permissions.

The top-bar assistant operates at workspace scope. Its conversation stays with the signed-in workspace while navigating. It reports workspace counts, opens the relevant settings section, and offers confirmed installation of catalog Runtime Skills using the Asset Library permissions. Production and revision requests continue in the relevant work conversation.

## 4. Project File System

File management spans project creation, production, review, publishing, archive and restore.

Follow the [project file system specification](../01-architecture/project-file-system.md) for
project counts, local root selection, canonical file roles and names, migration, and sync.

### 4.1 Separate logical files from physical storage

Core concepts:
- File: stable metadata identity.
- StorageObject: physical bytes and backend/key.
- Folder: logical organization within project/workspace.
- FileVersion: immutable version/snapshot and checksum.
- FileReference: relation to project, Skill, task, run, asset or release.
- Artifact: typed output from Task/Run/Skill.
- ReleasePackage: immutable platform-specific release snapshot.
- ArchiveRecord: archive state and restore metadata.

One file may be referenced by multiple projects. Removing one reference must not delete a shared object while other references exist.

### 4.2 Lifecycle

Create/import → Organize → Store/sync → Version → Preview/review → Approve → Package/publish → Archive → Restore

Sources: user upload/import, AI-generated output, Runtime/CLI/media output, external URL capture, Skill/template initialization, platform download or release evidence.

Each file records creator, source type/URL, project, Skill/template version, task/run lineage, model/provider where applicable, timestamps, checksum, media metadata, rights/licence, storage reference and permissions.

### 4.3 Logical project directory

Provide a configurable default structure, not a mandatory physical layout:

- 00 Project: brief, decisions, metadata.
- 01 Research: inspiration, captures, notes.
- 02 Content: outlines, scripts, copy, subtitles, versions.
- 03 Assets: images, video, audio, music, templates.
- 04 Production: scene plans, voice, renders, working files.
- 05 Review: previews, comments, review evidence.
- 06 Releases: platform packages, exports, release receipts.
- 07 Archive: final snapshots, historical exports.

Skills may add or rename logical folders. Users may customize. UI shows a coherent file browser and contextual picker, not raw daemon paths.

### 4.4 Storage adapters

Define provider-neutral StorageAdapter operations: upload/multipart/resume, download/stream/range read, stat/checksum, logical folder metadata, move/copy, reference-aware delete, short-lived access, sync status and conflict reporting.

Backends: cloud object storage (S3-compatible/R2/OSS), local desktop storage, hybrid storage with explicit sync policy.

Server is source of truth for metadata, permissions, lineage and release state. Local daemon owns permitted local execution paths. Never expose arbitrary local paths or secrets to Web Renderer.

### 4.5 Safety and retention

Workspace authorization on every operation; MIME sniffing and extension allowlist; size limits and malware-scan hook; checksums and safe deduplication; immutable approved/released versions; soft delete and recoverable trash; reference-aware garbage collection; explicit temporary-file retention; archive preserves release evidence and referenced binaries; backup/restore verifies checksums.

## 5. Skill and Template system

Skill is a versioned capability package, not merely a prompt.

Skill manifest:
- id, name, version, description, category, author and trust level.
- input schema and required project context.
- required assets and accepted file types.
- capability/tool requirements.
- workflow steps and conditional branches.
- human checkpoints and approval gates.
- output artifact manifest.
- quality checks and acceptance rules.
- permissions, data access and execution boundary.
- default templates and compatible versions.
- Web, Cloud Runtime and Local Runtime compatibility.

Template is a reusable creative recipe within a Skill. It may define brief structure, questions, story structure, visual direction, brand style, storyboard, asset slots, voice/music/subtitle strategy, platform formats, model/provider preferences, folder initialization, review checklist and quality thresholds.

Configuration is per project/run: pinned Skill and Template versions, editable parameters, target platforms, duration, ratio, tone, style, language, asset bindings, provider/runtime preferences and user overrides.

Rules:
- Official templates are immutable published versions.
- Users duplicate and customize templates.
- Existing projects pin exact Skill and Template versions.
- Updates never silently change an in-progress project.
- Imported Skills cannot gain broader permissions.
- Built-in Free Creation Skill turns natural-language intent into an editable plan, declares required files/tools/APIs and asks for approval before execution.
- A Skill may provide a custom workspace surface but cannot bypass common contracts.

## 6. Human-AI collaboration and Runtime

Reuse existing Agent Runtime, local Runtime daemon, CLI providers, Electron shell and artifact import chain where verified. Do not build Virtual Teams or Agent Management UI. Do not require Multi-Agent. Default is one Copilot/orchestrator plus bounded Skill steps and tools.

Responsibilities:
- Copilot/Orchestrator: understand intent, maintain context, propose plan, ask questions and coordinate Skill execution.
- Skill Engine: validate manifest/template, resolve inputs, plan bounded steps and expected outputs.
- Task Engine: durable lifecycle, queue, cancel, retry, lease, checkpoint and idempotency.
- Agent Runtime: model/tool execution, provider adapters, streaming, local/cloud execution.
- Production Engine: media rendering, TTS, image/video jobs and transformations.
- File System: storage, versions, references and artifact registration.
- Review Engine: human approval, comments and immutable approved versions.
- Publishing Engine: platform adaptation, validation, handoff/send and release evidence.
- Event/Audit: append-only operational and security history.

Task = user-visible unit of requested work and lifecycle.
Run = one concrete execution attempt with runtime/provider and input/output snapshot.
Event = append-only progress, state transition, warning, error or audit-relevant fact.
Artifact = typed versioned output associated with run and project.
Checkpoint = persisted resumable boundary.
Approval = explicit human decision bound to an exact version/artifact.

Task states distinguish queued, claimed, running, waiting_for_user, cancel_requested, interrupted, succeeded, failed and cancelled. Failed is not success. Retry preserves lineage and prior output.

Publish, delete, external send, credential changes and export require explicit authorization and audit.

## 7. Electron macOS

Electron macOS is a required product client, not a web wrapper.

Preserve existing shell and local Runtime integration. Provide secure main/preload/renderer separation, typed permission-checked IPC, Runtime lifecycle/health/capability/logs with redaction, local project workspace and file picker, import/export and large-file upload, media preview/processing, background tasks/notifications/recovery, cloud/local sync and conflict/offline states, Runtime authorization/revocation, signed/notarized distribution.

Web and Desktop share domain contracts and server APIs. Local-only capabilities use explicit desktop adapters; Web degrades gracefully.

## 8. Migration and compatibility

Do not rename/drop legacy tables in first migration. Map legacy entities to new concepts. Keep VirtualTeam records as legacy configuration/context where useful, but hide management UI. Preserve AgentProfile/Conversation/Task/Run/Event/Artifact and Runtime linkage. Map Topic/InspirationItem/ContentProject/Asset/PublishPackage/PublishJob into project spine. Add file/folder/version/reference records incrementally.

Use expand → backfill → dual-read/verify → switch → contract only with evidence. Each migration requires backup, dry-run, counts, checksums/reconciliation and rollback.

## 9. Visual and interaction system

Visual direction: refined, restrained, professional, balanced information density.

Page patterns:
- Home: compact operational overview, no marketing hero.
- Discovery: filterable feed/list, detail context, follow/save/add-to-inbox.
- Inbox: triage list, selected reference detail, collection/project actions.
- Project list: searchable work list with status and next action.
- Project workspace: adaptable workbench; center changes by Skill; Copilot right panel collapsible.
- Asset Library: filterable browser with preview, provenance and usage.
- Publishing: per-platform readiness and evidence.
- Task Center: operational queue and event timeline.

All screens handle loading, empty, error, offline, permission denied, stale data, saving, running, partial success and recovery. Motion confirms state, usually 150–250ms, respects reduced motion. Production UI must not show Demo, prototype, mock, development status or engineering notes except in explicit developer mode.

## 10. Delivery strategy

Build on the existing repository and current productivity plan, not the original July MVP assumptions.

Phase 0 — Baseline and audit:
- Identify exact source branch/commit and local uncommitted work.
- Inventory routes, features, APIs, DB models, migrations, Runtime, Desktop, file storage, Skills, publishing and tests.
- Reconcile current-state-and-productivity-plan with this target.
- Produce reuse/modify/defer/retire matrix.
- No production deployment or destructive migration.

Phase 1 — Domain contracts:
- Project lifecycle and source handoff.
- File System contracts and provenance.
- Skill/Template manifests and version pinning.
- Task/Run/Event/Artifact/Checkpoint/Approval contracts.
- Cloud/local storage and Runtime boundary.
- ERD and migration strategy.

Phase 2 — Project-centered vertical slice:
- Create project from one or multiple inspirations or conversation.
- Preserve source lineage and versioned brief.
- Link conversation, Skill, Template, assets and files.
- Execute one existing media Skill through existing Runtime.
- Import structured artifacts into project file tree.
- Review and approve exact artifact version.

Phase 3 — Release vertical slice:
- Build platform packages from approved copy/artifacts.
- Validate each target independently.
- Manual handoff and automatic provider share contracts.
- Record per-platform evidence and partial success.
- Return metrics/learning to project.

Phase 4 — Product surface integration:
- Refine Home, Discovery, Inbox, Project list and Asset Library.
- Rebuild project workbench around shared contracts.
- Consolidate Publishing and Task Center.
- Apply sidebar and global collapsible Copilot.

Phase 5 — Desktop and file operations:
- Harden Electron local file workflow, sync, Runtime recovery and permissions.
- Add install/package/sign/notarize acceptance.

Phase 6 — Reliability and operations:
- Notifications, audit, backup/restore, retention, monitoring, cost and storage visibility.

## 11. Definition of Done

A slice is done only when persisted behavior and real APIs work (or fixture mode is isolated), permissions are tested, files have provenance/lineage/integrity, Task/Run/Event are observable and recoverable, UI has loading/empty/error/partial/offline states, typecheck/lint/focused tests/smoke pass, no accepted workflow regresses, docs/migration notes are updated, and UI evidence is attached.

Changes are committed on a feature branch. No production deployment without explicit approval.
