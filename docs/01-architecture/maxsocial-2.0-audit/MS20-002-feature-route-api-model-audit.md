# MS20-002 — 页面、API、数据与迁移矩阵

基线：b41a47cf，2026-11-05。真实实现依据代码，不把旧规划和原型当正式能力。

## 状态标记

- **H**：有实现且有已保存历史验收证据，本轮未重跑业务环境。
- **I**：实现可读，尚缺相应完整动态验收或本轮无法证明生产就绪。
- **P**：仅隔离原型/模拟状态。
- **N**：当前业务实现未找到，属于设计需求。

不存在本轮“真实发布验证通过”的结论。API端点清单是源码声明全集，非对外开放权限承诺。

## 旧功能 → 2.0迁移矩阵

| 旧能力与真实实现位置 | 状态/证据 | 2.0归宿 | 决策与不可丢失能力 |
| --- | --- | --- | --- |
| Dashboard：`features/dashboard/dashboard-page.tsx`读取库存/项目/任务/通知 | I；非最新原型首页 | 创作首页 | 重构呈现，复用真实聚合；新增阻塞、存储摘要，不伪造指标 |
| 内容策略、两周计划：`content-operations.service.ts`、works strategy/plan drawer | H；P1反馈/批量验收 | 项目规划、首页下一步 | 整合，不再单独主导航；保留计划确认事务、series、goal、defaults、反馈血缘 |
| 日历：`features/calendar/calendar-page.tsx` | I/H；calendar smoke及交接证据 | 发布与复盘的排期视图 | 整合，保留时区/每平台任务状态与项目跳转，不另建调度器 |
| Trend Radar / GitHub+X：`recommendations/github-trending.service.ts`、`social-trending.service.ts` | H；趋势smoke；外部源实时可用性未本轮核验 | AI发现 | 复用采集/解析、降级与去重；其他五平台新建适配能力，不能用发布渠道冒充采集器 |
| Source Monitor、RecommendationRun：`recommendation.service.ts` | I；manual_run_once生成输入说明线索 | AI发现 | 需要整合/扩展；监控配置存在不代表定时联网研究，worker尚无发现扫描调度 |
| InspirationItem：create/list、trend导入、单条建作品 | H；projects/recommendations smoke | 灵感收件箱 | 复用，补命名集合、多来源引用、归档/分页；不能把prototype集合当持久实体 |
| Topic及候选评估：`features/topics/topic-list-page.tsx` | I/H；topic smoke | AI发现→项目启动 | 整合为内部选题/来源契约，保留topicId和历史关系，不首轮删除表 |
| /projects文案工作台 + /works生产与发布台 | H；P0/P1全链 | 我的项目唯一工作区 | 整合两套入口；复用ContentProject、ContentVariant/Version和production/review/handoff面板 |
| Agent聊天：`features/agents/agent-chat-page.tsx` | H；附件/进度/desktop记录 | 项目Copilot、全局协作入口 | 整合上下文，不建设独立Agent Management；保留已有会话线程、任务事件和附件 |
| Runtime配置/健康：settings、local-runtime readiness API | H；runtime recovery与desktop记录 | 任务中心、工作区设置 | 直接复用引擎，重构入口，区分daemon在线与任务租约 |
| 生产队列：`production-queue-panel.tsx`、`production-queue.service.ts` | H；queue-operations、P1 | 任务中心、项目状态条 | 整合；保留通过项预览确认、逐项失败、幂等恢复与血缘 |
| Asset与作品产物：`work-artifacts-panel.tsx`、AgentArtifact导入 | H；recipe/approval/offline验收 | 项目文件+素材库 | 复用上传、校验、预览；新增统一组织、不可变版本和多项目引用 |
| 发布包/独立平台任务：`publishing.service.ts`、`work-handoff-panel.tsx` | H；manual-handoff、P0/P1 | 发布与复盘、项目发布阶段 | 直接复用业务门禁；包就绪≠已发布；人工证据≠平台独立核验 |
| 指标/复盘/决策：feedback.service、metric snapshots | H；p1-feedback | 发布与复盘→下一轮发现/计划 | 复用不可变来源和人审决策；真实全平台自动拉数、因果分析暂缓 |
| 审计/通知：AuditEvent、Notification、delivery jobs | H/I；notification测试 | 设置+全局通知、活动时间线 | 复用权限和安全日志；外发邮件仍受开关及provider实现约束 |
| 备份恢复：operations/backup.ts、backup-store CLI | H；独立恢复55表/249文件历史记录 | 设置/运维 | 保留，未来纳入FileVersion/Reference等增量；本轮不运行 |
| Channels、成员、AI provider/routes、成本 | H/I；对应smoke | 工作区设置 | 整合，权限与秘密脱敏不减弱，不把provider列表数量当真实交付 |
| Virtual Teams / squads / RoleSkill | I/H；已有角色绑定 | 仅历史上下文与配置兼容 | 退役主导航/管理界面；不删数据，不新建团队编排 |
| prototype Home/Discovery/Inbox/Projects/Library/三Studio | P；隔离浏览器验收 | 交互参考 | 只采纳交互、tokens与组件设计；sessionStorage、预设回复、标签素材不是业务后端 |
| Free Creation Skill、通用File System、云本地同步 | N | 项目/素材/设置 | 需要新建契约与增量实现；先审定模型，不直接照概念清单建重复表 |

## 新导航与连接

固定顺序：创作首页 → AI发现 → 灵感收件箱 → 我的项目 → 分隔 → 素材库 → 分隔 → 发布与复盘 → 任务中心 → 分隔 → 工作区设置。无分组标题或折叠导航；Copilot不独立占导航。日历进入发布与复盘；AI Console/账号/Runtime/审计进入设置。旧链接在真实新入口验收后才做兼容重定向，本轮不改路由。

第一条连接：AI发现真实条目→Inbox多选→确认Brief→同一个ContentProject→现有Runtime配方→项目文件→精确版本审阅→发布包/独立任务→反馈→归档。Studio内会话与编辑共享projectId；不能依赖当前prototype的全局活动项目内存建立隔离。

## 数据流与请求契约

1. Web routes只是装配层；业务在 `apps/web/src/features/`，API封装在 `src/lib/api/client.ts`，输入Zod/共享类型在 `packages/shared/src/index.ts`。React useState/useEffect为主；认证/当前workspace存于localStorage，不能充当服务端权限。
2. `AppShell`当前默认works/calendar/trend-radar/agents/settings，额外strategy/plan链接是works抽屉。Channels右侧仍有静态connected badge和Skeleton（`app/channels/page.tsx`），不得升格为实际连接健康。
3. `work-production-panel.tsx`串行5秒预检，作品台刷新任务与详情；`agent-chat-page.tsx`轮询会话/任务并呈现持久事件。页面间CustomEvent仅通知刷新，不是跨进程持久事件总线；未发现统一SSE/WebSocket订阅契约。
4. 服务端controller requireSession / Runtime bearer→service workspace membership/role→Prisma→audit/notification。权限细粒度不完全一致：例如from-inspiration为membership；新建多来源写契约应明确角色矩阵，不盲目复制最宽权限。
5. 创建作品 `POST /content-projects/from-inspiration` 当前仅接受 `inspirationItemId` 单值。响应由service创建Topic、ContentProject并保留来源metadata；不能传数组假装多源已支持。`from-agent`有conversationId但Conversation无projectId外键。
6. ContentVersion属于ContentVariant的title/body；ContentProject.brief仍是String，stageMetadata为JSON。当前“文案版本保存”不是“Brief可审计版本”。无ContentBrief独立实体，不应未经契约审定再建第二套项目。
7. 错误由ApiError和各页面error状态处理；任务有failureReason/code/events，前端不能乐观把completed、失败终态、包准备或人工证据混成整体发布成功。

## 页面与组件复用

复用tokens/themes、Button/Input/Select/Badge/Dialog/Drawer、AppShell/RightPanel基础、权限与i18n。重构AppShell导航和两套项目页面职责；保留 `work-production-panel`、`work-artifacts-panel`、`work-review-panel`、`work-handoff-panel` 的业务契约及独立状态。原型 `project-hub` 的弹性中栏/右侧状态条可借鉴，但其preset聊天、资源metadata与Demo task不能直接替换真实数据。

`packages/ai`、`packages/media`、`packages/platforms` 在架构文档中是目标目录，当前实际packages只有config/db/shared。现有provider及媒体能力在API/runtime源码，不为“目录对齐”重写它们。

## 正式路由清单（源码19项）

| URL | 装配源码 | 实际组件/跳转 |
| --- | --- | --- |
| /agents | `apps/web/app/agents/page.tsx` | `../../src/features/agents/agent-chat-page` |
| /ai-console | `apps/web/app/ai-console/page.tsx` | `../../src/features/ai-console/ai-console-page` |
| /calendar | `apps/web/app/calendar/page.tsx` | `../../src/features/calendar/calendar-page` |
| /channels | `apps/web/app/channels/page.tsx` | `../../src/features/channels/channel-list-page` |
| /dashboard | `apps/web/app/dashboard/page.tsx` | `../../src/features/dashboard/dashboard-page` |
| /login | `apps/web/app/login/page.tsx` | `../../src/features/auth/auth-form` |
| /logs | `apps/web/app/logs/page.tsx` | `../../src/features/logs/logs-page` |
| /messages | `apps/web/app/messages/page.tsx` | `../../src/features/messages/messages-page` |
| /notifications | `apps/web/app/notifications/page.tsx` | `../../src/features/notifications/notifications-page` |
| / | `apps/web/app/page.tsx` | redirect → /dashboard |
| /projects | `apps/web/app/projects/page.tsx` | `../../src/features/projects/project-workbench-page` |
| /publishing | `apps/web/app/publishing/page.tsx` | redirect → /works |
| /register | `apps/web/app/register/page.tsx` | `../../src/features/auth/auth-form` |
| /settings | `apps/web/app/settings/page.tsx` | `../../src/features/settings/settings-page` |
| /squads | `apps/web/app/squads/page.tsx` | SquadsPageContent → 旧团队配置 |
| /topics | `apps/web/app/topics/page.tsx` | `../../src/features/topics/topic-list-page` |
| /trend-radar | `apps/web/app/trend-radar/page.tsx` | `../../src/features/trend-radar/trend-radar-page` |
| /virtual-teams | `apps/web/app/virtual-teams/page.tsx` | SquadsPageContent → 旧团队配置 |
| /works | `apps/web/app/works/page.tsx` | `../../src/features/publishing/publishing-page` |

独立prototype另有历史baseline和creator-workspace-exploration动态slug；它们不计入19个正式业务路由。

## API清单（182个源码端点）

下表完整合并Controller前缀；含健康根端点。请求schema列为控制器parseBody引用，`—`表示该方法未直接调用parseBody（可能使用query、路径或专用流），不是“无校验”。响应委托到对应service，DTO详见client.ts，流端点返回StreamableFile。测试不自动调用任何这些写接口。

| 方法与路径 | controller:行 | 请求schema | 处理函数/响应委托 |
| --- | --- | --- | --- |
| `GET /workspaces/:workspaceId/ai-console/summary` | `apps/api/src/ai-console/ai-console.controller.ts:20` | — | `getSummary` → authService.requireSession, aiConsoleService.getSummary |
| `GET /workspaces/:workspaceId/ai-console/providers` | `apps/api/src/ai-console/ai-console.controller.ts:26` | — | `listProviders` → authService.requireSession, aiConsoleService.listProviders |
| `GET /workspaces/:workspaceId/ai-console/provider-routes` | `apps/api/src/ai-console/ai-console.controller.ts:32` | — | `listProviderRoutes` → authService.requireSession, aiConsoleService.listProviderRoutes |
| `GET /workspaces/:workspaceId/ai-console/provider-readiness` | `apps/api/src/ai-console/ai-console.controller.ts:38` | — | `getProviderReadiness` → authService.requireSession, aiConsoleService.getProviderReadiness |
| `PATCH /workspaces/:workspaceId/ai-console/provider-routes/:capability` | `apps/api/src/ai-console/ai-console.controller.ts:44` | updateAiProviderRouteInputSchema | `updateProviderRoute` → authService.requireSession, aiConsoleService.updateProviderRoute |
| `PATCH /workspaces/:workspaceId/ai-console/providers/:providerId` | `apps/api/src/ai-console/ai-console.controller.ts:60` | updateAiProviderInputSchema | `updateProvider` → authService.requireSession, aiConsoleService.updateProvider |
| `POST /workspaces/:workspaceId/ai-console/providers/:providerId/health-check` | `apps/api/src/ai-console/ai-console.controller.ts:76` | — | `checkProviderHealth` → authService.requireSession, aiConsoleService.checkProviderHealth |
| `GET /workspaces/:workspaceId/ai-console/prompt-templates` | `apps/api/src/ai-console/ai-console.controller.ts:86` | — | `listPromptTemplates` → authService.requireSession, aiConsoleService.listPromptTemplates |
| `POST /workspaces/:workspaceId/ai-console/prompt-templates` | `apps/api/src/ai-console/ai-console.controller.ts:92` | createPromptTemplateVersionInputSchema | `createPromptTemplateVersion` → authService.requireSession, aiConsoleService.createPromptTemplateVersion |
| `GET /workspaces/:workspaceId/ai-console/model-catalog` | `apps/api/src/ai-console/ai-console.controller.ts:106` | — | `listModelCatalog` → authService.requireSession, aiConsoleService.listModelCatalog |
| `GET /workspaces/:workspaceId/ai-console/cost-ledger` | `apps/api/src/ai-console/ai-console.controller.ts:112` | — | `listCostLedger` → authService.requireSession, aiConsoleService.listCostLedger |
| `POST /auth/register` | `apps/api/src/auth/auth.controller.ts:16` | registerInputSchema | `register` → authService.register |
| `POST /auth/login` | `apps/api/src/auth/auth.controller.ts:21` | loginInputSchema | `login` → authService.login |
| `POST /auth/logout` | `apps/api/src/auth/auth.controller.ts:26` | — | `logout` → authService.logout |
| `POST /auth/providers/google/mock-callback` | `apps/api/src/auth/auth.controller.ts:31` | mockGoogleCallbackInputSchema | `mockGoogleCallback` → authService.mockGoogleCallback |
| `GET /auth/me` | `apps/api/src/auth/auth.controller.ts:36` | — | `me` → authService.getMe |
| `GET /channel-providers` | `apps/api/src/channels/channel.controller.ts:21` | — | `listProviders` → channelService.listProviders |
| `GET /channel-provider-execution-queue` | `apps/api/src/channels/channel.controller.ts:26` | — | `listProviderExecutionQueue` → channelService.listProviderExecutionQueue |
| `GET /workspaces/:workspaceId/channels` | `apps/api/src/channels/channel.controller.ts:31` | — | `listChannels` → authService.requireSession, channelService.listChannels |
| `POST /channels` | `apps/api/src/channels/channel.controller.ts:37` | createChannelInputSchema | `createChannel` → authService.requireSession, channelService.createChannel |
| `GET /workspaces/:workspaceId/channels/:channelId` | `apps/api/src/channels/channel.controller.ts:43` | — | `getChannel` → authService.requireSession, channelService.getChannel |
| `PATCH /workspaces/:workspaceId/channels/:channelId` | `apps/api/src/channels/channel.controller.ts:53` | updateChannelInputSchema | `updateChannel` → authService.requireSession, channelService.updateChannel |
| `POST /workspaces/:workspaceId/channels/:channelId/credential/refresh` | `apps/api/src/channels/channel.controller.ts:69` | — | `refreshChannelCredential` → authService.requireSession, channelService.refreshChannelCredential |
| `POST /workspaces/:workspaceId/channels/:channelId/test` | `apps/api/src/channels/channel.controller.ts:79` | — | `testChannelApi` → authService.requireSession, channelService.testChannelApi |
| `POST /workspaces/:workspaceId/telegram-connect/start` | `apps/api/src/channels/channel.controller.ts:89` | — | `startTelegramConnect` → authService.requireSession, channelService.startTelegramConnect |
| `POST /workspaces/:workspaceId/telegram-connect/poll` | `apps/api/src/channels/channel.controller.ts:98` | telegramConnectPollInputSchema | `pollTelegramConnect` → authService.requireSession, channelService.pollTelegramConnect |
| `POST /workspaces/:workspaceId/channels/:channelId/virtual-team` | `apps/api/src/channels/channel.controller.ts:112` | upsertVirtualTeamInputSchema | `upsertVirtualTeam` → authService.requireSession, channelService.upsertVirtualTeam |
| `GET /workspaces/:workspaceId/content-strategies` | `apps/api/src/content-operations/content-operations.controller.ts:24` | — | `listStrategies` → authService.requireSession, contentOperations.listStrategies |
| `POST /content-strategies/upsert` | `apps/api/src/content-operations/content-operations.controller.ts:30` | upsertContentStrategyInputSchema | `upsertStrategy` → authService.requireSession, contentOperations.upsertStrategy |
| `GET /workspaces/:workspaceId/content-series` | `apps/api/src/content-operations/content-operations.controller.ts:39` | — | `listSeries` → authService.requireSession, contentOperations.listSeries |
| `POST /content-series` | `apps/api/src/content-operations/content-operations.controller.ts:45` | createContentSeriesInputSchema | `createSeries` → authService.requireSession, contentOperations.createSeries |
| `PATCH /content-series/:seriesId` | `apps/api/src/content-operations/content-operations.controller.ts:54` | updateContentSeriesInputSchema | `updateSeries` → authService.requireSession, contentOperations.updateSeries |
| `GET /workspaces/:workspaceId/content-inventory` | `apps/api/src/content-operations/content-operations.controller.ts:68` | — | `getInventory` → authService.requireSession, contentOperations.getInventory |
| `GET /workspaces/:workspaceId/content-plans` | `apps/api/src/content-operations/content-operations.controller.ts:74` | — | `listPlans` → authService.requireSession, contentOperations.listPlans |
| `POST /content-plans/generate` | `apps/api/src/content-operations/content-operations.controller.ts:80` | generateContentPlanInputSchema | `generatePlan` → authService.requireSession, contentOperations.generatePlan |
| `POST /content-plans/:planId/confirm` | `apps/api/src/content-operations/content-operations.controller.ts:89` | confirmContentPlanInputSchema | `confirmPlan` → authService.requireSession, contentOperations.confirmPlan |
| `PATCH /content-projects/:projectId/operations` | `apps/api/src/content-operations/content-operations.controller.ts:103` | updateContentProjectOperationsInputSchema | `updateProjectOperations` → authService.requireSession, contentOperations.updateProjectOperations |
| `POST /content-projects/:projectId/seriesize` | `apps/api/src/content-operations/content-operations.controller.ts:117` | seriesizeContentProjectInputSchema | `seriesizeProject` → authService.requireSession, contentOperations.seriesizeProject |
| `GET /workspaces/:workspaceId/feedback-candidates` | `apps/api/src/feedback/feedback.controller.ts:10` | feedbackWindowSchema | `candidates` → auth.requireSession, feedback.candidates |
| `GET /workspaces/:workspaceId/feedback-reviews` | `apps/api/src/feedback/feedback.controller.ts:15` | — | `list` → feedback.list, auth.requireSession |
| `POST /workspaces/:workspaceId/feedback-reviews` | `apps/api/src/feedback/feedback.controller.ts:17` | saveFeedbackReviewInputSchema | `save` → feedback.save, auth.requireSession |
| `POST /workspaces/:workspaceId/feedback-reviews/:reviewId/proposals` | `apps/api/src/feedback/feedback.controller.ts:19` | createFeedbackProposalInputSchema | `propose` → feedback.propose, auth.requireSession |
| `GET /health` | `apps/api/src/health.controller.ts:10` | — | `getHealth` → 直接返回/流 |
| `GET /health/db` | `apps/api/src/health.controller.ts:15` | — | `getDatabaseHealth` → 直接返回/流 |
| `POST /agent-runtimes` | `apps/api/src/local-runtime/local-runtime.controller.ts:43` | registerAgentRuntimeInputSchema | `registerRuntime` → authService.requireSession, localRuntimeService.registerRuntime |
| `GET /workspaces/:workspaceId/agent-runtimes` | `apps/api/src/local-runtime/local-runtime.controller.ts:52` | — | `listRuntimes` → authService.requireSession, localRuntimeService.listRuntimes |
| `POST /workspaces/:workspaceId/agent-runtimes/:runtimeId/disable` | `apps/api/src/local-runtime/local-runtime.controller.ts:58` | disableAgentRuntimeInputSchema | `disableRuntime` → authService.requireSession, localRuntimeService.disableRuntime |
| `GET /workspaces/:workspaceId/agent-profiles` | `apps/api/src/local-runtime/local-runtime.controller.ts:74` | — | `listAgentProfiles` → authService.requireSession, localRuntimeService.listAgentProfiles |
| `GET /workspaces/:workspaceId/agent-profile-options` | `apps/api/src/local-runtime/local-runtime.controller.ts:80` | — | `listAgentProfileOptions` → authService.requireSession, localRuntimeService.listAgentProfileOptions |
| `GET /workspaces/:workspaceId/agent-provider-options` | `apps/api/src/local-runtime/local-runtime.controller.ts:86` | — | `listAgentProviderOptions` → authService.requireSession, localRuntimeService.listAgentProviderOptions |
| `POST /agent-profiles` | `apps/api/src/local-runtime/local-runtime.controller.ts:92` | createAgentProfileInputSchema | `createAgentProfile` → authService.requireSession, localRuntimeService.createAgentProfile |
| `PATCH /workspaces/:workspaceId/agent-profiles/:agentProfileId` | `apps/api/src/local-runtime/local-runtime.controller.ts:101` | updateAgentProfileInputSchema | `updateAgentProfile` → authService.requireSession, localRuntimeService.updateAgentProfile |
| `POST /workspaces/:workspaceId/agent-profiles/:agentProfileId/archive` | `apps/api/src/local-runtime/local-runtime.controller.ts:117` | archiveAgentProfileInputSchema | `archiveAgentProfile` → authService.requireSession, localRuntimeService.archiveAgentProfile |
| `GET /workspaces/:workspaceId/agent-conversations` | `apps/api/src/local-runtime/local-runtime.controller.ts:133` | — | `listConversations` → authService.requireSession, localRuntimeService.listConversations |
| `POST /workspaces/:workspaceId/agent-conversations` | `apps/api/src/local-runtime/local-runtime.controller.ts:139` | createAgentConversationInputSchema | `createConversation` → authService.requireSession, localRuntimeService.createConversation |
| `GET /workspaces/:workspaceId/agent-conversations/:conversationId/messages` | `apps/api/src/local-runtime/local-runtime.controller.ts:153` | — | `listConversationMessages` → authService.requireSession, localRuntimeService.listConversationMessages |
| `POST /workspaces/:workspaceId/agent-conversations/:conversationId/messages` | `apps/api/src/local-runtime/local-runtime.controller.ts:163` | appendAgentConversationMessageInputSchema | `appendConversationMessage` → authService.requireSession, localRuntimeService.appendConversationMessage |
| `POST /agent-tasks` | `apps/api/src/local-runtime/local-runtime.controller.ts:179` | createAgentTaskInputSchema | `createTask` → authService.requireSession, localRuntimeService.createTask |
| `POST /workspaces/:workspaceId/agent-input-attachments` | `apps/api/src/local-runtime/local-runtime.controller.ts:188` | createAgentTextAttachmentInputSchema | `createTextAttachment` → authService.requireSession, localRuntimeService.createTextAttachment |
| `GET /workspaces/:workspaceId/agent-tasks` | `apps/api/src/local-runtime/local-runtime.controller.ts:202` | — | `listTasks` → authService.requireSession, localRuntimeService.listTasks |
| `GET /workspaces/:workspaceId/agent-tasks/:taskId/diagnostics` | `apps/api/src/local-runtime/local-runtime.controller.ts:208` | — | `getTaskDiagnostics` → authService.requireSession, localRuntimeService.getTaskDiagnostics |
| `POST /workspaces/:workspaceId/agent-tasks/:taskId/cancel` | `apps/api/src/local-runtime/local-runtime.controller.ts:218` | cancelAgentTaskInputSchema | `cancelTask` → authService.requireSession, localRuntimeService.cancelTask |
| `POST /workspaces/:workspaceId/agent-tasks/:taskId/retry` | `apps/api/src/local-runtime/local-runtime.controller.ts:234` | retryAgentTaskInputSchema | `retryTask` → authService.requireSession, localRuntimeService.retryTask |
| `GET /workspaces/:workspaceId/local-runtime-readiness` | `apps/api/src/local-runtime/local-runtime.controller.ts:250` | — | `getReadiness` → authService.requireSession, localRuntimeService.getReadiness |
| `POST /workspaces/:workspaceId/local-runtime-support-bundle/export` | `apps/api/src/local-runtime/local-runtime.controller.ts:256` | — | `exportWorkspaceSupportBundle` → authService.requireSession, localRuntimeService.exportWorkspaceSupportBundle |
| `GET /runtime/support-bundle` | `apps/api/src/local-runtime/local-runtime.controller.ts:262` | — | `getRuntimeSupportBundle` → localRuntimeService.getRuntimeSupportBundle |
| `GET /runtime/readiness` | `apps/api/src/local-runtime/local-runtime.controller.ts:267` | — | `getRuntimeReadiness` → localRuntimeService.getRuntimeReadiness |
| `POST /runtime/heartbeat` | `apps/api/src/local-runtime/local-runtime.controller.ts:272` | heartbeatAgentRuntimeInputSchema | `heartbeat` → localRuntimeService.heartbeat |
| `POST /runtime/diagnostics` | `apps/api/src/local-runtime/local-runtime.controller.ts:280` | reportAgentRuntimeDiagnosticsInputSchema | `reportDiagnostics` → localRuntimeService.reportDiagnostics |
| `POST /runtime/tasks/:taskId/lease` | `apps/api/src/local-runtime/local-runtime.controller.ts:288` | renewTaskLeaseInputSchema | `renewTaskLease` → localRuntimeService.renewTaskLease |
| `POST /runtime/tasks/claim` | `apps/api/src/local-runtime/local-runtime.controller.ts:293` | claimAgentTaskInputSchema | `claimTask` → localRuntimeService.claimNextTask |
| `GET /runtime/attachments/:attachmentId/content` | `apps/api/src/local-runtime/local-runtime.controller.ts:301` | — | `downloadAttachment` → localRuntimeService.downloadTextAttachment |
| `POST /runtime/tasks/:taskId/events` | `apps/api/src/local-runtime/local-runtime.controller.ts:314` | appendAgentEventInputSchema | `appendEvent` → localRuntimeService.appendEvent |
| `POST /runtime/tasks/:taskId/artifacts` | `apps/api/src/local-runtime/local-runtime.controller.ts:327` | appendAgentArtifactInputSchema | `appendArtifact` → localRuntimeService.appendArtifact |
| `GET /workspaces/:workspaceId/agent-tasks/:taskId/artifacts/:artifactId/content` | `apps/api/src/local-runtime/local-runtime.controller.ts:340` | — | `readTaskArtifact` → authService.requireSession, localRuntimeService.readTaskArtifact |
| `PUT /runtime/tasks/:taskId/artifacts/:artifactId/content` | `apps/api/src/local-runtime/local-runtime.controller.ts:347` | — | `uploadArtifactContent` → localRuntimeService.uploadArtifactContent |
| `POST /runtime/tasks/:taskId/complete` | `apps/api/src/local-runtime/local-runtime.controller.ts:352` | completeAgentTaskInputSchema | `completeTask` → localRuntimeService.completeTask |
| `GET /workspaces/:workspaceId/production-queue` | `apps/api/src/projects/production-queue.controller.ts:12` | — | `list` → queue.queue, auth.requireSession |
| `GET /workspaces/:workspaceId/production-defaults` | `apps/api/src/projects/production-queue.controller.ts:14` | — | `defaults` → queue.defaults, auth.requireSession |
| `POST /workspaces/:workspaceId/production-defaults` | `apps/api/src/projects/production-queue.controller.ts:16` | saveProductionDefaultInputSchema | `save` → queue.saveDefault, auth.requireSession |
| `POST /workspaces/:workspaceId/production-batches` | `apps/api/src/projects/production-queue.controller.ts:18` | enqueueProductionBatchInputSchema | `enqueue` → queue.enqueue, auth.requireSession |
| `POST /workspaces/:workspaceId/production-batches/preview` | `apps/api/src/projects/production-queue.controller.ts:20` | productionBatchSelectionInputSchema | `preview` → queue.preview, auth.requireSession |
| `POST /workspaces/:workspaceId/production-queue/preparation-checks` | `apps/api/src/projects/production-queue.controller.ts:22` | batchPreparationChecksInputSchema | `inspect` → queue.checkBatch, auth.requireSession |
| `POST /workspaces/:workspaceId/production-queue/recovery` | `apps/api/src/projects/production-queue.controller.ts:24` | queueRecoveryInputSchema | `recover` → queue.recoverBatch, auth.requireSession |
| `POST /workspaces/:workspaceId/content-projects/:projectId/confirm-production-topic` | `apps/api/src/projects/production-queue.controller.ts:26` | z | `confirm` → queue.confirmTopic, auth.requireSession |
| `POST /content-projects` | `apps/api/src/projects/project.controller.ts:27` | createContentProjectInputSchema | `createProject` → authService.requireSession, projectService.createProject |
| `POST /content-projects/from-agent` | `apps/api/src/projects/project.controller.ts:36` | createWorkFromAgentInputSchema | `createWorkFromAgent` → authService.requireSession, projectService.createWorkFromAgent |
| `POST /content-projects/from-inspiration` | `apps/api/src/projects/project.controller.ts:45` | createWorkFromInspirationInputSchema | `createWorkFromInspiration` → authService.requireSession, projectService.createWorkFromInspiration |
| `GET /workspaces/:workspaceId/content-projects` | `apps/api/src/projects/project.controller.ts:54` | — | `listProjects` → authService.requireSession, projectService.listProjects |
| `POST /workspaces/:workspaceId/content-projects/:projectId/archive` | `apps/api/src/projects/project.controller.ts:64` | archiveContentProjectInputSchema | `archiveProject` → authService.requireSession, projectService.archiveProject |
| `POST /workspaces/:workspaceId/content-projects/:projectId/restore` | `apps/api/src/projects/project.controller.ts:80` | — | `restoreProject` → authService.requireSession, projectService.restoreProject |
| `GET /workspaces/:workspaceId/ai-task-runs` | `apps/api/src/projects/project.controller.ts:90` | — | `listAiTaskRuns` → authService.requireSession, projectService.listAiTaskRuns |
| `GET /workspaces/:workspaceId/ai-task-runs/:runId/diagnostics` | `apps/api/src/projects/project.controller.ts:96` | — | `getAiTaskRunDiagnostics` → authService.requireSession, projectService.getAiTaskRunDiagnostics |
| `POST /workspaces/:workspaceId/ai-task-runs/:runId/retry` | `apps/api/src/projects/project.controller.ts:106` | — | `retryAiTaskRun` → authService.requireSession, projectService.retryAiTaskRun |
| `GET /workspaces/:workspaceId/content-projects/:projectId` | `apps/api/src/projects/project.controller.ts:116` | — | `getProject` → authService.requireSession, projectService.getProject |
| `GET /workspaces/:workspaceId/content-projects/:projectId/work-detail` | `apps/api/src/projects/project.controller.ts:126` | — | `getWorkDetail` → authService.requireSession, projectService.getWorkDetail |
| `GET /workspaces/:workspaceId/content-projects/:projectId/production-preflight` | `apps/api/src/projects/project.controller.ts:136` | — | `productionPreflight` → authService.requireSession, projectService.getProductionPreflight |
| `POST /workspaces/:workspaceId/content-projects/:projectId/preparation-checks` | `apps/api/src/projects/project.controller.ts:142` | preparedProjectCheckInputSchema | `preparationCheck` → projectService.checkPreparedProject, authService.requireSession |
| `POST /workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/review` | `apps/api/src/projects/project.controller.ts:147` | reviewAssetInputSchema | `reviewAsset` → authService.requireSession, projectService.reviewAsset |
| `GET /workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/content` | `apps/api/src/projects/project.controller.ts:153` | — | `assetContent` → authService.requireSession, projectService.readAssetContent |
| `POST /content-projects/generate-variants` | `apps/api/src/projects/project.controller.ts:160` | generateVariantsInputSchema | `generateVariants` → authService.requireSession, projectService.generateVariants |
| `POST /content-project-media-tasks` | `apps/api/src/projects/project.controller.ts:169` | createProjectMediaTaskInputSchema | `createProjectMediaTask` → authService.requireSession, projectService.createProjectMediaTask |
| `POST /content-versions` | `apps/api/src/projects/project.controller.ts:178` | saveContentVersionInputSchema | `saveVersion` → authService.requireSession, projectService.saveVersion |
| `POST /content-variant-review` | `apps/api/src/projects/project.controller.ts:187` | updateContentVariantReviewInputSchema | `updateVariantReview` → authService.requireSession, projectService.updateVariantReview |
| `POST /content-validations` | `apps/api/src/publishing/publishing.controller.ts:34` | validateContentVariantsInputSchema | `validateVariants` → authService.requireSession, publishingService.validateVariants |
| `GET /workspaces/:workspaceId/content-projects/:projectId/review-readiness` | `apps/api/src/publishing/publishing.controller.ts:43` | — | `workReview` → publishingService.getWorkReview, authService.requireSession |
| `POST /publish-packages` | `apps/api/src/publishing/publishing.controller.ts:48` | createPublishPackageInputSchema | `createPublishPackage` → authService.requireSession, publishingService.createPublishPackage |
| `GET /workspaces/:workspaceId/publish-packages` | `apps/api/src/publishing/publishing.controller.ts:57` | — | `listPublishPackages` → authService.requireSession, publishingService.listPublishPackages |
| `GET /workspaces/:workspaceId/publish-packages/:packageId` | `apps/api/src/publishing/publishing.controller.ts:67` | — | `getPublishPackage` → authService.requireSession, publishingService.getPublishPackage |
| `POST /workspaces/:workspaceId/publish-packages/:packageId/archive` | `apps/api/src/publishing/publishing.controller.ts:77` | archivePublishPackageInputSchema | `archivePublishPackage` → authService.requireSession, publishingService.archivePublishPackage |
| `POST /workspaces/:workspaceId/publish-packages/:packageId/restore` | `apps/api/src/publishing/publishing.controller.ts:93` | — | `restorePublishPackage` → authService.requireSession, publishingService.restorePublishPackage |
| `POST /workspaces/:workspaceId/publish-packages/:packageId/offline-exports` | `apps/api/src/publishing/publishing.controller.ts:103` | z | `exportOffline` → publishingService.createOfflineHandoff, authService.requireSession |
| `GET /workspaces/:workspaceId/offline-exports/:exportId/content` | `apps/api/src/publishing/publishing.controller.ts:109` | — | `downloadOffline` → publishingService.readOfflineHandoff, authService.requireSession |
| `GET /workspaces/:workspaceId/publish-packages/:packageId/manual-handoff` | `apps/api/src/publishing/publishing.controller.ts:118` | — | `getManualHandoff` → authService.requireSession, publishingService.getManualHandoff |
| `POST /workspaces/:workspaceId/publish-packages/:packageId/manual-handoff` | `apps/api/src/publishing/publishing.controller.ts:124` | prepareManualHandoffInputSchema | `prepareManualHandoff` → authService.requireSession, publishingService.prepareManualHandoff |
| `POST /workspaces/:workspaceId/publish-jobs/:jobId/manual-handoff` | `apps/api/src/publishing/publishing.controller.ts:130` | recordManualHandoffInputSchema | `recordManualHandoff` → authService.requireSession, publishingService.recordManualHandoff |
| `POST /publish-jobs` | `apps/api/src/publishing/publishing.controller.ts:136` | createPublishJobInputSchema | `createPublishJob` → authService.requireSession, publishingService.createPublishJob |
| `GET /workspaces/:workspaceId/publish-jobs` | `apps/api/src/publishing/publishing.controller.ts:145` | — | `listPublishJobs` → authService.requireSession, publishingService.listPublishJobs |
| `GET /workspaces/:workspaceId/publish-metrics` | `apps/api/src/publishing/publishing.controller.ts:151` | — | `listPublishMetricSnapshots` → authService.requireSession, publishingService.listPublishMetricSnapshots |
| `GET /workspaces/:workspaceId/publish-metrics/summary` | `apps/api/src/publishing/publishing.controller.ts:157` | — | `getPublishMetricsSummary` → authService.requireSession, publishingService.getPublishMetricsSummary |
| `POST /workspaces/:workspaceId/publish-jobs/:jobId/metrics` | `apps/api/src/publishing/publishing.controller.ts:163` | createPublishMetricSnapshotInputSchema | `createPublishMetricSnapshot` → authService.requireSession, publishingService.createPublishMetricSnapshot |
| `GET /workspaces/:workspaceId/publishing-calendar` | `apps/api/src/publishing/publishing.controller.ts:175` | — | `getPublishingCalendar` → authService.requireSession, publishingService.getPublishingCalendar |
| `GET /workspaces/:workspaceId/publishing-channel-health` | `apps/api/src/publishing/publishing.controller.ts:181` | — | `getPublishingChannelHealth` → authService.requireSession, publishingService.getPublishingChannelHealth |
| `GET /workspaces/:workspaceId/publishing-adapter-checks` | `apps/api/src/publishing/publishing.controller.ts:187` | — | `listPublishingAdapterChecks` → authService.requireSession, publishingService.listPublishingAdapterChecks |
| `POST /workspaces/:workspaceId/publishing-adapter-checks/run` | `apps/api/src/publishing/publishing.controller.ts:193` | — | `runPublishingAdapterChecks` → authService.requireSession, publishingService.runPublishingAdapterChecks |
| `GET /workspaces/:workspaceId/publishing-provider-preflights` | `apps/api/src/publishing/publishing.controller.ts:199` | — | `listPublishingProviderPreflights` → authService.requireSession, publishingService.listPublishingProviderPreflights |
| `GET /workspaces/:workspaceId/publishing-real-delivery-readiness` | `apps/api/src/publishing/publishing.controller.ts:205` | — | `getPublishingRealDeliveryReadiness` → authService.requireSession, publishingService.getPublishingRealDeliveryReadiness |
| `POST /workspaces/:workspaceId/publish-jobs/:jobId/provider-preflight/run` | `apps/api/src/publishing/publishing.controller.ts:211` | — | `runPublishJobProviderPreflight` → authService.requireSession, publishingService.runPublishJobProviderPreflight |
| `POST /workspaces/:workspaceId/publish-jobs/:jobId/external-delivery/run` | `apps/api/src/publishing/publishing.controller.ts:221` | runPublishJobExternalDeliveryInputSchema | `runPublishJobExternalDelivery` → authService.requireSession, publishingService.runPublishJobExternalDelivery |
| `GET /workspaces/:workspaceId/publish-jobs/:jobId/diagnostics` | `apps/api/src/publishing/publishing.controller.ts:237` | — | `getPublishJobDiagnostics` → authService.requireSession, publishingService.getPublishJobDiagnostics |
| `PATCH /workspaces/:workspaceId/publish-jobs/:jobId` | `apps/api/src/publishing/publishing.controller.ts:247` | updatePublishJobInputSchema | `updatePublishJob` → authService.requireSession, publishingService.updatePublishJob |
| `POST /workspaces/:workspaceId/publish-jobs/:jobId/retry` | `apps/api/src/publishing/publishing.controller.ts:263` | retryPublishJobInputSchema | `retryPublishJob` → authService.requireSession, publishingService.retryPublishJob |
| `GET /workspaces/:workspaceId/notifications` | `apps/api/src/publishing/publishing.controller.ts:279` | — | `listNotifications` → authService.requireSession, publishingService.listNotifications |
| `GET /workspaces/:workspaceId/notifications/unread-count` | `apps/api/src/publishing/publishing.controller.ts:285` | — | `getUnreadNotificationCount` → authService.requireSession, publishingService.getUnreadNotificationCount |
| `POST /workspaces/:workspaceId/notifications/read` | `apps/api/src/publishing/publishing.controller.ts:291` | markNotificationsReadInputSchema | `markNotificationsRead` → authService.requireSession, publishingService.markNotificationsRead |
| `GET /workspaces/:workspaceId/notification-preferences` | `apps/api/src/publishing/publishing.controller.ts:305` | — | `getNotificationPreferences` → authService.requireSession, publishingService.getNotificationPreferences |
| `PATCH /workspaces/:workspaceId/notification-preferences` | `apps/api/src/publishing/publishing.controller.ts:311` | updateNotificationPreferenceInputSchema | `updateNotificationPreferences` → authService.requireSession, publishingService.updateNotificationPreferences |
| `POST /workspaces/:workspaceId/notification-preferences/email-suppression/clear` | `apps/api/src/publishing/publishing.controller.ts:325` | clearNotificationEmailSuppressionInputSchema | `clearNotificationEmailSuppression` → authService.requireSession, publishingService.clearNotificationEmailSuppression |
| `GET /workspaces/:workspaceId/notification-preferences/routing-preview` | `apps/api/src/publishing/publishing.controller.ts:339` | — | `getNotificationRoutingPreview` → authService.requireSession, publishingService.getNotificationRoutingPreview |
| `GET /workspaces/:workspaceId/notification-deliveries` | `apps/api/src/publishing/publishing.controller.ts:345` | — | `listNotificationDeliveryJobs` → authService.requireSession, publishingService.listNotificationDeliveryJobs |
| `GET /workspaces/:workspaceId/notification-deliveries/:deliveryId/diagnostics` | `apps/api/src/publishing/publishing.controller.ts:351` | — | `getNotificationDeliveryDiagnostics` → authService.requireSession, publishingService.getNotificationDeliveryDiagnostics |
| `POST /workspaces/:workspaceId/notification-deliveries/:deliveryId/retry` | `apps/api/src/publishing/publishing.controller.ts:361` | — | `retryNotificationDelivery` → authService.requireSession, publishingService.retryNotificationDelivery |
| `POST /workspaces/:workspaceId/notification-deliveries/:deliveryId/provider-events` | `apps/api/src/publishing/publishing.controller.ts:371` | recordNotificationDeliveryProviderEventInputSchema | `recordNotificationDeliveryProviderEvent` → authService.requireSession, publishingService.recordNotificationDeliveryProviderEvent |
| `GET /workspaces/:workspaceId/notification-delivery-providers` | `apps/api/src/publishing/publishing.controller.ts:387` | — | `listNotificationDeliveryProviders` → authService.requireSession, publishingService.listNotificationDeliveryProviders |
| `GET /workspaces/:workspaceId/notification-delivery-readiness` | `apps/api/src/publishing/publishing.controller.ts:393` | — | `getNotificationDeliveryReadiness` → authService.requireSession, publishingService.getNotificationDeliveryReadiness |
| `PATCH /workspaces/:workspaceId/notification-delivery-providers/:providerId` | `apps/api/src/publishing/publishing.controller.ts:399` | updateNotificationDeliveryProviderInputSchema | `updateNotificationDeliveryProvider` → authService.requireSession, publishingService.updateNotificationDeliveryProvider |
| `POST /workspaces/:workspaceId/notification-delivery-providers/:providerId/test` | `apps/api/src/publishing/publishing.controller.ts:415` | — | `testNotificationDeliveryProvider` → authService.requireSession, publishingService.testNotificationDeliveryProvider |
| `POST /workspaces/:workspaceId/notification-deliveries/process` | `apps/api/src/publishing/publishing.controller.ts:425` | processNotificationDeliveriesInputSchema | `processNotificationDeliveryJobs` → authService.requireSession, publishingService.processNotificationDeliveryJobs |
| `GET /workspaces/:workspaceId/audit-events` | `apps/api/src/publishing/publishing.controller.ts:439` | — | `listAuditEvents` → authService.requireSession, publishingService.listAuditEvents |
| `GET /workspaces/:workspaceId/social-trending` | `apps/api/src/recommendations/recommendation.controller.ts:33` | socialTrendingQuerySchema | `listSocialTrending` → authService.requireSession, socialTrendingService.list |
| `POST /social-trending/import` | `apps/api/src/recommendations/recommendation.controller.ts:43` | importSocialTrendItemInputSchema | `importSocialTrending` → authService.requireSession, socialTrendingService.importAsInspiration |
| `GET /workspaces/:workspaceId/github-trending` | `apps/api/src/recommendations/recommendation.controller.ts:52` | githubTrendingQuerySchema | `listGithubTrending` → authService.requireSession, githubTrendingService.list |
| `POST /github-trending/import` | `apps/api/src/recommendations/recommendation.controller.ts:62` | importGithubTrendingItemInputSchema | `importGithubTrending` → authService.requireSession, githubTrendingService.importAsInspiration |
| `POST /inspiration-items` | `apps/api/src/recommendations/recommendation.controller.ts:71` | createInspirationItemInputSchema | `createInspirationItem` → authService.requireSession, recommendationService.createInspirationItem |
| `GET /workspaces/:workspaceId/inspiration-items` | `apps/api/src/recommendations/recommendation.controller.ts:80` | — | `listInspirationItems` → authService.requireSession, recommendationService.listInspirationItems |
| `POST /content-source-monitors` | `apps/api/src/recommendations/recommendation.controller.ts:86` | createContentSourceMonitorInputSchema | `createContentSourceMonitor` → authService.requireSession, recommendationService.createContentSourceMonitor |
| `GET /workspaces/:workspaceId/content-source-monitors` | `apps/api/src/recommendations/recommendation.controller.ts:95` | — | `listContentSourceMonitors` → authService.requireSession, recommendationService.listContentSourceMonitors |
| `PATCH /workspaces/:workspaceId/content-source-monitors/:monitorId` | `apps/api/src/recommendations/recommendation.controller.ts:101` | updateContentSourceMonitorInputSchema | `updateContentSourceMonitor` → authService.requireSession, recommendationService.updateContentSourceMonitor |
| `POST /workspaces/:workspaceId/content-source-monitors/:monitorId/run` | `apps/api/src/recommendations/recommendation.controller.ts:117` | — | `runContentSourceMonitor` → authService.requireSession, recommendationService.runContentSourceMonitor |
| `POST /recommendation-runs` | `apps/api/src/recommendations/recommendation.controller.ts:127` | runRecommendationInputSchema | `runRecommendation` → authService.requireSession, recommendationService.runRecommendation |
| `GET /workspaces/:workspaceId/recommendation-runs` | `apps/api/src/recommendations/recommendation.controller.ts:136` | — | `listRecommendationRuns` → authService.requireSession, recommendationService.listRecommendationRuns |
| `GET /workspaces/:workspaceId/topic-performance` | `apps/api/src/recommendations/recommendation.controller.ts:142` | — | `getTopicPerformance` → authService.requireSession, recommendationService.getTopicPerformance |
| `GET /workspaces/:workspaceId/weekly-review` | `apps/api/src/recommendations/recommendation.controller.ts:148` | — | `getWeeklyReview` → authService.requireSession, recommendationService.getWeeklyReview |
| `GET /workspaces/:workspaceId/distribution-performance` | `apps/api/src/recommendations/recommendation.controller.ts:154` | — | `getDistributionPerformance` → authService.requireSession, recommendationService.getDistributionPerformance |
| `GET /workspaces/:workspaceId/distribution-experiments` | `apps/api/src/recommendations/recommendation.controller.ts:160` | — | `getDistributionExperiments` → authService.requireSession, recommendationService.getDistributionExperiments |
| `POST /topics/from-candidate` | `apps/api/src/recommendations/recommendation.controller.ts:166` | createTopicFromCandidateInputSchema | `createTopicFromCandidate` → authService.requireSession, recommendationService.createTopicFromCandidate |
| `POST /topics` | `apps/api/src/recommendations/recommendation.controller.ts:175` | createTopicInputSchema | `createTopic` → authService.requireSession, recommendationService.createTopic |
| `POST /workspaces/:workspaceId/topics/extract-draft` | `apps/api/src/recommendations/recommendation.controller.ts:181` | extractTopicDraftInputSchema | `extractTopicDraft` → authService.requireSession, recommendationService.extractTopicDraft |
| `POST /workspaces/:workspaceId/topics/:topicId/evaluate` | `apps/api/src/recommendations/recommendation.controller.ts:195` | evaluateTopicInputSchema | `evaluateTopic` → authService.requireSession, recommendationService.evaluateTopic |
| `GET /workspaces/:workspaceId/topics` | `apps/api/src/recommendations/recommendation.controller.ts:211` | — | `listTopics` → authService.requireSession, recommendationService.listTopics |
| `POST /skills` | `apps/api/src/skills/skill.controller.ts:20` | createSkillInputSchema | `createSkill` → authService.requireSession, skillService.createSkill |
| `GET /workspaces/:workspaceId/skills` | `apps/api/src/skills/skill.controller.ts:26` | — | `listSkills` → authService.requireSession, skillService.listSkills |
| `GET /workspaces/:workspaceId/skills/:skillId` | `apps/api/src/skills/skill.controller.ts:32` | — | `getSkill` → authService.requireSession, skillService.getSkill |
| `PATCH /workspaces/:workspaceId/skills/:skillId` | `apps/api/src/skills/skill.controller.ts:42` | updateSkillInputSchema | `updateSkill` → authService.requireSession, skillService.updateSkill |
| `POST /workspaces/:workspaceId/virtual-team-roles/:roleId/skills` | `apps/api/src/skills/skill.controller.ts:58` | setVirtualTeamRoleSkillsInputSchema | `setVirtualTeamRoleSkills` → authService.requireSession, skillService.setVirtualTeamRoleSkills |
| `GET /workspaces/:workspaceId/system-settings` | `apps/api/src/system-settings/system-settings.controller.ts:16` | — | `getSystemSettings` → authService.requireSession, systemSettingsService.getWorkspaceSettings |
| `PATCH /workspaces/:workspaceId/system-settings` | `apps/api/src/system-settings/system-settings.controller.ts:22` | updateSystemSettingsInputSchema | `updateSystemSettings` → authService.requireSession, systemSettingsService.updateWorkspaceSettings |
| `GET /workspaces` | `apps/api/src/workspaces/workspace.controller.ts:20` | — | `list` → authService.listWorkspaces |
| `PATCH /workspaces/:workspaceId` | `apps/api/src/workspaces/workspace.controller.ts:25` | updateWorkspaceInputSchema | `update` → authService.requireSession, workspaceService.updateWorkspace |
| `GET /workspaces/:workspaceId/members` | `apps/api/src/workspaces/workspace.controller.ts:35` | — | `listMembers` → authService.requireSession, workspaceService.listMembers |
| `POST /workspaces/:workspaceId/members` | `apps/api/src/workspaces/workspace.controller.ts:41` | addWorkspaceMemberInputSchema | `addMember` → authService.requireSession, workspaceService.addMember |
| `PATCH /workspaces/:workspaceId/members/:memberId` | `apps/api/src/workspaces/workspace.controller.ts:51` | updateWorkspaceMemberInputSchema | `updateMember` → authService.requireSession, workspaceService.updateMember |

## 数据库模型全集与缺失概念

54个真实模型见下表，字段原文在 [机器清单](route-api-model-inventory.json)。它们与44份迁移均保留。历史备份“55表”包含迁移历史表，与54个Prisma业务模型不冲突。

| 领域 | 真实模型 | 迁移决定 |
| --- | --- | --- |
| 身份/工作区 | User, UserIdentity, Session, Workspace, WorkspaceMember | 保留；workspace隔离与disabled membership门禁 |
| 渠道与旧组织 | Channel, ChannelCredential, VirtualTeam, VirtualTeamRole, VirtualTeamRoleSkill | 连接移入设置；旧组织数据兼容，不扩建管理UI |
| Skill | Skill | prompt型可变记录，不是版本化执行包 |
| 发现/选题 | InspirationItem, ContentSourceMonitor, RecommendationRun, TopicCandidate, Topic | 复用来源和选题；增量多来源关系/集合，禁止重复Project |
| 项目/计划 | ContentProject, ContentStrategy, ContentSeries, ContentPlan, ContentPlanItem | 复用主干和反馈关系；补Brief版本契约 |
| 内容 | ContentVariant, ContentVersion, ContentValidation | 保留版本、审批与平台校验 |
| AI配置/用量 | AiProvider, AiProviderRoute, PromptTemplate, AiTaskRun, AiCostLedgerEntry | 配置归设置；PromptTemplate不是视觉Template |
| Runtime | AgentRuntime, AgentProfile, AgentTask, AgentConversation, AgentConversationMessage, AgentRun, AgentEvent, AgentArtifact | 不重建，补项目上下文关联契约 |
| 文件与发布 | Asset, PublishPackage, PublishJob, PublishMetricSnapshot, PublishingAdapterCheck, PublishingProviderPreflight | 复用存储/审核/交接；增量物理对象/不可变版本/引用 |
| 通知/审计 | AuditEvent, Notification, NotificationDeliveryJob, NotificationDeliveryProviderSetting, SystemSetting, NotificationPreference | 保留，扩展新文件事件 |
| 生产/反馈 | ProductionDefault, ProductionBatch, ProductionBatchItem, FeedbackReview, FeedbackDecision | 保留修订默认值、不可变快照和重试/反馈血缘 |

没有真实独立模型：File、StorageObject、Folder、FileVersion、FileReference、AssetVersion、RenderOutput、ArchiveRecord、DiscoveryOpportunity、CreationSession、ContentBrief、通用SkillVersion/视觉TemplateVersion。生产配方是typed registry不是ProductionJob新表；审批现存在Asset/Variant状态和审计，不是通用Approval表。新实体是否必须新增，由MS20-008/009/010/012做复用映射后决定。

## 前端功能模块与API调用映射

下表从实际实现的API imports提取，补充route装配层下的生产、审批、交接子面板。精确函数→client源码行→URL模板见机器清单frontendApiImports；imports清单不是运行时调用覆盖证明。

| 功能模块 | 使用的API client函数 |
| --- | --- |
| `apps/web/src/features/agents/agent-chat-page.tsx` | `archiveAgentProfile`, `cancelAgentTask`, `createAgentConversation`, `createAgentProfile`, `createAgentTask`, `createAgentTextAttachment`, `createWorkFromAgent`, `getAgentTaskDiagnostics`, `getCurrentUser`, `getStoredWorkspaceId`, `listAgentProfileOptions`, `listAgentProviderOptions`, `listAgentProfiles`, `listAgentConversationMessages`, `listAgentConversations`, `listAgentRuntimes`, `listAgentTasks`, `updateAgentProfile` |
| `apps/web/src/features/ai-console/ai-console-page.tsx` | `checkAiProviderHealth`, `createPromptTemplateVersion`, `getAiProviderReadiness`, `getAiConsoleSummary`, `getAiTaskRunDiagnostics`, `getCurrentUser`, `listAiCostLedger`, `listAiProviderRoutes`, `listAiProviders`, `listPromptTemplates`, `retryAiTaskRun`, `updateAiProvider`, `updateAiProviderRoute` |
| `apps/web/src/features/auth/auth-form.tsx` | `apiRequest`, `storeAuthSession` |
| `apps/web/src/features/auth/auth-status.tsx` | `clearAuthSession`, `getCurrentUser`, `getStoredAuthToken`, `logout` |
| `apps/web/src/features/calendar/calendar-page.tsx` | `createPublishJob`, `getCurrentUser`, `getPublishingCalendar`, `listChannels`, `listPublishJobs`, `listPublishPackages`, `runPublishJobExternalDelivery`, `runPublishJobProviderPreflight`, `updatePublishJob` |
| `apps/web/src/features/channels/channel-list-page.tsx` | `createChannel`, `getCurrentUser`, `getChannelProviderExecutionQueue`, `listChannelProviders`, `listChannels`, `refreshChannelCredential`, `testChannelApi`, `updateChannel` |
| `apps/web/src/features/dashboard/dashboard-page.tsx` | `getContentInventory`, `getCurrentUser`, `listAuditEvents`, `listContentProjects`, `listNotifications`, `listPublishJobs` |
| `apps/web/src/features/logs/logs-page.tsx` | `getCurrentUser`, `listAuditEvents` |
| `apps/web/src/features/messages/messages-page.tsx` | `getCurrentUser`, `listNotifications`, `markNotificationsRead` |
| `apps/web/src/features/notifications/notification-bell.tsx` | `getCurrentUser`, `getUnreadNotificationCount`, `listNotifications`, `markNotificationsRead` |
| `apps/web/src/features/notifications/notifications-page.tsx` | `clearNotificationEmailSuppression`, `getCurrentUser`, `getNotificationDeliveryDiagnostics`, `getNotificationDeliveryReadiness`, `getNotificationPreferences`, `getNotificationRoutingPreview`, `listNotificationDeliveries`, `listNotificationDeliveryProviders`, `listNotifications`, `markNotificationsRead`, `processNotificationDeliveries`, `retryNotificationDelivery`, `testNotificationDeliveryProvider`, `updateNotificationDeliveryProvider`, `updateNotificationPreferences` |
| `apps/web/src/features/projects/project-workbench-page.tsx` | `generateContentVariants`, `getCurrentUser`, `listAiTaskRuns`, `listContentProjects`, `saveContentVersion`, `updateContentVariantReview` |
| `apps/web/src/features/publishing/feedback-panel.tsx` | `confirmContentPlan`, `createFeedbackProposal`, `createPublishMetricSnapshot`, `getFeedbackCandidates`, `listFeedbackReviews`, `saveFeedbackReview` |
| `apps/web/src/features/publishing/production-queue-panel.tsx` | `previewProductionBatch`, `checkQueuePreparation`, `recoverQueueTasks`, `getProductionQueue`, `saveProductionDefault`, `enqueueProductionBatch`, `confirmProductionTopic`, `cancelAgentTask`, `retryAgentTask` |
| `apps/web/src/features/publishing/publishing-page.tsx` | `archiveContentProject`, `archivePublishPackage`, `confirmContentPlan`, `createContentSeries`, `createPublishPackage`, `generateContentPlan`, `getContentInventory`, `getCurrentUser`, `getWeeklyReview`, `getWorkDetail`, `getWorkReview`, `listContentPlans`, `listContentProjects`, `listContentSeries`, `listContentStrategies`, `listPublishJobs`, `listPublishPackages`, `restoreContentProject`, `restorePublishPackage`, `seriesizeContentProject`, `updateContentProjectOperations`, `upsertContentStrategy` |
| `apps/web/src/features/publishing/work-artifacts-panel.tsx` | `fetchProductionAsset`, `reviewProductionAsset` |
| `apps/web/src/features/publishing/work-handoff-panel.tsx` | `exportOfflineHandoff`, `fetchOfflineHandoff`, `fetchProductionAsset`, `getManualHandoff`, `prepareManualHandoff`, `recordManualHandoff` |
| `apps/web/src/features/publishing/work-production-panel.tsx` | `checkPreparedProject`, `createProjectMediaTask`, `getProductionDefaults`, `getProductionPreflight`, `cancelAgentTask`, `retryAgentTask`, `downloadRetainedTaskArtifact` |
| `apps/web/src/features/publishing/work-review-panel.tsx` | `createPublishPackage`, `getWorkReview`, `reviewCopyVersion`, `saveContentVersion` |
| `apps/web/src/features/settings/settings-page.tsx` | `addWorkspaceMember`, `createChannel`, `getApiBaseUrl`, `getLocalRuntimeReadiness`, `getStoredAuthToken`, `getNotificationPreferences`, `getNotificationRoutingPreview`, `getPublishingRealDeliveryReadiness`, `getCurrentUser`, `getSystemSettings`, `listChannels`, `listChannelProviders`, `listSkills`, `listPublishingAdapterChecks`, `listWorkspaceMembers`, `pollTelegramConnect`, `startTelegramConnect`, `testChannelApi`, `updateChannel`, `updateNotificationPreferences`, `updateSystemSettings`, `updateWorkspace`, `updateWorkspaceMember` |
| `apps/web/src/features/topics/topic-list-page.tsx` | `createContentProject`, `createTopic`, `evaluateTopic`, `extractTopicDraft`, `getCurrentUser`, `listContentProjects`, `listTopics` |
| `apps/web/src/features/trend-radar/github-trending-panel.tsx` | `createWorkFromInspiration`, `getGithubTrending`, `importGithubTrendingItem` |
| `apps/web/src/features/trend-radar/social-trending-panel.tsx` | `createWorkFromInspiration`, `getSocialTrending`, `importSocialTrendingItem` |
| `apps/web/src/features/trend-radar/trend-radar-page.tsx` | `createContentSourceMonitor`, `createContentProject`, `createInspirationItem`, `createTopicFromCandidate`, `getCurrentUser`, `getDistributionExperiments`, `getDistributionPerformance`, `getTopicPerformance`, `getWeeklyReview`, `listContentSourceMonitors`, `listInspirationItems`, `listRecommendationRuns`, `runContentSourceMonitor`, `runRecommendation`, `updateContentSourceMonitor` |
| `apps/web/src/features/virtual-teams/virtual-team-config-page.tsx` | `createAgentTask`, `createChannel`, `createSkill`, `getApiBaseUrl`, `getCurrentUser`, `getSkill`, `listChannelProviders`, `listChannels`, `listSkills`, `setVirtualTeamRoleSkills`, `updateSkill`, `upsertVirtualTeam` |

统一client默认3500ms请求超时并使用AbortController；长任务靠异步Task/Event读取，不应提高普通请求超时替代租约。API main.ts无额外全局路径前缀，因此上述controller路径即实际声明路径。
