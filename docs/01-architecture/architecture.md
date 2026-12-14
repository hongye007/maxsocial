# MaxSocial Architecture

## Default Stack

```text
apps/web        Next.js + React
apps/api        NestJS
apps/worker     current lightweight scheduler boundary; future durable workflow workers
apps/runtime-cli local pull-based agent and media execution daemon
apps/desktop    Electron macOS shell and Runtime lifecycle bridge
packages/db     Prisma + PostgreSQL
packages/shared DTOs, schemas, constants, platform types
packages/platforms social platform providers
packages/ai     AI provider routing, prompts, task runs, cost logs
packages/media  assets, rendering, FFmpeg integration
packages/config environment and runtime configuration
```

## Infrastructure

```text
PostgreSQL       primary relational database
Redis            cache, rate limits, lightweight queues when needed
Temporal         durable workflows for generation, rendering, publishing, metrics sync
S3/R2/OSS/local  file and asset storage
OpenTelemetry    traces and operational visibility
Sentry or similar error monitoring
Docker Compose   local and self-hosted deployment
```

This block contains both implemented and target infrastructure. PostgreSQL, Redis, Docker Compose,
the Web/API apps, local Runtime, and Electron shell are implemented. The current worker primarily
provides notification processing and scheduler boundaries; Temporal, object storage, OpenTelemetry,
and production error monitoring remain target architecture and must not be described as completed.

Local and remote deployment must check port conflicts before starting services.

## Why This Stack

NestJS is the main business API because MaxSocial needs long-lived product structure: Workspace, RBAC, channels, content, publishing, settings, billing, audit, and provider configuration.

Temporal should shape the workflow model from the beginning because publishing, rendering, and metrics sync are long-running, failure-prone processes. The earliest implementation can keep workflows small, but the domain should not be designed as a short-lived demo queue.

FastAPI can be added later for AI/media-heavy services if Python libraries become important. Go can be added later for upload, webhook ingestion, or high-throughput metrics sync, but it should not be the first business API unless the team changes direction.

## Main Services

### Web App

Primary operator UI:

- Dashboard
- Channels
- Virtual Teams
- Topics
- Content Projects
- Editor
- Calendar
- Assets
- AI Console
- Settings

### API

Owns:

- Authentication and sessions
- Workspace and RBAC
- Channel management
- Virtual team configuration
- Topic and content project APIs
- Publish job APIs
- Admin settings
- AI provider configuration
- Audit events

### Workers

Own:

- Content generation workflow
- Media render workflow
- Publish workflow
- Metrics sync workflow
- Review and compliance workflow

Current correction: `apps/worker` is not yet a general durable workflow engine. Long-running local
agent and media tasks currently use `AgentTask` records plus the pull-based Runtime daemon. The next
reliability step is task lease renewal, interruption recovery, cancellation, and idempotent retry;
Temporal adoption can follow when server-owned workflows require durable orchestration.

## Provider Systems

### Auth Provider

Authentication should use a provider pattern inspired by Postiz:

```ts
interface AuthProvider {
  id: 'local' | 'google' | 'github' | 'generic_oauth';
  generateAuthUrl(input: AuthUrlInput): Promise<AuthUrlResult>;
  exchangeCode(input: ExchangeCodeInput): Promise<AuthTokenResult>;
  getProfile(input: AuthTokenResult): Promise<AuthProfile>;
}
```

MVP should support email/password and Google login. Login identities should be stored separately from channel publishing credentials.

### Platform Provider

Each platform adapter should follow a consistent interface:

```ts
interface PlatformProvider {
  id: string;
  capabilities: PlatformCapabilities;
  authenticate(input: AuthInput): Promise<AuthResult>;
  refreshToken(account: PlatformAccount): Promise<TokenResult>;
  validateContent(input: ValidateContentInput): Promise<ValidationResult>;
  publish(input: PublishInput): Promise<PublishResult>;
  schedule?(input: ScheduleInput): Promise<ScheduleResult>;
  fetchMetrics?(input: MetricsInput): Promise<MetricSnapshot[]>;
  generatePublishPackage(input: PublishPackageInput): Promise<PublishPackage>;
}
```

Unstable or restricted platforms should still be supported through publish packages instead of brittle automation.

### AI Provider

AI providers must be configurable and observable:

- Provider name and type
- Base URL
- Redacted secret
- Enabled status
- Timeout and concurrency
- Capability list
- Default model per capability
- Test connection result
- Cost and usage logs

Runtime generation must resolve provider configuration from backend state, not hard-coded frontend state.

### Agent Runtime

The original MVP did not depend on Codex, Claude Code, or any local CLI agent. The repository now
contains an optional local Runtime and macOS desktop shell implemented ahead of the original phase
order. Core workspace, content, review, and publishing records must still work without a local CLI;
media and power-user agent actions may use it when configured.

The architecture should still leave room for a Multica-inspired runtime layer later:

```text
AgentTask
-> AgentRuntime claims task
-> AgentRuntimeProvider executes
-> AgentEvent streams progress
-> AgentRun completes or fails
```

Runtime layers are now:

- Core: server-owned workspace, content, review, publishing, permission, and audit state.
- Implemented optional layer: local desktop Runtime with task claims, progress events, CLI/media
  providers, artifacts, and completion callbacks.
- Next reliability layer: leases, recovery, idempotent retry, recipe contracts, and managed Runtime
  compatibility.

CLI providers such as Codex, Claude Code, and OpenCode are optional Runtime provider
implementations, not the source of truth for product state. The API remains the control plane and
owns tasks, permissions, work linkage, events, artifact metadata, audit, and completion state.

Current execution contract:

```text
API creates project-bound AgentTask
-> Runtime heartbeat and capability report
-> Runtime claims task
-> Runtime appends progress and artifact metadata
-> API imports completed AgentArtifacts as project Assets
-> work detail reviews output
-> approved Assets enter PublishPackage
```

Production Skills should be resolved through versioned production recipes. A recipe defines
required work inputs, Skill references, Runtime capabilities, provider preferences, expected
artifact manifest, and recovery policy. Raw filesystem Skill paths must not become the product
workflow contract.

### Render Provider

Rendering should be provider-based:

```ts
interface RenderProvider {
  id: 'html-player' | 'hyperframes' | 'ffmpeg' | 'external-ai-video';
  validate(input: RenderInput): Promise<ValidationResult>;
  render(input: RenderInput): Promise<RenderResult>;
  estimateCost(input: RenderInput): Promise<CostEstimate>;
}
```

Current default video rendering uses the MIT-licensed `maxsocial-html` v2 (`html-player`) 6-layer HTML5/Canvas2D/Three.js engine plus FFmpeg (with HyperFrames retained for legacy V2 recipes; the legacy Remotion engine was removed in `8920d5e`), before expensive external AI video.

## Security And Productization

- All private records must be scoped by `workspaceId`.
- All admin actions require server-side role checks.
- Secrets must be encrypted or protected at rest and never returned in plaintext.
- Agent and AI workflows must call controlled tools instead of directly mutating data.
- Local agent runtimes, when added later, must use explicit workspace grants and auditable tool permissions.
- Publishing, deletion, billing, and high-risk actions require explicit confirmation.
- Important changes must write audit events.

## Observability

Minimum production visibility:

- Workflow status and failure reason
- Provider test status
- Publish job status
- AI task input/output references
- Model, prompt version, cost, and duration
- Audit event stream

## P0.5 Runtime Reliability — 2026-11-04

已交付任务租约与独立心跳、取消确认、过期 run fencing、交付日志恢复、幂等重试及任务/产物血缘。验收使用真实进程与视频文件，未对外发布。协议、限制和故障测试见 [Runtime Recovery](../02-domain/runtime-recovery.md)。

## P1 Batch Production — 2026-11-04

ProductionDefault stores revisioned workspace/series recipe and platform defaults. ProductionBatch persists an idempotent request and defaults snapshot; ProductionBatchItem links each work to its original AgentTask and input snapshot. Existing AgentTask retry roots, artifact lineage, asset review and PublishPackage/jobs remain authoritative. Offline enrollment is durable; Runtime claim enforces recipe compatibility and task leases. No second scheduler or automatic publishing workflow is introduced. See [Batch Production And Queue](../02-domain/batch-production-queue.md).

## P1 Performance Feedback — 2026-11-04

FeedbackReview freezes observation windows, source snapshots, policy version, author and optional parent review. FeedbackDecision freezes per-work recommendation, human action, rationale and evidence digest. ContentPlan/Item and generated Series/Topic/Project hold structural feedback references; production inputs and imported assets carry the same provenance. Proposal generation creates no work or series; existing transactional plan confirmation and batch queue remain authoritative. See [Performance Feedback Loop](../02-domain/performance-feedback-loop.md).
