# MaxSocial UI / Business Integration Audit

审计日期：2026-11-08

代码基线：`e9ba7b455785bee69ad7047fe4e38029bdae629e` (`main`)

审计方式：静态代码、Prisma schema、迁移、路由、测试与既有验收证据交叉核对；未启动服务、未执行迁移、未调用付费模型、未进行真实发布。

## 结论先行

MaxSocial 已经不是 UI 原型。当前仓库包含一套可运行的 Web/API/PostgreSQL 控制面，以及本地 Runtime、Electron 壳、文件版本、审批、任务恢复、发布包、渠道任务、发布回执和指标快照等真实能力。下一阶段应以“契约收敛和接线”为主，不应重做 UI，也不应另起一套任务、文件或发布系统。

但当前产品语义与数据主轴存在一个必须先解决的偏差：新版 UI 以“项目包含多个作品（Content），作品包含多个独立渠道发布”为中心；持久化模型仍以一个 `ContentProject` 直接拥有 `ContentVariant`、`PublishPackage` 和 `PublishJob` 为中心。`PublishPackage` 在新版“我的发布”中被投影成作品，能工作但不是稳定的领域身份，会导致重发历史、文件版本、发布链接和指标归属继续依赖 JSON 快照与推断。

## 真实完成度（审计估算）

这些比例是按本报告矩阵的能力覆盖估算，不是项目管理进度：

| 维度 | 当前区间 | 判断 |
| --- | ---: | --- |
| 新版主要 UI 表面 | 80–85% | 核心页面和主要交互已具备，仍有旧路由、双实现和入口隐藏 |
| 业务 API 与持久化能力 | 65–75% | 控制面较完整，真实 AI/发布/云存储仍有限 |
| 当前 UI 到现有 API 的接入 | 55–65% | 首页、发现、灵感、项目对话、文件、Runtime、发布工作台已接；部分页面仍是投影或旧实现 |
| 真实外部 Provider 可运营性 | 20–30% | AI 默认 deterministic；发布以手工交接、mock/受控适配器为主；未有本轮真实发布证据 |
| 端到端产品闭环 | 55–60% | 核心记录可串联，但 Project→多 Content、版本精确发布归属和真实回执采集未闭合 |

约三分之一的页面能力属于 **A：可直接接入**；约四成属于 **B：后端已有但需要 UI/契约适配**。可直接复用的主体包括：认证与 workspace 权限、灵感、项目来源、项目对话、任务/运行/事件/产物、文件与版本、精确版本审批、渠道账号、发布任务、人工交接、回执字段、指标快照、审计和通知。

## 最大风险

1. **仓库身份不确定。** 用户指定 `hongye007/maxsocial`，但当前 checkout 的唯一远端是私有 `infranic/MaxSocial`；`hongye007/maxsocial` 在当前 GitHub 身份下不存在或不可访问。必须先确认正式仓库与交付分支，避免在错误源上继续集成。
2. **缺少一等 Content 聚合。** 现有 `ContentProject` 同时承担项目、作品和执行容器职责；`ContentVariant` 更接近平台文案变体，不足以作为项目下多个作品的稳定身份。
3. **发布版本约束不足。** `PublishPackage.packageItems` 是 JSON 快照，`PublishJob` 关联包而非精确 `FileVersion`/`ContentVersion` 的关系记录；重发、旧链接和旧指标的精确追溯依赖应用逻辑。
4. **本地 Runtime 权限面过宽。** 本地 CLI provider 可使用宽文件系统和工具权限；Skill 信任、目录授权、外发门禁和用户确认必须在开放第三方 Skill 前完成。
5. **真实 Provider 成熟度低于 UI 表达。** deterministic AI、mock publishing、手工回执和本地磁盘存储不能被描述为生产级自动化。

## 推荐第一批对接任务

1. 确认正式仓库、目标分支和当前 dirty UI 变更的归属，冻结可审计基线。
2. 定义 `Project / Content / ContentVersion / ChannelPost / Publication` 的兼容契约和现有实体映射，不立即迁移数据。
3. 为新版项目工作区建立一个聚合读取 API，统一项目、作品、Brief、文件、执行和发布状态。
4. 先修“我的发布”的稳定作品身份和精确版本引用，再继续扩展渠道表单。
5. 把现有项目对话、Task/Run/Artifact、FileVersion 和 ReviewDecision 接到同一个 Content 上下文。
6. 用“一项目两作品，其中一作品两平台、一次重发”的 contract/smoke 验收新契约。

## 文档导航

- [01 Project and Git Status](01-PROJECT-AND-GIT-STATUS.md)
- [02 UI Route Inventory](02-UI-ROUTE-INVENTORY.md)
- [03 Backend API Inventory](03-BACKEND-API-INVENTORY.md)
- [04 Database Domain Map](04-DATABASE-DOMAIN-MAP.md)
- [05 UI / API Integration Matrix](05-UI-API-INTEGRATION-MATRIX.md)
- [06 End-to-End Workflow Audit](06-END-TO-END-WORKFLOW-AUDIT.md)
- [07 Gaps and Risks](07-GAPS-AND-RISKS.md)
- [08 Implementation Roadmap](08-IMPLEMENTATION-ROADMAP.md)

## 使用边界

本目录是 2026-11-08 当前代码的集成审计，不替代产品蓝图，也不授权迁移或重构。若旧文档的“未实现”状态与当前代码冲突，以当前 schema、controller、service 和 route 为准；历史验收文件只证明当时的测试存在，不代表本轮重新验证或真实外部发布成功。
