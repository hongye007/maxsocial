# Non Trend Radar Product Loop Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every commercial product loop outside Trend Radar: agent setup, agent chat, work creation, media production, runtime provider routing, controlled publishing, and system/email configuration.

**Architecture:** MaxSocial is the control plane. The backend owns agents, works, media tasks, publish packages, publish jobs, settings, audit events, and notifications. Runtime daemon/CLI providers execute approved tasks and return artifacts; they do not own product state. Trend Radar is excluded from this round except as an upstream source that can create topics or works.

**Tech Stack:** Next.js web, NestJS API, Prisma/PostgreSQL, shared Zod schemas, local runtime CLI/daemon, existing publishing and notification services.

---

## Closure Acceptance

The non-Trend-Radar loop is considered product-closed when this path works with persisted records and audit evidence:

```text
Create/configure agent
-> chat with agent
-> create work from conversation
-> generate variants or script
-> create media tasks
-> runtime provider claims and returns artifacts
-> work detail shows stage/readiness/assets
-> create publish package
-> schedule or explicitly confirm external delivery
-> audit + notification + diagnostics preserve what happened
```

Commercial-grade means no fake success, no plaintext secrets, no empty high-risk POST, and no frontend-only state for agents or works.

## Slice A: Agent Profiles Backend Closure

**Files:**
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/local-runtime/local-runtime.controller.ts`
- Modify: `apps/api/src/local-runtime/local-runtime.service.ts`
- Modify: `apps/web/src/lib/api/client.ts`
- Modify: `apps/web/src/features/agents/agent-chat-page.tsx`
- Test: `scripts/smoke-agent-profiles.mjs`

- [x] Add shared schemas for creating, updating, and archiving `AgentProfile`.
- [x] Expose backend system preset agents together with workspace custom agents.
- [x] Add update and archive API endpoints with workspace RBAC and audit events.
- [x] Validate conversation creation against either a system preset or an active custom agent profile.
- [x] Add API smoke coverage for create, update, archive, preset listing, provider options, work creation, media task creation, work detail, and invalid conversation rejection.
- [x] Add UI edit/archive actions for custom agents.
- [x] Show provider/model/runtime posture on each custom agent row.
- [x] Merge description, persona, and instructions into one user-managed `Agent setup` field. Keep the legacy `persona` column as a synchronized compatibility mirror, and inject the server-owned setup into runtime task instructions.

## Slice B: Runtime Provider And Model Routing

**Files:**
- Modify: `apps/api/src/local-runtime/local-runtime.service.ts`
- Modify: `apps/runtime-cli/src/provider-registry.ts`
- Modify: `apps/runtime-cli/src/runtime-runner.ts`
- Modify: `apps/web/src/features/agents/agent-chat-page.tsx`
- Modify: `apps/web/src/features/settings/settings-page.tsx`

- [x] Add `GET /workspaces/:workspaceId/agent-provider-options` derived from latest online runtime provider manifests.
- [x] Return agent-capable providers first: `local_cli_agent`, `codex_cli`, `claude_cli`, `opencode_cli`.
- [x] Include provider profile/model choices from runtime manifests without exposing local secrets.
- [x] Store selected provider/profile/model in `AgentProfile`.
- [x] Add task input routing hints: `preferredProviderId`, `preferredProfileId`, `preferredModel`.
- [x] Make runtime claim skip incompatible preferred providers when another runtime cannot execute the task.
- [x] Surface provider mismatch in task diagnostics.
- [x] Add UI diagnostics for offline runtime, missing provider profile, and incompatible preferred provider.

## Slice C: Work, Agent, And Media Closure

**Files:**
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/projects/project.service.ts`
- Modify: `apps/api/src/projects/project.controller.ts`
- Modify: `apps/web/src/lib/api/client.ts`
- Modify: `apps/web/src/features/publishing/publishing-page.tsx`
- Modify: `apps/web/app/works/page.tsx`
- Test: `scripts/smoke-agent-profiles.mjs`

- [x] Add endpoints to create a work from an agent conversation and attach brief/script context.
- [x] Add backend work detail endpoint with stage checklist, assets, publish readiness, linked agent, media tasks, packages, jobs, and next actions.
- [x] Make Works detail panel consume backend work detail when available, with a local fallback.
- [x] Preserve the work list/detail product surface instead of a dashboard collage.
- [x] Add formal persisted work stage metadata if the inferred stage checklist becomes insufficient.
- [x] Add optional first-class `agentProfileId` / `agentMode` relation on works when agent ownership must be queried without audit metadata.
- [x] Add UI action from agent chat to create/refresh a work using the backend `from-agent` endpoint.

## Slice D: Media Execution Closure

**Files:**
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/local-runtime/local-runtime.service.ts`
- Modify: `apps/runtime-cli/src/provider-registry.ts`
- Modify: `apps/runtime-cli/src/runtime-runner.ts`
- Modify: `apps/runtime-cli/src/runtime-executor.ts`
- Modify: `apps/web/src/features/settings/settings-page.tsx`

- [x] Add media task input contracts for voiceover, render, and media pipeline.
- [x] Let backend create media tasks from a work stage and expected output assets.
- [x] Store returned runtime artifacts as `Asset` records attached to the work and task.
- [x] Include media task and asset status in work detail readiness.
- [x] Let runtime providers execute Doubao TTS, HyperFrames render, and OpenMontage pipeline through reviewed guarded adapters.
- [x] Preserve real Doubao audio bytes and real HyperFrames output files as `file://` runtime artifacts instead of fake media placeholders.
- [x] Add diagnostics for missing local media env variables and failed render outputs through provider readiness, runtime doctor, task diagnostics, and support bundle evidence.
- [x] Update inferred work stage from task completion/failure and expose failed-stage diagnostics directly in the Works detail UI.

## Slice E: Controlled Publishing Closure

**Files:**
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/publishing/publishing.controller.ts`
- Modify: `apps/api/src/publishing/publishing.service.ts`
- Modify: `apps/web/src/lib/api/client.ts`
- Modify: `apps/web/src/features/calendar/calendar-page.tsx`
- Modify: `scripts/smoke-publishing.mjs`
- Modify: `scripts/smoke-web-publishing.mjs`
- Modify: `scripts/smoke-telegram-v1.mjs`
- Modify: `scripts/smoke-telegram-live.mjs`
- Modify: `docs/02-domain/publishing-real-delivery-rollout.md`

- [x] Treat publish package creation as the boundary from approved work to publishing.
- [x] Keep manual-package providers honest through handoff checklist and package metadata instead of fake success.
- [x] Promote Telegram, Slack, and Discord through guarded dry-run/mock/safe-skip paths with real-send env gates.
- [x] Add explicit publish confirmation body before external delivery (`RUN_EXTERNAL_DELIVERY`).
- [x] Persist provider request/response metadata, release URL, external ID, audit, and notifications for controlled delivery.
- [x] Rename or split `publish_job.external_delivery_dry_run` audit/notification action when `deliveryResult.dryRun === false` but real send is still safe-skipped.
- [x] Add/refresh rollback runbook for failed or accidental real delivery.
- [x] Add one reviewed live-provider runbook path, preferably Telegram, with operator checklist and live smoke guard.

## Slice F: System And Email Configuration Closure

**Files:**
- Modify: `packages/db/prisma/schema.prisma`
- Create: `packages/db/prisma/migrations/20260710113000_system_settings/migration.sql`
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/auth/auth.service.ts`
- Modify: `apps/api/src/auth/auth.controller.ts`
- Modify: `apps/api/src/system-settings/*`
- Modify: `apps/api/src/notifications/notification-delivery.service.ts`
- Modify: `apps/web/src/features/settings/settings-page.tsx`
- Test: `scripts/smoke-system-settings.mjs`
- Test: `scripts/smoke-web-settings.mjs`

- [x] Add non-secret `SystemSetting` records for registration switch, email registration switch, Turnstile site-key posture, Google login posture, SMTP allowlist posture, and email allowlist.
- [x] Keep secrets in environment variables or secret references only.
- [x] Enforce registration and email registration switches in auth endpoints.
- [x] Block mock Google login by default unless Google login is explicitly enabled.
- [x] Add functional settings UI for system settings posture and allowlist.
- [x] Add Turnstile token verification gate for public registration when enabled.
- [x] Replace Google mock login with a real OAuth readiness boundary and explicit disabled state until credentials exist.
- [x] Connect SMTP provider delivery routing to email allowlist enforcement beyond posture display.
- [x] Decide whether deployment-level settings need a global scope in addition to workspace-scoped `SystemSetting`.

## Verification

- [x] Run `pnpm --filter @maxsocial/shared typecheck`.
- [x] Run `pnpm --filter @maxsocial/api typecheck`.
- [x] Run `pnpm --filter @maxsocial/api lint`.
- [x] Run `pnpm --filter @maxsocial/web typecheck`.
- [x] Run `pnpm --filter @maxsocial/web lint`.
- [x] Run `node scripts/smoke-agent-profiles.mjs`.
- [x] Run `node scripts/smoke-system-settings.mjs`.
- [x] Run `node scripts/smoke-web-settings.mjs`.
- [x] Run `node scripts/smoke-publishing.mjs` after external-delivery confirmation updates.
- [x] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [x] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [x] Run `node scripts/smoke-runtime-cli.mjs`.
- [x] Use the running web app to verify `/agents`, `/works`, `/publishing`, `/calendar`, and `/settings` still load.

## Scope Boundaries

- Trend Radar is excluded from this implementation round.
- Codex, Claude Code, and OpenCode are optional local providers, not required SaaS dependencies.
- Media providers run through runtime provider adapters; the web app should not ask the user to choose separate media providers per agent.
- Runtime/daemon executes tasks and returns artifacts; backend owns product truth.
- No plaintext secrets may be stored or returned by API responses.
- Publishing, deletion, billing, and external delivery require explicit confirmation and audit events.
