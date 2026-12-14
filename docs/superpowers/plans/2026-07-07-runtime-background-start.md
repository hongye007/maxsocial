# Runtime Background Start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a minimal detached `runtime start --background` mode so the local runtime can keep polling after the invoking shell returns.

**Architecture:** Reuse the existing foreground runtime loop. Background start spawns a detached child process running the same CLI command without `--background`, waits for the child to write the pid file, and exits. `runtime stop` and `runtime daemon-status` continue to use the existing pid file contract.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, built-in child_process/fs/process modules.

---

## Scope

This slice adds detached background spawning only. It does not add macOS LaunchAgent, systemd, Windows service installation, restart-on-crash supervision, or auto-start on login.

## File Structure

- Create `apps/runtime-cli/src/runtime-background.ts`: background argv sanitization, detached spawn, pid-file wait.
- Create `apps/runtime-cli/src/runtime-background.test.ts`: assertions for removing `--background` flags and pid wait timeout/success.
- Modify `apps/runtime-cli/src/main.ts`: wire `runtime start --background` before entering foreground loop.
- Modify `apps/runtime-cli/package.json`: include background tests.
- Modify `scripts/smoke-runtime-cli.mjs`: start a background runtime, assert daemon status is running, stop it, and verify task completion/logs.
- Modify `docs/01-architecture/local-runtime-plan.md`: record background start status.

## CLI Contract

```text
maxsocial runtime start --background
maxsocial runtime start --background --interval-ms 1000 --idle-interval-ms 5000
```

Behavior:

- Parent process returns after the child writes the pid file.
- Child process runs the normal foreground `runtime start` loop.
- Parent prints `runtime daemon started pid=<pid>`.
- If an active pid file already exists, parent fails with an explicit message.
- If a stale pid file exists, parent removes it and starts a new background runtime.

## Task 1: Add Background Helper

**Files:**
- Create: `apps/runtime-cli/src/runtime-background.ts`
- Create: `apps/runtime-cli/src/runtime-background.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Add helper module**

Create `runtime-background.ts` with:

- `removeBackgroundFlag(argv)` that removes `--background` and `--background=true`.
- `startRuntimeInBackground({ pidPath, waitMs, argv, env, cwd })` that checks existing pid file, removes stale pid file, spawns `process.execPath` with `[...process.execArgv, process.argv[1], ...removeBackgroundFlag(argv)]`, uses `{ detached: true, stdio: 'ignore' }`, calls `child.unref()`, waits for pid file, and returns the pid file.
- `waitForRuntimePid(pidPath, waitMs)` polling every 100ms until pid file exists and process is running.

- [ ] **Step 2: Add helper tests**

`runtime-background.test.ts` should assert:

- `removeBackgroundFlag(['runtime','start','--background','--interval-ms','1'])` removes only `--background`.
- `removeBackgroundFlag(['runtime','start','--background=true'])` removes that inline flag.
- `waitForRuntimePid` resolves when a temp pid file for `process.pid` is written.

- [ ] **Step 3: Wire tests**

Add `tsx src/runtime-background.test.ts` to the runtime-cli `test` script.

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/runtime-background.ts apps/runtime-cli/src/runtime-background.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime background helper"
```

## Task 2: Wire Start Background Command

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Add command branch**

In `startRuntime`, before loading runtime config, detect `--background`. Resolve pid path from `--pid-path` or `resolvePidPath()`, call `startRuntimeInBackground`, print `runtime daemon started pid=<pid>`, and return.

- [ ] **Step 2: Update help text**

Change help text to show:

```text
runtime start [--background] [--interval-ms 1000] [--idle-interval-ms 5000] [--max-ticks 10]
```

- [ ] **Step 3: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 4: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: support runtime background start"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

After the existing foreground bounded run path, create a second mock task and run:

```text
runtime start --background --interval-ms 100 --idle-interval-ms 100 --max-ticks 100
```

Assert `daemon-status` reports running, then call `runtime stop`, assert stopped, and verify the second task completed.

- [ ] **Step 2: Update docs**

Add a sentence to the foundation status noting the sixth slice adds detached `runtime start --background`, still without OS service installation.

- [ ] **Step 3: Verify smoke**

Check ports with `pnpm ports`. If local services are running or can be started safely, run `pnpm smoke:runtime-cli`.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime background start"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If local services are running or can be started safely, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. macOS LaunchAgent install/uninstall.
2. Log rotation and `runtime logs --follow`.
3. Restart-on-crash supervisor.
4. Task-scoped tokens.
5. Local provider credential storage.
