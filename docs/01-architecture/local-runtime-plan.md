# Local Runtime And Media Execution Plan

## Decision

MaxSocial can add a Multica-inspired local runtime layer after the core content
loop is stable. The goal is to reduce server-side execution cost while keeping
MaxSocial as the system of record for content planning, review, publishing, and
audit.

The server remains the control plane. A user-owned local runtime does the heavy
execution work.

```text
MaxSocial Web
-> MaxSocial API / Worker
-> AgentTask / MediaJob / RenderJob
<- Local runtime daemon
   -> user CLI providers
   -> HyperFrames / OpenMontage / FFmpeg
   -> local or user-owned media provider credentials
```

This layer is optional. It must not become a requirement for the MVP workflow.

## Antigravity CLI as a local provider

MaxSocial detects Google's `agy` on `PATH` or at its standard macOS and Linux install path, `~/.gemini/bin/agy`. Sign in once in an interactive `agy` session. In **Settings → CLI Execution**, redetect local CLIs and choose Antigravity CLI as the workspace default if desired. It is also available when choosing the provider for an agent.

Antigravity handles text responses and project Copilot requests using its JSON headless mode. MaxSocial passes the current conversation context, checks the terminal status, and displays the response text. Each call runs in the task directory with interactive tool approvals required. The model is chosen as described in "Default model per CLI" below. See the [Antigravity headless reference](https://antigravity.google/docs/cli/headless/).

## Default model per CLI

Workspace owners and admins can set a default model for each local CLI under **Settings → CLI Execution → Set model**. The models are stored in the workspace setting `local_runtime.cli_models`, for example `{ "codex_cli": "gpt-5.1-codex" }`. They are changed through `PATCH /workspaces/:workspaceId/cli-models` with `{ providerId, model }`; `model: null` removes the override. Each change records the audit event `local_runtime.cli_model_changed`.

New `local_cli_agent` and project Copilot tasks carry the full map as `cliModels`. The Runtime applies the entry for the CLI it actually runs, so the setting still works when no default CLI is selected. Models are applied in this order:

1. A model pinned in the executor profile's `fixedArgs`, such as `--model`, `-m` or Codex `-c model=…`.
2. The workspace default model for that CLI.
3. The CLI's own configured default, such as `~/.codex/config.toml` or `~/.claude/settings.json`.

How the model reaches each CLI:

- **Codex:** the `model` parameter of `thread/start` / `thread/resume`.
- **Claude Code and OpenCode:** `--model <model>`.
- **Antigravity:** `--model=<model>`.

Model names must match `localCliModelPattern` and are passed as a single argv value, never through a shell. The Runtime report records the applied `model`, or `null` when the CLI default was used.

## Calling MaxSocial from an external CLI

Run `pnpm runtime:cli` from the repository. An installed `maxsocial` CLI accepts the
same arguments. Commands return JSON to stdout. Authenticated commands accept
`--api-url` (or `API_URL`) and use `MAXSOCIAL_USER_TOKEN` from the calling
environment. Supply a user session token issued by MaxSocial (`POST /auth/login`),
with the same workspace access as that user. Runtime registration tokens are for
the daemon.

```sh
pnpm runtime:cli tool list
pnpm runtime:cli tool describe project.voice-preview
pnpm runtime:cli skill list --workspace-id "$workspace_id"
pnpm runtime:cli skill show github-trending-video --builtin --workspace-id "$workspace_id"
pnpm runtime:cli tool run workspace.creation-tools --workspace-id "$workspace_id"
pnpm runtime:cli tool run project.voice-preview --workspace-id "$workspace_id" --project-id "$project_id" --idempotency-key "$request_id"
pnpm runtime:cli tool run project.voice-preview-history --workspace-id "$workspace_id" --project-id "$project_id" --sample-version-id "$sample_version_id"
pnpm runtime:cli tool run task.status --workspace-id "$workspace_id" --task-id "$task_id"
```

Voice preview requires a sample in the project conversation, matching SRT, and
a configured default ElevenLabs provider. It may use ElevenLabs credits. A
completed response includes the audition file IDs and synthesis provenance. The
API writes the same conversation and project records as the app. The CLI exits
with status 1 on failure or 2 while an existing request is pending. Supply a
stable `--idempotency-key` and reuse it if the same request needs to be checked
again after a connection failure. Start a new request with a new key.

Skill documents can be read by external agents with `skill show`. Executable
recipes use the server's pinned Skill and project version. For
`github-trending-video`, read `project.context`, then queue
`project.github-prepare` when preparation is needed. Use `task.status` to check
the preparation. Run `project.production-plan` with the ready preparation ID
and the confirmed revision's Skill and template pins. Review the returned plan
and call `project.production-authorize --confirm` with its ID and digest. Then
use `skill run github-trending-video` with the grant ID, plan digest and expected
project generation. Commands with JSON inputs accept `--input path.json` or
`--input -` for stdin. The CLI sends only internal production tasks through this
flow. Preview, review and publishing remain separate stages in MaxSocial.

## Goals

- Reduce MaxSocial server pressure for expensive agent and media work.
- Let users run Codex, Claude Code, OpenCode, Gemini, and similar CLIs on their
  own machines.
- Let users keep provider credentials, such as Doubao Voice, fal, ElevenLabs, or
  local GPU settings, on their own machines when desired.
- Keep MaxSocial responsible for workspace permissions, content state, review
  gates, publish packages, audit events, and notifications.
- Make media outputs first-class MaxSocial assets after they are uploaded.

## Non-Goals

- Do not let browsers directly run local commands.
- Do not let local agents write MaxSocial database records directly.
- Do not require a desktop app to use the local runtime.
- Do not make local CLI runtimes part of the MVP acceptance path.
- Do not bypass publish validation, review approval, or high-risk confirmation
  gates.
- Do not store user media provider secrets in plaintext on the server.

## Architecture

### Server Control Plane

The API and workers own product state and orchestration:

```text
Workspace
Channel
VirtualTeam
Topic
ContentProject
ContentVariant
MediaBrief
MediaJob
VoiceoverJob
RenderJob
AgentTask
AgentRun
AgentEvent
Asset
RenderOutput
AuditEvent
Notification
```

The server creates tasks and records progress. It does not directly execute
HyperFrames, OpenMontage, FFmpeg, or local CLI providers in the local runtime
mode.

### Local Runtime Daemon

The local daemon is a user-owned background process. It can be started from a
future desktop app or from a standalone CLI.

Responsibilities:

- Load local runtime configuration.
- Register runtime capabilities with MaxSocial.
- Send heartbeat and runtime health.
- Claim approved tasks from the server.
- Prepare an isolated local work directory.
- Start an allowed agent CLI or media adapter.
- Stream logs and structured events back to MaxSocial.
- Upload generated artifacts.
- Report completion, failure, cancellation, duration, and usage.

The daemon should use pull-first communication:

```text
daemon -> server: register
daemon -> server: heartbeat
daemon -> server: claim task
daemon -> server: append event
daemon -> server: upload artifact
daemon -> server: complete task
```

WebSocket can be added later as a wake-up channel, but claiming still happens
through a server-side state transition.

Readiness responses should include safe recent activity evidence, such as the
last claimed task id/status/time and the last terminal task id/status/time.
This gives operators a quick demo and support signal that the local daemon/CLI
has actually claimed and completed work, without returning task input, result
payloads, artifact paths, runtime tokens, or provider secrets.
Readiness and support bundles should also include `runtimeHealthEvidence` with
runtime count, online count, fresh-heartbeat count, last heartbeat timestamp,
heartbeat age, stale threshold, and health status (`ready`, `stale`, `offline`,
or `not_registered`). This evidence is intended for production support and demos
and must not include runtime tokens, provider credentials, local filesystem
paths, daemon logs, or task payloads.
Readiness and support bundles should additionally include `recoveryEvidence`
that summarizes the current recovery posture: action-required vs no-action,
primary blocker, primary action, next required runbook step, runtime health
status, and whether doctor, daemon, and LaunchAgent status were reported. This
evidence must be derived from already-redacted readiness/runbook/doctor state
and must not include local logs, runtime tokens, task payloads, provider secrets,
or local file contents.

Readiness responses also expose a versioned local runtime handoff runbook. The
runbook owns the CLI command templates for registration, local provider pointer
configuration, background daemon startup, LaunchAgent setup, and diagnostics.
Templates must use placeholders such as `<api-url>`, `<workspace-id>`, and
`<session-token>` instead of returning real session tokens or provider secrets.
Each runbook step should include a computed status and short safe detail so the
UI can show whether registration, provider pointers, daemon activity, and
diagnostics are done, pending, attention-needed, or optional without inspecting
local files or secret-bearing diagnostic payloads.
The runbook should also include a summary with required-step progress and the
next required step so demos and support handoffs can quickly show whether the
local runtime setup is complete or where the operator should continue.
Provider configuration drafts in the runbook should expose only provider id,
capability, credential mode, local environment variable name, non-secret default
settings, and status. The actual provider credential value is still written and
stored by the user-owned runtime CLI on the local machine.
Drafts should also name the local provider config file and server persistence
policy so operators can see that MaxSocial stores status/env-reference metadata
while secret values stay in the user's local environment or local runtime setup.
Provider drafts can include a safe `providers.json` preview that matches the
runtime CLI config schema. The preview must use env var names and placeholders
such as `<generated-locally>`, never live secret values or proof that a local
file has already been written.
Each provider draft should include validation checks for CLI schema shape,
plaintext-secret absence, credential reference mode, and server pointer-only
persistence so the safety posture is visible without a local runtime installed.
Readiness should include a share-safe support summary with overall status,
runbook progress, first blocker, provider validation count, recent activity,
and an explicit redaction policy. This summary is intended for demos and
support handoffs and must not contain task inputs, artifact paths, runtime
tokens, or provider secret values.
Readiness should also include a share-safe support bundle that packages the
same summary with runbook progress, required command templates, provider
validation status, and recent task activity evidence. The bundle is for
operator handoff and support tickets; it must keep command values as
placeholders and must not include task input bodies, artifact local paths,
runtime tokens, or provider secret values.
The support bundle should be schema-versioned and include redaction checks for
runtime tokens, provider secret values, task input/result payloads, and artifact
local paths so the share-safe claim is machine-checkable.
It should also include a support-ticket triage summary with status, severity,
owner, issue code, next runbook step, and recommended action. This makes the
bundle directly usable in demos and support handoffs without asking operators to
interpret raw blocker lists.
The bundle should include a backend-owned handoff checklist for required
runbook completion, provider validation, redaction checks, recent activity, and
support ticket closure so demo/support readiness can be verified from the same
API response across Web, CLI, and support tooling.
Provider entries inside the support bundle should carry safe configuration
evidence from the runbook draft, including status and a reason code such as
`provider_not_configured`, `provider_credential_missing`, or
`provider_configured`. These fields make provider pointer setup diagnosable from
the exported bundle without copying local provider credentials or local config
file contents.
Readiness and support bundles should also include safe workspace configuration
evidence for the local-runtime chain: virtual team count, enabled virtual
employee count, workspace skill count, role-skill binding count, latest
configuration timestamp, status, missing requirement codes, and recent
configuration change audit summaries. Audit summaries should include audit event
id, action, entity type/id, change time, and a whitelist metadata summary such
as role, skill count, changed field count, and plaintext-secret posture. This
evidence must not include actor identity, virtual employee instructions, skill
markdown/content, task inputs, task result payloads, runtime tokens, or provider
secrets.
The runtime CLI should be able to export this bundle through a runtime-scoped
read-only endpoint. The CLI uses its runtime token, does not need to persist the
user session token, and receives only the support bundle rather than the full
workspace readiness response. The Web squads surface should also offer an
owner/admin/operator export action for the same share-safe bundle so demos and
support handoffs do not require terminal access.
If the runtime CLI attempts a duplicate support bundle export during cooldown,
it should exit non-zero with a short human-readable retry-after message instead
of printing the raw API response, runtime token, provider secrets, local paths,
task payloads, or skill content.
Workspace members outside owner/admin/operator should be rejected from Web
support bundle export. Member rejections should write a safe audit event with
the member role, denial reason, and requested action, without creating a
support bundle, notification, delivery job, runtime token evidence, or secret
payload.
Readiness support bundles should include a safe `exportPolicy` with allowed
roles, current role, role permission, export source, export permission,
cooldown state, retry-after seconds, next allowed timestamp, denied-audit
action, and rate-limit audit action so Web surfaces can disable export
affordances before a user attempts an unauthorized or cooldown-blocked handoff.
Each runtime-scoped support bundle export should write an audit event with safe
summary metadata such as schema version, ticket status, checklist counts, and
redaction check counts. The audit record must not store the full bundle,
runtime token, task payloads, provider secrets, or local artifact paths. After
operator notifications and delivery jobs are created, the audit metadata should
also store only safe notification and delivery job ids/counts so the audit trail
can be matched to downstream operator visibility without copying payloads.
Support bundle exports should be cooldown-limited per workspace and export
source, such as Web squads or runtime CLI. A cooldown rejection should return a
rate-limit response and write a safe `agent_runtime.support_bundle_export_rate_limited`
audit event with export source, reason, requested action, cooldown seconds, and
retry-after seconds. Rate-limited attempts must not create a support bundle,
operator notification, delivery job, runtime token evidence, task payload, or
provider secret payload.
The exported bundle should include safe export evidence, including audit event
id, action, entity type/id, export source, exported timestamp, notification
ids/count, and notification delivery job ids/count, so a pasted support bundle
can be matched back to the server audit trail, operator notification trail, and
delivery queue.
Readiness support bundles should also expose the most recent persisted export
evidence from audit metadata as `lastExportEvidence`, keeping refreshed Web
surfaces and support handoffs connected to the latest audit/notification/
delivery trail without requiring another export.
Readiness support bundles should also expose the most recent denied Web export
attempt as `lastDeniedExportEvidence`, limited to the audit event id, action,
member role, denial reason, requested action, and denial timestamp. This gives
owners and operators a security/support signal without returning actor identity,
runtime tokens, provider secrets, notification payloads, delivery payloads, or
the support bundle body.
Readiness support bundles should also expose the most recent rate-limited export
attempt as `lastRateLimitedExportEvidence`, limited to the audit event id,
action, entity type/id, export source, reason, requested action, retry-after
seconds, cooldown seconds, last export audit id/time, and rate-limited
timestamp. This gives operators a safe production signal for export cooldowns
without returning actor identity, support bundle contents, runtime tokens,
provider secrets, task payloads, notification payloads, delivery payloads, or
local paths.
The export should also create an operator-facing notification routed as a
review event. Notification metadata should include the audit event id and safe
ticket/checklist counts, not the full bundle, runtime token, task payloads,
provider secrets, or local artifact paths.

### Client CLI

Provide a single local binary, for example:

```text
maxsocial
```

Suggested commands:

```text
maxsocial login
maxsocial runtime start
maxsocial runtime stop
maxsocial runtime restart
maxsocial runtime status
maxsocial runtime logs
maxsocial runtime readiness
maxsocial runtime support-bundle
maxsocial provider list
maxsocial provider test doubao-voice
maxsocial media upload <path>
```

The CLI can also expose read/write tools for agent tasks, but those tools must
call MaxSocial APIs and honor task-scoped authorization.
`maxsocial runtime status` should include a safe local provider pointer summary
with provider config path, config-file existence, provider summary status
(`not_configured`, `incomplete`, or `ready`), provider count, configured provider
count/id list, and missing credential count/id list. It must not print runtime
token values, provider secret values, local provider settings values, task
payloads, or skill content.
`maxsocial runtime doctor` should include the same provider config existence
flag and provider summary so terminal diagnostics and uploaded diagnostic
reports use the same setup language as `runtime status`, without printing
provider secret values or local provider setting values.
`maxsocial runtime readiness` should call a runtime-token read-only endpoint
that returns the server-side readiness snapshot for the runtime workspace
without exporting a support bundle, creating operator notifications, writing
delivery jobs, or returning support-bundle export policy. This lets local
operators confirm provider coverage, runtime health, recovery state, and recent
activity from the terminal before escalating to a formal support bundle export.
It may also provide a `--summary` mode that prints a short human-readable
status, health, support summary, provider coverage, last terminal task, and
next action for demos and first-line support, while keeping the full JSON
available by default for automation. Summary output should apply a final CLI
redaction pass for runtime-token and secret-like text before printing, even
though the server readiness response is already designed to be share-safe.

## Task Flow

```text
1. User creates or approves a media action in MaxSocial.
2. Server creates MediaJob and AgentTask.
3. Local daemon heartbeats and sees work is available.
4. Local daemon claims the task.
5. Server returns a task bundle.
6. Daemon creates a local work directory.
7. Daemon starts the selected agent CLI or media pipeline.
8. The agent CLI uses local tools and provider adapters.
9. Daemon collects outputs and reports.
10. Daemon uploads assets and marks the run complete or failed.
11. Server links outputs to ContentProject, RenderJob, and review state.
12. UI receives AgentEvents and asset updates through normal server APIs.
```

Suggested local work directory:

```text
~/.maxsocial/workspaces/<workspaceId>/<projectId>/<jobId>/
  input/
    media-brief.json
    brand-guide.md
    platform-rules.json
    provider-config.json
  workdir/
  output/
    voiceover.wav
    final.mp4
    cover.png
    captions.srt
    render-report.json
    provider-decisions.json
```

## Media Provider Organization

Media capabilities should be provider-based, not hard-coded into one agent.

```text
AgentRuntimeProvider
  local-codex-cli
  local-claude-cli
  local-opencode-cli
  local-gemini-cli

VoiceProvider
  doubao-voice
  piper-tts
  elevenlabs

RenderProvider
  hyperframes
  remotion
  ffmpeg

MediaPipelineProvider
  openmontage
```

### HyperFrames

HyperFrames should be treated as a render provider for motion-graphics-heavy
outputs.

Typical use:

```text
RenderJob(provider=hyperframes)
-> daemon materializes a HyperFrames workspace
-> agent or adapter runs lint / validate / render
-> daemon uploads final.mp4, cover.png, and render-report.json
```

HyperFrames is suitable for kinetic typography, product promos, website-to-video,
launch reels, data cards, and SVG/GSAP character animation.

Current implementation boundary:

- `runtime-cli` can register the `render` capability.
- `render` tasks are dispatched to a HyperFrames CLI adapter.
- The adapter defaults to dry-run metadata and does not execute local commands.
- Real local rendering requires `MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED=true`.
- The real command boundary is `npx hyperframes render <compositionPath> --output <outputPath>`.
- Render events and artifact metadata must not contain local secrets.

### Doubao Voice

Doubao Voice should be a voice provider with both an adapter and a skill.

The adapter is executable code that:

- Reads credentials from the selected credential source.
- Calls the Doubao Voice API.
- Writes audio output.
- Writes metadata such as provider, voice, duration, text hash, and request
  settings.
- Redacts secrets in all logs and events.

The skill is guidance for the agent:

- When to use Doubao Voice.
- Which voice style fits the media brief.
- Output naming conventions.
- Fallback and retry rules.
- Secret-handling rules.

Suggested outputs:

```text
output/voiceover.wav
output/voiceover.metadata.json
```

Current implementation boundary:

- `runtime-cli` can register the `voiceover` capability.
- `voiceover` tasks are dispatched to the local Doubao Voice adapter.
- The adapter uses the unidirectional TTS HTTP endpoint:
  `https://openspeech.bytedance.com/api/v3/tts/unidirectional`.
- The request uses `X-Api-Key`, `X-Api-Resource-Id`, and JSON
  `req_params.text`, `req_params.speaker`, and `audio_params`.
- Default resource id is `seed-tts-2.0`.
- Default speaker is `zh_male_liufei_uranus_bigtts`.
- The adapter defaults to dry-run metadata and simulated word timings.
- Real TTS requires `MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED=true` and a local env
  reference such as `DOUBAO_API_KEY`.
- Provider config stores only the env var name and non-secret settings such as
  `speaker`, `format`, `sampleRate`, `resourceId`, or `endpoint`.

### Workspace Skill Operability

Workspace skill summaries expose a safe `roleBindingCount` so owners, admins,
and operators can see whether a playbook is currently bound to virtual
employees. The list response still omits full playbook content, and lower
privilege members continue to receive only redacted summaries.

### OpenMontage

OpenMontage should initially be integrated as an external media pipeline
provider. MaxSocial should not absorb its whole pipeline into the server.

Use OpenMontage for complex media jobs:

- Reference-video analysis.
- Short-video repurposing.
- Documentary montage.
- TTS, subtitles, music, and render orchestration.
- Remotion, HyperFrames, and FFmpeg selection.

Expected outputs:

```text
media-plan.json
final.mp4
cover.png
captions.srt
render-report.json
provider-decisions.json
cost-report.json
```

MaxSocial imports those outputs as assets and run metadata. OpenMontage should
not decide MaxSocial workflow state directly.

Current implementation boundary:

- `runtime-cli` can register the `media_pipeline` capability.
- `media_pipeline` tasks are dispatched to an OpenMontage pipeline adapter.
- The adapter defaults to dry-run metadata and does not execute local commands.
- Real OpenMontage execution is blocked until a reviewed adapter and explicit
  rollout gate exist.
- Dry-run reports include a media plan, expected outputs, provider decisions,
  and no plaintext credentials.

## Credential Modes

Support three credential modes over time:

```text
local_env
local_runtime_secret
hosted_secret
```

### local_env

The server stores only an environment variable reference, such as:

```text
DOUBAO_API_KEY
```

The daemon reads the actual value from the user's machine.

### local_runtime_secret

The user configures a credential in the MaxSocial UI, selects a local runtime,
and the secret is stored on that user's machine.

Flow:

```text
1. Daemon registers a public key with the server.
2. User enters provider secret in the UI.
3. Browser or server encrypts the secret for that runtime public key.
4. Server stores or relays ciphertext only.
5. Runtime pulls ciphertext, decrypts locally, and writes to local secure storage.
6. Runtime returns configured/tested status.
7. Server stores only credentialRef, runtimeId, fingerprint, and status.
```

Local storage preference:

```text
macOS: Keychain
Windows: Credential Manager
Linux: Secret Service / libsecret
Fallback: encrypted ~/.maxsocial profile store
```

Server record example:

```json
{
  "provider": "doubao_voice",
  "credentialMode": "local_runtime_secret",
  "runtimeId": "runtime_macbook_001",
  "credentialRef": "local://doubao_voice/default",
  "fingerprint": "sha256:...",
  "status": "configured",
  "lastTestAt": "2026-07-07T00:00:00.000Z"
}
```

### hosted_secret

This is a later option for teams that want server-managed credentials. It
requires encrypted secret storage, strict redaction, rotation, audit, and
operator controls. It should not be the first local runtime credential mode.

## Security Boundaries

- Agent tasks are workspace-scoped.
- Every task claim must be authenticated and authorized.
- The server issues task-scoped tokens for local agents.
- Local agents can call MaxSocial tools only through scoped APIs.
- Local agents cannot bypass review, validation, publish, or billing gates.
- Provider secrets never appear in task bundles, logs, events, or artifact
  metadata.
- High-risk tools such as publishing, deleting content, inviting members, or
  changing billing require server-side confirmation gates.
- Daemon output is treated as untrusted until the server validates and imports
  artifacts.

## Data Model Additions

Post-MVP additions can extend the existing planned model:

```text
AgentRuntime
AgentRuntimeProvider
AgentTask
AgentRun
AgentEvent
AgentToolGrant
MediaBrief
MediaJob
MediaArtifact
ProviderCredentialReference
ProviderDecision
```

Existing models remain the destination for product outputs:

```text
Asset
RenderTemplate
RenderJob
RenderOutput
VoiceoverJob
SubtitleTrack
ContentProject
PublishPackage
AuditEvent
Notification
```

## First Implementation Slice

The first slice should prove a small media loop:

```text
ContentProject
-> MediaBrief
-> local runtime claim
-> local agent CLI
-> Doubao Voice adapter
-> HyperFrames render
-> asset upload
-> review
-> publish package
```

Keep OpenMontage out of the first slice unless a real project already needs the
full pipeline. Add it as the second media pipeline provider after the runtime
contract is stable.

### Foundation Slice Status

The first implementation slice adds the server-side runtime control plane:

- local runtime registration
- runtime heartbeat
- task creation
- pull-based claim
- event append
- artifact metadata append
- task completion

This slice intentionally uses a mock executor contract. Doubao Voice,
HyperFrames, OpenMontage, local secret storage, and a packaged `maxsocial`
runtime CLI remain follow-up slices.

The second implementation slice adds a local CLI skeleton that can register a
runtime, store a local runtime token, heartbeat, claim one mock task, append
mock event/artifact metadata, and complete the task. It is still a mock executor
and does not run real local provider commands.

The third implementation slice adds a foreground daemon loop with bounded smoke
mode, idle/backoff intervals, and SIGINT/SIGTERM shutdown. It still runs only
the mock executor and does not start real local provider commands.

The fourth implementation slice adds local JSONL runtime logs and a
`runtime logs` command so foreground daemon runs can be inspected before service
installation, log rotation, or remote log streaming exists.

The fifth implementation slice adds pid-file based process status, stop, and
foreground restart commands. It is intentionally not a LaunchAgent or detached
background installer yet.

The sixth implementation slice adds detached `runtime start --background`.
It reuses the same foreground loop in a child process and remains separate from
OS-level service installation or auto-start.

The seventh implementation slice adds macOS LaunchAgent plist
generation/install/status/uninstall commands. It writes/removes only the
user-level plist definition and intentionally does not call `launchctl
bootstrap` or auto-start the runtime.

The eighth implementation slice adds local provider registry/config/status/test
commands for Doubao Voice, HyperFrames, and OpenMontage references. It stores
local environment variable names and non-secret settings only; provider secret
values remain on the user's machine and are not written to the server or local
provider config file.

The ninth implementation slice maps Multica-style skills into MaxSocial's
virtual team model. Workspace skills can now be created, listed, and bound to
existing `VirtualTeamRole` records, treating roles as virtual employees while
keeping execution optional for the core MVP path. Skill lists expose only
summaries to workspace members; a permission-checked detail endpoint returns the
full playbook only to owner/admin/operator users for editing, and the same roles
can update skill name, description, tags, metadata, and content without changing
the stable slug used by bindings. Skill-bound local runtime task creation also
requires owner/admin/operator access, and task list responses redact full skill
content for lower-privilege workspace members so task APIs cannot bypass the
playbook detail permission boundary. Skill slugs are unique per workspace and
duplicate slugs return a configuration conflict instead of an internal server
error.

The tenth implementation slice materializes claimed runtime tasks into a local
task workspace before execution. The runtime writes `input/task.json`,
`input/virtual-employee.json`, `input/skill-bundle.json`, and
`input/skills/*.md` for skill-bound tasks, plus `workdir/` and `output/`
directories for provider adapters. Runtime events report only safe summary
metadata such as file count and skill count; local paths stay in local artifact
access metadata and provider secrets are not written by the runtime.

The eleventh implementation slice adds an OpenMontage `media_pipeline` dry-run
adapter. Runtime registration, readiness, Web setup commands, and smoke coverage
now include `media_pipeline`/`openmontage`, while real OpenMontage command
execution stays blocked until a reviewed adapter and rollout gate exist.

The twelfth implementation slice adds agent task diagnostics. Operators can
inspect a workspace-scoped task diagnostics view with task status, assigned
runtime, readiness blockers, provider coverage, recent runs, recent events,
artifact access metadata, checks, and recovery recommendations. Diagnostics do
not return task input bodies, skill content, runtime tokens, or local provider
secret values.

The thirteenth implementation slice adds controlled task cancellation.
Owner/admin/operator users can cancel pending or running runtime tasks with a
`CANCEL_AGENT_TASK` confirmation, creating audit and task event evidence.
Cancelled tasks are no longer claimable and runtime completion attempts are
rejected instead of overwriting the cancelled state.

The fourteenth implementation slice adds agent task retry. Owner/admin/operator
users can create a new pending retry task from a failed or cancelled task while
preserving the original task record, input bundle, project link, task events,
and audit lineage. Completed tasks cannot be retried. Each failed or cancelled
source task can create one replacement; if the replacement later fails, retry
the replacement task instead of creating duplicate replacements from the same
source.

The fifteenth implementation slice adds completion and failure audit evidence.
When a runtime marks a task completed or failed, the server updates the task and
run state in the same transaction as an `agent_task.completed` or
`agent_task.failed` audit event. The audit metadata records safe operational
context such as task kind, runtime id, run id, project id, artifact count, and a
redacted failure reason, without copying task input, task result payloads,
runtime tokens, or provider secrets into the audit stream.

The sixteenth implementation slice adds operator-facing notifications for local
runtime task state changes. Completed, failed, cancelled, and retry-created
tasks now create workspace notifications for active owner/admin/operator
members, reusing the existing notification delivery queue and route categories.
Failure and cancellation events route as failure notifications; completion
routes as success; retry-created routes as review. Notification metadata keeps
the same safe operational boundary as audit metadata and does not include task
input, task result payloads, runtime tokens, local paths, or provider secrets.

The seventeenth implementation slice makes diagnostics visible in the squads
runtime workbench. Recent runtime tasks now render a diagnostics detail panel
with readiness state, provider coverage, checks, run history, event timeline,
artifact access metadata, and recovery recommendations. The panel uses the
existing workspace-scoped diagnostics API and keeps the same redaction boundary:
no task input bodies, skill content, runtime tokens, local secrets, or provider
secret values are shown.

The eighteenth implementation slice adds a setup checklist to the squads runtime
workbench. The checklist derives setup state from existing readiness,
provider-coverage, runtime heartbeat, uploaded doctor report, LaunchAgent, and
task-claimability data. It guides operators through runtime registration,
daemon heartbeat, capability coverage, local provider pointers, doctor upload,
LaunchAgent installation, and pending-task claimability without introducing a
new server endpoint or storing local provider secrets on the server.

The nineteenth implementation slice imports completed runtime artifacts into the
project asset list. When a project-bound runtime task completes successfully,
the server registers each `AgentArtifact` as an `Asset` with source
`local_runtime`, links it to the workspace, content project, task, and artifact,
and stores only safe operational metadata such as runtime id, run id, task kind,
and import source. The project API now returns recent assets, and the project
workbench shows imported runtime outputs beside variants. This is still a
metadata import boundary: local runtime output files are not copied to server
storage in this slice, and provider secrets or task inputs are not duplicated
into asset metadata.

The twentieth implementation slice adds asset-import auditability. New
`local_runtime` assets create `asset.imported_from_runtime` audit events with
project id, task id, artifact id, runtime id, run id, task kind, filename,
content type, byte size, and storage mode. Asset creation stays idempotent per
workspace/artifact pair, and duplicate completion attempts do not create
duplicate asset rows.

The twenty-first implementation slice adds operator-facing notifications for
runtime asset imports. Newly imported `local_runtime` assets create
`asset.imported_from_runtime` notifications for active owner/admin/operator
members and route through the existing success notification category. Duplicate
completion attempts that do not create new asset rows do not send duplicate
asset-import notifications.

The twenty-second implementation slice hardens terminal task handling. Runtime
completion, event append, and artifact append calls are rejected once an
`AgentTask` is already `completed`, `failed`, or `cancelled`, so stale local
daemons cannot overwrite terminal state, pollute diagnostics, or retrigger
completion audit, notification, or asset-import side effects.

The twenty-third implementation slice makes runtime completion concurrency-safe.
Task completion now performs the terminal state transition through a
transactional conditional update, so concurrent completion callbacks serialize
to one successful transition and one rejected stale callback before audit,
notifications, run state, or asset imports are written.

The twenty-fourth implementation slice gives runtime event and artifact appends
the same concurrency boundary. Append calls now conditionally touch the task row
inside the same transaction that creates the event or artifact, so completion
and append callbacks serialize around the task's terminal transition. An append
either lands before the terminal completion timestamp or is rejected as stale;
it cannot cross the completion boundary and pollute diagnostics afterward. The
completion timestamp is generated only after the completion transaction has
acquired the task row, so `completedAt` reflects the actual terminal boundary
rather than the request arrival time.

The twenty-fifth implementation slice makes operator cancellation concurrency
safe with runtime completion. Cancellation now uses the same transactional
conditional task-row boundary before writing cancel run state, task events,
audit, or notifications. When an operator cancel and a runtime complete arrive
together, exactly one terminal transition succeeds and the loser receives an
actionable `400` instead of overwriting state or surfacing an unexplained server
error.

The twenty-sixth implementation slice makes retry creation concurrency-safe.
Retry creation now locks the failed or cancelled source task and checks the
source task's retry lineage event before creating a replacement. Concurrent
retry requests serialize to one pending replacement task and one actionable
`400`, avoiding duplicate local runtime work for the same recovery action.

## Verification

Minimum smoke coverage for the first slice:

- Runtime can register and heartbeat.
- Runtime can claim only tasks for authorized workspaces.
- Runtime events appear in the UI through server APIs.
- A local voiceover job produces an audio asset.
- A local HyperFrames render job produces a video asset.
- A local OpenMontage media pipeline job produces a dry-run pipeline report.
- A skill-bound virtual employee task materializes local `input/` files for the
  task, virtual employee, skill bundle, and skill markdown.
- Workspace skills support permission-checked detail reads and playbook updates
  while list responses keep full content redacted.
- Agent task diagnostics expose safe recovery context and reject outsiders.
- Agent task cancellation blocks stale runtime claims, writes audit evidence,
  and rejects outsiders.
- Agent task retry creates a claimable replacement task from failed/cancelled
  work, writes audit lineage, and rejects outsiders.
- Concurrent retry requests for the same failed/cancelled source task serialize
  to one pending replacement task and one rejected duplicate.
- Agent task completion and failure write audit evidence in the same state
  transition that updates the task and run, without leaking runtime tokens or
  provider secrets.
- Terminal agent tasks reject stale runtime completion, event append, and
  artifact append attempts without overwriting task state, polluting
  diagnostics, or creating duplicate project assets.
- Concurrent runtime completion callbacks serialize to exactly one successful
  terminal transition before completion side effects are written.
- Concurrent runtime completion and append callbacks preserve the terminal
  boundary: accepted events and artifacts must not be created after the task's
  completed timestamp.
- Concurrent operator cancellation and runtime completion callbacks serialize
  to exactly one successful terminal transition without overwriting task state
  or returning server errors.
- Agent task completion, failure, cancellation, and retry creation create
  operator-facing notifications and failure-routed delivery jobs without secret
  leakage.
- The squads runtime workbench shows task diagnostics details covering checks,
  run history, timeline, artifact metadata, provider coverage, and recovery
  recommendations without exposing task inputs or secrets.
- The squads runtime workbench shows a setup checklist derived from existing
  readiness, provider coverage, doctor upload, LaunchAgent, and task
  claimability data.
- Project-bound completed runtime artifacts are registered as `Asset` records
  and shown in the project workbench without copying task inputs or provider
  secrets into asset metadata.
- Runtime-imported project assets create `asset.imported_from_runtime` audit
  events while preserving the same no-runtime-token/no-provider-secret boundary.
- Runtime-imported project assets create `asset.imported_from_runtime`
  operator notifications through the existing notification queue.
- Failed provider configuration creates a visible failed run and audit event.
- No provider secret is returned by any API.

## Phase Boundary

This plan belongs after the MVP content loop and before broad autonomous agents.
It is a power-user execution layer, not the default path for first-time users.
