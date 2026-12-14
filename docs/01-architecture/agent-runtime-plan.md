# MaxSocial Agent Runtime Plan

> **Status: Superseded (2026-11-15).** Kept as delivery history. The current product and system
> design is [creation-system.md](../00-product/creation-system.md) together with
> [current-state-and-productivity-plan.md](../00-product/current-state-and-productivity-plan.md). Where this document conflicts with them or with the
> code, they win.

## Decision

MaxSocial should borrow Multica's agent lifecycle and runtime architecture, but the MVP should not depend on Codex, Claude Code, or other local CLI agents.

Implementation status correction (2026-09-29): the optional local Runtime, CLI providers, agent
task/event/artifact records, and Electron desktop shell have now been implemented ahead of the
original phase order. This document's MVP/V1/V2 labels describe the original rollout rationale, not
the repository's current implementation status. See
[Current State And Productivity Plan](../00-product/current-state-and-productivity-plan.md) for the
active integration work.

See [Local Runtime And Media Execution Plan](local-runtime-plan.md) for the post-MVP design that moves optional agent and media execution onto user-owned runtimes while keeping MaxSocial as the control plane.

MVP direction:

```text
API-based AI providers
-> controlled MaxSocial workflows
-> role-based virtual team actions
-> traceable task runs
```

Post-MVP direction:

```text
AgentTask
-> Runtime claim
-> Provider execution
-> Progress events
-> Complete / failed state
-> Audit and notifications
```

Codex, Claude Code, and similar CLIs can become optional runtime providers later. They should not be required for the core SaaS product.

## Why Not CLI-First

Direct CLI dependency is attractive for power users, but it is risky as the foundation for a commercial social content product.

Reasons:

- Cloud deployment becomes harder because CLIs expect local auth and local filesystem state.
- Users must install and maintain extra tools before the product works.
- CLI versions, output formats, and permissions can change outside MaxSocial's control.
- Credential ownership becomes blurry between MaxSocial, the local machine, and the CLI vendor.
- Cost, audit, replay, and compliance are harder to guarantee.
- Content workflows need deterministic boundaries, not open-ended local coding-agent behavior.

## What To Borrow From Multica

Borrow the architecture pattern, not the product dependency.

Useful Multica ideas:

```text
Agent as assignable teammate
Task lifecycle: pending -> claimed -> running -> completed / failed
Runtime registry
Runtime capability detection
Provider adapter per agent backend
Progress event stream
Session resume where supported
Task usage and duration reporting
Autopilot / scheduled agent work
```

MaxSocial mapping:

```text
Multica Agent           -> MaxSocial VirtualTeamRole / AgentProfile
Multica Runtime         -> MaxSocial AgentRuntime
Multica Task            -> MaxSocial AgentTask
Multica Provider        -> MaxSocial AgentProvider
Multica Progress Stream -> MaxSocial AgentEvent
Multica Autopilot       -> MaxSocial Source Monitor / Scheduled Workflow
```

## MVP Agent Shape

MVP agents are not fully autonomous. They are named roles inside controlled content workflows.

Recommended MVP roles:

```text
Trend Scout
Topic Planner
Draft Writer
Platform Adapter
Review Assistant
Publish Assistant
```

They can perform controlled actions:

- Classify a source or keyword.
- Retrieve inspiration examples.
- Suggest topic candidates.
- Generate a draft.
- Rewrite for a platform.
- Validate content against platform rules.
- Create a publish package checklist.

They should not:

- Directly mutate arbitrary database records.
- Publish without explicit workflow validation.
- Browse or automate platforms outside approved providers.
- Execute shell commands.
- Depend on Codex or Claude CLI.

## MVP Execution Model

Use the existing AI provider abstraction:

```text
AITaskRun
PromptTemplate
PromptVersion
AIProvider
AICapability
```

Each virtual role action creates an `AITaskRun` with:

- workspaceId
- contentProjectId or topicId when applicable
- virtualTeamRoleId when applicable
- capability
- prompt version
- provider and model
- input reference
- output reference
- cost and duration
- status and failure reason

This keeps the MVP simple while preserving observability.

## Post-MVP Agent Runtime Model

Add a dedicated agent runtime layer only after the core content loop is reliable.

Suggested records:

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

Suggested task flow:

```text
User or workflow creates AgentTask
-> Runtime claims task
-> AgentRun starts
-> Provider executes with controlled tools
-> AgentEvents stream to UI
-> Run completes or fails
-> Workflow consumes result
-> Audit and notifications are written
```

## Runtime Types

### Cloud Workflow Runtime

Default runtime for MaxSocial.

```text
MaxSocial backend / worker
-> API model provider
-> controlled service tools
-> durable workflow
```

This should be the MVP and commercial default.

### Managed Cloud Agent Runtime

Post-MVP option for heavier automation.

```text
MaxSocial worker
-> sandboxed runtime
-> controlled browser/tools where permitted
-> provider adapter
```

Use only for workflows with clear business value and bounded permissions.

### Local Desktop Runtime

Power-user option inspired by Multica.

```text
MaxSocial local daemon
-> connects to workspace
-> claims approved tasks
-> can use local tools or CLI providers
-> streams progress back
```

This is where Codex, Claude Code, OpenCode, and similar CLIs can fit.

## Provider Interface

Keep the interface provider-neutral:

```ts
interface AgentRuntimeProvider {
  id: string;
  capabilities: AgentRuntimeCapability[];
  start(input: AgentRunInput): Promise<AgentRunHandle>;
  stream(runId: string): AsyncIterable<AgentEvent>;
  cancel(runId: string): Promise<void>;
  getUsage(runId: string): Promise<AgentUsage>;
}
```

Provider examples:

```text
api-openai
api-anthropic
api-gemini
local-codex-cli
local-claude-cli
local-opencode-cli
managed-browser-runtime
```

Only `api-*` style providers are needed for MVP content workflows.

## Tool Boundaries

Agents should call MaxSocial tools instead of writing data directly.

Examples:

```text
listChannels
getVirtualTeamContext
searchInspiration
createTopicCandidate
generateVariantDraft
validateContent
createPublishPackage
requestReview
```

High-risk tools require confirmation:

```text
connectChannel
publishNow
deleteContent
changeBillingPlan
inviteMember
exportWorkspace
```

## UI Implications

MVP UI:

- Show virtual roles in channel/team settings.
- Show generation progress in the right panel or task drawer.
- Show task status, cost, provider, and failure reason.
- Let users retry failed controlled actions.

Post-MVP UI:

- Agent task inbox.
- Runtime status page.
- Agent run transcript.
- Capability and tool grant settings.
- Local runtime setup only for advanced users.

## Phase Boundaries

### MVP

- Role-based virtual team actions.
- API provider execution.
- AITaskRun observability.
- No local daemon.
- No Codex/Claude CLI dependency.

### V1

- AgentTask and AgentEvent as first-class records.
- Assign work to virtual roles.
- Progress stream for longer tasks.
- Scheduled recommendation or review jobs.

### V2

- Runtime registry.
- Managed cloud runtime.
- Local desktop runtime prototype.
- Optional Codex/Claude/OpenCode CLI providers.

### Commercial Scale

- Tool grants and policy controls.
- Runtime quotas and billing.
- Enterprise audit and retention.
- Workspace-level runtime governance.

## P0.5 Runtime Reliability — 2026-11-04

已交付任务租约与独立心跳、取消确认、过期 run fencing、交付日志恢复、幂等重试及任务/产物血缘。验收使用真实进程与视频文件，未对外发布。协议、限制和故障测试见 [Runtime Recovery](../02-domain/runtime-recovery.md)。
