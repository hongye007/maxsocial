# 04 — Creator Workspace 目标架构与迁移提案

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 决策摘要

以现有 ContentProject 为创作聚合，保留 Topic、ContentVariant/Version、AgentTask/Run、Asset、PublishPackage/Job 与反馈血缘。V1 的主要工作是统一导航、项目上下文和组件组合，先修上下文错位与重复读取，再补必要只读聚合/API；不是先重建数据库或把所有流程交给自主 Agent。

下面所有 URL/组件/API 变化是建议，未在本阶段落地。旧路由全部保留，迁移必须支持历史 query/hash 和深链。

## 目标信息架构

| 组 | 页面 | 现有复用 | 建议入口 / 职责 |
| --- | --- | --- | --- |
| Creator Workspace | Creator Home | DashboardPage | 继续 `/dashboard`，近期作品、阻塞与 nextAction，不复制长任务配置 |
| Creator Workspace | Start Creating | intake APIs、创建抽屉 | 建议 `/create`，手动/热点/对话起点，最小输入，创建后立即进入项目 |
| Creator Workspace | My Projects | `/works`、queue/series/plan | 保留 `/works`，列表/系列/队列，项目详情建议 `/works/[projectId]` |
| Creator Workspace | Publishing Calendar | `/calendar` | 发布任务跨作品视图，plannedFor 与 scheduledFor 分开解释 |
| Discover & Create | Trends & Inspiration | `/trend-radar`、inspiration/monitor | 复用发现，选择后进入项目，不要求复制素材 |
| Discover & Create | AI Team | `/agents`、profiles、skills | 团队能力/独立会话管理；项目内对话由 Copilot 承接，保留原会话 |
| Discover & Create | Asset Library | Asset 与项目 assets | 建议 `/assets`；先项目资产只读浏览；全局列表/上传需新增已审 API 后再扩 |
| Operations | Publishing | 现有 job/package/handoff API 与 Calendar | 当前 `/publishing` 重定向；若恢复运营页须明确迁移决定，作为跨项目任务/失败处理，不再承载创作主界面 |
| Operations | Analytics | snapshot/performance/feedback | 建议 `/analytics`，手工来源和采集窗口可见，不声称实时全平台指标 |
| Operations | Team & Channels | settings/team/channels、现有routes | 建议先用 `/settings#channels` / `#team` 作导航聚合，避免立即重复管理页 |
| Operations | Settings | account/preferences/system/AI/Runtime/logs/email | 保留 `/settings` 及 hash，基础/高级分层 |

顶级导航应按上述组组织，但不在第一步暴露尚无内容的空页面。可以先只有已完成页面的链接，Asset Library/Analytics 待对应产品切片具备验收后出现。

## 核心项目工作台

```mermaid
flowchart TB
  ID[唯一 WorkspaceId + ProjectId + 阶段 + 选中版本] --> S[ProjectScope 数据与权限]
  S --> L[左：Workflow / Project Assets]
  S --> C[中：Creative Canvas]
  S --> R[右：AI Copilot]
  L --> G[既有 stages / blockers / nextAction]
  C --> E[文案编辑 / 工程预检 / 媒体预览 / 审阅 / 交接]
  R --> T[显式确认工具动作 → 既有任务与版本 API]
  E --> B[服务端任务 / 审阅 / 包 / 发布门禁]
  T --> B
```

- 顶部：作品名、series/goal、保存/版本提示和业务状态；不把 Runtime PID/环境变量当常规用户必填字段。
- 左：Discover/Plan/Create/Review/Publish/Learn 的产品阶段导航；内部继续复用 brief/script/assets/preview/final/package/release，不直接迁移 enum/string 数据。阶段只是视图，完成度由既有 checklist+review+release 聚合判断。
- 中：阶段 Canvas 宿主。Brief/来源与目标、锁定脚本只读、平台文案编辑、已准备工程检查、预览与 final 对比、逐版审阅、发布交接；不承诺 V1 内置完整非线性视频编辑器。
- 右：明确 project/conversation 的 Copilot。展示任务状态与建议动作；生成输出先成消息/草稿/Asset，用户“应用”才写现有版本 API，发布仍由人工门禁控制。
- 响应式：左/右可折叠，窄屏单主列+可达抽屉；保留键盘、焦点与屏幕阅读器标记。不要把现有巨型 AgentChatPage 原样缩进 320px。

### 阶段与现有依赖映射

| 产品阶段 | 当前证据/入口 | 完成与阻塞依据 |
| --- | --- | --- |
| Discover | InspirationItem、Topic/source、trend intake | 保留来源，不要求回热点页补字段 |
| Plan | brief/goal/series/platforms、计划确认、topicConfirmed | 服务端计划/选题确认，不靠 UI勾选伪造 |
| Create | 工程准备检查、recipe/task/run/assets | Runtime online/capability/provider、有效工程指纹、异步状态/恢复 |
| Review | WorkReviewPanel/Artifact/ContentValidation | 当前 final 和全部目标文案批准、版本匹配、digest |
| Publish | 包/handoff/offline export | 包快照 current、独立平台任务、release evidence、全目标完整才 completed |
| Learn | metrics/FeedbackReview/Decision | 来源/窗口/证据 digest 与人工决策→提案确认；未发布可显式显示尚无真实指标 |

## 选择状态与数据所有权

建议 project route 从路径读 projectId，从 query 读 stage/variant/conversation/asset；旧 `?workId` 转同一选择适配。不要直接删除旧 URI。ProjectScope 的缓存键必须含 workspaceId，禁止全局单例 selectedProject 跨 workspace 污染。

读操作可复用 work-detail+review-readiness+preflight/handoff/queue；第一版集中发起/去重、统一触发 refresh。暂保轮询，不以新 SSE 作为上线依赖。读失败保留最后成功信息但冻结危险写入，显示 stale。用户编辑草稿不随轮询覆写；切版本/切项目提示草稿处理。

写操作继续调用已有精确接口，保留 requestKey/expectedVersionId/expectedTaskId/reviewDigest/defaultRevision/eligibilityDigest 和 confirmation。不设计 `PATCH project {status:published}` 这种可跳过门禁的通用入口。

## Agent 与项目的最小整合

1. 矫正 agent/agentId 参数并显式传 project/conversation；Agent 返回时定位同一 project/variant，不默认列表第一项。
2. 对话选择先依赖现有 task/conversation 关系和受控 stageMetadata；旧项目存在多会话时展示选择，不自动猜。若无法可靠读写项目的主会话，先设计增量契约（metadata 受控更新或明确 FK），另行评审。
3. Copilot 只允许已有受控工具：生成文案草稿、检查工程、启动生产、查询任务、取消/恢复、打开审阅。生成和发布动作分离；工具结果带 taskId/assetId/versionId。
4. 第一版单 Copilot + 明确执行 provider，不引入 Agent DAG、自动接力或通用命令执行。Conversation 的最近8条上下文不足以包含所有项目事实，项目摘要应有版本与来源引用，防过时内容应用。

## 迁移实施顺序与退出条件

| 顺序 | 建议切片 | 退出条件 |
| --- | --- | --- |
| 1 | 确认本审计、锁定首链与兼容表；定义 route/ProjectScope/props 契约 | 设计评审有明确旧URL→新视图映射、状态所有者与权限矩阵；无需 Schema 变更 |
| 2 | 选择与读取统一：修 agent参数、project/variant/context 一致，保留旧入口适配 | 从趋势/对话/队列进入同一项目，切工作区不串数据，旧编辑右栏跟随选中项目 |
| 3 | 建三栏宿主，装配现有 production/artifacts/review/handoff；先保行为 | 同一真实项目完整 Create→Review→交接且草稿/下载/重启正常 |
| 4 | 提取文案编辑与 Copilot adapter | AI草稿显式应用成新ContentVersion，旧审批失效，冲突不覆盖；会话归属明确 |
| 5 | Creator Home / Start Creating / My Projects 与发现导航收敛 | intake 保留来源/目标，成功后无需手动协调多页；兼容老URI |
| 6 | 只读项目资产→Workspace Asset Library，Learn→Analytics 与 Publishing 运营视角 | 缺失 API 先契约评审；无实发也能正确显示未完成/无数据；不伪造成功 |
| 7 | 同两期真实工程完整回归与本机桌面验证 | P1链路、离线/还原、桌面能力不退化；未实际对外发布 |

每片都可通过兼容 route/adapter 回到旧组合；保留旧组件直到行为等价并经下一阶段授权再考虑删除。避免用新三栏布局与后端/Schema 大迁移在一个批次完成。

## 第一条端到端创作链路

范围明确为“已准备真实工程到双平台交接”，不假装包含自动研究、付费素材和外部实发。

1. 从同两期验收工程选一期，保留现有来源；由 Discover/Start Creating intake 或进入现有 project，不重建作品逃避历史。
2. 项目 Plan 核对 brief、来源日期、目标 YouTube/TikTok、series/goal；确认选题。
3. Create 使用 existing recipe/version/directory 进行真实工程检查，缺资源/字幕锚点失败集中展示并禁止启动。
4. 通过后启动真实 render；展示事件/进度，执行既有取消/中断恢复场景，保留 task/root/retry/artifact 血缘，不 dry-run代替。
5. 查看 preview/final 与 script/sources/QA；改平台文案创建新版本并说明审批失效；替代成片不能继续复用旧包。
6. 逐平台、逐版、当前 final 重新审阅，严格 digest 创建包；准备两平台独立人工交接，复制文案、下载核对哈希、导出离线包；native入口仅本地拦截测试。
7. 仅一平台完成/另一失败的策略测试不得把作品/队列/批次标 completed，不回填虚假真实发布证据。
8. Learn 没有真实发布数据则显示缺少数据；另用已标识测试指标验证 feedback→proposal→confirm→batch 的契约链。

操作成本记录：点击数、跨页面跳转次数、手填/复制字段数、首次启动耗时、失败恢复耗时、版本冲突/重审耗时；以既有 operator-trial 为对比。阈值在下一阶段开始前确认，不在审计文档中捏造改善结果。

## 数据模型决策

首链不必补新核心实体。先把现有可用字段/关系以受控 API 与 UI 适配呈现。确有需求后再考虑：项目主会话关系、多种媒体 revision/版权、多人审阅记录；每项必须解释为什么现有 Asset+metadata/ContentVersion/Audit 不够、如何兼容原任务/包/离线快照。当前不实施任何 Schema 或 Migration。
