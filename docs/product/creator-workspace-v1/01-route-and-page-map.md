# 01 — 路由、页面、导航与功能映射

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 已读取的实际路由

根布局 `apps/web/app/layout.tsx` 提供 I18nProvider、ThemeProvider、ThemeScript 与 globals.css；不是全站统一鉴权/数据容器。AppShell 由各 route 或 DashboardPage 自己挂载。当前无 `[projectId]` 动态作品路由，也无路由级 `loading.tsx` / `error.tsx`（此 app 目录清单未见）。

| 路由 | 实际渲染 / 行为 | 功能与导航位置 |
| --- | --- | --- |
| `/` | `redirect('/dashboard')` | 不是实际营销首页，旧 UI 文档对此已过时 |
| `/dashboard` | `DashboardPage` 自带 AppShell | 内容库存、近期作品、消息/审计、待关注；品牌入口到达，默认左菜单无独立 Home 项 |
| `/works` | `PublishingPage` + `PublishingContextPanel` | 当前作品库、队列、策略/系列/计划、详情生产、审阅、发布包/交接、复盘主入口 |
| `/publishing` | `redirect('/works')` | 兼容重定向，没有独立发布组件实例 |
| `/projects` | `ProjectWorkbenchPage` + 独立 `ProjectWorkbenchContextPanel` | 平台文案生成、编辑、版本、审批；旧编辑入口，默认菜单隐藏 |
| `/calendar` | `CalendarPage` | day/week/month/list、任务过滤、安排/重排、预检/受控发送；目前主要反映发布任务，不是完整生产计划日历 |
| `/trend-radar` | `TrendRadarPage` | social / github / operations 本地视图；灵感、来源监控、推荐、绩效复盘 |
| `/agents` | `AgentChatPage` | Profile 配置、对话、附件、任务、任务结果转作品；尚非 project-scoped Copilot |
| `/topics` | `TopicListPage` | 选题创建/评估/建项目，隐藏兼容入口 |
| `/channels` | `ChannelListPage` + 右侧 Badge/Skeleton | 真实频道管理；右侧是占位展示（U），不是健康数据来源 |
| `/virtual-teams` | `SquadsPageContent` | 与 squads 共享同一配置页面，右侧同样有占位 |
| `/squads` | `SquadsPageContent` | 与 virtual-teams 两 URL 同组件，不是两个团队实体 |
| `/ai-console` | `AiConsolePage` | AI provider/路由/限额/成本/Prompt/runs；不在默认左菜单 |
| `/settings` | `SettingsPage` | account / preferences / channels / team / team-advanced / system / email / system-logs，hash 深链 |
| `/messages` | `MessagesPage` | 通知列表、搜索/分页/标记已读 |
| `/notifications` | `NotificationsPage` | 通知偏好/投递诊断等更完整运维界面；AppShell activeHref 为 messages，非同页重定向 |
| `/logs` | `LogsPage` | 工作区审计流，亦被设置嵌入 |
| `/login` | `AuthForm(mode=login)` | 独立布局，语言/主题与登录 |
| `/register` | `AuthForm(mode=register)` | 注册、同样独立布局 |

路由数量：19 个 `page.tsx`（含根页及重定向）；无 `/assets`、`/analytics`、`/create`、`/projects/[id]`。上述目标 URL 在本审计中都不新增。

## 左侧导航的真实结构

`apps/web/src/ui/patterns/app-shell.tsx#getDefaultNavItems` 仅有：

- 品牌链接 → `/dashboard`。
- 快捷操作：内容策略 → `/works?drawer=strategy`；两周规划 → `/works?drawer=plan`。
- 工作台组：作品库 `/works`、日历 `/calendar`、热点 `/trend-radar`、智能体 `/agents`、设置 `/settings`。
- 页脚 AuthStatus；顶栏语言、主题、NotificationBell。

页面可通过 navItems 覆盖默认项，但不能把所有已存在路由误列成可见主菜单。Settings 自己组织高级管理子面板；它不是新路由树。

## 查询参数和局部视图

| 入口 | 实际读取点 / 语义 | 兼容约束 |
| --- | --- | --- |
| `/works?workId=…` | PublishingPage 与 ContextPanel 独立读取 | 详情和列表围绕同 project；保留老链接 |
| `workSection=review` | 队列打开作品时写入；此文件未发现读取该参数的 effect | 不能宣称现有审阅深链已完整生效；迁移时明确消费并保留 project |
| `drawer=strategy\|plan` | Works 读取并打开相应 drawer | 全局快捷入口必须保留适配 |
| `planAgentId` | Works planning agent 输入 | 归属验证仍留服务端 |
| `/agents?agent=…` | AgentChatPage 的 useSearchParams effect | 当前实际识别此参数 |
| `/agents?agentId=…` | Works linkedAgent 链接发出 | 与聊天页读取不一致；待后续修复，当前未修 |
| `/settings#…` | app/settings/page.tsx 监听 hashchange | 历史 hash 均需迁移映射 |
| `/projects` | 本地 preferredProjectId / preferredVariantId；默认列表第一项 | 不是 projectId URL 深链；右侧单独取第一项目 |

TrendRadar 的 social/github/operations、Calendar 的多视图及过滤主要是 useState，不是稳定 URL 子路由。浏览器恢复和跨设备分享不能默认成立。

## 当前关键跳转

```mermaid
flowchart TD
  H[Dashboard] --> W[Works 列表 + 详情]
  D[Trend Radar: import/create] --> W
  D --> T[Topics]
  T --> P[Projects 旧编辑工作台]
  A[Agents: conversation → work] --> W
  W --> A
  W --> P
  W --> Q[Queue → 同作品 review]
  W --> J[平台交接 / 离线包]
  C[Calendar] --> J
  S[Settings] --> R[Channels / Runtime / Skills / Logs]
```

图中 W→A/P 是存在跳转，但项目/会话上下文传递不完整，不代表已经实现无缝往返。详情中的任务不等于一个可自动恢复的跨页对话。

## 重复职责及收敛建议

| 重叠 | 现状与影响 | 迁移建议（未执行） |
| --- | --- | --- |
| Works / Projects | 同一项目文本和审阅的两套状态；旧 context 与选中项目可能不一致 | 先统一 project/variant 选择契约，复用版本编辑，保留旧入口适配 |
| Works / Calendar | 都能接触包和任务；Calendar 是运营任务视图 | Calendar 保持跨作品任务，单作品编辑回到工作台 |
| Messages / Notifications / Settings email | 共用通知域但深度不同 | 消息中心面向创作者，投递配置和诊断留设置，不简单删除 |
| Channels route / Settings channels | 独立 ChannelListPage 与设置内 ChannelConfigurationSection 共用 API，UI 并非同一组件 | Team & Channels 导向同一边界；旧 URL 保留 |
| virtual-teams / squads / AI Team | VirtualTeamRole 与 AgentProfile 是不同实体 | 不按名字合并数据库，UI 用适配器解释职责 |
| Trend operations / Works feedback | 指标/复盘逻辑分散 | Learn 项目切片 + Analytics 跨作品视图，复用同一快照和决策 |
| AppShell rightPanel / feature 自带抽屉 | ContextPanel 独立请求，与主列多处重复 | 引入 project-scoped data owner，通过 props/hooks 共享 |

## 目标页面与现状的逐项映射

详见 [04](04-creator-workspace-proposal.md)。建议 Creator Home 复用 dashboard；Start Creating 建轻量入口但创建成功立即进入真实 project；My Projects 复用 works；Calendar 保留；Trends 复用现有发现；AI Team 复用 profiles 和对话但不许承诺自主编排；Asset Library 先做现有 Asset 的安全列表；Publishing/Analytics 是跨作品运营视角；Team & Channels/Settings 收敛现有管理能力。核心工作台三栏须有唯一 projectId 上下文，不复制业务状态机。

## 附录 — 每个前端 feature 实际 API 调用清单

逐文件读取 imports 与函数调用表达式，列出其直接调用的 client 函数；与02附录A/B联查请求、响应和controller。父页面会组合子panel，因此route使用的API是该feature及其下表子panel的并集，不是仅route薄壳import。公共AuthStatus/NotificationBell亦可能额外调用会话/通知。纯布局/没有请求的feature不在此表；调用封装助手的间接请求见其源码。

| Feature源文件 | 直接调用的API封装（均有02中的契约） |
| --- | --- |
| [agents/agent-chat-page.tsx](../../../apps/web/src/features/agents/agent-chat-page.tsx#L1) | [archiveAgentProfile](../../../apps/web/src/lib/api/client.ts#L2810), [cancelAgentTask](../../../apps/web/src/lib/api/client.ts#L2920), [createAgentConversation](../../../apps/web/src/lib/api/client.ts#L2849), [createAgentProfile](../../../apps/web/src/lib/api/client.ts#L2765), [createAgentTask](../../../apps/web/src/lib/api/client.ts#L2884), [createAgentTextAttachment](../../../apps/web/src/lib/api/client.ts#L2900), [createWorkFromAgent](../../../apps/web/src/lib/api/client.ts#L3450), [getAgentTaskDiagnostics](../../../apps/web/src/lib/api/client.ts#L2869), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listAgentConversationMessages](../../../apps/web/src/lib/api/client.ts#L2863), [listAgentConversations](../../../apps/web/src/lib/api/client.ts#L2845), [listAgentProfileOptions](../../../apps/web/src/lib/api/client.ts#L2757), [listAgentProfiles](../../../apps/web/src/lib/api/client.ts#L2753), [listAgentProviderOptions](../../../apps/web/src/lib/api/client.ts#L2761), [listAgentRuntimes](../../../apps/web/src/lib/api/client.ts#L2749), [listAgentTasks](../../../apps/web/src/lib/api/client.ts#L2841), [updateAgentProfile](../../../apps/web/src/lib/api/client.ts#L2786) |
| [ai-console/ai-console-page.tsx](../../../apps/web/src/features/ai-console/ai-console-page.tsx#L1) | [checkAiProviderHealth](../../../apps/web/src/lib/api/client.ts#L3398), [createPromptTemplateVersion](../../../apps/web/src/lib/api/client.ts#L3411), [getAiConsoleSummary](../../../apps/web/src/lib/api/client.ts#L3344), [getAiProviderReadiness](../../../apps/web/src/lib/api/client.ts#L3356), [getAiTaskRunDiagnostics](../../../apps/web/src/lib/api/client.ts#L3334), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listAiCostLedger](../../../apps/web/src/lib/api/client.ts#L3430), [listAiProviderRoutes](../../../apps/web/src/lib/api/client.ts#L3352), [listAiProviders](../../../apps/web/src/lib/api/client.ts#L3348), [listPromptTemplates](../../../apps/web/src/lib/api/client.ts#L3407), [retryAiTaskRun](../../../apps/web/src/lib/api/client.ts#L3338), [updateAiProvider](../../../apps/web/src/lib/api/client.ts#L3379), [updateAiProviderRoute](../../../apps/web/src/lib/api/client.ts#L3360) |
| [auth/auth-form.tsx](../../../apps/web/src/features/auth/auth-form.tsx#L1) | [apiRequest](../../../apps/web/src/lib/api/client.ts#L2364) |
| [auth/auth-status.tsx](../../../apps/web/src/features/auth/auth-status.tsx#L1) | [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [logout](../../../apps/web/src/lib/api/client.ts#L3734) |
| [calendar/calendar-page.tsx](../../../apps/web/src/features/calendar/calendar-page.tsx#L1) | [createPublishJob](../../../apps/web/src/lib/api/client.ts#L3592), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getPublishingCalendar](../../../apps/web/src/lib/api/client.ts#L3671), [listChannels](../../../apps/web/src/lib/api/client.ts#L2586), [listPublishJobs](../../../apps/web/src/lib/api/client.ts#L3659), [listPublishPackages](../../../apps/web/src/lib/api/client.ts#L3561), [runPublishJobExternalDelivery](../../../apps/web/src/lib/api/client.ts#L3711), [runPublishJobProviderPreflight](../../../apps/web/src/lib/api/client.ts#L3702), [updatePublishJob](../../../apps/web/src/lib/api/client.ts#L3605) |
| [channels/channel-list-page.tsx](../../../apps/web/src/features/channels/channel-list-page.tsx#L1) | [createChannel](../../../apps/web/src/lib/api/client.ts#L2594), [getChannelProviderExecutionQueue](../../../apps/web/src/lib/api/client.ts#L2580), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listChannelProviders](../../../apps/web/src/lib/api/client.ts#L2576), [listChannels](../../../apps/web/src/lib/api/client.ts#L2586), [refreshChannelCredential](../../../apps/web/src/lib/api/client.ts#L2627), [testChannelApi](../../../apps/web/src/lib/api/client.ts#L2638), [updateChannel](../../../apps/web/src/lib/api/client.ts#L2609) |
| [dashboard/dashboard-page.tsx](../../../apps/web/src/features/dashboard/dashboard-page.tsx#L1) | [getContentInventory](../../../apps/web/src/lib/api/client.ts#L3262), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listAuditEvents](../../../apps/web/src/lib/api/client.ts#L2572), [listContentProjects](../../../apps/web/src/lib/api/client.ts#L3196), [listNotifications](../../../apps/web/src/lib/api/client.ts#L2441), [listPublishJobs](../../../apps/web/src/lib/api/client.ts#L3659) |
| [logs/logs-page.tsx](../../../apps/web/src/features/logs/logs-page.tsx#L1) | [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listAuditEvents](../../../apps/web/src/lib/api/client.ts#L2572) |
| [messages/messages-page.tsx](../../../apps/web/src/features/messages/messages-page.tsx#L1) | [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listNotifications](../../../apps/web/src/lib/api/client.ts#L2441), [markNotificationsRead](../../../apps/web/src/lib/api/client.ts#L2449) |
| [notifications/notification-bell.tsx](../../../apps/web/src/features/notifications/notification-bell.tsx#L1) | [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getUnreadNotificationCount](../../../apps/web/src/lib/api/client.ts#L2445), [listNotifications](../../../apps/web/src/lib/api/client.ts#L2441), [markNotificationsRead](../../../apps/web/src/lib/api/client.ts#L2449) |
| [notifications/notifications-page.tsx](../../../apps/web/src/features/notifications/notifications-page.tsx#L1) | [clearNotificationEmailSuppression](../../../apps/web/src/lib/api/client.ts#L2475), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getNotificationDeliveryDiagnostics](../../../apps/web/src/lib/api/client.ts#L2495), [getNotificationDeliveryReadiness](../../../apps/web/src/lib/api/client.ts#L2516), [getNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2456), [getNotificationRoutingPreview](../../../apps/web/src/lib/api/client.ts#L2485), [listNotificationDeliveries](../../../apps/web/src/lib/api/client.ts#L2491), [listNotificationDeliveryProviders](../../../apps/web/src/lib/api/client.ts#L2510), [listNotifications](../../../apps/web/src/lib/api/client.ts#L2441), [markNotificationsRead](../../../apps/web/src/lib/api/client.ts#L2449), [processNotificationDeliveries](../../../apps/web/src/lib/api/client.ts#L2554), [retryNotificationDelivery](../../../apps/web/src/lib/api/client.ts#L2501), [testNotificationDeliveryProvider](../../../apps/web/src/lib/api/client.ts#L2543), [updateNotificationDeliveryProvider](../../../apps/web/src/lib/api/client.ts#L2522), [updateNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2460) |
| [projects/project-workbench-page.tsx](../../../apps/web/src/features/projects/project-workbench-page.tsx#L1) | [generateContentVariants](../../../apps/web/src/lib/api/client.ts#L3487), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listAiTaskRuns](../../../apps/web/src/lib/api/client.ts#L3330), [listContentProjects](../../../apps/web/src/lib/api/client.ts#L3196), [saveContentVersion](../../../apps/web/src/lib/api/client.ts#L3515), [updateContentVariantReview](../../../apps/web/src/lib/api/client.ts#L3529) |
| [publishing/feedback-panel.tsx](../../../apps/web/src/features/publishing/feedback-panel.tsx#L1) | [confirmContentPlan](../../../apps/web/src/lib/api/client.ts#L3280), [createFeedbackProposal](../../../apps/web/src/lib/api/client.ts#L3913), [createPublishMetricSnapshot](../../../apps/web/src/lib/api/client.ts#L3634), [getFeedbackCandidates](../../../apps/web/src/lib/api/client.ts#L3908), [listFeedbackReviews](../../../apps/web/src/lib/api/client.ts#L3909), [saveFeedbackReview](../../../apps/web/src/lib/api/client.ts#L3910) |
| [publishing/production-queue-panel.tsx](../../../apps/web/src/features/publishing/production-queue-panel.tsx#L1) | [cancelAgentTask](../../../apps/web/src/lib/api/client.ts#L2920), [checkQueuePreparation](../../../apps/web/src/lib/api/client.ts#L3899), [confirmProductionTopic](../../../apps/web/src/lib/api/client.ts#L3901), [enqueueProductionBatch](../../../apps/web/src/lib/api/client.ts#L3895), [getProductionQueue](../../../apps/web/src/lib/api/client.ts#L3890), [previewProductionBatch](../../../apps/web/src/lib/api/client.ts#L3898), [recoverQueueTasks](../../../apps/web/src/lib/api/client.ts#L3900), [retryAgentTask](../../../apps/web/src/lib/api/client.ts#L2934), [saveProductionDefault](../../../apps/web/src/lib/api/client.ts#L3892) |
| [publishing/publishing-page.tsx](../../../apps/web/src/features/publishing/publishing-page.tsx#L1) | [archiveContentProject](../../../apps/web/src/lib/api/client.ts#L3566), [archivePublishPackage](../../../apps/web/src/lib/api/client.ts#L3579), [confirmContentPlan](../../../apps/web/src/lib/api/client.ts#L3280), [createContentSeries](../../../apps/web/src/lib/api/client.ts#L3231), [createPublishPackage](../../../apps/web/src/lib/api/client.ts#L3548), [generateContentPlan](../../../apps/web/src/lib/api/client.ts#L3270), [getContentInventory](../../../apps/web/src/lib/api/client.ts#L3262), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getWeeklyReview](../../../apps/web/src/lib/api/client.ts#L3121), [getWorkDetail](../../../apps/web/src/lib/api/client.ts#L3326), [getWorkReview](../../../apps/web/src/lib/api/client.ts#L3800), [listContentPlans](../../../apps/web/src/lib/api/client.ts#L3266), [listContentProjects](../../../apps/web/src/lib/api/client.ts#L3196), [listContentSeries](../../../apps/web/src/lib/api/client.ts#L3227), [listContentStrategies](../../../apps/web/src/lib/api/client.ts#L3201), [listPublishJobs](../../../apps/web/src/lib/api/client.ts#L3659), [listPublishPackages](../../../apps/web/src/lib/api/client.ts#L3561), [restoreContentProject](../../../apps/web/src/lib/api/client.ts#L3573), [restorePublishPackage](../../../apps/web/src/lib/api/client.ts#L3586), [seriesizeContentProject](../../../apps/web/src/lib/api/client.ts#L3304), [updateContentProjectOperations](../../../apps/web/src/lib/api/client.ts#L3288), [upsertContentStrategy](../../../apps/web/src/lib/api/client.ts#L3205) |
| [publishing/work-artifacts-panel.tsx](../../../apps/web/src/features/publishing/work-artifacts-panel.tsx#L1) | [fetchProductionAsset](../../../apps/web/src/lib/api/client.ts#L3831), [reviewProductionAsset](../../../apps/web/src/lib/api/client.ts#L3827) |
| [publishing/work-handoff-panel.tsx](../../../apps/web/src/features/publishing/work-handoff-panel.tsx#L1) | [exportOfflineHandoff](../../../apps/web/src/lib/api/client.ts#L3841), [fetchOfflineHandoff](../../../apps/web/src/lib/api/client.ts#L3844), [fetchProductionAsset](../../../apps/web/src/lib/api/client.ts#L3831), [getManualHandoff](../../../apps/web/src/lib/api/client.ts#L3862), [prepareManualHandoff](../../../apps/web/src/lib/api/client.ts#L3865), [recordManualHandoff](../../../apps/web/src/lib/api/client.ts#L3870) |
| [publishing/work-production-panel.tsx](../../../apps/web/src/features/publishing/work-production-panel.tsx#L1) | [cancelAgentTask](../../../apps/web/src/lib/api/client.ts#L2920), [checkPreparedProject](../../../apps/web/src/lib/api/client.ts#L3823), [createProjectMediaTask](../../../apps/web/src/lib/api/client.ts#L3498), [downloadRetainedTaskArtifact](../../../apps/web/src/lib/api/client.ts#L3876), [getProductionDefaults](../../../apps/web/src/lib/api/client.ts#L3891), [getProductionPreflight](../../../apps/web/src/lib/api/client.ts#L3819), [retryAgentTask](../../../apps/web/src/lib/api/client.ts#L2934) |
| [publishing/work-review-panel.tsx](../../../apps/web/src/features/publishing/work-review-panel.tsx#L1) | [createPublishPackage](../../../apps/web/src/lib/api/client.ts#L3548), [getWorkReview](../../../apps/web/src/lib/api/client.ts#L3800), [reviewCopyVersion](../../../apps/web/src/lib/api/client.ts#L3801), [saveContentVersion](../../../apps/web/src/lib/api/client.ts#L3515) |
| [settings/settings-page.tsx](../../../apps/web/src/features/settings/settings-page.tsx#L1) | [addWorkspaceMember](../../../apps/web/src/lib/api/client.ts#L2420), [createChannel](../../../apps/web/src/lib/api/client.ts#L2594), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getLocalRuntimeReadiness](../../../apps/web/src/lib/api/client.ts#L2873), [getNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2456), [getNotificationRoutingPreview](../../../apps/web/src/lib/api/client.ts#L2485), [getPublishingRealDeliveryReadiness](../../../apps/web/src/lib/api/client.ts#L3696), [getSystemSettings](../../../apps/web/src/lib/api/client.ts#L2402), [listChannelProviders](../../../apps/web/src/lib/api/client.ts#L2576), [listChannels](../../../apps/web/src/lib/api/client.ts#L2586), [listPublishingAdapterChecks](../../../apps/web/src/lib/api/client.ts#L3679), [listSkills](../../../apps/web/src/lib/api/client.ts#L2697), [listWorkspaceMembers](../../../apps/web/src/lib/api/client.ts#L2416), [pollTelegramConnect](../../../apps/web/src/lib/api/client.ts#L2657), [startTelegramConnect](../../../apps/web/src/lib/api/client.ts#L2651), [testChannelApi](../../../apps/web/src/lib/api/client.ts#L2638), [updateChannel](../../../apps/web/src/lib/api/client.ts#L2609), [updateNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2460), [updateSystemSettings](../../../apps/web/src/lib/api/client.ts#L2406), [updateWorkspace](../../../apps/web/src/lib/api/client.ts#L2395), [updateWorkspaceMember](../../../apps/web/src/lib/api/client.ts#L2430) |
| [topics/topic-list-page.tsx](../../../apps/web/src/features/topics/topic-list-page.tsx#L1) | [createContentProject](../../../apps/web/src/lib/api/client.ts#L3434), [createTopic](../../../apps/web/src/lib/api/client.ts#L3165), [evaluateTopic](../../../apps/web/src/lib/api/client.ts#L3182), [extractTopicDraft](../../../apps/web/src/lib/api/client.ts#L3158), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [listContentProjects](../../../apps/web/src/lib/api/client.ts#L3196), [listTopics](../../../apps/web/src/lib/api/client.ts#L3192) |
| [trend-radar/github-trending-panel.tsx](../../../apps/web/src/features/trend-radar/github-trending-panel.tsx#L1) | [createWorkFromInspiration](../../../apps/web/src/lib/api/client.ts#L3469), [getGithubTrending](../../../apps/web/src/lib/api/client.ts#L2996), [importGithubTrendingItem](../../../apps/web/src/lib/api/client.ts#L3018) |
| [trend-radar/social-trending-panel.tsx](../../../apps/web/src/features/trend-radar/social-trending-panel.tsx#L1) | [createWorkFromInspiration](../../../apps/web/src/lib/api/client.ts#L3469), [getSocialTrending](../../../apps/web/src/lib/api/client.ts#L2952), [importSocialTrendingItem](../../../apps/web/src/lib/api/client.ts#L2968) |
| [trend-radar/trend-radar-page.tsx](../../../apps/web/src/features/trend-radar/trend-radar-page.tsx#L1) | [createContentProject](../../../apps/web/src/lib/api/client.ts#L3434), [createContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3052), [createInspirationItem](../../../apps/web/src/lib/api/client.ts#L3096), [createTopicFromCandidate](../../../apps/web/src/lib/api/client.ts#L3151), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getDistributionExperiments](../../../apps/web/src/lib/api/client.ts#L3129), [getDistributionPerformance](../../../apps/web/src/lib/api/client.ts#L3125), [getTopicPerformance](../../../apps/web/src/lib/api/client.ts#L3117), [getWeeklyReview](../../../apps/web/src/lib/api/client.ts#L3121), [listContentSourceMonitors](../../../apps/web/src/lib/api/client.ts#L3048), [listInspirationItems](../../../apps/web/src/lib/api/client.ts#L2948), [listRecommendationRuns](../../../apps/web/src/lib/api/client.ts#L3113), [runContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3087), [runRecommendation](../../../apps/web/src/lib/api/client.ts#L3133), [updateContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3067) |
| [virtual-teams/virtual-team-config-page.tsx](../../../apps/web/src/features/virtual-teams/virtual-team-config-page.tsx#L1) | [createAgentTask](../../../apps/web/src/lib/api/client.ts#L2884), [createChannel](../../../apps/web/src/lib/api/client.ts#L2594), [createSkill](../../../apps/web/src/lib/api/client.ts#L2705), [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391), [getSkill](../../../apps/web/src/lib/api/client.ts#L2701), [listChannelProviders](../../../apps/web/src/lib/api/client.ts#L2576), [listChannels](../../../apps/web/src/lib/api/client.ts#L2586), [listSkills](../../../apps/web/src/lib/api/client.ts#L2697), [setVirtualTeamRoleSkills](../../../apps/web/src/lib/api/client.ts#L2742), [updateSkill](../../../apps/web/src/lib/api/client.ts#L2721), [upsertVirtualTeam](../../../apps/web/src/lib/api/client.ts#L2670) |
