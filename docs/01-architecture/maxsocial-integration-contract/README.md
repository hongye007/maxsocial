# MaxSocial UI / Business Integration Contract

状态：`approved baseline / contract draft`

日期：2026-11-08（Asia/Shanghai）

正式仓库：`hongye007/maxsocial`

正式分支：`main`

本目录把已评审的集成审计收敛为可实施契约。它不重新设计 UI，不替换现有业务系统，不重建 Runtime；本轮未修改 Prisma、业务代码或生产数据，也未执行迁移、部署、付费生成或真实发布。

## 结论

1. 仓库已从 `infranic/MaxSocial` 整体转移到 `hongye007/maxsocial`，旧地址由 GitHub 自动重定向；正式交付分支为 `main`。
2. 目标领域主链固定为 `Project → Content → ChannelPost → Publication`。
3. 第一阶段不删除旧模型：逻辑 `Content` 由现有 `ContentProject` 承载，旧数据先采用 `legacy_1to1` 投影。
4. `ProjectRevision` 通过 DTO 适配为 `ContentRevision`；`PublishPackage` 继续作为内部不可变交接快照，不作为作品身份。
5. `PublishJob` 对外语义改为 `PublishAttempt`；只有存在有效平台或人工回执的成功尝试才能派生 `Publication`。
6. 新版项目工作区通过一个有界聚合接口返回项目、多个作品及各自 Brief、版本、文件、执行、审批和渠道状态；长历史使用子资源分页。

## 文档

| 文档 | 内容 |
| --- | --- |
| [01-REPOSITORY-AND-BRANCH-BASELINE.md](01-REPOSITORY-AND-BRANCH-BASELINE.md) | 仓库身份、代码来源、分支与证据 |
| [02-DOMAIN-MODEL-MAP.md](02-DOMAIN-MODEL-MAP.md) | 新旧领域模型映射和语义边界 |
| [03-DATA-COMPATIBILITY-STRATEGY.md](03-DATA-COMPATIBILITY-STRATEGY.md) | 兼容读模型、渐进迁移和歧义隔离 |
| [04-PROJECT-WORKSPACE-API-CONTRACT.md](04-PROJECT-WORKSPACE-API-CONTRACT.md) | Project Workspace 聚合 API 正式契约 |
| [05-P0-TASKS-AND-DEPENDENCIES.md](05-P0-TASKS-AND-DEPENDENCIES.md) | P0 任务、依赖、范围和验收 |
| [06-AUTOMATED-CONTRACT-TEST-PLAN.md](06-AUTOMATED-CONTRACT-TEST-PLAN.md) | 自动化契约测试和固定夹具 |
| [领域映射交互图](domain-model-map.html) | 目标语义、兼容层和现有物理模型的可浏览图 |

## 与既有文档的关系

- [集成审计](../maxsocial-integration-audit/README.md) 是 2026-11-08 转移前的事实快照；其中“仓库身份不确定”已经由本目录第 01 份报告关闭。
- [MaxSocial 2.0 核心领域契约](../maxsocial-2.0-contracts/README.md) 已实现的 `ProjectRevision`、文件版本、任务血缘和精确审批继续复用。
- 本目录新增的是多 Content 的 Project 聚合边界，以及 `ChannelPost / PublishAttempt / Publication` 的对外语义，不宣称相应物理表已经存在。

## 实施门禁

在 P0 契约测试通过前，不允许：

- 以标题或 `publish package` 名称归并作品；
- 把无有效回执的 Mock `published` job 投影成 Publication；
- 让 UI 在客户端自行拼接 Project、Content、Task、File 和发布关系；
- 让旧发布入口绕过精确版本审批；
- 执行不可回滚的数据迁移。
