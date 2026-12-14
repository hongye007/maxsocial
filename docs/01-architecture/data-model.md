# MaxSocial Data Model

## Core Ownership

Every private business record belongs to a workspace.

```text
User
UserIdentity
Session
Workspace
WorkspaceMember
WorkspaceRole
WorkspaceInvite
AuditEvent
```

Suggested roles:

```text
owner
admin
editor
operator
viewer
```

## Channel And Team

```text
Channel
ChannelCredential
ChannelCapability
VirtualTeam
VirtualTeamRole
StyleGuide
ContentRule
PublishingRule
TeamMemory
```

`Channel` is the social account. `VirtualTeam` is the operating strategy behind the account.

Credentials must be stored separately from display metadata and returned only as redacted status.

## Content Production

```text
Topic
TopicSource
ContentProject
ContentVariant
ContentVersion
ReviewTask
ComplianceCheck
```

`ContentProject` is the center of the product. It should not be modeled as a single post. One project can produce multiple platform variants and versions.

Content rhythm operations extend this boundary with persistent planning records:

```text
ContentStrategy -> ContentPlan -> ContentPlanItem -> ContentProject
ContentStrategy -> ContentSeries -> ContentProject
```

`ContentStrategy` owns account positioning, audience promise, cadence, inventory target, and the
reach/trust/identity mix. `ContentPlan` is a reviewable proposal; it creates real `Topic` and
`ContentProject` rows only after explicit confirmation. `ContentSeries` groups repeatable formats
and high-performing content without replacing project ownership or publishing state.

Recommended status flow:

```text
idea
planning
generating
editing
reviewing
approved
scheduled
publishing
published
analyzing
archived
failed
```

## Media And Rendering

```text
Asset
AssetFolder
RenderTemplate
RenderJob
RenderOutput
VoiceoverJob
SubtitleTrack
```

Early media scope:

- Covers
- Image cards
- Voiceover
- Captions
- Short template videos
- Publish package exports

Current `Asset` implementation starts as a project-scoped registry for imported
runtime outputs:

```text
workspaceId
projectId
agentTaskId
agentArtifactId
source: local_runtime
kind
filename
contentType
byteSize
storageMode
storageUrl
metadata
```

This is a metadata import boundary first. Local runtime artifacts can be linked
back to content projects and shown in the project workbench before server-side
file copying, cloud object storage, asset folders, or media review workflows are
introduced.

## Publishing

```text
PublishJob
PublishAttempt
PublishPackage
PublishError
ReleaseRecord
MetricSnapshot
```

`PublishJob` must track:

- Target channel
- Target content variant
- Scheduled time
- Status
- Validation result
- Attempt count
- Provider response
- Release URL or external ID
- Failure reason

## AI Console

```text
AIProvider
AICapability
PromptTemplate
PromptVersion
AITaskRun
AICostLog
GenerationVersion
```

Generation records should answer:

- Which model was used?
- Which provider was used?
- Which prompt version was used?
- Which virtual team role requested it?
- What did it cost?
- Which content version did it create?

## Agent Runtime

MVP should reuse `AITaskRun` for virtual team actions instead of introducing a full runtime system.

Post-MVP can add a Multica-inspired agent runtime model:

```text
AgentProfile
AgentCapability
AgentTask
AgentRun
AgentEvent
AgentRuntime
AgentRuntimeProvider
AgentRuntimeCredential
AgentToolGrant
```

Use this for:

- Assigning work to virtual team roles.
- Streaming long-running progress.
- Tracking retries, failures, and usage.
- Supporting optional local or managed runtimes later.
- Adding Codex/Claude CLI providers as optional power-user runtimes.

Do not let agent records bypass workspace scoping, permissions, validation, audit events, or explicit confirmation for high-risk actions.

## Inspiration And Recommendation

MVP can borrow Postiz's `PopularPosts` idea as a lightweight inspiration library, but MaxSocial should model it around content production.

```text
InspirationItem
InspirationSource
TopicCategory
TopicCluster
TrendSignal
TopicCandidate
ContentMemory
RecommendationRun
```

Use it for:

- Topic classification.
- Hook inspiration.
- Hot topic discovery.
- Popular post retrieval.
- Platform angle suggestions.
- Virtual team memory.
- Later analytics-driven recommendations.

`InspirationItem` should store:

```text
workspaceId
sourceType
sourceUrl
platform
authorName
title
content
hook
category
topic
tags
capturedAt
metricsSnapshot
```

`RecommendationRun` should store:

```text
workspaceId
input
selectedChannels
virtualTeamId
model/provider
retrievedInspirationIds
topicCandidates
createdTopicId
status
cost
createdAt
```

## Notifications

MaxSocial should borrow Postiz's in-app notification and email preference ideas, but use a workspace-aware read state.

```text
Notification
NotificationReadState
NotificationPreference
EmailDelivery
```

Use notifications for:

- Channel reconnect required.
- Recommendation completed or failed.
- Generation completed or failed.
- Review requested.
- Publish job published or failed.
- Publish package created.
- Provider test failed.

## Billing-Ready Records

Billing does not need to be fully implemented in MVP, but the model should not block it.

```text
Plan
Entitlement
Quota
UsageRule
LedgerEntry
PaymentOrder
```

Metered actions later include:

- Text generation
- Image generation
- TTS
- Video render
- External AI video
- Storage
- Seats
- Connected channels

## P1 Batch Production — 2026-11-04

ProductionDefault stores revisioned workspace/series recipe and platform defaults. ProductionBatch persists an idempotent request and defaults snapshot; ProductionBatchItem links each work to its original AgentTask and input snapshot. Existing AgentTask retry roots, artifact lineage, asset review and PublishPackage/jobs remain authoritative. Offline enrollment is durable; Runtime claim enforces recipe compatibility and task leases. No second scheduler or automatic publishing workflow is introduced. See [Batch Production And Queue](../02-domain/batch-production-queue.md).

## P1 Performance Feedback — 2026-11-04

FeedbackReview freezes observation windows, source snapshots, policy version, author and optional parent review. FeedbackDecision freezes per-work recommendation, human action, rationale and evidence digest. ContentPlan/Item and generated Series/Topic/Project hold structural feedback references; production inputs and imported assets carry the same provenance. Proposal generation creates no work or series; existing transactional plan confirmation and batch queue remain authoritative. See [Performance Feedback Loop](../02-domain/performance-feedback-loop.md).
