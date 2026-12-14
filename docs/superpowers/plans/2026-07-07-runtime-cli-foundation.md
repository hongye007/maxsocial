# Runtime CLI Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first local `maxsocial` runtime CLI skeleton that can register a runtime, persist local runtime config, heartbeat, claim one mock task, append progress/artifact metadata, and complete the task.

**Architecture:** The server remains the control plane. The new CLI is a workspace package under `apps/runtime-cli` and talks only to MaxSocial HTTP APIs; it does not mutate the database, run real local provider commands, or store third-party secrets. The first executor supports only `mock_media_render` so the daemon contract can be tested before Doubao Voice, HyperFrames, OpenMontage, or real CLI providers are introduced.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, built-in `fetch`, built-in `node:test`-style assertions through small executable tests, existing MaxSocial runtime API endpoints.

---

## Scope

This plan intentionally avoids desktop integration, Keychain/Credential Manager, long-running launch agents, real provider credentials, real media generation, task-scoped auth, and artifact upload storage. Those remain later slices. This slice proves a user-owned local process can consume the server-side runtime API that already exists.

## File Structure

- Create `apps/runtime-cli/package.json`: workspace package metadata, `maxsocial` bin entry, `runtime`, `typecheck`, and `test` scripts.
- Create `apps/runtime-cli/tsconfig.json`: NodeNext TypeScript config aligned with other workspace packages.
- Create `apps/runtime-cli/src/config.ts`: load/save local config from `MAXSOCIAL_RUNTIME_CONFIG`, `MAXSOCIAL_HOME`, or `~/.maxsocial/runtime.json`; write private directory/file permissions; expose redacted status.
- Create `apps/runtime-cli/src/args.ts`: tiny deterministic command/flag parser with no external dependency.
- Create `apps/runtime-cli/src/runtime-client.ts`: HTTP client for runtime registration, heartbeat, claim, append event, append artifact, and complete.
- Create `apps/runtime-cli/src/mock-executor.ts`: mock executor that returns event, artifact metadata, and result payload for `mock_media_render`.
- Create `apps/runtime-cli/src/main.ts`: CLI command router for `runtime register`, `runtime heartbeat`, `runtime status`, and `runtime once`.
- Create `apps/runtime-cli/src/config.test.ts`: executable assertions for config path selection, save/load, and redaction.
- Create `apps/runtime-cli/src/args.test.ts`: executable assertions for positional and flag parsing.
- Create `scripts/smoke-runtime-cli.mjs`: end-to-end smoke that registers a workspace/user, runs the CLI to register a runtime into a temp config, creates a mock task, runs `runtime once`, and verifies completion through API.
- Modify `package.json`: add `runtime:cli` and `smoke:runtime-cli`.
- Modify `docs/01-architecture/local-runtime-plan.md`: add CLI foundation status.
- Run `pnpm install --lockfile-only` if `pnpm-lock.yaml` needs the new workspace importer.

## CLI Contract

Commands:

```text
maxsocial runtime register --api-url http://localhost:4000 --user-token <session-token> --workspace-id <workspace-id> --name "Local Runtime" --capability mock_media_render
maxsocial runtime heartbeat
maxsocial runtime status
maxsocial runtime once
```

Environment:

```text
MAXSOCIAL_RUNTIME_CONFIG=/tmp/maxsocial-runtime.json
MAXSOCIAL_HOME=/custom/home
```

The CLI must never print the runtime token or user token. Status output should include whether a runtime token exists, not the token value.

## Task 1: Add Runtime CLI Package Skeleton

**Files:**
- Create: `apps/runtime-cli/package.json`
- Create: `apps/runtime-cli/tsconfig.json`

- [ ] **Step 1: Create package metadata**

Create `apps/runtime-cli/package.json` with package name `@maxsocial/runtime-cli`, `type: "module"`, bin name `maxsocial`, and scripts:

```json
{
  "name": "@maxsocial/runtime-cli",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "bin": {
    "maxsocial": "src/main.ts"
  },
  "scripts": {
    "runtime": "tsx src/main.ts",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "tsx src/args.test.ts && tsx src/config.test.ts"
  },
  "devDependencies": {
    "tsx": "^4.21.0"
  }
}
```

- [ ] **Step 2: Create TypeScript config**

Create `apps/runtime-cli/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "types": ["node"]
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: Update lockfile importer**

Run:

```bash
pnpm install --lockfile-only
```

Expected: lockfile updates without fetching new unknown packages because `tsx` already exists in the workspace lock.

- [ ] **Step 4: Commit**

```bash
git add apps/runtime-cli/package.json apps/runtime-cli/tsconfig.json pnpm-lock.yaml
git commit -m "feat: add runtime cli workspace"
```

## Task 2: Add Config And Argument Utilities

**Files:**
- Create: `apps/runtime-cli/src/config.ts`
- Create: `apps/runtime-cli/src/args.ts`
- Create: `apps/runtime-cli/src/config.test.ts`
- Create: `apps/runtime-cli/src/args.test.ts`

- [ ] **Step 1: Implement config module**

`config.ts` must export `RuntimeConfig`, `resolveConfigPath`, `loadRuntimeConfig`, `saveRuntimeConfig`, and `toRuntimeStatus`. It should use `fs/promises`, `os.homedir`, `path`, write parent directories with mode `0o700`, and write config files with mode `0o600`.

- [ ] **Step 2: Implement args module**

`args.ts` must export `ParsedArgs`, `parseArgs`, `getFlag`, and `getRepeatedFlag`. Flags use `--key value`, `--key=value`, or boolean `--flag`; repeated flags are preserved.

- [ ] **Step 3: Add executable assertions**

`args.test.ts` should assert command parsing and repeated flags. `config.test.ts` should save/load a temp config and assert `runtimeToken` is redacted by `toRuntimeStatus`.

- [ ] **Step 4: Run package tests**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
```

Expected: command exits successfully.

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/config.ts apps/runtime-cli/src/args.ts apps/runtime-cli/src/config.test.ts apps/runtime-cli/src/args.test.ts
git commit -m "feat: add runtime cli local config"
```

## Task 3: Add Runtime Client, Mock Executor, And CLI Commands

**Files:**
- Create: `apps/runtime-cli/src/runtime-client.ts`
- Create: `apps/runtime-cli/src/mock-executor.ts`
- Create: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Implement RuntimeClient**

`runtime-client.ts` must wrap the existing API endpoints:

```text
POST /agent-runtimes
POST /runtime/heartbeat
POST /runtime/tasks/claim
POST /runtime/tasks/:taskId/events
POST /runtime/tasks/:taskId/artifacts
POST /runtime/tasks/:taskId/complete
```

It should throw an Error containing path, status, and response text for non-2xx responses.

- [ ] **Step 2: Implement mock executor**

`mock-executor.ts` must reject non-`mock_media_render` tasks and otherwise create:

```ts
{
  eventMessage: 'Mock runtime rendered metadata.',
  artifact: {
    kind: 'mock',
    filename: 'mock-report.json',
    contentType: 'application/json',
    byteSize: Buffer.byteLength(JSON.stringify(report)),
    metadata: { renderer: 'runtime-cli-mock' }
  },
  result: {
    summary: 'Mock runtime render complete.',
    report
  }
}
```

- [ ] **Step 3: Implement command router**

`main.ts` must support:

- `runtime register`: requires `--user-token`, `--workspace-id`, optional `--api-url`, `--name`, repeated `--capability`; calls register API and saves local config without printing token.
- `runtime heartbeat`: loads config and calls heartbeat.
- `runtime status`: prints redacted local config status.
- `runtime once`: loads config, heartbeats, claims a task, handles no-task, executes mock task, appends event, appends artifact, completes task, and prints task id/status only.

- [ ] **Step 4: Run typecheck**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli typecheck
```

Expected: TypeScript exits successfully.

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/runtime-client.ts apps/runtime-cli/src/mock-executor.ts apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime cli mock executor"
```

## Task 4: Add Runtime CLI Smoke

**Files:**
- Create: `scripts/smoke-runtime-cli.mjs`
- Modify: `package.json`

- [ ] **Step 1: Add smoke script**

The smoke script should:

1. Register a new test user/workspace through `POST /auth/register`.
2. Run `pnpm --filter @maxsocial/runtime-cli runtime -- runtime register ...` with `MAXSOCIAL_RUNTIME_CONFIG` pointing to a temp file.
3. Create a `mock_media_render` task through `POST /agent-tasks`.
4. Run `pnpm --filter @maxsocial/runtime-cli runtime -- runtime once`.
5. Fetch `/workspaces/:workspaceId/agent-tasks`.
6. Assert the created task is `completed`.

- [ ] **Step 2: Add root scripts**

Add:

```json
"runtime:cli": "pnpm --filter @maxsocial/runtime-cli runtime",
"smoke:runtime-cli": "node scripts/smoke-runtime-cli.mjs"
```

- [ ] **Step 3: Run smoke with existing local API**

Check ports first with:

```bash
pnpm ports
```

If the API is already running on the configured port, run:

```bash
pnpm smoke:runtime-cli
```

Expected: smoke prints runtime registration, task creation, CLI completion, and pass message.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs package.json
git commit -m "test: add runtime cli smoke"
```

## Task 5: Document CLI Foundation Status

**Files:**
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Add status note**

Extend the foundation status section with:

```markdown
The second implementation slice adds a local CLI skeleton that can register a
runtime, store a local runtime token, heartbeat, claim one mock task, append
mock event/artifact metadata, and complete the task. It is still a mock executor
and does not run real local provider commands.
```

- [ ] **Step 2: Commit**

```bash
git add docs/01-architecture/local-runtime-plan.md
git commit -m "docs: record runtime cli foundation status"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Check ports with `pnpm ports` before starting any services.
- [ ] If the existing API/DB are running, run `pnpm smoke:runtime-cli`.
- [ ] If baseline services are still running, run `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Long-running daemon loop with backoff, max concurrency, signal shutdown, and local logs.
2. Task-scoped tokens so agent helper tools do not use broad runtime tokens.
3. Local runtime public-key registration and Keychain/Credential Manager secret storage.
4. Doubao Voice adapter using local credential references.
5. HyperFrames adapter using isolated local render work directories.
6. OpenMontage pipeline provider integration.
