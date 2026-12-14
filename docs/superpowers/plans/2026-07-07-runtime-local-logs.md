# Runtime Local Logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add local runtime log files and a `runtime logs` CLI command so the foreground daemon loop has diagnosable local output before background service management is added.

**Architecture:** Keep logging local to the runtime CLI package. `runtime start` writes JSONL log entries to a local file while mirroring concise status lines to stdout/stderr. `runtime logs` tails the local log file. Logs must not include runtime tokens, user tokens, or provider secrets.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, built-in fs/path modules.

---

## Scope

This slice adds local JSONL logs only. It does not add log rotation, daemon install/uninstall, remote log streaming, provider logs, or background process supervision.

## File Structure

- Modify `apps/runtime-cli/src/config.ts`: add `resolveLogPath` and expose `logPath` in redacted status.
- Create `apps/runtime-cli/src/runtime-log.ts`: file logger and tail reader.
- Create `apps/runtime-cli/src/runtime-log.test.ts`: assertions for JSONL writing, tailing, and missing-file behavior.
- Modify `apps/runtime-cli/src/main.ts`: wire `runtime start` to file logger and add `runtime logs`.
- Modify `apps/runtime-cli/package.json`: include log tests.
- Modify `scripts/smoke-runtime-cli.mjs`: set `MAXSOCIAL_RUNTIME_LOG`, run `runtime logs`, assert task appears and tokens do not.
- Modify `docs/01-architecture/local-runtime-plan.md`: record local logs status.

## CLI Contract

```text
maxsocial runtime start --log-path /tmp/runtime.log
maxsocial runtime logs --lines 50
```

Environment:

```text
MAXSOCIAL_RUNTIME_LOG=/tmp/runtime.log
```

Default log path:

```text
<dirname(resolveConfigPath())>/runtime.log
```

## Task 1: Add Local Log Utilities

**Files:**
- Modify: `apps/runtime-cli/src/config.ts`
- Create: `apps/runtime-cli/src/runtime-log.ts`
- Create: `apps/runtime-cli/src/runtime-log.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Add log path resolution**

Add `resolveLogPath(env = process.env)` to `config.ts`. If `MAXSOCIAL_RUNTIME_LOG` is present, return its resolved path. Otherwise return `runtime.log` next to `resolveConfigPath(env)`. Add `logPath` to `RuntimeStatus`.

- [ ] **Step 2: Add runtime log module**

Create a `RuntimeFileLogger` class with `log(message)` and `error(message)` methods matching `RuntimeLogger`. Each call writes one JSON line with `timestamp`, `level`, and `message`, creates parent directory with mode `0o700`, writes file mode `0o600`, and mirrors to console by default. Add `readRuntimeLogTail(logPath, lines)` that returns the last N log lines as text and returns an empty string for missing files.

- [ ] **Step 3: Add executable log tests**

`runtime-log.test.ts` should write three entries to a temp log, read the last two, assert JSONL contains the expected messages, and assert missing files return an empty string.

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/config.ts apps/runtime-cli/src/runtime-log.ts apps/runtime-cli/src/runtime-log.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime local log utilities"
```

## Task 2: Wire Runtime Logs Command

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Wire start logging**

In `runtime start`, create `RuntimeFileLogger` using `--log-path` or `resolveLogPath()`. Use it for the start message, loop logger, and stop summary.

- [ ] **Step 2: Add runtime logs command**

Add `runtime logs --lines 50 --log-path <path>`. It should print recent log lines or `no runtime logs at <path>` when the file is missing.

- [ ] **Step 3: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 4: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime logs command"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

Set `MAXSOCIAL_RUNTIME_LOG` to a temp log file. After `runtime start`, run `runtime logs --lines 20`, assert it includes the completed task id and does not include the user token or `mrt_`.

- [ ] **Step 2: Update docs**

Add a sentence to the foundation status noting the fourth slice adds local JSONL runtime logs and `runtime logs`.

- [ ] **Step 3: Verify smoke**

Check ports first with `pnpm ports`. If local services are running or can be started safely, run `pnpm smoke:runtime-cli`.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime local logs"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If existing local services are running or can be started safely, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Log rotation and `runtime logs --follow`.
2. macOS LaunchAgent install/uninstall and `runtime stop/restart`.
3. Task-scoped tokens.
4. Local provider credential storage.
