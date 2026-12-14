# 00 — 现有系统完整审计

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 范围、方法与证据等级

开始时 `git status --short` 为空；最近五次提交：`8bff78ab` 生产链与桌面交付、`e8dc06b1` Agent 附件与进度、`6a9ea3aa` Agent/产品闭环、`0aea5266` Web 主题、`69e5169b` readiness 脱敏。

本次只读取仓库并新增本目录六份文档。未修改业务代码、Schema、Migration、API、Runtime、配置、现有页面；未执行服务启动、迁移、部署、合并、发布，也未重跑会写数据库的 smoke。本次“验证”是实现与已有验收记录的交叉核查，不是重新签发运行验收。

等级定义：

| 标记 | 含义 |
| --- | --- |
| V | 已实现且有对应测试/历史验收证据；效力仅限明确场景，不代表生产环境认证 |
| I | 已实现，缺少充分的目标场景运行证据，或本次只能静态确认 |
| U | 只有 UI/占位展示，未证明对应业务动作 |
| A | 只有后端/协议能力，缺少对应完整产品界面 |
| N | 尚未实现，或仅见规划概念 |

证据优先级：实际 controller/service/schema/feature 实现 > 对应测试代码与机器记录 > 规划文档。`docs/01-architecture/architecture.md` 中 Temporal、对象存储、`packages/media` 等不能按已实现理解；仓库实际不存在 `packages/media`。`apps/worker/src/main.ts` 默认是 health placeholder，仅额外实现通知处理/定时模式，不是生产调度总引擎。

## 真实能力矩阵

| 能力 | 等级及边界 | 实现 / 证据 |
| --- | --- | --- |
| 登录、Workspace、成员 RBAC | V：会话和租户边界真实；Google 实际外部 OAuth 不由本次重新验证 | `apps/api/src/auth/`、`workspaces/workspace-access.service.ts`；`scripts/smoke-auth.mjs`、`smoke-permissions.mjs` |
| 热点/灵感 → 选题 → 作品 | V：显式入库、来源去重与归属检查；外部采集可降级 | `recommendations/`、`projects/project.service.ts#createWorkFromInspiration`；`scripts/smoke-recommendations.mjs` |
| 内容策略、系列、两周计划确认 | V：持久化计划；确认后才建 Topic/Project；不是全自动 Agent 规划 | `content-operations/`；`scripts/smoke-content-rhythm.mjs` |
| 作品内生产 | V：Runtime 预检、工程检查、任务启动、进度、取消、恢复、产物；不是任意想法直接全自动成片 | `projects/project.service.ts`、`work-production-panel.tsx`；P0/P1 整链证据 |
| 版本化视频配方 | V：仅 `github-trending-video@1.0.0`，消费已准备的 V2 工程，真实渲染 | `packages/shared/src/index.ts#productionRecipes`、`apps/runtime-cli/src/github-trending-recipe.ts` |
| 图像、音频与一般视频能力 | I：CLI/provider 和资产种类存在，不等于统一 Script→Image→TTS→Video 工作台 | `runtime-executor.ts`、`doubao-voice-executor.ts`、`hyperframes-executor.ts`、`openmontage-executor.ts` |
| 预览 / Final、逐件审阅 | V：preview 与 final_video 明确区分；当前任务成片与文案版本共同阻断旧包 | `publishing/work-review.ts`、`work-review-panel.tsx`、`work-artifacts-panel.tsx` |
| 平台文案版本 | V：ContentVersion 追加、修改重置审批、expectedVersionId 冲突；旧编辑入口不总传版本预期 | `project.service.ts#saveVersion`、`#updateVariantReview`；`operator-trial-acceptance.md` |
| 两平台发布交接 | V：YouTube/TikTok 独立任务、文案、下载、入口和证据回填；未实发 | `publishing.service.ts`、`manual-handoff.ts`；P1 全链及桌面记录 |
| 自动平台发布 | I：已有 guarded adapters、预检、开关和显式确认；不能称为两平台生产发布已验收 | `packages/platforms/`、`publishing.service.ts`；原生入口验收采用本地拦截 |
| 批量生产与队列 | V：确认选题、配方默认值 revision、预检通过项、逐项恢复、审阅及交接 | `production-queue.service.ts`；`p1-full-chain-acceptance.md` |
| Learn / 指标复盘 | V：人工指标快照、不可变复盘决策、选题/系列提案与确认；无统一独立 Analytics 页 | `feedback/`、`PublishMetricSnapshot`；`p1-feedback-acceptance.md` |
| 离线包、持久化、独立备份还原 | V：已有本机验收记录；不是托管云灾备 SLA | `offline-bundle.ts`、`scripts/backup-store.mts`；offline/backup acceptance |
| Agent 对话与上下文 | V：持久化消息、最近上下文、任务结果与附件；长期语义记忆与项目 Copilot I/N | `local-runtime.service.ts`、`agent-chat-page.tsx`；agent smoke/tests |
| 多 Agent 自主协作 | N：多个角色/profile/会话不构成 DAG、自动委派或共识审批 | `AgentProfile`、`VirtualTeamRole`、`AgentTask` 无任务依赖图 |
| 资产库页面 | N：Asset 实体与项目内读取/审阅/下载存在，无通用 workspace Asset 列表/上传 API 或 `/assets` 页面 | `projects/project.controller.ts`、前端路由清单 |
| 三栏 Creative Canvas | N：现有 AppShell+RightPanel 可复用，尚无统一项目 Canvas/Copilot 契约 | `apps/web/src/ui/patterns/app-shell.tsx` |
| macOS 桌面 | V：0.1.1 本机 ARM64 打包、预载桥、播放/复制/下载及真实预检；不是独立跨机发行安装器 | `apps/desktop/`；`docs/04-quality/desktop-acceptance.md` |

## 当前产品组织的实际问题

1. 名称已滞后于职责：`/works` 渲染 `PublishingPage`，该文件 1931 行；`/publishing` 仅重定向。把 PublishingPage 直接按文件名当作“发布页”会误判核心创作能力。
2. 双编辑/审阅入口：`/projects` 的平台文案工作台与 `/works` 的 CopyReview 都保存 ContentVersion，但前者不从 URL 确定选中项目，右侧上下文又固定 `projects[0]`。不能把旧页所有编辑行为当成作品内编辑已收敛。
3. AI 是邻接入口，不是项目内助手：作品通过任务和 stageMetadata 关联 Agent/会话；会话本身无 projectId 外键。作品 Agent 链接使用 `agentId`，聊天读取 `agent`，存在静态可见的参数不一致。
4. 页面各自加载数据：很多 feature 取 `session.workspaces[0]`；Agent 有独立 workspace 选择逻辑。重复会话加载、列表/详情双挂载、3 秒多处轮询与浏览器事件同步，尚无统一 project-scoped store。
5. Discover 同时装着热点、灵感、监控、推荐和指标复盘；Settings 同时承载 channels、team、Runtime、AI 控制相关设置、通知偏好和嵌入日志。目标 IA 应分层暴露现有能力，不能简单新增十个孤立菜单。
6. 产品仍要求工程在 Runtime 本地已准备好：脚本、来源、音频、字幕时间轴、图片/字体等进入工程预检。研究、脚本锁定、付费素材生产没有被现有配方完整自动化。
7. 设计系统存在，但并非已完成所有交互：Drawer 有 Escape/遮罩关闭和 ARIA，却无 focus trap/焦点恢复；通用 Dialog/Tabs/SplitWorkbench 未实现。不能宣称三栏只换 CSS 即可完成。

## 关键数据流

```mermaid
flowchart LR
  D[趋势 / 灵感 / 对话] --> T[Topic]
  T --> P[ContentProject]
  P --> V[ContentVariant / ContentVersion]
  P --> Q[工程预检 / AgentTask]
  Q --> R[AgentRun / Runtime]
  R --> A[AgentArtifact → Asset]
  A --> G[当前 Final 与文案审批]
  V --> G
  G --> B[PublishPackage 快照]
  B --> J[按平台 PublishJob]
  J --> M[手工指标快照]
  M --> F[FeedbackReview / Decision]
  F --> C[计划提案 → 显式确认]
  C --> P
```

任务 completed、作品 approved、包 ready、平台 published、队列 completed 是不同维度，不能合并成一个“完成”字段。

## 历史验收能证明什么

- `docs/04-quality/p0-e2e-acceptance.md`：单作品真实渲染、故障恢复、审阅及双平台人工交接；部分证据为明确模拟，不是实际发布。
- `p1-full-chain-acceptance.md` / `acceptance/p1-full-chain-2026-11-04.json`：同一工作区同两期工程串完预检→通过项生产→异常恢复→逐件审阅→交接；publish_ready 且 completed=0，未将部分成功当整体完成。
- `operator-trial-acceptance.md` / 对应 JSON：在同两作品中修改、替代生产、旧审批失效、重审、导出，助手驱动操作而非独立真人可用性实验。
- `desktop-acceptance.md` / 对应 JSON：已安装 `.app` 的两期播放、系统剪贴板、包哈希、隔离桥和 Runtime 预检；不是从空白输入重新制作两期。
- `offline-handoff-acceptance.md`、`backup-restore-acceptance.md`：独立目录校验、重启和独立环境还原的既有证据。

后续验收必须对新工作台入口重新跑同一链路，历史绿灯不能替代重构后的整链回归。

## 完成标准的直接回答

1. 真实能力：上述矩阵及 [02](02-domain-and-api-map.md)；最强证据是已准备工程到审批/交接/恢复闭环。
2. 所需页面：Creator Home、Start Creating、My Projects、项目工作台、Calendar，以及发现/团队/资产/运营/设置，详见 [04](04-creator-workspace-proposal.md)。
3. 页面连接：所有创作入口先归属 workspace+project，项目内阶段导航保持项目和版本上下文，运营页返回同一项目。
4. 可复用后端：项目 intake、work-detail、production-preflight、preparation-checks、task/lease、版本/审阅、包/交接、队列、feedback、下载与备份。
5. API 调整：优先统一客户端上下文和读取聚合；不得另造任务调度和发布成功语义，候选契约见 02/04。
6. 必须补模型吗：第一条链路不需要新增核心表。项目会话精确关联、通用资产 revision、多人审批只能在需求验证后决定。
7. 第一条链路：现有真实两期中的一期 → 明确项目 → 已准备工程 → 真预检/真渲染 → 新版本审阅 → 双平台交接 → 离线包；Learn 使用已声明来源的人工指标。
8. 防退化：保留版本预期、digest、租约 fencing、幂等、审批与发布门禁、血缘和完整 P1 回归；详见 [05](05-risk-and-constraints.md)。

## 文档导航

[01 路由页面](01-route-and-page-map.md) · [02 实体/API](02-domain-and-api-map.md) · [03 组件](03-component-reuse-map.md) · [04 提案](04-creator-workspace-proposal.md) · [05 风险](05-risk-and-constraints.md)

## 本次文档核查

六份文档合计约千行，包含实际 route 清单、逐 feature API 调用表、162 个直接请求导出函数的输入/返回签名、182 条 Controller 注册、114 个 DTO/类型字段定义位置和公共组件导出清单。索引使用 TypeScript AST 读取实际函数、调用和 decorator，核心链路另逐段阅读 service、Runtime executor、schema 与 UI effects，而不是从文件名生成结论。

本次校验了 709 个文档/源码链接的目标存在性及源码行号范围，未发现失效链接；未声称做过 HTTP 运行验证。结束时 HEAD 与基线一致，tracked/index diff 为空，仅本目录六份 Markdown 新增。未进入 Phase 1。
