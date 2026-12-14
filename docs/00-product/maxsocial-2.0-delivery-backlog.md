# MaxSocial 2.0 Delivery Backlog

Last updated: 2026-11-05
Parent: maxsocial-2.0-blueprint.md

## Global delivery rules

- Work from codex/maxsocial-2.0-blueprint or task branches based on the approved integration base.
- Preserve user changes. Never reset, clean, force-push or rewrite history without approval.
- No production deployment or live publishing during development acceptance.
- External-send gates stay disabled in tests.
- Every task includes tests, evidence, documentation and a focused commit.
- Reuse current Runtime/Desktop and the November productivity plan.
- No Virtual Teams UI, Agent Management UI or mandatory Multi-Agent orchestration.

## Audit delivery — 2026-11-05

MS20-001 through MS20-005 completed as documentation-only audit against `b41a47cf`.
See [audit index](../01-architecture/maxsocial-2.0-audit/README.md),
[unified engineering plan](../01-architecture/maxsocial-2.0-audit/06-unified-engineering-plan.md), and
[updated task dependencies](../01-architecture/maxsocial-2.0-audit/07-task-dependencies.md).
The dependency table refines execution ordering without changing task IDs or declaring later tasks done.
No application code, schema, migration, runtime or deployment configuration changed. Historical runtime,
rendering and restore evidence was inspected; no live production execution was repeated in this audit.
MS20-006 and later remain pending review and next-stage instruction.

## MS20-VS01 development acceptance — 2026-11-06

Product approval authorized the first real vertical slice after 377deab7. Implemented on independent
`codex/ms20-vs01`: persisted sources/Brief revisions, immutable trusted Skill/Template pins, scoped execution
grant, existing Runtime rendering/recovery, stable project File versions and exact-version review.
See [acceptance index](../04-quality/ms20-vs01/README.md) and
[full end-to-end record](../04-quality/ms20-vs01/stage5-acceptance.md).
Historical P2 design-only statements below describe their original delivery time; **the full contracts are
not all implemented by this slice**. Folder/sharing/deletion/GC, cloud synchronization, arbitrary Skill
execution and v2 release/learn remain pending. No production deployment, original database migration or external publication.

Next implementation should be selected by product review; this delivery does not automatically start it.

## WP0 — Baseline and audit (P0)

MS20-001 Source-of-truth baseline: record repository, branches, commit SHAs, dirty/uncommitted work and RC evidence. Compare main with codex/local-runtime-foundation and identify local-only work. Output: chosen integration base and baseline report.

MS20-002 Feature/route inventory: inventory routes, navigation, components, APIs, DB models and user-visible behavior. Map legacy content strategy, two-week plan, calendar, trend radar, inspiration, projects, agent chat, Runtime, production queue, assets, publishing, analytics, audit, notifications and backup/restore to keep/refine/rebuild/merge/defer/retire.

MS20-003 Runtime/Desktop audit: trace AgentRuntime, AgentTask, AgentRun, AgentEvent, AgentArtifact, daemon, CLI providers, Electron shell, IPC and recovery. Verify implemented vs documented vs tested; identify reuse and security gaps.

MS20-004 File/storage audit: trace Asset, AgentArtifact, RenderOutput, managed storage, offline export, backup/restore and local Runtime directories. Identify bytes, metadata, access APIs, versioning, retention and cleanup.

MS20-005 Skill/template audit: inventory Skill schema/files, workspace and role bindings, runtime execution, recipe/production defaults and templates. Distinguish installed Skills, executable Skills, prompt-only definitions, recipes and visual templates.

Exit: no ambiguity about source tree, current functionality, reuse boundaries or data risk. No code changes in audit tasks.

## P2 domain contract design — 2026-11-05

MS20-006 through MS20-012 have design documents ready for product review, **not implemented**.
See [contract index](../01-architecture/maxsocial-2.0-contracts/README.md),
[unified ERD/API/state/permission contract](../01-architecture/maxsocial-2.0-contracts/00-unified-domain-contract.md),
[dependency and acceptance update](../01-architecture/maxsocial-2.0-contracts/09-task-dependencies-and-acceptance.md), and
[cross-contract scenarios](../01-architecture/maxsocial-2.0-contracts/08-cross-contract-validation.md).
Design order is 006 → 007/010 → 008/009 → 011 (including 037 architecture inputs) → 012.
All seven tasks require their ERD, state/guard, request/response, permission, errors, compatibility and numbered
acceptance criteria to pass review before implementation. Migration/rehearsal plans are documentation only;
no schema changes or restore/migration execution occurred. Later development remains unstarted.

## WP1 — Product/domain contracts (P0)

MS20-006 Canonical project lifecycle: define source capture → brief → plan → production → review → release → learn → archive; transitions, blocked reasons, partial success and reopen behavior. Include state-machine tests.

MS20-007 Source/conversation lineage: define one/many InspirationItem and conversation sources to project mapping. Preserve source snapshots, URL, metrics/time, selected angles and user decisions. Create project without re-entering context.

MS20-008 File System contract: define File, StorageObject, Folder, FileVersion, FileReference, Artifact, ReleasePackage and ArchiveRecord. Define logical vs physical folder, immutable versions, reference-aware deletion, permissions and retention. Deliver ERD/API contract before migration.

MS20-009 Skill/Template contract: define manifests, configuration schema, version pinning, required inputs, output artifact manifest and approval gates. Represent one existing production Skill and Free Creation Skill without breaking Runtime.

MS20-010 Task/Run/Event/Checkpoint/Approval contract: lifecycle, run attempts, append-only events, checkpoint recovery, cancellation, idempotency and approval bound to exact version. Retry preserves history.

MS20-011 Cloud/Local boundary: define StorageAdapter, LocalFileAdapter, Runtime capability handshake, upload/download, signed URLs, sync conflict and permission model. Web cannot access arbitrary local paths; Desktop IPC is typed and permission checked.

MS20-012 Migration plan: map Topic, InspirationItem, ContentProject, Asset, Agent*, PublishPackage/Job, VirtualTeam and ContentPlan. Expand/backfill/verify/switch/contract with rollback and backup.

## WP2 — Project-centered creation (P0)

MS20-013 Create project from AI Discovery, one/many Inbox items/collections, direct idea/brief, existing conversation or content-plan item. One canonical ContentProject and brief; preserve lineage; open project immediately.

MS20-014 Project workspace shell: left project navigation/file tree/outputs; center adaptive editor/preview/Skill surface; right collapsible Copilot/context; persistent status/next action. Conversation and editing coexist without context loss.

MS20-015 Brief and decision log: editable goal, audience, angle, format, platforms, deadline, constraints and success signal. Conversation proposes changes; user confirms canonical changes. Version every brief revision.

MS20-016 Project file browser/picker: logical folders, upload/import, drag/drop, preview, rename, move, tags, search and references. Runtime files appear in same tree; global assets are referenced, not duplicated.

MS20-017 Project conversation: project-scoped context and structured suggestions. Actions may draft brief/Skill config/task/artifact; destructive/release actions require confirmation. No unlinked parallel chat path for project work.

## WP3 — File System foundation (P0)

MS20-018 File metadata/storage adapter: stable metadata separate from bytes; cloud/local adapter contract, checksum, MIME validation and access control.

MS20-019 File versions/references: immutable versions, project/workspace references, lineage, dedupe and reference-aware deletion. One binary can serve multiple projects safely.

MS20-020 Artifact import/preview: Runtime returns structured artifact manifest; import to project file tree with preview metadata. User never browses daemon folders to find outputs.

MS20-021 Archive/restore/retention: archive snapshot, retention, soft delete, restore and backup integration. Restore project with file versions, references and release evidence intact.

## WP4 — Skill and Template engine (P0)

MS20-022 Skill registry/manifest validation: registry, versioning, capability requirements, permissions and compatibility. Invalid or over-privileged Skills cannot execute.

MS20-023 Template registry/picker: multiple templates per Skill, official/user copies, categories, preview and pinned versions. Changing a template affects only new runs or explicit project revisions.

MS20-024 Free Creation Skill: natural-language intent → editable plan → required inputs/files/tools → user confirmation → Task. No silent external action.

MS20-025 Existing media Skill vertical slice: wrap existing GitHub Trending V2 recipe as a Skill/template workflow. Project-bound task, Runtime preflight, progress, artifact manifest, review and approved output.

## WP5 — Discovery and Inbox integration (P0)

MS20-026 Discovery follow/scheduled mining: followed topics/keywords/sources, cadence, run history, source degradation and dedupe. Scheduled scans create traceable candidates; no automatic project creation unless user policy explicitly allows it.

MS20-027 Inbox collections: multi-source collections, notes, tags, archive, merge/dedupe and create-project handoff. A collection creates one project with all references preserved.

MS20-028 Discovery → Inbox → Project vertical slice: save/follow one hot item, add another angle, create project and open with full context; no copy/paste or lost provenance.

## WP6 — Review and publishing (P0)

MS20-029 Review/approval: preview, compare versions, comments, approve/reject/request changes. Approval binds to exact file/version; edits invalidate affected approvals.

MS20-030 Release package builder: immutable per-platform package from approved copy/assets; record exact files, versions, checksums and target.

MS20-031 Platform preflight/handoff: text/media/account/rights/approval validation; manual and automatic providers share contracts; per-platform independent state and partial success.

MS20-032 Publish evidence/metrics: URL/external ID/operator/provider response, metric snapshots and project learning notes; trace to exact package and project.

## WP7 — Home, Task Center and product polish (P1)

MS20-033 Creator Home real operational summary: projects/tasks/approvals/releases/discovery/connections/storage. Every metric drills to source; no placeholder data.

MS20-034 Sidebar and Copilot: fixed no-heading/no-collapse navigation with separators; collapsible global Copilot; consistent Web/Desktop and responsive behavior.

MS20-035 Task Center: unified Task/Run/Event, Runtime readiness, retry/cancel, artifact outputs and safe diagnostics. Do not expose agent organization concepts.

MS20-036 Asset Library: unified Skill/template/media browser, provenance, usage references, rights, versions and promote-artifact flow. Include early AI Skill/template selection with execution evidence, library-first media retrieval and reuse, and a Published Works view backed by publication receipts with exact version references.

## WP8 — Electron macOS (P0 architecture, P1 product completion)

MS20-037 Desktop architecture/threat model: audit shell, preload, IPC, daemon and packaging; document permissions and local capabilities.

MS20-038 Desktop file operations/sync: native picker, import/export, large-file upload, sync state, conflict handling and background transfer; no arbitrary renderer filesystem access.

MS20-039 Desktop Task/Runtime recovery: background execution, notifications, cancel/resume, daemon restart, checkpoint recovery and revocation.

MS20-040 macOS release readiness: DMG, signing, notarization, update strategy, permissions, clean-machine install and upgrade/uninstall tests.

## WP9 — Operations and reliability (P1)

MS20-041 Notifications/audit: preferences, event subscriptions, digest, audit filters and retention; important transitions traceable without secret leakage.

MS20-042 Backup/restore: include managed project files, versions, release packages, references and archive metadata; isolated restore verifies DB counts and every referenced artifact checksum.

MS20-043 Security/permissions: workspace isolation, project/file ACL, Skill grants, Runtime tokens and external-send gates; negative tests for cross-workspace access, path traversal, secret leakage and unauthorized publish/delete.

MS20-044 End-to-end acceptance: Discovery → Inbox → Project → Skill → Runtime → Files → Review → Release → Metrics → Archive. Repeatable seeded and real-local tests; live publishing disabled by default.

## Execution order

1. MS20-001 to MS20-005: audit only.
2. MS20-006 to MS20-012: domain contracts and migration design.
3. MS20-013 to MS20-017: project-centered creation.
4. MS20-018 to MS20-021: file system foundation.
5. MS20-022 to MS20-025: Skill/template vertical slice.
6. MS20-026 to MS20-028: Discovery/Inbox handoff.
7. MS20-029 to MS20-032: review/release vertical slice.
8. MS20-033 to MS20-036: dashboard and UI consolidation.
9. MS20-037 to MS20-040: desktop completion (architecture starts in WP0/WP1).
10. MS20-041 to MS20-044: operational hardening.

## First implementation gate

The first code slice after audit is:

Select two InspirationItems → create one ContentProject → preserve both sources and a versioned brief → select one existing Skill + Template → create project-bound AgentTask → execute through existing Runtime → import structured Artifact into project files → preview and approve exact artifact version.

No external publishing in this first slice. This proves the new product spine before broad UI rebuild.
