# Runtime LaunchAgent Definition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add safe macOS LaunchAgent plist generation, install, status, and uninstall commands for the local runtime CLI.

**Architecture:** Generate a user-level LaunchAgent plist that runs the existing foreground `runtime start` command. The CLI writes/removes plist files only; it does not call `launchctl bootstrap`, does not auto-start the service, and does not store provider secrets in plist contents.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, macOS LaunchAgent plist XML format.

---

## Scope

This slice adds LaunchAgent plist file management only. It does not bootstrap/load/unload launchd jobs, install privileged services, start on login automatically during smoke, or add crash supervision beyond launchd's future `KeepAlive` behavior.

## File Structure

- Create `apps/runtime-cli/src/runtime-launch-agent.ts`: plist generation, path resolution, install/status/uninstall helpers.
- Create `apps/runtime-cli/src/runtime-launch-agent.test.ts`: plist escaping and temp-directory install/status/uninstall assertions.
- Modify `apps/runtime-cli/src/main.ts`: add `runtime launch-agent print|install|status|uninstall`.
- Modify `apps/runtime-cli/package.json`: include LaunchAgent tests.
- Modify `scripts/smoke-runtime-cli.mjs`: use temp LaunchAgents dir, install/status/uninstall plist, and assert no token leakage.
- Modify `docs/01-architecture/local-runtime-plan.md`: record LaunchAgent definition status.

## CLI Contract

```text
maxsocial runtime launch-agent print
maxsocial runtime launch-agent install
maxsocial runtime launch-agent status
maxsocial runtime launch-agent uninstall
```

Environment:

```text
MAXSOCIAL_LAUNCH_AGENTS_DIR=/tmp/LaunchAgents
```

Default path:

```text
~/Library/LaunchAgents/com.maxsocial.runtime.plist
```

The generated plist must run foreground `runtime start`, not `runtime start --background`, because launchd is the supervisor.

## Task 1: Add LaunchAgent Helpers

**Files:**
- Create: `apps/runtime-cli/src/runtime-launch-agent.ts`
- Create: `apps/runtime-cli/src/runtime-launch-agent.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Add helper module**

Create `runtime-launch-agent.ts` with:

- `defaultLaunchAgentLabel = 'com.maxsocial.runtime'`
- `resolveLaunchAgentsDir(env = process.env)`
- `getLaunchAgentPlistPath(label, env = process.env)`
- `buildLaunchAgentPlist(input)` producing valid XML plist
- `installLaunchAgentPlist(plistPath, content)` writing parent dir and plist
- `readLaunchAgentStatus(plistPath)` returning `{ installed, plistPath }`
- `uninstallLaunchAgentPlist(plistPath)` removing the plist if present

- [ ] **Step 2: Add helper tests**

`runtime-launch-agent.test.ts` should:

- Build a plist with a label containing XML-sensitive content and assert escaping.
- Install the plist into a temp LaunchAgents dir.
- Assert status installed true.
- Uninstall it.
- Assert status installed false.

- [ ] **Step 3: Wire tests**

Add `tsx src/runtime-launch-agent.test.ts` to package test script.

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/runtime-launch-agent.ts apps/runtime-cli/src/runtime-launch-agent.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime launch agent helpers"
```

## Task 2: Wire LaunchAgent CLI Commands

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Add command router**

Add `runtime launch-agent print|install|status|uninstall`.

- [ ] **Step 2: Generate plist from current runtime config**

For print/install, load config to get `runtimeId`, `configPath`, `logPath`, and `pidPath`. Generate plist with program arguments:

```text
process.execPath
...process.execArgv
process.argv[1]
runtime
start
```

Include environment variables:

```text
MAXSOCIAL_RUNTIME_CONFIG
MAXSOCIAL_RUNTIME_LOG
MAXSOCIAL_RUNTIME_PID
API_URL
```

- [ ] **Step 3: Add status/uninstall**

Status prints JSON. Uninstall removes the plist and prints the removed path.

- [ ] **Step 4: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 5: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime launch agent commands"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

Set `MAXSOCIAL_LAUNCH_AGENTS_DIR` to a temp directory. After runtime registration, run:

```text
runtime launch-agent install
runtime launch-agent status
runtime launch-agent uninstall
runtime launch-agent status
```

Assert the plist never contains the user token or `mrt_`.

- [ ] **Step 2: Update docs**

Add a sentence noting the seventh slice adds LaunchAgent plist generation/install/status/uninstall without launchctl bootstrap.

- [ ] **Step 3: Verify smoke**

Run `pnpm smoke:runtime-cli` with local API running.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime launch agent definition"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If local services are running or can be started safely, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Explicit `runtime launch-agent load/unload` commands that call `launchctl` only after user confirmation.
2. Log rotation and `runtime logs --follow`.
3. Restart-on-crash policy tuning.
4. Task-scoped tokens.
