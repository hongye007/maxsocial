# Runtime Provider Config Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add local runtime provider configuration commands that store provider settings and credential references on the user's machine without storing plaintext secrets.

**Architecture:** Keep this slice inside `apps/runtime-cli`. The CLI owns a local provider registry and a local provider config JSON file, while the server remains unchanged and does not receive provider secrets or local secret values. Provider tests are local readiness checks only: they validate references such as environment variable names and command availability, not real Doubao, HyperFrames, or OpenMontage network execution.

**Tech Stack:** Node.js 22, TypeScript, tsx, pnpm workspace, local JSON config files.

---

## Scope

This slice adds local provider configuration and local readiness checks only. It does not call Doubao Voice, HyperFrames, OpenMontage, FFmpeg, Keychain, server-side provider sync APIs, or task-scoped tokens.

## File Structure

- Create `apps/runtime-cli/src/provider-registry.ts`: local provider definitions for `doubao_voice`, `hyperframes`, and `openmontage`.
- Create `apps/runtime-cli/src/provider-config.ts`: config path resolution, load/save/upsert helpers, redacted status projection, and local readiness checks.
- Create `apps/runtime-cli/src/provider-config.test.ts`: TDD coverage for local provider config storage, redaction, and readiness checks.
- Modify `apps/runtime-cli/src/main.ts`: add `provider list|configure|status|test` commands.
- Modify `apps/runtime-cli/package.json`: include provider config tests.
- Modify `scripts/smoke-runtime-cli.mjs`: configure and test a local Doubao env-reference without leaking the env value.
- Modify `docs/01-architecture/local-runtime-plan.md`: record this as the eighth foundation slice.

## CLI Contract

```text
maxsocial provider list
maxsocial provider configure --provider doubao_voice --credential-mode local_env --credential-env DOUBAO_API_KEY [--setting voice=zh_female]
maxsocial provider status [--provider doubao_voice]
maxsocial provider test --provider doubao_voice
```

Environment:

```text
MAXSOCIAL_PROVIDER_CONFIG=/tmp/providers.json
```

Default path:

```text
<runtime config directory>/providers.json
```

The provider config stores credential references such as `DOUBAO_API_KEY`, never the value of `process.env.DOUBAO_API_KEY`.

## Task 1: Add Provider Registry And Config Helpers

**Files:**
- Create: `apps/runtime-cli/src/provider-registry.ts`
- Create: `apps/runtime-cli/src/provider-config.ts`
- Create: `apps/runtime-cli/src/provider-config.test.ts`
- Modify: `apps/runtime-cli/package.json`

- [ ] **Step 1: Write failing provider config tests**

Create `provider-config.test.ts` with assertions that:

- `resolveProviderConfigPath({ MAXSOCIAL_PROVIDER_CONFIG })` returns the explicit path.
- Default provider config path is `providers.json` next to `MAXSOCIAL_RUNTIME_CONFIG`.
- `upsertLocalProviderConfig` stores `credentialEnv: "DOUBAO_API_KEY"` but never stores `"secret-value"`.
- `toLocalProviderStatus` reports `configured: true`, `credentialMode: "local_env"`, and `credentialAvailable: true` when the env var exists.
- `testLocalProviderConfig` returns `ok: false` and a missing-env check when the env var is absent.
- Unknown provider ids throw `Unknown local provider`.

- [ ] **Step 2: Run failing test**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli exec tsx src/provider-config.test.ts
```

Expected: fail because `provider-config.ts` does not exist.

- [ ] **Step 3: Implement helper modules**

Implement:

- `listLocalProviderDefinitions()`
- `getLocalProviderDefinition(providerId)`
- `resolveProviderConfigPath(env = process.env)`
- `loadLocalProviderConfig(configPath = resolveProviderConfigPath())`
- `saveLocalProviderConfig(config, configPath = resolveProviderConfigPath())`
- `upsertLocalProviderConfig(input, configPath = resolveProviderConfigPath())`
- `toLocalProviderStatus(providerId, config, env = process.env)`
- `testLocalProviderConfig(providerId, config, env = process.env)`

- [ ] **Step 4: Wire test script**

Add `tsx src/provider-config.test.ts` to `apps/runtime-cli/package.json`.

- [ ] **Step 5: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 6: Commit**

```bash
git add apps/runtime-cli/src/provider-registry.ts apps/runtime-cli/src/provider-config.ts apps/runtime-cli/src/provider-config.test.ts apps/runtime-cli/package.json
git commit -m "feat: add runtime provider config helpers"
```

## Task 2: Add Provider CLI Commands

**Files:**
- Modify: `apps/runtime-cli/src/main.ts`

- [ ] **Step 1: Add command router**

Add a top-level `provider` area with `list`, `configure`, `status`, and `test`.

- [ ] **Step 2: Implement commands**

Behavior:

- `provider list` prints provider definitions without any local env values.
- `provider configure` requires `--provider`, validates `--credential-mode`, parses repeated `--setting key=value`, saves the local config, and prints the config path.
- `provider status` prints redacted JSON for one provider or all providers.
- `provider test` prints local readiness JSON for one provider and returns exit code `1` only when the command itself errors, not when a provider check reports `ok: false`.

- [ ] **Step 3: Verify**

Run:

```bash
pnpm --filter @maxsocial/runtime-cli test
pnpm --filter @maxsocial/runtime-cli typecheck
```

- [ ] **Step 4: Commit**

```bash
git add apps/runtime-cli/src/main.ts
git commit -m "feat: add runtime provider commands"
```

## Task 3: Update Smoke And Docs

**Files:**
- Modify: `scripts/smoke-runtime-cli.mjs`
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Update smoke**

Set `MAXSOCIAL_PROVIDER_CONFIG` to a temp path and set `DOUBAO_API_KEY=secret-smoke-doubao-value` only in the child CLI environment. After runtime registration, run:

```text
provider list
provider configure --provider doubao_voice --credential-mode local_env --credential-env DOUBAO_API_KEY --setting voice=zh_female
provider status --provider doubao_voice
provider test --provider doubao_voice
```

Assert none of those outputs or the provider config file include `secret-smoke-doubao-value`.

- [ ] **Step 2: Update docs**

Add a sentence noting the eighth slice adds local provider registry/config/status/test with env-reference credentials and no plaintext secret storage.

- [ ] **Step 3: Verify smoke**

Run `pnpm smoke:runtime-cli` with local API running.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-runtime-cli.mjs docs/01-architecture/local-runtime-plan.md
git commit -m "test: cover runtime provider config"
```

## Final Verification

- [ ] Run `pnpm --filter @maxsocial/runtime-cli test`.
- [ ] Run `pnpm --filter @maxsocial/runtime-cli typecheck`.
- [ ] Run `pnpm typecheck`.
- [ ] Run `pnpm test`.
- [ ] Check ports with `pnpm ports`.
- [ ] If local services can be started safely, run `pnpm smoke:runtime-cli`, `pnpm smoke:local-runtime`, and `pnpm smoke:baseline`.

## Known Follow-Up Slices

1. Server-side provider config pointer records tied to `runtimeId` and `workspaceId`.
2. Runtime public-key registration and encrypted local-runtime-secret delivery.
3. macOS Keychain storage for local runtime secrets.
4. Real Doubao Voice adapter behind an explicit local env gate.
5. HyperFrames/OpenMontage adapter execution with isolated work directories.
