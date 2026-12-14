# Runtime Process Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a minimal pid-file based process management layer for the local runtime CLI so foreground daemon runs can be inspected and stopped from another shell.

**Architecture:** Keep service management local and conservative. `runtime start` writes a pid file and removes it on exit. `runtime stop` reads that pid file and sends SIGTERM only to that recorded process. `runtime daemon-status` reports whether the recorded process appears alive. This is not a macOS LaunchAgent installer and does not add background autostart.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, built-in process/fs/path modules.

---

## Scope

This slice adds pid-file process management only. It does not add detached background spawning, LaunchAgent/systemd installation, log rotation, provider execution, or real local secret storage.

## File Structure

- Modify `apps/runtime-cli/src/config.ts`: add `resolvePidPath` and expose `pidPath` in redacted runtime status.
- Create `apps/runtime-cli/src/runtime-process.ts`: pid file read/write/remove, process liveness, graceful stop.
- Create `apps/runtime-cli/src/runtime-process.test.ts`: executable assertions for pid file lifecycle and current-process liveness.
- Modify `apps/runtime-cli/src/main.ts`: add `runtime stop`, `runtime daemon-status`, and `runtime restart`; wire pid file lifecycle into `runtime start`.
- Modify `apps/runtime-cli/package.json`: include process tests.
- Modify `scripts/smoke-runtime-cli.mjs`: assert daemon status is stopped after bounded run and exercise `runtime stop` on a stopped runtime.
- Modify `docs/01-architecture/local-runtime-plan.md`: record pid-file process-management status.

## CLI Contract

```text
maxsocial runtime start --pid-path /tmp/runtime.pid
maxsocial runtime daemon-status --pid-path /tmp/runtime.pid
maxsocial runtime stop --pid-path /tmp/runtime.pid --timeout-ms 5000
maxsocial runtime restart --pid-path /tmp/runtime.pid --timeout-ms 5000
```

Environment:

```text
MAXSOCIAL_RUNTIME_PID=/tmp/runtime.pid
```

Default pid path:

```text
<dirname(resolveConfigPath())>/runtime.pid
```

## Task 1: Add PID Utilities

**Files:**
- Modify: `apps/runtime-cli/src/config.ts`
- Create: `apps/runtime-cli/src/runtime-process.ts`
- Create: `apps/runtime-cli/src/runtime-process.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Add pid path resolution**

Add `resolvePidPath(env = process.env)` to `config.ts`. If `MAXSOCIAL_RUNTIME_PID` exists, return its resolved path. Otherwise return `runtime.pid` next to `resolveConfigPath(env)`. Add `pidPath` to `RuntimeStatus`.

- [ ] **Step 2: Add process module**

Create `runtime-process.ts` with:

- `RuntimePidFile` interface `{ pid, startedAt, runtimeId, configPath, logPath }`
- `writeRuntimePidFile(path, data)` writing parent dir `0o700` and file `0o600`
- `readRuntimePidFile(path)` returning `null` for missing files
- `removeRuntimePidFile(path)` ignoring missing files
- `isProcessRunning(pid)` using `process.kill(pid, 0)`
- `stopRuntimeProcess(pid, timeoutMs)` sending SIGTERM and polling until stopped or timeout

- [ ] **Step 3: Add process tests**

`runtime-process.test.ts` should write/read/remove a temp pid file and assert `isProcessRunning(process.pid)` is true.

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/config.ts apps/runtime-cli/src/runtime-process.ts apps/runtime-cli/src/runtime-process.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime pid utilities"
```

## Task 2: Wire Process Commands

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Wire pid lifecycle into start**

`runtime start` should parse optional `--pid-path`, write pid file before entering `runRuntimeLoop`, and remove the pid file in a `finally` block when the process exits.

- [ ] **Step 2: Add daemon-status**

`runtime daemon-status` should read the pid file and print JSON:

```json
{
  "pidPath": "...",
  "running": false,
  "pid": null
}
```

If pid file exists, include `pid`, `runtimeId`, `startedAt`, and `stale`.

- [ ] **Step 3: Add stop**

`runtime stop` should parse optional `--pid-path` and `--timeout-ms`. If no pid file exists, print `runtime daemon is not running`. If process is stale, remove pid file and print `removed stale runtime pid file`. If running, call `stopRuntimeProcess` and remove pid file after success.

- [ ] **Step 4: Add restart**

`runtime restart` should call the same stop path first, then call `startRuntime(args)` so restart remains foreground in this slice.

- [ ] **Step 5: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 6: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime process commands"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

Set `MAXSOCIAL_RUNTIME_PID` to a temp pid file. After bounded `runtime start` completes, run `runtime daemon-status` and assert it reports `"running": false`. Run `runtime stop` and assert it prints `runtime daemon is not running`.

- [ ] **Step 2: Update docs**

Add a sentence to the foundation status noting the fifth slice adds pid-file process status/stop/restart for foreground runtime runs.

- [ ] **Step 3: Verify smoke**

Check ports with `pnpm ports`. If local services are running or can be started safely, run `pnpm smoke:runtime-cli`.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime process management"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If local services are running or can be started safely, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Detached background start.
2. macOS LaunchAgent install/uninstall.
3. Log rotation and `runtime logs --follow`.
4. Task-scoped tokens.
5. Local credential storage.
