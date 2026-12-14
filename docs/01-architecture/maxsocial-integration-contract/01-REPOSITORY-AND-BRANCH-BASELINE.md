# 正式仓库与分支确认报告

## 决策

| 项目 | 正式值 |
| --- | --- |
| GitHub 仓库 | `hongye007/maxsocial` |
| SSH origin | `git@github.com:hongye007/maxsocial.git` |
| 默认/交付分支 | `main` |
| 可见性 | Private |
| 审计时本地基线 | `3399617549fe1695c47bceb98b25938736e44dd8` |
| 转移前远端 main | `e9ba7b455785bee69ad7047fe4e38029bdae629e` |

`33996175` 包含近期项目对话 UI 更新；其父提交 `a7d5f54d` 是 UI / Business Integration Audit。契约文档在后续独立提交中交付，不改变上述业务代码基线的含义。

## 身份确认过程

1. 本地 checkout 只有一个 Git 历史、一个 `origin`，没有 submodule、gitlink 或第二套嵌入仓库。
2. 转移前 `origin` 为私有、非 Fork 的 `infranic/MaxSocial`；根提交作者为 `hongye007`，新版 UI、API、Runtime 和 Electron 均在同一历史中。
3. `hongye007` 对原仓库有 ADMIN 权限，同时是 `infranic` 组织管理员。
4. 2026-11-08 按产品决策执行 GitHub repository transfer，目标为 `hongye007/maxsocial`，不是重新建空仓库或复制历史。
5. 转移后 `gh repo view hongye007/maxsocial` 返回 Private、默认分支 `main`、当前用户 ADMIN；旧地址查询自动解析到新仓库。
6. 本地 `origin` 已更新并成功 fetch；`git ls-remote` 验证新地址的 `main` 可达。

## 代码归属

| 范围 | 关键提交/目录 | 归属结论 |
| --- | --- | --- |
| 新版 Creator Workspace UI | `f28dc9ae`、`1a318828`、`d08d1170`、`33996175`；`apps/web` | 同一正式仓库历史 |
| API 与数据库 | `apps/api`、`packages/db` | 同一正式仓库历史 |
| Local Runtime | `apps/runtime-cli`、Runtime 相关 API | 同一正式仓库历史 |
| Electron macOS | `apps/desktop` | 同一正式仓库历史 |
| 集成审计 | `a7d5f54d` | 本地 `main` 已提交 |

## 分支与合并状态

转移时下列远端开发分支的 tip 均为 `main` 的祖先，`git branch -r --no-merged main` 为空：

- `codex/local-runtime-foundation`
- `codex/maxsocial-2.0-blueprint`
- `codex/ms20-new-workspace-ui`
- `codex/ms20-vs01-continuous`
- `codex/ms20-vs02-self-service`
- `codex/project-workspace-chat`

因此不需要再次 merge 或制造空合并提交。后续开发必须从 `hongye007/maxsocial` 的 `main` 建分支。

## 工作区边界

仓库转移时，已跟踪的近期产品更新全部提交。以下未跟踪目录未纳入正式基线，因为它们是独立生成/原型产物，不属于本次 UI / Business Integration 契约：

- `.archify/` 中既有生成物；
- `prototypes/camera-lab-three-sample/`；
- `prototypes/camera-motion-library/`；
- `prototypes/camera-motion-ui-concept/`。

这些目录不得在后续清理中被自动删除，也不得在未评审前作为生产功能合入。

## 远端同步说明

仓库转移保留了远端所有分支和 Issue。转移瞬间远端 `main` 指向 `e9ba7b45`；本地新增提交需要按正常发布流程显式 push。本报告确认仓库与分支身份，不把“本地已提交”误写成“远端已推送”。
