# 07 — Gaps and Risks

## 1. Prioritized gap register

| Priority | Gap | Impact | Recommendation |
| --- | --- | --- | --- |
| P0 | Canonical repository cannot be verified as `hongye007/maxsocial` | Work may be integrated and released from the wrong source | Confirm owner/repo/default branch and preserve this commit as audit baseline |
| P0 | Dirty UI baseline is not committed | Audit UI can differ from reproducible HEAD | Review and land or discard existing changes separately; never mix with integration migration |
| P0 | No first-class Project → Content boundary | Multi-work projects, re-publish and analytics identities remain ambiguous | Define compatibility DTO/read model and migration decision record before schema change |
| P0 | PublishPackage is used as visible work identity | Duplicate list rows and wrong receipt/metric binding | Use stable Content identity; retain package as internal immutable snapshot |
| P0 | Publication not bound to exact copy/file versions | Historical links and metrics can drift after edits | Require exact version references in channel/publish contract |
| P0 | Asset/File and legacy/new approval duality | Publishing gates can disagree with project workspace | Establish canonical FileVersion + ReviewDecision adapter and reconciliation rules |
| P0 | Runtime arbitrary Skill trust is too broad | Local data/tool exfiltration or destructive execution | Enforce trust level, directory grants, tool/network policy and high-risk confirmation |
| P1 | Project/global conversations are separate integrations | Context and task lineage can fragment | Define one conversation binding policy with Project/Content scope |
| P1 | Active Queue hides existing operations | Users cannot recover or batch from the primary UI | Connect current queue APIs; do not rebuild queue engine |
| P1 | Skill/Template/PromptTemplate/preset semantics overlap | Wrong template choice and non-versioned execution | Publish vocabulary and resolver contract; show provenance/version/trust |
| P1 | Real AI providers are staged, default is deterministic | UI can overstate intelligence and quality | Label provenance; add one reviewed provider adapter behind readiness/cost controls |
| P1 | Publishing adapter catalog exceeds verified live delivery | Users may assume automatic support | Capability matrix per channel/account; default unsupported platforms to manual |
| P1 | Metrics ingestion is manual/provider-limited | Analytics may appear authoritative with sparse data | Add coverage/freshness/source fields and one provider ingestion path |
| P1 | Local disk storage lacks reconciliation | DB rows and bytes can diverge | Add reconciliation, object-store adapter and operational recovery before cloud scale |
| P2 | Legacy routes/components remain alongside new IA | Maintenance and user behavior split | Inventory capability parity, redirect or retire only after promotion |
| P2 | Settings combines user/admin/operator/runtime concerns | High cognitive load and accidental high-risk actions | Split information architecture while preserving APIs |
| P2 | Desktop is not clean-machine/self-contained | Installation and support failures | Package dependencies, sign/notarize, updater and lifecycle acceptance |
| P3 | No general workflow/checkpoint model | Complex long-running agent workflows remain provider-specific | Introduce only after core Content chain is stable |

## 2. Architecture risks

### R1 — Identity ambiguity across lifecycle (critical)

The same user concept “work/content” is represented by ContentProject, variant, package title and job context at different stages. This is the largest risk because it silently corrupts associations rather than merely blocking a button. Title-based deduplication is unsafe; stable IDs and version lineage are required.

### R2 — Dual systems become permanent (high)

There are legitimate transition pairs:

- Asset vs File/FileVersion;
- ContentVariant status vs ReviewDecision;
- AiTaskRun vs AgentTask/AgentRun;
- PromptTemplate vs Template/TemplateVersion;
- old publishing/release pages vs new publishing workspace;
- old project/workbench pages vs CreatorWorkspace.

Without explicit authorities and adapters, both sides will continue receiving features. Every P0 contract must identify the write authority, compatibility read and retirement gate.

### R3 — External readiness is inferred from registry/config (high)

Provider model catalog, channel provider definitions and adapter checks are useful control-plane records, but do not prove live invocation or successful external delivery. Product UI must show `manual`, `mock`, `staged`, `ready`, and `live` distinctly.

### R4 — Trusted-local Runtime is treated as sandbox (high)

Current CLI executors can use broad filesystem/tool permissions. Electron’s secure renderer configuration does not sandbox child CLI behavior. Third-party Skill import, autonomous execution or remote prompts must remain gated until per-task grants and egress/tool policy are enforced.

### R5 — File durability and transaction boundary (high)

Managed file bytes are local and metadata/bytes cannot commit atomically. A crash can create orphan metadata or files. Backup scripts are useful but do not replace reconciliation, object storage semantics and restore drills.

### R6 — Repository governance (high)

The requested repository does not match origin, and local UI changes are dirty. This undermines code review, release traceability and any percentage completion claim. It must be resolved before a migration or broad API integration branch begins.

## 3. Product-model inconsistencies

| Intended behavior | Current behavior | Consequence |
| --- | --- | --- |
| One Project has multiple Contents | ContentProject is the work itself | Cannot independently brief/version/publish multiple works |
| One Content publishes to multiple platforms | project package has platform items/jobs | Independent job status works, stable Content identity does not |
| Re-publish creates a new version | retry/new package/job can be created | Version supersession and old metrics are implicit |
| Skill is core production entry | fixed recipes/presets and Skill pins coexist | User intent and execution authority can diverge |
| Files span lifecycle | project FileVersion is strong, package uses JSON/Asset | Exact published bytes are not guaranteed by FK |
| Copilot executes under control | task/grant records exist, CLI can be broad | UI control is stronger than OS/process isolation |
| Analytics compares works | current work dimension is PublishPackage | duplicate or re-published packages distort comparison |

## 4. Security and compliance risks

1. Preserve server-side workspace and role checks when introducing aggregate endpoints; never rely on client-selected workspace IDs alone.
2. Never return channel/provider secrets; current posture metadata is the correct pattern.
3. High-risk publish, delete, grant and external-send actions require explicit confirmation plus AuditEvent.
4. Desktop setup target should be restricted to trusted API origins before passing registration/session material.
5. Runtime support bundles, paths and logs need privacy review beyond regex redaction.
6. Imported Skills/Templates require provenance, license, digest and trust status before execution.
7. Publication deletion/hiding must be capability-gated and confirmed against platform receipts, not optimistically marked complete.

## 5. Data migration risks

- Display-name matching can merge unrelated packages or works.
- Historical package JSON may not contain enough exact version IDs; unresolved lineage must be marked, not guessed.
- Backfilling one Content per ContentProject is a viable compatibility default, but may be wrong for projects already used as multi-output containers.
- PublishJob retries must preserve original job, receipt and metric history.
- Asset-to-FileVersion migration needs hash/size/task lineage verification.
- Required `topicId` can force fabricated topic ownership for free creation; migration design must decide whether Topic remains required.

No migration should run until a dry-run report classifies every existing project/package/job and lists ambiguous records.

## 6. Testing and evidence gaps

- Historical smoke and JSON evidence are extensive, but this audit did not rerun them.
- Worker has no substantive automated test suite.
- No current live external publishing proof was produced.
- No current paid/live AI invocation proof was produced.
- No clean-machine signed/notarized Electron acceptance exists.
- No multi-Content project + independent platform + republish preservation acceptance exists.
- No systematic DB/storage reconciliation or cross-device test exists.

## 7. Do not do next

- Do not redesign the UI before contracts are fixed.
- Do not add another task engine, chat entity, file model or package model.
- Do not delete legacy routes until their unique capabilities are promoted.
- Do not auto-merge the five suspected duplicate records by name.
- Do not enable arbitrary imported Skills on broad local CLI permissions.
- Do not label deterministic analysis, mock delivery or manual metrics as live AI/automatic publishing.
- Do not migrate schema until the canonical repository and dirty baseline are resolved.
