# 06 — End-to-End Workflow Audit

## Status vocabulary

- **Closed:** persistent records, UI action and downstream linkage exist for the audited boundary.
- **Partial:** important parts exist, but identity, provider or downstream linkage is incomplete.
- **UI-only:** interaction exists without an authoritative backend path.
- **API-only:** backend exists but the primary UI does not expose it.
- **Simulated:** persistence may be real, but the external/model result is deterministic, mock or manually entered.

## 1. AI Discovery → Inspiration Inbox

**Status: Closed for capture; partial/simulated for AI analysis.**

```text
GitHub/social result
→ explicit import
→ dedupe by source identity
→ InspirationItem + metrics/provenance
→ AuditEvent
→ visible in Inbox
```

Real source fetch paths and degradation metadata exist. Manual inspiration and adding a second source are supported. Recommendation/topic analysis remains deterministic in central paths; source monitoring is not a durable ingestion worker. Acceptance for the next phase should distinguish “source captured” from “AI analyzed.”

## 2. Multiple inspirations → Project or Content

**Status: Partial.**

Inbox supports multi-select and `content-project-intakes`; ProjectSource snapshots preserve lineage and a versioned Brief is created. The created identity is one `ContentProject`, not an explicit Project containing one or more Content items. The flow is technically persistent but does not yet satisfy the target product ontology.

Required closure: a normalized intake command that declares whether sources create a new Project, a Content inside an existing Project, or only attach to an existing Content.

## 3. Project → Content

**Status: Missing domain boundary; UI implies it.**

`ContentProject` directly owns platform variants, tasks, files, assets and packages. There is no child Content aggregate. A title or PublishPackage cannot safely serve as Content identity. This is the primary P0 blocker because every later version, publication and metric link depends on it.

## 4. Content → Brief

**Status: Strong partial.**

ProjectRevision provides versioned structured Brief, head/confirmed pointers and confirmation commands. Conversation proposals can be applied as revisions. This is directly reusable once Brief ownership is clarified: project-level strategy versus content-level execution brief. Legacy `ContentProject.brief` should remain compatibility-only.

## 5. Brief → Skill / Template

**Status: Partial.**

Execution plans can pin exact SkillVersion and TemplateVersion; capability grants and trusted built-in Skill versions exist. The schema supports one Skill with multiple Templates. The UI also offers fixed `kvsCreationPresets` and legacy PromptTemplates, so selection semantics and lifecycle are not unified.

Required closure: one resolver contract that returns eligible SkillVersion/TemplateVersion pairs for the confirmed Brief and records the human choice before execution.

## 6. Material selection → File reference

**Status: Closed for project files; partial across all production paths.**

Project library supports upload, version, folders, exact-version cross-project references, archive/restore and review. Runtime artifacts can become FileVersions. Legacy Asset remains used by older production/review/publishing code, so not every selected material is yet represented by FileReference and exact FileVersion.

Required closure: adapt Asset/package-media reads to canonical FileVersion references and preserve historical Asset IDs as lineage metadata.

## 7. Task → Runtime → Run → Artifact

**Status: Closed for supported local Runtime tasks.**

```text
UI/API command with requestKey
→ AgentTask + input snapshot
→ Runtime heartbeat/capability/readiness
→ atomic claim + AgentRun + lease
→ events + cancellation/renewal
→ AgentArtifact metadata/content/hash
→ fenced completion
→ FileVersion/Asset import
```

Retry lineage and interruption recovery exist. The limitation is not the record chain but provider safety and generality: Checkpoint is local journal state, broad CLI providers are trusted-local execution, and fixed media recipes require prepared inputs.

## 8. Final preview → Review → Approval

**Status: Closed for supported content/file versions; partial in legacy consumers.**

Exact-version ReviewDecision exists, with project work-review UI and approved-final package gates. Older ContentVariant/Asset status projections still influence some readiness decisions. Every downstream package should consume exact approval IDs rather than re-evaluating mutable status.

## 9. Content → Multi-platform publishing

**Status: Partial.**

A package can contain multiple platform items and each PublishJob has independent state, channel, account, mode, retry and receipt. The new publishing UI already keeps one channel publishing while another is published or failed. However, the root is PublishPackage/project, not Content, and adding a channel does not create a durable ChannelPost draft independent of job execution.

Manual handoff is the reliable path. Automatic delivery is adapter-specific and includes explicit mock modes.

## 10. Publication → Receipt → Metrics

**Status: Partial.**

PublishJob stores `releaseUrl`, `externalId`, `publishedAt`, provider response/failure and retry lineage. Metric snapshots attach to jobs and analytics reads the latest snapshot. This supports manual evidence and basic comparison.

Missing closure:

- publication receipt is not a separate immutable object from an execution attempt;
- exact ContentVersion/FileVersion set is not relationally linked;
- provider webhook/poll ingestion is not broadly implemented;
- edit-and-republish supersession is not a first-class chain;
- metric aggregation treats package as work identity.

## 11. File create → organize → store → reference → publish → archive/restore

**Status: Partial, with a strong middle.**

| Stage | Result |
| --- | --- |
| Create/upload | Real project library upload and Runtime artifact import |
| Organize | folders and project ownership |
| Version | immutable FileVersion and replacement upload |
| Reference | exact-version FileReference, including cross-project sharing |
| Review | exact-version ReviewDecision |
| Publish | package JSON/media and legacy Asset paths; not uniformly FileVersion FK |
| Archive/restore | File archive/restore and protected delete exist |
| Storage durability | local managed storage and backup tooling; no object-store/reconciliation/sync closure |

## 12. Target acceptance scenario

The next contract should be proven with one deterministic, non-paid fixture that still exercises real persistence:

1. Create one Project.
2. Create two stable Content records under it.
3. Attach a confirmed Brief and exact source/file versions to each.
4. Publish Content A to platform X and Y as independent ChannelPosts.
5. Bind a valid release URL to X; X becomes published while Y keeps its own publishing state.
6. Create an edited ContentVersion and republish X.
7. Verify old publication URL and metrics still resolve to old version; new attempt resolves to new version.
8. Verify Content B, its files, jobs and metrics are unaffected.
9. Archive/restore a referenced file and verify protections.
10. Verify all commands are workspace-scoped and audited.

This scenario should be implemented first as contract tests and a smoke fixture. It does not require a paid AI call or real platform post.

## 13. Overall chain assessment

The system has a real spine from intake through controlled local execution and manual publishing. The chain is not yet product-closed because identity changes between stages:

```text
Inspiration
→ ContentProject (project/work)
→ ContentVariant (platform copy)
→ AgentArtifact / Asset / FileVersion (three output views)
→ PublishPackage JSON (visible work proxy)
→ PublishJob (attempt + publication proxy)
→ MetricSnapshot
```

The next phase should stabilize identities and adapters along this existing spine rather than replace the spine.
