# 01 — Project and Git Status

## 1. Repository identity

| 项 | 审计结果 |
| --- | --- |
| 本地路径 | `/Users/admin/Documents/SourceHub/CommonHub/MaxSocial` |
| 当前分支 | `main` |
| HEAD | `e9ba7b455785bee69ad7047fe4e38029bdae629e` |
| 最新提交 | `e9ba7b45 merge: project workspace conversations` |
| 提交时间/作者 | 2026-11-07 19:35:33 +08:00，`hongye007 <hongye1main@gmail.com>` |
| 本地/远端差异 | `main...origin/main = 0 ahead / 0 behind`（已执行 fetch/prune） |
| 实际 origin | `git@github.com:infranic/MaxSocial.git` |
| 用户指定仓库 | `hongye007/maxsocial`，当前身份下 `gh repo view` 与 `git ls-remote` 均找不到 |

因此，本报告审计的是当前 checkout 和它唯一可验证的 `infranic/MaxSocial` 远端。不能直接断言该仓库与用户所指 `hongye007/maxsocial` 完全一致，也未修改 origin。正式对接前必须由产品/工程负责人确认 canonical repository。

## 2. Worktree state

工作区不是干净状态，以下变更在本审计开始前已存在，本轮不修改、不暂存、不提交：

```text
M apps/web/app/globals.css
M apps/web/package.json
M apps/web/src/design/tokens/creator.css
M apps/web/src/features/agents/agent-chat-page.tsx
M apps/web/src/features/creator-projects/creator-workspace.tsx
M apps/web/src/features/creator-projects/project-conversation.tsx
M apps/web/src/lib/i18n/messages.ts
M pnpm-lock.yaml
?? .archify/
?? prototypes/camera-lab-three-sample/
?? prototypes/camera-motion-library/
?? prototypes/camera-motion-ui-concept/
```

审计文档将单独提交。由于工作区内页面代码有未提交变更，本报告的 UI 观察包含这些本地内容；提交基线与运行时可复现基线并非完全相同。这是产品评审前需要显式处理的基线风险。

## 3. Worktrees, branches, stash

- `git worktree list` 只有当前一个 worktree。
- 存在一个 stash：`stash@{0}: On codex/local-runtime-foundation: codex-publishing-workspace-before-ms20-shell`，本轮未应用。
- 主要历史分支：

| 分支 | 当前提交 | 相对 main | 判断 |
| --- | --- | --- | --- |
| `codex/local-runtime-foundation` | `532bd991` | main 多 6 个提交，分支独有 0 | 已合入 main |
| `codex/maxsocial-2.0-blueprint` | `377deab7` | 41 / 0 | 已合入 main |
| `codex/ms20-new-workspace-ui` | `f06ccb5d` | 29 / 0 | 已合入 main |
| `codex/ms20-vs01-continuous` | `d122ae55` | 19 / 0 | 已合入 main |
| `codex/ms20-vs02-self-service` | `1a318828` | 6 / 0 | 已合入 main |
| `codex/project-workspace-chat` | `d08d1170` | 1 / 0 | 已合入 main |

以上分支均是 `main` 的祖先，未发现这些命名分支中仍有未合并提交。不能仅用 `git diff main..branch` 判断未合并，因为它会把 main 后续提交显示为反向差异。stash 是否仍有业务价值需要另行人工确认。

## 4. Monorepo and technology stack

```text
apps/
  web/          Next.js 16 + React 19 product UI
  api/          NestJS 11 HTTP control plane
  worker/       notification digest scheduler/process boundary
  runtime-cli/  pull-based local execution Runtime
  desktop/      Electron macOS shell + Runtime/local-services manager
packages/
  db/           Prisma 6 + PostgreSQL schema/client
  shared/       Zod contracts, enums, recipes, platform types
  config/       environment configuration
scripts/        smoke, backup, local startup and port checks
docs/           product, architecture, domain, quality evidence
prototypes/     non-production experiments
```

Root package manager is `pnpm@11.7.0`; Node requirement is `>=22`. Redis and PostgreSQL are part of the current local architecture. Temporal, object storage and production observability remain target architecture rather than fully implemented dependencies.

## 5. Web, API and Electron structure

### Web

- App Router pages live in `apps/web/app`.
- Feature code lives in `apps/web/src/features`; shared UI uses `src/ui/primitives` and `src/ui/patterns`.
- API access is centralized mainly in `apps/web/src/lib/api/client.ts`.
- Active shell is `CreatorShell`, with desktop-specific toolbar behavior detected through the preload bridge.
- `@assistant-ui/react` is installed, while current agent/project conversation code still owns substantial custom orchestration and rendering.

### API

- Nest controllers are grouped by auth/workspace, channels, recommendations, projects, creator projects/files, Runtime, publishing, notifications, content operations, feedback, skills, AI console and settings.
- Controllers validate shared Zod contracts and delegate to services.
- Workspace membership and role checks are server-side through auth/workspace access services; security does not rely solely on hidden UI.

### Electron macOS

- Electron 39 + electron-vite + electron-builder.
- `contextIsolation=true`, `nodeIntegration=false`, `sandbox=true`.
- Preload exposes typed Runtime lifecycle/setup/log methods, not generic shell or filesystem APIs.
- Main process manages BrowserWindow, RuntimeManager and optional local services.
- Packaging targets DMG/ZIP for arm64 and x64, but signing/notarization/updater and clean-machine self-containment are not complete.
- The desktop is more than a webview because it owns Runtime lifecycle and startup recovery; it is not yet a fully self-contained, production-distributed native product.

## 6. Development, build, test and start commands

| 目的 | 命令 | 备注 |
| --- | --- | --- |
| Web + API + worker dev | `pnpm dev` | 并行启动；启动前应先执行端口检查 |
| 单独 Web/API/worker | `pnpm dev:web`, `pnpm dev:api`, `pnpm dev:worker` | Web 默认 3000，API/其他端口见环境与端口文档 |
| 端口检查 | `pnpm ports` | 仓库明确要求避免端口冲突 |
| 全量 build/type/lint/test | `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test` | 本轮未执行，避免与 dirty `.next`/业务工作交叉 |
| 静态总检查 | `pnpm check:static` | build + typecheck + lint + test |
| 数据库 client/migrate/status | `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:status` | 本轮未执行迁移 |
| 本地候选环境 | `pnpm start:local` | 依赖本机配置、Docker/Node/checkout |
| Desktop dev/build/package | `pnpm dev:desktop`, `pnpm build:desktop`, `pnpm package:mac` | dev 前会检查 Web；package 默认 arm64 |
| Runtime CLI | `pnpm runtime:cli` | 可作为 pull Runtime 运行 |
| Smoke | `pnpm smoke:*` | 覆盖 core、projects、publishing、Runtime、MS20 等；历史通过不等于本轮通过 |

本轮按要求只做审计，没有启动服务、占用端口、执行 build、测试、数据库命令或部署。

## 7. Engineering status assessment

工程基础成熟度高于一般 UI 项目：有 workspace 权限、幂等键、审计、版本、任务租约、取消/重试、Runtime fencing、产物上传、发布回执和大量 smoke。主要问题不是缺少工程，而是多个阶段叠加后出现双语义和双表面：旧 MVP 页面仍在，Creator 2.0 页面已成为主入口；`Asset` 与 `File/FileVersion` 并存；`AiTaskRun` 与 `AgentTask/Run` 并存；`ReleaseWorkspace` 与 `PublishingWorkspacePage` 并存；项目、作品、发布包的产品称谓尚未完成领域收敛。
