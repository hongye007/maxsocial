# Runtime Daemon Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the local runtime CLI from one-shot execution into a controllable daemon loop that can heartbeat, poll, claim, execute mock tasks, idle/back off, and stop cleanly.

**Architecture:** Keep the runtime execution plane local and pull-first. Extract one tick of runtime work into a reusable runner so `runtime once` and `runtime start` share behavior. The daemon loop remains mock-only and never starts real local CLI/media provider commands.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, existing MaxSocial runtime API endpoints.

---

## Scope

This slice adds a foreground daemon loop command only. It does not add macOS LaunchAgent installation, background service management, log files, concurrency greater than one, task-scoped tokens, local secret storage, or real Doubao/HyperFrames/OpenMontage execution.

## File Structure

- Create `apps/runtime-cli/src/runtime-runner.ts`: reusable tick and loop execution logic.
- Create `apps/runtime-cli/src/runtime-runner.test.ts`: executable assertions for idle loop and completed task path with a fake API client.
- Modify `apps/runtime-cli/src/main.ts`: route `runtime once` through the runner and add `runtime start`.
- Modify `apps/runtime-cli/package.json`: include runner test.
- Modify `scripts/smoke-runtime-cli.mjs`: exercise `runtime start --max-ticks 3 --idle-interval-ms 0 --interval-ms 0` instead of only `runtime once`.
- Modify `docs/01-architecture/local-runtime-plan.md`: record daemon loop status.

## CLI Contract

New command:

```text
maxsocial runtime start --interval-ms 1000 --idle-interval-ms 5000 --max-ticks 10
```

Behavior:

- Loads local runtime config.
- Registers SIGINT and SIGTERM handlers.
- On each tick: heartbeat, claim a pending task, execute mock task if present, append event/artifact metadata, complete or fail.
- Sleeps `interval-ms` after work and `idle-interval-ms` after no task.
- Stops after `--max-ticks` when provided. This is primarily for smoke tests and supervised runs.
- Does not print tokens.

## Task 1: Add Runtime Runner

**Files:**
- Create: `apps/runtime-cli/src/runtime-runner.ts`
- Create: `apps/runtime-cli/src/runtime-runner.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Add runner module**

Create `runtime-runner.ts` with:

- `RuntimeApiClient` interface matching the methods used from `RuntimeClient`.
- `runRuntimeTick(config, options)` that heartbeats, claims, returns `idle` when no task, executes mock task, appends event/artifact, completes task, and marks failed tasks on executor errors.
- `runRuntimeLoop(config, options)` that repeats ticks until aborted or `maxTicks` is reached.
- `sleep(ms, signal)` helper that resolves immediately for `ms <= 0` and resolves early on abort.

- [ ] **Step 2: Add runner tests**

Create `runtime-runner.test.ts` with two fake clients:

- idle fake: claim returns `{ task: null, run: null }`; assert `runRuntimeLoop` with `maxTicks: 2` returns `ticks: 2` and `idle: 2`.
- task fake: claim returns one `mock_media_render` task; assert `runRuntimeTick` returns `status: 'completed'` and records event/artifact/complete calls.

- [ ] **Step 3: Add runner test script**

Modify package test script to:

```json
"test": "tsx src/args.test.ts && tsx src/config.test.ts && tsx src/runtime-runner.test.ts"
```

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/runtime-runner.ts apps/runtime-cli/src/runtime-runner.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime daemon runner"
```

## Task 2: Wire Runtime Start Command

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Replace inline once logic**

Update `runtime once` to call `runRuntimeTick` and print:

- `no pending runtime task` for idle.
- `completed runtime task <taskId>` for completed.
- `failed runtime task <taskId>` for failed.

- [ ] **Step 2: Add runtime start**

Add command `runtime start` that parses:

- `--interval-ms`, default `1000`
- `--idle-interval-ms`, default `5000`
- `--max-ticks`, optional positive integer

It should create an `AbortController`, abort on SIGINT/SIGTERM, call `runRuntimeLoop`, and print loop summary.

- [ ] **Step 3: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 4: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime start command"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

Keep the existing registration and redaction checks. After task creation, run:

```text
runtime start --max-ticks 3 --interval-ms 0 --idle-interval-ms 0
```

Assert the output includes `completed runtime task <taskId>` and `runtime loop stopped`.

- [ ] **Step 2: Update docs**

Add a sentence to the foundation status noting the third slice adds a foreground daemon loop with bounded smoke mode and graceful shutdown, still mock-only.

- [ ] **Step 3: Verify smoke**

Check ports first:

```bash
pnpm ports
```

If the existing API/DB are running, run:

```bash
pnpm smoke:runtime-cli
```

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime daemon loop"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If existing local services are running, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Local runtime log file and `runtime logs`.
2. LaunchAgent/system service install and `runtime stop/restart`.
3. Task-scoped tokens for agent helper tools.
4. Local secret storage and provider credential references.
5. Real Doubao Voice, HyperFrames, and OpenMontage adapters.
