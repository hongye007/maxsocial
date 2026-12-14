# 02 — 业务实体、API 与数据流映射

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 实体真实性与复用判断

真相源：`packages/db/prisma/schema.prisma`（字段和关系）、各 controller 的 parseBody/Zod、service 的实际 Prisma 查询。命名不是证据。ContentVersion 没有 workspaceId，须经 variant→project 的租户链鉴权；AgentProfileId/agentId 的某些关联只是 String 而非 Prisma 外键，不能假定数据库保证完整性。

| 用户所列实体 | 是否真实独立模型 | 实际语义与关系 | 等级 / 下一阶段判断 |
| --- | --- | --- | --- |
| Workspace | 是 | members、channels、projects、tasks、profiles 等聚合边界；WorkspaceMember 校验 disabledAt/role | V，唯一租户边界 |
| ContentProject | 是 | 必须 topicId；brief、status、agentProfileId、currentStage、stageMetadata、goal/series/plannedFor；variants/tasks/assets/packages | V，核心聚合，继续复用 |
| ContentBrief | 否 | `ContentProject.brief` 可空字符串 + Topic 来源/目标平台 + 运营字段；并非独立 revisioned brief | N（独立实体）；首链用现有字段，不新建表 |
| ContentVersion | 是 | 属 ContentVariant；title/body/editorNote/createdAt，variant currentVersionId 指向当前版 | V，文本快照，不是整个项目或素材版本 |
| Asset | 是 | 可无 projectId；source/kind/storageMode/url、task/artifactId、role/reviewStatus、recipe/version、metadata/审阅人时间 | V，配方视频已验收；通用资产库产品 N |
| AgentProfile | 是 | workspace 内角色/persona/skills/provider/model/runtimePreference/metadata | V/I；配置不是执行状态或通用“团队成员” |
| AgentConversation | 是 | workspace、agentId、thread/session、workDir、memorySummary、messages/tasks；无直接 projectId | V；精确项目会话选择需新增显式契约，不自动按 agentId 合并 |
| AgentTask | 是 | 可选 projectId/conversationId/runtimeId、input/result、lease、run、cancel、request/completionKey、retry/root/attempt | V；生产任务和聊天任务共用执行原语但入口门禁不同 |
| ProductionRun | 否 | 现有 AgentTask（意图/重试）+ AgentRun（一次 claim 执行）+ 配方 input + batch item；不可另造平行调度器 | N（独立实体），首链无需建表 |
| Review | 否（通用审批表） | 文案 status+版本、Asset 审阅字段、ContentValidation、审计和 reviewDigest；FeedbackReview 是绩效复盘，不能混同内容审批 | V（现有审批能力），N（通用 Review）；多人流程未实现 |
| PublishJob | 是 | belongs PublishPackage，channel/platform/account/nativeUrl、status、releaseUrl/externalId、retry/root、手工证据 | V（人工闭环），I（外部真实自动投递） |
| Analytics | 否（单一同名模型） | PublishMetricSnapshot + 聚合 API + FeedbackReview/Decision，非平台实时数据仓库 | V（人工回流），N（统一分析页与自动指标同步） |

补充必须保留：Topic / InspirationItem / RecommendationRun / TopicCandidate 来源链；ContentVariant；ContentStrategy/Series/Plan/Item；AiTaskRun（Prisma 名，表映射 AITaskRun）及 ledger；ContentValidation；PublishPackage；AgentRuntime/Run/Event/Artifact；ProductionDefault/Batch/BatchItem；FeedbackReview/Decision；AuditEvent/Notification。Schema 并没有“脚本、图片、音频各一套生产 Run 表”。

## API 控制面与请求响应约定

- NestJS controller 经 `AuthService.requireSession` 提取用户，service 再以 WorkspaceAccessService 校验租户/角色。Runtime 路径使用 Runtime token；Google callback/health 等非普通工作区会话入口单列，不假定所有 API 都是相同鉴权。
- `apps/web/src/lib/api/client.ts#apiRequest`：Bearer token 存 localStorage；默认 3500ms timeout；JSON body；非 2xx 转 ApiError(message,status,issues)。泛型只做编译期约束，响应未统一经 Zod runtime parse；大文件单独 fetch blob，180000ms timeout。
- 没有统一 `{data,error}` 包装。列表通常是数组，聚合对象常带 provider/readiness/canManage 等字段；错误为 Nest message 或结构化 issues。不可在新工作台盲目归一化成通用 success boolean。
- 输入真相源是 `packages/shared/src/index.ts` Zod；少数 controller 内联 z.object。文末附所有 HTTP controller 路径、校验引用与客户端请求签名索引，避免只列核心几条 API。

### 核心端到端契约（实读）

令 W=workspaceId、P=projectId。下表不省略关键版本/确认条件，非完整字段仍应以链接实现为准。

| API | 请求核心字段 | 实际响应/含义 |
| --- | --- | --- |
| POST `/content-projects` | workspaceId/topicId/title/brief 等 createContentProjectInputSchema | ContentProject（项目不是任意无 Topic 文档） |
| POST `/content-projects/from-inspiration` | workspaceId/inspirationItemId，标题/目标等共享 schema | provider=inspiration_work_intake、stage、inspirationItem/topic/project/nextActions；保留来源 |
| POST `/content-projects/from-agent` | workspaceId/agentId/conversationId?/title/brief/targetPlatforms/goal/series 等 | provider=agent_work_intake、stage、agentId/conversationId、topic/project/nextActions；不是批准成品 |
| GET `/workspaces/W/content-projects/P/work-detail` | 路径 W/P | WorkDetailRecord：work、stageChecklist/readiness、tasks/artifacts/events/runs、assets、packages/jobs、agent 链接等聚合 |
| GET `/workspaces/W/content-projects/P/production-preflight` | 路径 W/P | projectId/checkedAt/canStart/archived/activeTaskId/actions/runtimes/recipes/preparationChecks；canStart 不能替代单 action 或工程通过 |
| POST `/workspaces/W/content-projects/P/preparation-checks` | preparedProjectDirectory/requestKey | 检查任务 id/AgentTask；异步读取 preparation report，不是同步检查完成 |
| POST `/content-project-media-tasks` | workspaceId/projectId/kind/script/output/settings，requestKey?，recipe{id/version/directory/preflightTaskId?} | provider/projectId/stage/task/nextActions；服务端重复预检、锁项目、防并发、指纹快照 |
| POST `/content-projects/generate-variants` | workspaceId/projectId/platforms | 更新后的项目及 variants；另有 AiTaskRun，不等同 Runtime render task |
| POST `/content-versions` | workspaceId/variantId/title/body/editorNote?/expectedVersionId? | 更新 variant + versions；追加快照并重置 editing；版本不符 409 |
| POST `/content-variant-review` | workspaceId/variantId/status/expectedVersionId?/reviewNote? | variant+versions；ready_for_review→approved，不可跳过状态 |
| POST `/workspaces/W/content-projects/P/assets/A/review` | status/note/expectedTaskId? | Asset；只有 managed final_video 可审批，当前生产替代与过时 final 必须校验 |
| GET `/workspaces/W/content-projects/P/review-readiness` | 路径 | projectId/digest/ready/canReview/preparedPackageId/requiredPlatforms/task/final/variants/blockers |
| POST `/content-validations` | workspaceId/variantIds | 平台校验结果；与人审批不同，不因校验通过自动批准 |
| POST `/publish-packages` | workspaceId/projectId/variantIds、reviewDigest?/requestKey? | PublishPackage 固定文案版本和批准 final；严格工作台入口用 digest 防 TOCTOU |
| GET/POST `/workspaces/W/publish-packages/K/manual-handoff` | POST confirmation=PREPARE_MANUAL_HANDOFF + targets[{platform,channelId}] | package/project/status、snapshotCurrent、complete、targets 含 copy/media/job/channels、offlineExports |
| POST `/workspaces/W/publish-jobs/J/manual-handoff` | confirmation=RECORD_MANUAL_HANDOFF、action=start/failed/published/cancel、note；published 必须 releaseUrl | 独立 PublishJob；平台未全覆盖/部分成功不算整体成功 |
| POST `/workspaces/W/publish-packages/K/offline-exports` | requestKey | exportId/filename/sha256/manifestSha256/byteSize/packageId/projectId |
| GET `/workspaces/W/offline-exports/E/content` | session + 路径 | TAR stream、校验头、private/no-store；访问前核对文件 digest |
| GET `/workspaces/W/production-queue` | W | rows/counts/batches/defaults/limit/canManage；row 是业务聚合状态，不是裸 task status |
| POST `/workspaces/W/production-batches/preview` | defaultId/defaultRevision/seriesId?/items[projectId,directory,preflightTaskId?] | digest/included/excluded；只是选择资格预览，不生产 |
| POST `/workspaces/W/production-batches` | 同选择项 + requestKey/eligibilityDigest?/confirmation | batch/items(taskId)；默认 revision 和快照、选题确认、请求幂等 |
| POST `/workspaces/W/production-queue/recovery` | action=cancel/checkpoint/restart/reason/taskIds/confirmation | results[] 逐件 outcome/message；不得把 HTTP 200 解为全部成功 |
| GET/POST `/workspaces/W/feedback-reviews` | POST 窗口、requestKey、note、decisions evidenceDigest/action/rationale、confirmation | 不可变 Review+decisions+来源证据；parentReviewId 支持后续复盘 |
| POST `/workspaces/W/feedback-reviews/R/proposals` | requestKey/strategyId/items[decisionId,kind,title?,seriesName?] | ContentPlan；需要后续 confirm 才能建选题/系列/作品 |

完整输入/返回类型定位见文末索引；本表中的 W/P 只是文档记号，不是新 API。

## 页面状态、刷新和错误传播

| 范围 | 实现 | 限制与迁移要求 |
| --- | --- | --- |
| 页面级数据 | useState tagged unions（loading/anonymous/ready/error）、useEffect、Promise.all | 页面自行调用 auth/me，多数默认第一个 workspace；缺少全局项目数据 owner |
| 作品详情 | 3 秒递归 setTimeout，保留上次成功详情和 pollError | 列表/右栏独立挂载；详情变化发 `maxsocial:work-summary-changed`，另监听 online |
| 队列/审阅/交接 | 各自约 3 秒轮询，disposed/clearTimeout 清理 | 可能一项目多次读同一资源；不能在一次轮询失败时清空选择/草稿 |
| 生产预检 | 约 5 秒刷新 | UI 通过不是授权，POST 仍须服务端重检 |
| Agent task | 每任务 fetch 循环，前期 1.5 秒后期 3 秒 | 不是 token 流式 SSE；聊天页任务合并逻辑有专门测试 |
| 社交热点 | 可选 30 秒 interval | 外部数据源失败/降级与作品生产错误区分 |
| 全站实时 | 未见 EventSource/WebSocket 通道 | 本地 DOM Event 不跨 tab/设备；后续 SSE 属优化提案，不是现有能力 |
| 错误 | ApiError 401→anonymous，其余 inline alert/status；部分 panels 保留成功快照 | 未统一 403/409/超时的 UI 处理；服务端可能已成功，必须保留 requestKey 重试 |

`apiRequest` 的 token 和 workspaceId 存储只是客户端提示；服务端 workspace scope 是安全边界。新数据层应按 workspaceId+projectId 键控，切换时撤销旧请求/媒体 URL，草稿按 variant/version 保持。无需为了去重查询马上引入 Redux；可先用 Context+scoped hooks，后续再评估查询缓存库。

## 文件生产、上传、存储、下载

1. 聊天附件不是任意媒体上传：`createAgentTextAttachment`/service 限定 UTF-8 文本输入，约 700KiB，Asset source=agent_input、storageMode=server_local；任务创建时绑定且禁止已绑定附件重复分配。
2. Runtime 本地工程与 deliverables 留在运行目录；通用 artifact 元数据可能只是 local/reference，不能直接当浏览器可下载或可发布素材。
3. 配方产物须 `productionArtifactSchema`：recipeId/version、role（preview/final_video/script/sources/qa_report）、sha256、dryRun=false；视频须 width/height/duration。
4. Runtime 先登记 AgentArtifact，再以 Runtime token 上传真实 bytes；`uploadArtifactContent` 上限 200MiB，核对声明尺寸/哈希，视频 ffprobe 校验，临时文件后 rename；服务端目录由 workspaceId/artifactId 派生。
5. 完成回调的事务在 completed 且 projectId 有值时将 artifacts import 成 Asset，唯一 `(workspaceId,agentArtifactId)`+skipDuplicates 保幂等，保留 task/run/retry/root/batch/feedback 血缘。失败任务的 artifact 保留可取证，不冒充已批准成品。
6. 浏览器经会话鉴权 content API fetch blob→objectURL→video/download；当前播放器整文件载入，非对象存储 CDN 或 Range 流媒体。大文件内存、进度与取消是后续 UI 风险。
7. 包只选批准的当前 final；TAR 含平台文案、媒体、来源和审阅/任务血缘。离线快照与当前包是否过时需单独展示。不存在通用 workspace 素材列表/任意图像上传完整产品接口。
8. DB 备份不能代替 managed-artifact 文件备份；`scripts/backup-store.mts` 及既有还原验收应原样保留。

## Agent 协作与版本边界

- 关联：Project.agentProfileId 是可选角色提示；Task.projectId 为实际执行归属；Task.conversationId 为会话关联；从对话 intake 写入 stageMetadata。Conversation.agentId 和 Project.agentProfileId 非完整 FK 模型，project↔conversation 不能只从相同 agent 推断。
- 创建：通用 `/agent-tasks` 与作品媒体入口不同；createTask 拒绝传 recipe/preparation 绕过专用工作流。通用 createTask 基础只要求 membership，指定团队/skills 再提升角色；工作台媒体入口要求 owner/admin/editor/operator。重构不能认为隐藏 UI 就补齐通用任务权限，需要后续安全审查。
- 调度：Runtime pull pending、匹配有效 capabilities/provider/recipe、创建 AgentRun；默认 90 秒租约、独立续租、activeRun fencing；reaper 过期标 interrupted/cancelled，不盲目重算。
- 恢复：本地 lock/journal 保存计算后交付状态；checkpoint 只在真实检查点存在时恢复；显式 restart 新建 retry task，保存原 task/root/attempt/artifacts；重复请求和过时 run 回调被检查。
- 对话：消息落库；取最近 8 条、每条最多约 2000 字符进入 conversationContext；thread/session 可保存并由 provider 特定逻辑恢复。memorySummary 字段存在不等于语义长期记忆、RAG 或自动压缩策略已实现。
- 多 Agent：Profile/VirtualTeamRole/Skill bundle 可配置，多任务可存在；未见 DAG依赖、自动派发子任务、跨 Agent 共享项目记忆及共识机制。建议第一版只有单 Copilot 前台、受控工具动作后台；不新造自治系统。
- 产物写回：completed task→AgentArtifact→Asset 自动导入；对话 assistant 文本落消息。不等同把任意 AI 文本自动覆盖 ContentVersion。平台文案生成经 generateVariants/AiTaskRun 创建 variant/version；人工改稿经 saveVersion 追加、重置审阅。两条链需项目内解释与显式“应用到作品”，不能让消息完成即通过审批。

## 内容生产各环节

| 环节 | 真实依赖与状态 | 接口/边界 |
| --- | --- | --- |
| Script | project.brief、task.script、已锁 SCRIPT.md；目前没有通用 Script revision 表 | 文本变体与工程脚本不是同一对象；先只读展示工程脚本 |
| Image | 已准备工程的真实截图/素材/字体与 source manifest | 尚无项目内通用生图→图像审批生产链；不要从 Asset.kind 推导已完成 |
| Audio/TTS | voiceover task/provider 或配方消费既有音频+时间轴 | Doubao executor 有实际实现；当前两期验收未新增付费合成 |
| Video | versioned recipe、Skill builder/validator SHA、HyperFrames 0.8.46、ffmpeg/ffprobe | 真实输出 1440×1920/30fps；Skill 版本不符须阻止 |
| Preview | final 派生 480×640，role=preview | 可观看，不进入发布 final 集合 |
| Final Media | role=final_video + managed_artifact + 当前 production task + approved | 新生产失败也不能回退旧成片满足当前发布 |
| Review | 当前文案版本、final、validation、requiredPlatforms、digest | expectedVersionId/expectedTaskId 和审阅说明必须保留 |
| Publish Package | packageItems/checklist 固定文案与 final 引用，快照是否匹配 | 历史包保留，但变体/成片更新后不可继续当当前批准包 |
| Publishing | 每 target 独立 job、manual_handoff 或受控 adapter | 部分发布成功不等于作品/批次完成；nativeUrl 只是跳转不是回执 |
| Learn | 真实终态证据/指标快照→决策→提案→确认→后续作品 | 人工来源和 simulated 数据必须显式；无实发的验收不伪造真实数据 |

## API 调整候选（全部未实施）

优先级 1：客户端统一 workspace/project/variant/conversation 路由上下文、统一读取与刷新；沿用所有 mutation 和门禁。现有 work-detail 已能撑第一条项目链，不必先建 BFF。

优先级 2：若实测读取扇出明显，可扩展只读 project-workspace 投影或 work-detail 分页，包含明确当前 task/review/package/selected conversation 与 permissions；不得做一个“万能完成” mutation。当前列表/详情 take 限制需要 cursor，历史与当前执行选择要拆开。

优先级 3：现有无通用 workspace Asset list/upload 契约，Asset Library 从 project assets 只读开始，按实际上传需求增补安全列表/上传/关联接口；避免复用聊天文本上传冒充媒体上传。项目内 Copilot 的准确会话绑定/受控应用输出若无法用现有 metadata 稳定表达，再设计增量 API/模型。

不必新增 ContentBrief/ProductionRun/Analytics/Review 核心表来匹配产品名称。只在多人审批、素材版本/版权、长期跨项目会话等需求成立后另写 ADR，并设计兼容迁移。

## 附录 A — 客户端请求/响应签名全量索引

共 162 个直接发请求的导出函数。以下从 TypeScript AST 读取真实参数与 apiRequest 泛型；泛型不等于服务端运行期保证。body 的字段重命名/confirmation 注入以链接封装为准；GET 参数在 URL，POST/PATCH 的输入在签名，response Record 的字段定义见附录 C。

| 客户端函数（定位） | 输入签名 | HTTP 与路径 | 响应类型/返回边界 |
| --- | --- | --- | --- |
| [apiRequest](../../../apps/web/src/lib/api/client.ts#L2364) | path: string, options: ApiOptions = {} | GET '${getApiBaseUrl()}${path}' | Blob/Response（看封装返回） |
| [getCurrentUser](../../../apps/web/src/lib/api/client.ts#L2391) | 无 | GET '/auth/me' | CurrentUserResponse |
| [updateWorkspace](../../../apps/web/src/lib/api/client.ts#L2395) | workspaceId: string, input: { name: string } | PATCH '/workspaces/${workspaceId}' | WorkspaceRecord |
| [getSystemSettings](../../../apps/web/src/lib/api/client.ts#L2402) | workspaceId: string | GET '/workspaces/${workspaceId}/system-settings' | SystemSettingsRecord |
| [updateSystemSettings](../../../apps/web/src/lib/api/client.ts#L2406) | workspaceId: string, input: Partial<SystemSettingsRecord['settings']> | PATCH '/workspaces/${workspaceId}/system-settings' | SystemSettingsRecord |
| [listWorkspaceMembers](../../../apps/web/src/lib/api/client.ts#L2416) | workspaceId: string | GET '/workspaces/${workspaceId}/members' | WorkspaceMemberRecord[] |
| [addWorkspaceMember](../../../apps/web/src/lib/api/client.ts#L2420) | workspaceId: string, input: { email: string; role: Exclude<WorkspaceMemberRecord['role'], 'owner'> } | POST '/workspaces/${workspaceId}/members' | WorkspaceMemberRecord |
| [updateWorkspaceMember](../../../apps/web/src/lib/api/client.ts#L2430) | workspaceId: string, memberId: string, input: { role?: WorkspaceMemberRecord['role']; disabled?: boolean } | PATCH '/workspaces/${workspaceId}/members/${memberId}' | WorkspaceMemberRecord |
| [listNotifications](../../../apps/web/src/lib/api/client.ts#L2441) | workspaceId: string | GET '/workspaces/${workspaceId}/notifications' | NotificationRecord[] |
| [getUnreadNotificationCount](../../../apps/web/src/lib/api/client.ts#L2445) | workspaceId: string | GET '/workspaces/${workspaceId}/notifications/unread-count' | { unreadCount: number } |
| [markNotificationsRead](../../../apps/web/src/lib/api/client.ts#L2449) | workspaceId: string, notificationIds?: string[] | POST '/workspaces/${workspaceId}/notifications/read' | { readCount: number } |
| [getNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2456) | workspaceId: string | GET '/workspaces/${workspaceId}/notification-preferences' | NotificationPreferenceRecord |
| [updateNotificationPreferences](../../../apps/web/src/lib/api/client.ts#L2460) | workspaceId: string, input: Partial< Pick< NotificationPreferenceRecord, 'criticalEmails' \| 'successEmails' \| 'failureEmails' \| 'reviewEmails' \| 'weeklyDigest' > > | PATCH '/workspaces/${workspaceId}/notification-preferences' | NotificationPreferenceRecord |
| [clearNotificationEmailSuppression](../../../apps/web/src/lib/api/client.ts#L2475) | workspaceId: string, input: { userId: string; reason?: string } | POST '/workspaces/${workspaceId}/notification-preferences/email-suppression/clear' | { provider: 'notification_email_suppression_clear'; preference: NotificationPreferenceRecord } |
| [getNotificationRoutingPreview](../../../apps/web/src/lib/api/client.ts#L2485) | workspaceId: string | GET '/workspaces/${workspaceId}/notification-preferences/routing-preview' | NotificationRoutingPreviewRecord |
| [listNotificationDeliveries](../../../apps/web/src/lib/api/client.ts#L2491) | workspaceId: string | GET '/workspaces/${workspaceId}/notification-deliveries' | NotificationDeliveryJobRecord[] |
| [getNotificationDeliveryDiagnostics](../../../apps/web/src/lib/api/client.ts#L2495) | workspaceId: string, deliveryId: string | GET '/workspaces/${workspaceId}/notification-deliveries/${deliveryId}/diagnostics' | NotificationDeliveryDiagnosticsRecord |
| [retryNotificationDelivery](../../../apps/web/src/lib/api/client.ts#L2501) | workspaceId: string, deliveryId: string | POST '/workspaces/${workspaceId}/notification-deliveries/${deliveryId}/retry' | NotificationDeliveryRetryRecord |
| [listNotificationDeliveryProviders](../../../apps/web/src/lib/api/client.ts#L2510) | workspaceId: string | GET '/workspaces/${workspaceId}/notification-delivery-providers' | NotificationDeliveryProviderRecord[] |
| [getNotificationDeliveryReadiness](../../../apps/web/src/lib/api/client.ts#L2516) | workspaceId: string | GET '/workspaces/${workspaceId}/notification-delivery-readiness' | NotificationDeliveryReadinessRecord |
| [updateNotificationDeliveryProvider](../../../apps/web/src/lib/api/client.ts#L2522) | workspaceId: string, providerId: string, input: { enabled?: boolean; dryRun?: boolean; secretStatus?: NotificationDeliveryProviderRecord['secretStatus']; secretLabel?: string \| null; fromEmail?: string \| null; replyToEmail?: string \| null; } | PATCH '/workspaces/${workspaceId}/notification-delivery-providers/${providerId}' | NotificationDeliveryProviderRecord |
| [testNotificationDeliveryProvider](../../../apps/web/src/lib/api/client.ts#L2543) | workspaceId: string, providerId: string | POST '/workspaces/${workspaceId}/notification-delivery-providers/${providerId}/test' | { provider: string; status: 'delivered' \| 'skipped' \| 'failed'; message: string; deliveryProvider: NotificationDeliveryProviderRecord; } |
| [processNotificationDeliveries](../../../apps/web/src/lib/api/client.ts#L2554) | workspaceId: string, input: { trigger?: 'manual_api' \| 'worker_once' \| 'worker_scheduler'; worker?: string; tick?: number; startedAt?: string; } = {} | POST '/workspaces/${workspaceId}/notification-deliveries/process' | NotificationDeliveryProcessRecord |
| [listAuditEvents](../../../apps/web/src/lib/api/client.ts#L2572) | workspaceId: string | GET '/workspaces/${workspaceId}/audit-events' | AuditEventRecord[] |
| [listChannelProviders](../../../apps/web/src/lib/api/client.ts#L2576) | 无 | GET '/channel-providers' | ChannelProviderRecord[] |
| [getChannelProviderExecutionQueue](../../../apps/web/src/lib/api/client.ts#L2580) | 无 | GET '/channel-provider-execution-queue' | ChannelProviderExecutionQueueRecord |
| [listChannels](../../../apps/web/src/lib/api/client.ts#L2586) | workspaceId: string | GET '/workspaces/${workspaceId}/channels' | ChannelRecord[] |
| [getChannel](../../../apps/web/src/lib/api/client.ts#L2590) | workspaceId: string, channelId: string | GET '/workspaces/${workspaceId}/channels/${channelId}' | ChannelRecord |
| [createChannel](../../../apps/web/src/lib/api/client.ts#L2594) | input: { workspaceId: string; platform: string; accountName: string; accountHandle?: string; connectionMode: 'oauth' \| 'api_key' \| 'manual'; publishingMode: 'automatic' \| 'manual_package'; settings?: Record<string, unknown>; } | POST '/channels' | ChannelRecord |
| [updateChannel](../../../apps/web/src/lib/api/client.ts#L2609) | workspaceId: string, channelId: string, input: { accountName?: string; accountHandle?: string \| null; authStatus?: ChannelRecord['authStatus']; credentialSecretStatus?: NonNullable<ChannelRecord['credential']>['secretStatus']; credentialSecretLabel?: string \| null; settings?: Record<string, unknown> \| null; } | PATCH '/workspaces/${workspaceId}/channels/${channelId}' | ChannelRecord |
| [refreshChannelCredential](../../../apps/web/src/lib/api/client.ts#L2627) | workspaceId: string, channelId: string | POST '/workspaces/${workspaceId}/channels/${channelId}/credential/refresh' | { provider: string; status: 'succeeded' \| 'failed'; message: string; channel: ChannelRecord; } |
| [testChannelApi](../../../apps/web/src/lib/api/client.ts#L2638) | workspaceId: string, channelId: string | POST '/workspaces/${workspaceId}/channels/${channelId}/test' | { provider: 'channel_api_test'; status: 'succeeded' \| 'failed'; mode: string; message: string; checks: Array<{ key: string; label: string; passed: boolean }>; channel: ChannelRecord; } |
| [startTelegramConnect](../../../apps/web/src/lib/api/client.ts#L2651) | workspaceId: string | POST '/workspaces/${workspaceId}/telegram-connect/start' | TelegramConnectStartRecord |
| [pollTelegramConnect](../../../apps/web/src/lib/api/client.ts#L2657) | workspaceId: string, input: { word: string; lastUpdateId?: number; } | POST '/workspaces/${workspaceId}/telegram-connect/poll' | TelegramConnectPollRecord |
| [upsertVirtualTeam](../../../apps/web/src/lib/api/client.ts#L2670) | workspaceId: string, channelId: string, input: { name: string; description?: string; styleGuide?: string; roles: Array<{ role: \| 'chief_editor' \| 'copywriter' \| 'visual_planner' \| 'compliance_reviewer' \| 'operations_planner' \| 'data_analyst'; name: string; instructions: string; enabled: boolean; }>; } | POST '/workspaces/${workspaceId}/channels/${channelId}/virtual-team' | VirtualTeamRecord |
| [listSkills](../../../apps/web/src/lib/api/client.ts#L2697) | workspaceId: string | GET '/workspaces/${workspaceId}/skills' | SkillRecord[] |
| [getSkill](../../../apps/web/src/lib/api/client.ts#L2701) | workspaceId: string, skillId: string | GET '/workspaces/${workspaceId}/skills/${skillId}' | SkillRecord |
| [createSkill](../../../apps/web/src/lib/api/client.ts#L2705) | input: { workspaceId: string; name: string; slug?: string; description?: string; content: string; source?: SkillRecord['source']; tags?: string[]; metadata?: Record<string, unknown>; } | POST '/skills' | SkillRecord |
| [updateSkill](../../../apps/web/src/lib/api/client.ts#L2721) | input: { workspaceId: string; skillId: string; name?: string; description?: string \| null; content?: string; tags?: string[]; metadata?: Record<string, unknown> \| null; } | PATCH '/workspaces/${input.workspaceId}/skills/${input.skillId}' | SkillRecord |
| [setVirtualTeamRoleSkills](../../../apps/web/src/lib/api/client.ts#L2742) | workspaceId: string, roleId: string, skillIds: string[] | POST '/workspaces/${workspaceId}/virtual-team-roles/${roleId}/skills' | VirtualTeamRoleRecord |
| [listAgentRuntimes](../../../apps/web/src/lib/api/client.ts#L2749) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-runtimes' | AgentRuntimeRecord[] |
| [listAgentProfiles](../../../apps/web/src/lib/api/client.ts#L2753) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-profiles' | AgentProfileRecord[] |
| [listAgentProfileOptions](../../../apps/web/src/lib/api/client.ts#L2757) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-profile-options' | AgentProfileOptionsRecord |
| [listAgentProviderOptions](../../../apps/web/src/lib/api/client.ts#L2761) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-provider-options' | AgentProviderOptionsRecord |
| [createAgentProfile](../../../apps/web/src/lib/api/client.ts#L2765) | input: { workspaceId: string; name: string; role: string; roleTags: string[]; description: string; skills: string; skillTags: string[]; agentProvider: string; providerLabel: string; model: string; runtimePreference: 'local_cli_agent' \| 'media_runtime' \| 'server_workflow'; expectedOutput: string; metadata?: Record<string, unknown>; } | POST '/agent-profiles' | AgentProfileRecord |
| [updateAgentProfile](../../../apps/web/src/lib/api/client.ts#L2786) | input: { workspaceId: string; agentProfileId: string; name?: string; role?: string; roleTags?: string[]; description?: string; skills?: string; skillTags?: string[]; agentProvider?: string; providerLabel?: string; model?: string; runtimePreference?: 'local_cli_agent' \| 'media_runtime' \| 'server_workflow'; expectedOutput?: string; status?: 'ready' \| 'archived'; metadata?: Record<string, unknown>; } | PATCH '/workspaces/${workspaceId}/agent-profiles/${agentProfileId}' | AgentProfileRecord |
| [archiveAgentProfile](../../../apps/web/src/lib/api/client.ts#L2810) | input: { workspaceId: string; agentProfileId: string; reason: string; } | POST '/workspaces/${input.workspaceId}/agent-profiles/${input.agentProfileId}/archive' | AgentProfileRecord |
| [disableAgentRuntime](../../../apps/web/src/lib/api/client.ts#L2824) | input: { workspaceId: string; runtimeId: string; reason: string; } | POST '/workspaces/${input.workspaceId}/agent-runtimes/${input.runtimeId}/disable' | AgentRuntimeRecord |
| [listAgentTasks](../../../apps/web/src/lib/api/client.ts#L2841) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-tasks' | AgentTaskRecord[] |
| [listAgentConversations](../../../apps/web/src/lib/api/client.ts#L2845) | workspaceId: string | GET '/workspaces/${workspaceId}/agent-conversations' | AgentConversationRecord[] |
| [createAgentConversation](../../../apps/web/src/lib/api/client.ts#L2849) | input: { workspaceId: string; agentId: string; title?: string; } | POST '/workspaces/${input.workspaceId}/agent-conversations' | AgentConversationRecord |
| [listAgentConversationMessages](../../../apps/web/src/lib/api/client.ts#L2863) | workspaceId: string, conversationId: string | GET '/workspaces/${workspaceId}/agent-conversations/${conversationId}/messages' | AgentConversationMessageRecord[] |
| [getAgentTaskDiagnostics](../../../apps/web/src/lib/api/client.ts#L2869) | workspaceId: string, taskId: string | GET '/workspaces/${workspaceId}/agent-tasks/${taskId}/diagnostics' | AgentTaskDiagnosticsRecord |
| [getLocalRuntimeReadiness](../../../apps/web/src/lib/api/client.ts#L2873) | workspaceId: string | GET '/workspaces/${workspaceId}/local-runtime-readiness' | LocalRuntimeReadinessRecord |
| [exportLocalRuntimeSupportBundle](../../../apps/web/src/lib/api/client.ts#L2877) | workspaceId: string | POST '/workspaces/${workspaceId}/local-runtime-support-bundle/export' | LocalRuntimeSupportBundleRecord |
| [createAgentTask](../../../apps/web/src/lib/api/client.ts#L2884) | input: { workspaceId: string; projectId?: string; conversationId?: string; virtualTeamRoleId?: string; skillIds?: string[]; attachmentIds?: string[]; kind: AgentTaskRecord['kind']; input: Record<string, unknown>; } | POST '/agent-tasks' | AgentTaskRecord |
| [createAgentTextAttachment](../../../apps/web/src/lib/api/client.ts#L2900) | input: { workspaceId: string; filename: string; contentType: 'text/plain'; content: string; } | POST '/workspaces/${input.workspaceId}/agent-input-attachments' | AgentInputAttachmentRecord |
| [cancelAgentTask](../../../apps/web/src/lib/api/client.ts#L2920) | input: { workspaceId: string; taskId: string; reason: string; } | POST '/workspaces/${input.workspaceId}/agent-tasks/${input.taskId}/cancel' | AgentTaskRecord |
| [retryAgentTask](../../../apps/web/src/lib/api/client.ts#L2934) | input: { workspaceId: string; taskId: string; reason: string; mode?: 'checkpoint' \| 'restart'; } | POST '/workspaces/${input.workspaceId}/agent-tasks/${input.taskId}/retry' | AgentTaskRecord |
| [listInspirationItems](../../../apps/web/src/lib/api/client.ts#L2948) | workspaceId: string | GET '/workspaces/${workspaceId}/inspiration-items' | InspirationItemRecord[] |
| [getSocialTrending](../../../apps/web/src/lib/api/client.ts#L2952) | workspaceId: string, query: { page?: number; pageSize?: number; hours?: number; maxFollowers?: number; minHotCount?: number } = {} | GET '/workspaces/${workspaceId}/social-trending${suffix}' | SocialTrendingRecord |
| [importSocialTrendingItem](../../../apps/web/src/lib/api/client.ts#L2968) | workspaceId: string, item: SocialTrendingItemRecord | POST '/social-trending/import' | { provider: 'social_trending_import'; created: boolean; inspirationItem: InspirationItemRecord } |
| [getGithubTrending](../../../apps/web/src/lib/api/client.ts#L2996) | workspaceId: string, query: { period?: GithubTrendingPeriod; date?: string; language?: string; search?: string; aiOnly?: boolean; } = {} | GET '/workspaces/${workspaceId}/github-trending${suffix}' | GithubTrendingRecord |
| [importGithubTrendingItem](../../../apps/web/src/lib/api/client.ts#L3018) | workspaceId: string, item: GithubTrendingItemRecord, period: GithubTrendingPeriod | POST '/github-trending/import' | { provider: 'github_trending_import'; created: boolean; inspirationItem: InspirationItemRecord } |
| [listContentSourceMonitors](../../../apps/web/src/lib/api/client.ts#L3048) | workspaceId: string | GET '/workspaces/${workspaceId}/content-source-monitors' | ContentSourceMonitorRecord[] |
| [createContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3052) | input: { workspaceId: string; name: string; kind: ContentSourceMonitorRecord['kind']; sourceUrl?: string; query?: string; platform?: string; status?: ContentSourceMonitorRecord['status']; } | POST '/content-source-monitors' | ContentSourceMonitorRecord |
| [updateContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3067) | workspaceId: string, monitorId: string, input: { name?: string; status?: ContentSourceMonitorRecord['status']; sourceUrl?: string \| null; query?: string \| null; platform?: string \| null; } | PATCH '/workspaces/${workspaceId}/content-source-monitors/${monitorId}' | ContentSourceMonitorRecord |
| [runContentSourceMonitor](../../../apps/web/src/lib/api/client.ts#L3087) | workspaceId: string, monitorId: string | POST '/workspaces/${workspaceId}/content-source-monitors/${monitorId}/run' | ContentSourceMonitorRunRecord |
| [createInspirationItem](../../../apps/web/src/lib/api/client.ts#L3096) | input: { workspaceId: string; sourceType: 'manual' \| 'url' \| 'note'; platform?: string; title: string; content: string; hook?: string; category?: string; topic?: string; tags?: string[]; } | POST '/inspiration-items' | InspirationItemRecord |
| [listRecommendationRuns](../../../apps/web/src/lib/api/client.ts#L3113) | workspaceId: string | GET '/workspaces/${workspaceId}/recommendation-runs' | RecommendationRunRecord[] |
| [getTopicPerformance](../../../apps/web/src/lib/api/client.ts#L3117) | workspaceId: string | GET '/workspaces/${workspaceId}/topic-performance' | TopicPerformanceRecord |
| [getWeeklyReview](../../../apps/web/src/lib/api/client.ts#L3121) | workspaceId: string | GET '/workspaces/${workspaceId}/weekly-review' | WeeklyReviewRecord |
| [getDistributionPerformance](../../../apps/web/src/lib/api/client.ts#L3125) | workspaceId: string | GET '/workspaces/${workspaceId}/distribution-performance' | DistributionPerformanceRecord |
| [getDistributionExperiments](../../../apps/web/src/lib/api/client.ts#L3129) | workspaceId: string | GET '/workspaces/${workspaceId}/distribution-experiments' | DistributionExperimentRecord |
| [runRecommendation](../../../apps/web/src/lib/api/client.ts#L3133) | input: { workspaceId: string; query: string; selectedChannelIds: string[]; inspirationItemIds: string[]; feedbackSeed?: { source: 'weekly_review' \| 'topic_performance' \| 'distribution_performance'; summary: string; actions: string[]; topicIds: string[]; }; } | POST '/recommendation-runs' | RecommendationRunRecord |
| [createTopicFromCandidate](../../../apps/web/src/lib/api/client.ts#L3151) | input: { workspaceId: string; candidateId: string } | POST '/topics/from-candidate' | TopicRecord |
| [extractTopicDraft](../../../apps/web/src/lib/api/client.ts#L3158) | input: { workspaceId: string; rawInput: string; category?: string } | POST '/workspaces/${input.workspaceId}/topics/extract-draft' | TopicDraftRecord |
| [createTopic](../../../apps/web/src/lib/api/client.ts#L3165) | input: { workspaceId: string; title: string; angle?: string; hook?: string; category?: string; sourceType?: string; sourceUrl?: string; sourceNote?: string; targetPlatforms?: string[]; } | POST '/topics' | TopicRecord |
| [evaluateTopic](../../../apps/web/src/lib/api/client.ts#L3182) | input: { workspaceId: string; topicId: string; note?: string } | POST '/workspaces/${input.workspaceId}/topics/${input.topicId}/evaluate' | TopicRecord |
| [listTopics](../../../apps/web/src/lib/api/client.ts#L3192) | workspaceId: string | GET '/workspaces/${workspaceId}/topics' | TopicRecord[] |
| [listContentProjects](../../../apps/web/src/lib/api/client.ts#L3196) | workspaceId: string, options?: { includeArchived?: boolean } | GET '/workspaces/${workspaceId}/content-projects${query}' | ContentProjectRecord[] |
| [listContentStrategies](../../../apps/web/src/lib/api/client.ts#L3201) | workspaceId: string | GET '/workspaces/${workspaceId}/content-strategies' | ContentStrategyRecord[] |
| [upsertContentStrategy](../../../apps/web/src/lib/api/client.ts#L3205) | input: { workspaceId: string; channelId?: string; name: string; positioning: string; audience: string; audiencePromise: string; contentPillars: string[]; corePoints?: string[]; voice: string; visualStyle?: string; growthStage?: ContentStrategyRecord['growthStage']; targetCadencePerWeek?: number; inventoryBufferDays?: number; contentMix?: ContentMixRecord; } | POST '/content-strategies/upsert' | ContentStrategyRecord |
| [listContentSeries](../../../apps/web/src/lib/api/client.ts#L3227) | workspaceId: string | GET '/workspaces/${workspaceId}/content-series' | ContentSeriesRecord[] |
| [createContentSeries](../../../apps/web/src/lib/api/client.ts#L3231) | input: { workspaceId: string; strategyId?: string; name: string; description?: string; defaultGoal?: ContentGoalRecord; cadence?: string; tags?: string[]; } | POST '/content-series' | ContentSeriesRecord |
| [updateContentSeries](../../../apps/web/src/lib/api/client.ts#L3243) | seriesId: string, input: { workspaceId: string; strategyId?: string \| null; name?: string; description?: string \| null; defaultGoal?: ContentGoalRecord; status?: ContentSeriesRecord['status']; cadence?: string \| null; tags?: string[]; } | PATCH '/content-series/${seriesId}' | ContentSeriesRecord |
| [getContentInventory](../../../apps/web/src/lib/api/client.ts#L3262) | workspaceId: string | GET '/workspaces/${workspaceId}/content-inventory' | ContentInventoryRecord |
| [listContentPlans](../../../apps/web/src/lib/api/client.ts#L3266) | workspaceId: string | GET '/workspaces/${workspaceId}/content-plans' | ContentPlanRecord[] |
| [generateContentPlan](../../../apps/web/src/lib/api/client.ts#L3270) | input: { workspaceId: string; strategyId: string; agentProfileId?: string; periodStart?: string; title?: string; } | POST '/content-plans/generate' | ContentPlanRecord |
| [confirmContentPlan](../../../apps/web/src/lib/api/client.ts#L3280) | planId: string, input: { workspaceId: string; itemIds?: string[] } | POST '/content-plans/${planId}/confirm' | { provider: 'content_plan_confirmation'; plan: ContentPlanRecord; createdProjects: ContentProjectRecord[]; } |
| [updateContentProjectOperations](../../../apps/web/src/lib/api/client.ts#L3288) | projectId: string, input: { workspaceId: string; contentGoal?: ContentGoalRecord; seriesId?: string \| null; plannedFor?: string \| null; contentHypothesis?: string \| null; } | PATCH '/content-projects/${projectId}/operations' | ContentProjectRecord |
| [seriesizeContentProject](../../../apps/web/src/lib/api/client.ts#L3304) | projectId: string, input: { workspaceId: string; seriesId?: string; seriesName?: string; description?: string; } | POST '/content-projects/${projectId}/seriesize' | { provider: 'content_seriesization'; series: ContentSeriesRecord; project: ContentProjectRecord; performance: { snapshotCount: number; impressions: number; engagements: number; engagementRate: number; }; } |
| [getWorkDetail](../../../apps/web/src/lib/api/client.ts#L3326) | workspaceId: string, projectId: string | GET '/workspaces/${workspaceId}/content-projects/${projectId}/work-detail' | WorkDetailRecord |
| [listAiTaskRuns](../../../apps/web/src/lib/api/client.ts#L3330) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-task-runs' | AiTaskRunRecord[] |
| [getAiTaskRunDiagnostics](../../../apps/web/src/lib/api/client.ts#L3334) | workspaceId: string, runId: string | GET '/workspaces/${workspaceId}/ai-task-runs/${runId}/diagnostics' | AiTaskRunDiagnosticsRecord |
| [retryAiTaskRun](../../../apps/web/src/lib/api/client.ts#L3338) | workspaceId: string, runId: string | POST '/workspaces/${workspaceId}/ai-task-runs/${runId}/retry' | AiTaskRunRetryRecord |
| [getAiConsoleSummary](../../../apps/web/src/lib/api/client.ts#L3344) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/summary' | AiConsoleSummaryRecord |
| [listAiProviders](../../../apps/web/src/lib/api/client.ts#L3348) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/providers' | AiProviderRecord[] |
| [listAiProviderRoutes](../../../apps/web/src/lib/api/client.ts#L3352) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/provider-routes' | AiProviderRouteRecord[] |
| [getAiProviderReadiness](../../../apps/web/src/lib/api/client.ts#L3356) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/provider-readiness' | AiProviderReadinessRecord |
| [updateAiProviderRoute](../../../apps/web/src/lib/api/client.ts#L3360) | workspaceId: string, capability: string, input: { providerId: string; model: string; enabled?: boolean; priority?: number; } | PATCH '/workspaces/${workspaceId}/ai-console/provider-routes/${capability}' | AiProviderRouteRecord |
| [updateAiProvider](../../../apps/web/src/lib/api/client.ts#L3379) | workspaceId: string, providerId: string, input: { name?: string; enabled?: boolean; defaultModel?: string; secretStatus?: AiProviderRecord['secretStatus']; secretLabel?: string \| null; dailyRunLimit?: number \| null; monthlyCostLimit?: number \| null; } | PATCH '/workspaces/${workspaceId}/ai-console/providers/${providerId}' | AiProviderRecord |
| [checkAiProviderHealth](../../../apps/web/src/lib/api/client.ts#L3398) | workspaceId: string, providerId: string | POST '/workspaces/${workspaceId}/ai-console/providers/${providerId}/health-check' | AiProviderRecord |
| [listPromptTemplates](../../../apps/web/src/lib/api/client.ts#L3407) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/prompt-templates' | PromptTemplateRecord[] |
| [createPromptTemplateVersion](../../../apps/web/src/lib/api/client.ts#L3411) | workspaceId: string, input: { key: string; content: string; baseVersion?: number; changeNote?: string; } | POST '/workspaces/${workspaceId}/ai-console/prompt-templates' | PromptTemplateRecord |
| [listAiModelCatalog](../../../apps/web/src/lib/api/client.ts#L3426) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/model-catalog' | AiModelCatalogRecord[] |
| [listAiCostLedger](../../../apps/web/src/lib/api/client.ts#L3430) | workspaceId: string | GET '/workspaces/${workspaceId}/ai-console/cost-ledger' | AiCostLedgerEntryRecord[] |
| [createContentProject](../../../apps/web/src/lib/api/client.ts#L3434) | input: { workspaceId: string; topicId: string; title?: string; brief?: string; contentGoal?: ContentGoalRecord; seriesId?: string; plannedFor?: string; contentHypothesis?: string; } | POST '/content-projects' | ContentProjectRecord |
| [createWorkFromAgent](../../../apps/web/src/lib/api/client.ts#L3450) | input: { workspaceId: string; agentId: string; conversationId?: string; title: string; brief: string; category?: string; targetPlatforms?: string[]; contentGoal?: ContentGoalRecord; seriesId?: string; plannedFor?: string; contentHypothesis?: string; } | POST '/content-projects/from-agent' | AgentWorkIntakeRecord |
| [createWorkFromInspiration](../../../apps/web/src/lib/api/client.ts#L3469) | input: { workspaceId: string; inspirationItemId: string; title?: string; brief?: string; agentId?: string; targetPlatforms?: string[]; contentGoal?: ContentGoalRecord; seriesId?: string; plannedFor?: string; contentHypothesis?: string; } | POST '/content-projects/from-inspiration' | InspirationWorkIntakeRecord |
| [generateContentVariants](../../../apps/web/src/lib/api/client.ts#L3487) | input: { workspaceId: string; projectId: string; platforms: string[]; } | POST '/content-projects/generate-variants' | ContentProjectRecord |
| [createProjectMediaTask](../../../apps/web/src/lib/api/client.ts#L3498) | input: { requestKey?: string; workspaceId: string; projectId: string; kind: 'voiceover' \| 'render' \| 'media_pipeline'; recipe?: { id: 'github-trending-video'; version: '1.0.0'; preparedProjectDirectory: string; preflightTaskId?: string }; agentId?: string; script: string; output?: 'audio' \| 'video' \| 'media_package'; settings?: Record<string, unknown>; } | POST '/content-project-media-tasks' | ProjectMediaTaskRecord |
| [saveContentVersion](../../../apps/web/src/lib/api/client.ts#L3515) | input: { expectedVersionId?: string \| null; workspaceId: string; variantId: string; title: string; body: string; editorNote?: string; } | POST '/content-versions' | ContentVariantRecord |
| [updateContentVariantReview](../../../apps/web/src/lib/api/client.ts#L3529) | input: { workspaceId: string; variantId: string; status: 'ready_for_review' \| 'approved'; reviewNote?: string; } | POST '/content-variant-review' | ContentVariantRecord |
| [validateContentVariants](../../../apps/web/src/lib/api/client.ts#L3541) | input: { workspaceId: string; variantIds: string[] } | POST '/content-validations' | ContentValidationRecord[] |
| [createPublishPackage](../../../apps/web/src/lib/api/client.ts#L3548) | input: { reviewDigest?: string; requestKey?: string; workspaceId: string; projectId: string; variantIds: string[]; } | POST '/publish-packages' | PublishPackageRecord |
| [listPublishPackages](../../../apps/web/src/lib/api/client.ts#L3561) | workspaceId: string, options?: { includeArchived?: boolean } | GET '/workspaces/${workspaceId}/publish-packages${query}' | PublishPackageRecord[] |
| [archiveContentProject](../../../apps/web/src/lib/api/client.ts#L3566) | workspaceId: string, projectId: string, reason?: string | POST '/workspaces/${workspaceId}/content-projects/${projectId}/archive' | ContentProjectRecord |
| [restoreContentProject](../../../apps/web/src/lib/api/client.ts#L3573) | workspaceId: string, projectId: string | POST '/workspaces/${workspaceId}/content-projects/${projectId}/restore' | ContentProjectRecord |
| [archivePublishPackage](../../../apps/web/src/lib/api/client.ts#L3579) | workspaceId: string, packageId: string, reason?: string | POST '/workspaces/${workspaceId}/publish-packages/${packageId}/archive' | PublishPackageRecord |
| [restorePublishPackage](../../../apps/web/src/lib/api/client.ts#L3586) | workspaceId: string, packageId: string | POST '/workspaces/${workspaceId}/publish-packages/${packageId}/restore' | PublishPackageRecord |
| [createPublishJob](../../../apps/web/src/lib/api/client.ts#L3592) | input: { workspaceId: string; publishPackageId: string; channelId?: string; scheduledFor?: string; runImmediately?: boolean; } | POST '/publish-jobs' | PublishJobRecord |
| [updatePublishJob](../../../apps/web/src/lib/api/client.ts#L3605) | workspaceId: string, jobId: string, input: { scheduledFor?: string; cancel?: boolean; releaseUrl?: string \| null; externalId?: string \| null; manualChecklist?: string[] \| null; manualNote?: string \| null; } | PATCH '/workspaces/${workspaceId}/publish-jobs/${jobId}' | PublishJobRecord |
| [retryPublishJob](../../../apps/web/src/lib/api/client.ts#L3623) | workspaceId: string, jobId: string, input: { scheduledFor?: string; runImmediately?: boolean } | POST '/workspaces/${workspaceId}/publish-jobs/${jobId}/retry' | PublishJobRecord |
| [createPublishMetricSnapshot](../../../apps/web/src/lib/api/client.ts#L3634) | workspaceId: string, jobId: string, input: { impressions?: number; engagements?: number; clicks?: number; shares?: number; comments?: number; saves?: number; snapshotAt?: string; source?: string; note?: string; } | POST '/workspaces/${workspaceId}/publish-jobs/${jobId}/metrics' | PublishMetricSnapshotRecord |
| [listPublishJobs](../../../apps/web/src/lib/api/client.ts#L3659) | workspaceId: string | GET '/workspaces/${workspaceId}/publish-jobs' | PublishJobRecord[] |
| [listPublishMetricSnapshots](../../../apps/web/src/lib/api/client.ts#L3663) | workspaceId: string | GET '/workspaces/${workspaceId}/publish-metrics' | PublishMetricSnapshotRecord[] |
| [getPublishMetricsSummary](../../../apps/web/src/lib/api/client.ts#L3667) | workspaceId: string | GET '/workspaces/${workspaceId}/publish-metrics/summary' | PublishMetricsSummaryRecord |
| [getPublishingCalendar](../../../apps/web/src/lib/api/client.ts#L3671) | workspaceId: string | GET '/workspaces/${workspaceId}/publishing-calendar' | PublishingCalendarRecord |
| [getPublishingChannelHealth](../../../apps/web/src/lib/api/client.ts#L3675) | workspaceId: string | GET '/workspaces/${workspaceId}/publishing-channel-health' | PublishingChannelHealthRecord |
| [listPublishingAdapterChecks](../../../apps/web/src/lib/api/client.ts#L3679) | workspaceId: string | GET '/workspaces/${workspaceId}/publishing-adapter-checks' | PublishingAdapterCheckRecord[] |
| [runPublishingAdapterChecks](../../../apps/web/src/lib/api/client.ts#L3683) | workspaceId: string | POST '/workspaces/${workspaceId}/publishing-adapter-checks/run' | PublishingAdapterCheckRunRecord |
| [listPublishingProviderPreflights](../../../apps/web/src/lib/api/client.ts#L3692) | workspaceId: string | GET '/workspaces/${workspaceId}/publishing-provider-preflights' | PublishingProviderPreflightRecord[] |
| [getPublishingRealDeliveryReadiness](../../../apps/web/src/lib/api/client.ts#L3696) | workspaceId: string | GET '/workspaces/${workspaceId}/publishing-real-delivery-readiness' | PublishingRealDeliveryReadinessRecord |
| [runPublishJobProviderPreflight](../../../apps/web/src/lib/api/client.ts#L3702) | workspaceId: string, jobId: string | POST '/workspaces/${workspaceId}/publish-jobs/${jobId}/provider-preflight/run' | PublishingProviderPreflightRunRecord |
| [runPublishJobExternalDelivery](../../../apps/web/src/lib/api/client.ts#L3711) | workspaceId: string, jobId: string, input: { note?: string } = {} | POST '/workspaces/${workspaceId}/publish-jobs/${jobId}/external-delivery/run' | PublishingExternalDeliveryRunRecord |
| [getPublishJobDiagnostics](../../../apps/web/src/lib/api/client.ts#L3728) | workspaceId: string, jobId: string | GET '/workspaces/${workspaceId}/publish-jobs/${jobId}/diagnostics' | PublishJobDiagnosticsRecord |
| [logout](../../../apps/web/src/lib/api/client.ts#L3734) | 无 | POST '/auth/logout' | { ok: boolean } |
| [getWorkReview](../../../apps/web/src/lib/api/client.ts#L3800) | workspaceId: string, projectId: string | GET '/workspaces/${workspaceId}/content-projects/${projectId}/review-readiness' | WorkReviewRecord |
| [reviewCopyVersion](../../../apps/web/src/lib/api/client.ts#L3801) | workspaceId: string, variantId: string, status: 'ready_for_review' \| 'approved', expectedVersionId: string \| null, reviewNote: string | POST '/content-variant-review' | 未声明泛型；看controller/service |
| [getProductionPreflight](../../../apps/web/src/lib/api/client.ts#L3819) | workspaceId: string, projectId: string | GET '/workspaces/${workspaceId}/content-projects/${projectId}/production-preflight' | ProductionPreflightRecord |
| [checkPreparedProject](../../../apps/web/src/lib/api/client.ts#L3823) | workspaceId: string, projectId: string, directory: string, requestKey: string | POST '/workspaces/${workspaceId}/content-projects/${projectId}/preparation-checks' | { id: string } |
| [reviewProductionAsset](../../../apps/web/src/lib/api/client.ts#L3827) | workspaceId: string, projectId: string, assetId: string, status: 'approved' \| 'rejected', note: string, expectedTaskId?: string \| null | POST '/workspaces/${workspaceId}/content-projects/${projectId}/assets/${assetId}/review' | AssetRecord |
| [fetchProductionAsset](../../../apps/web/src/lib/api/client.ts#L3831) | workspaceId: string, projectId: string, assetId: string | GET '${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${projectId}/assets/${assetId}/content' | Blob/Response（看封装返回） |
| [exportOfflineHandoff](../../../apps/web/src/lib/api/client.ts#L3841) | workspaceId: string, packageId: string, requestKey: string | POST '/workspaces/${workspaceId}/publish-packages/${packageId}/offline-exports' | OfflineHandoffExport |
| [fetchOfflineHandoff](../../../apps/web/src/lib/api/client.ts#L3844) | workspaceId: string, exportId: string | GET '${getApiBaseUrl()}/workspaces/${workspaceId}/offline-exports/${exportId}/content' | Blob/Response（看封装返回） |
| [getManualHandoff](../../../apps/web/src/lib/api/client.ts#L3862) | workspaceId: string, packageId: string | GET '/workspaces/${workspaceId}/publish-packages/${packageId}/manual-handoff' | ManualHandoffRecord |
| [prepareManualHandoff](../../../apps/web/src/lib/api/client.ts#L3865) | workspaceId: string, packageId: string, targets: Array<{ platform: string; channelId: string }> | POST '/workspaces/${workspaceId}/publish-packages/${packageId}/manual-handoff' | ManualHandoffRecord |
| [recordManualHandoff](../../../apps/web/src/lib/api/client.ts#L3870) | workspaceId: string, jobId: string, input: { action: 'start' \| 'failed' \| 'published' \| 'cancel'; note: string; releaseUrl?: string; externalId?: string; failureReason?: string } | POST '/workspaces/${workspaceId}/publish-jobs/${jobId}/manual-handoff' | PublishJobRecord |
| [downloadRetainedTaskArtifact](../../../apps/web/src/lib/api/client.ts#L3876) | workspaceId: string, taskId: string, artifactId: string | GET '${getApiBaseUrl()}/workspaces/${workspaceId}/agent-tasks/${taskId}/artifacts/${artifactId}/content' | Blob/Response（看封装返回） |
| [getProductionQueue](../../../apps/web/src/lib/api/client.ts#L3890) | workspaceId: string | GET '/workspaces/${workspaceId}/production-queue' | ProductionQueueRecord |
| [getProductionDefaults](../../../apps/web/src/lib/api/client.ts#L3891) | workspaceId: string | GET '/workspaces/${workspaceId}/production-defaults' | ProductionDefaultRecord[] |
| [saveProductionDefault](../../../apps/web/src/lib/api/client.ts#L3892) | workspaceId: string, input: { seriesId?: string; expectedRevision: number; recipeId: string; recipeVersion: string; targetPlatforms: string[] } | POST '/workspaces/${workspaceId}/production-defaults' | ProductionDefaultRecord |
| [enqueueProductionBatch](../../../apps/web/src/lib/api/client.ts#L3895) | workspaceId: string, input: { requestKey: string; seriesId?: string; defaultId: string; defaultRevision: number; eligibilityDigest?: string; items: Array<{ projectId: string; preparedProjectDirectory: string; preflightTaskId?: string }> } | POST '/workspaces/${workspaceId}/production-batches' | { id: string; items: Array<{ projectId: string; taskId: string }> } |
| [previewProductionBatch](../../../apps/web/src/lib/api/client.ts#L3898) | workspaceId: string, input: BatchSelectionInput | POST '/workspaces/${workspaceId}/production-batches/preview' | BatchSelectionPlan |
| [checkQueuePreparation](../../../apps/web/src/lib/api/client.ts#L3899) | workspaceId: string, input: { requestKey: string; items: BatchSelectionInput['items'] } | POST '/workspaces/${workspaceId}/production-queue/preparation-checks' | QueueOperationResult |
| [recoverQueueTasks](../../../apps/web/src/lib/api/client.ts#L3900) | workspaceId: string, input: { action: 'cancel' \| 'checkpoint' \| 'restart'; reason: string; taskIds: string[] } | POST '/workspaces/${workspaceId}/production-queue/recovery' | QueueOperationResult |
| [confirmProductionTopic](../../../apps/web/src/lib/api/client.ts#L3901) | workspaceId: string, projectId: string | POST '/workspaces/${workspaceId}/content-projects/${projectId}/confirm-production-topic' | 未声明泛型；看controller/service |
| [getFeedbackCandidates](../../../apps/web/src/lib/api/client.ts#L3908) | workspaceId: string, windowStart: string, windowEnd: string | GET '/workspaces/${workspaceId}/feedback-candidates?${new URLSearchParams({ windowStart, windowEnd })}' | FeedbackCandidatesRecord |
| [listFeedbackReviews](../../../apps/web/src/lib/api/client.ts#L3909) | workspaceId: string | GET '/workspaces/${workspaceId}/feedback-reviews' | FeedbackReviewRecord[] |
| [saveFeedbackReview](../../../apps/web/src/lib/api/client.ts#L3910) | workspaceId: string, input: { requestKey: string; windowStart: string; windowEnd: string; parentReviewId?: string; note: string; decisions: Array<{ projectId: string; evidenceDigest: string; action: FeedbackAction; rationale: string }> } | POST '/workspaces/${workspaceId}/feedback-reviews' | FeedbackReviewRecord |
| [createFeedbackProposal](../../../apps/web/src/lib/api/client.ts#L3913) | workspaceId: string, reviewId: string, input: { requestKey: string; strategyId: string; items: Array<{ decisionId: string; kind: 'topic' \| 'series'; title?: string; seriesName?: string }> } | POST '/workspaces/${workspaceId}/feedback-reviews/${reviewId}/proposals' | ContentPlanRecord |

## 附录 B — Controller HTTP 注册全量索引

共 182 条，含无参数的 `@Get()`（/health、/workspaces）。取自实际 decorator，不根据目录猜测URL。Schema列为具名校验引用，—可能是无body、query或内联Zod，不能解释为无需校验。未在客户端索引出现的端点是Runtime/运维/其他入口候选，不代表无后端实现。

| HTTP | 实际路径 | Controller方法 | 输入schema引用 | 入口鉴权边界 |
| --- | --- | --- | --- | --- |
| GET | /workspaces/:workspaceId/ai-console/summary | [getSummary](../../../apps/api/src/ai-console/ai-console.controller.ts#L20) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/providers | [listProviders](../../../apps/api/src/ai-console/ai-console.controller.ts#L26) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/provider-routes | [listProviderRoutes](../../../apps/api/src/ai-console/ai-console.controller.ts#L32) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/provider-readiness | [getProviderReadiness](../../../apps/api/src/ai-console/ai-console.controller.ts#L38) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/ai-console/provider-routes/:capability | [updateProviderRoute](../../../apps/api/src/ai-console/ai-console.controller.ts#L44) | updateAiProviderRouteInputSchema | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/ai-console/providers/:providerId | [updateProvider](../../../apps/api/src/ai-console/ai-console.controller.ts#L60) | updateAiProviderInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/ai-console/providers/:providerId/health-check | [checkProviderHealth](../../../apps/api/src/ai-console/ai-console.controller.ts#L76) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/prompt-templates | [listPromptTemplates](../../../apps/api/src/ai-console/ai-console.controller.ts#L86) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/ai-console/prompt-templates | [createPromptTemplateVersion](../../../apps/api/src/ai-console/ai-console.controller.ts#L92) | createPromptTemplateVersionInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/model-catalog | [listModelCatalog](../../../apps/api/src/ai-console/ai-console.controller.ts#L106) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-console/cost-ledger | [listCostLedger](../../../apps/api/src/ai-console/ai-console.controller.ts#L112) | — | Session（service再验租户/角色） |
| POST | /auth/register | [register](../../../apps/api/src/auth/auth.controller.ts#L16) | registerInputSchema | 委托服务 / health / callback（须查看链接） |
| POST | /auth/login | [login](../../../apps/api/src/auth/auth.controller.ts#L21) | loginInputSchema | 委托服务 / health / callback（须查看链接） |
| POST | /auth/logout | [logout](../../../apps/api/src/auth/auth.controller.ts#L26) | — | 委托服务 / health / callback（须查看链接） |
| POST | /auth/providers/google/mock-callback | [mockGoogleCallback](../../../apps/api/src/auth/auth.controller.ts#L31) | mockGoogleCallbackInputSchema | 委托服务 / health / callback（须查看链接） |
| GET | /auth/me | [me](../../../apps/api/src/auth/auth.controller.ts#L36) | — | 委托服务 / health / callback（须查看链接） |
| GET | /channel-providers | [listProviders](../../../apps/api/src/channels/channel.controller.ts#L21) | — | 委托服务 / health / callback（须查看链接） |
| GET | /channel-provider-execution-queue | [listProviderExecutionQueue](../../../apps/api/src/channels/channel.controller.ts#L26) | — | 委托服务 / health / callback（须查看链接） |
| GET | /workspaces/:workspaceId/channels | [listChannels](../../../apps/api/src/channels/channel.controller.ts#L31) | — | Session（service再验租户/角色） |
| POST | /channels | [createChannel](../../../apps/api/src/channels/channel.controller.ts#L37) | createChannelInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/channels/:channelId | [getChannel](../../../apps/api/src/channels/channel.controller.ts#L43) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/channels/:channelId | [updateChannel](../../../apps/api/src/channels/channel.controller.ts#L53) | updateChannelInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/channels/:channelId/credential/refresh | [refreshChannelCredential](../../../apps/api/src/channels/channel.controller.ts#L69) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/channels/:channelId/test | [testChannelApi](../../../apps/api/src/channels/channel.controller.ts#L79) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/telegram-connect/start | [startTelegramConnect](../../../apps/api/src/channels/channel.controller.ts#L89) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/telegram-connect/poll | [pollTelegramConnect](../../../apps/api/src/channels/channel.controller.ts#L98) | telegramConnectPollInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/channels/:channelId/virtual-team | [upsertVirtualTeam](../../../apps/api/src/channels/channel.controller.ts#L112) | upsertVirtualTeamInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-strategies | [listStrategies](../../../apps/api/src/content-operations/content-operations.controller.ts#L24) | — | Session（service再验租户/角色） |
| POST | /content-strategies/upsert | [upsertStrategy](../../../apps/api/src/content-operations/content-operations.controller.ts#L30) | upsertContentStrategyInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-series | [listSeries](../../../apps/api/src/content-operations/content-operations.controller.ts#L39) | — | Session（service再验租户/角色） |
| POST | /content-series | [createSeries](../../../apps/api/src/content-operations/content-operations.controller.ts#L45) | createContentSeriesInputSchema | Session（service再验租户/角色） |
| PATCH | /content-series/:seriesId | [updateSeries](../../../apps/api/src/content-operations/content-operations.controller.ts#L54) | updateContentSeriesInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-inventory | [getInventory](../../../apps/api/src/content-operations/content-operations.controller.ts#L68) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-plans | [listPlans](../../../apps/api/src/content-operations/content-operations.controller.ts#L74) | — | Session（service再验租户/角色） |
| POST | /content-plans/generate | [generatePlan](../../../apps/api/src/content-operations/content-operations.controller.ts#L80) | generateContentPlanInputSchema | Session（service再验租户/角色） |
| POST | /content-plans/:planId/confirm | [confirmPlan](../../../apps/api/src/content-operations/content-operations.controller.ts#L89) | confirmContentPlanInputSchema | Session（service再验租户/角色） |
| PATCH | /content-projects/:projectId/operations | [updateProjectOperations](../../../apps/api/src/content-operations/content-operations.controller.ts#L103) | updateContentProjectOperationsInputSchema | Session（service再验租户/角色） |
| POST | /content-projects/:projectId/seriesize | [seriesizeProject](../../../apps/api/src/content-operations/content-operations.controller.ts#L117) | seriesizeContentProjectInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/feedback-candidates | [candidates](../../../apps/api/src/feedback/feedback.controller.ts#L10) | feedbackWindowSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/feedback-reviews | [list](../../../apps/api/src/feedback/feedback.controller.ts#L15) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/feedback-reviews | [save](../../../apps/api/src/feedback/feedback.controller.ts#L17) | saveFeedbackReviewInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/feedback-reviews/:reviewId/proposals | [propose](../../../apps/api/src/feedback/feedback.controller.ts#L19) | createFeedbackProposalInputSchema | Session（service再验租户/角色） |
| GET | /health | [getHealth](../../../apps/api/src/health.controller.ts#L10) | — | 委托服务 / health / callback（须查看链接） |
| GET | /health/db | [getDatabaseHealth](../../../apps/api/src/health.controller.ts#L15) | — | 委托服务 / health / callback（须查看链接） |
| POST | /agent-runtimes | [registerRuntime](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L43) | registerAgentRuntimeInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-runtimes | [listRuntimes](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L52) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-runtimes/:runtimeId/disable | [disableRuntime](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L58) | disableAgentRuntimeInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-profiles | [listAgentProfiles](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L74) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-profile-options | [listAgentProfileOptions](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L80) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-provider-options | [listAgentProviderOptions](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L86) | — | Session（service再验租户/角色） |
| POST | /agent-profiles | [createAgentProfile](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L92) | createAgentProfileInputSchema | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/agent-profiles/:agentProfileId | [updateAgentProfile](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L101) | updateAgentProfileInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-profiles/:agentProfileId/archive | [archiveAgentProfile](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L117) | archiveAgentProfileInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-conversations | [listConversations](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L133) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-conversations | [createConversation](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L139) | createAgentConversationInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-conversations/:conversationId/messages | [listConversationMessages](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L153) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-conversations/:conversationId/messages | [appendConversationMessage](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L163) | appendAgentConversationMessageInputSchema | Session（service再验租户/角色） |
| POST | /agent-tasks | [createTask](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L179) | createAgentTaskInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-input-attachments | [createTextAttachment](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L188) | createAgentTextAttachmentInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-tasks | [listTasks](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L202) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/agent-tasks/:taskId/diagnostics | [getTaskDiagnostics](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L208) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-tasks/:taskId/cancel | [cancelTask](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L218) | cancelAgentTaskInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/agent-tasks/:taskId/retry | [retryTask](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L234) | retryAgentTaskInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/local-runtime-readiness | [getReadiness](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L250) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/local-runtime-support-bundle/export | [exportWorkspaceSupportBundle](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L256) | — | Session（service再验租户/角色） |
| GET | /runtime/support-bundle | [getRuntimeSupportBundle](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L262) | — | Runtime token |
| GET | /runtime/readiness | [getRuntimeReadiness](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L267) | — | Runtime token |
| POST | /runtime/heartbeat | [heartbeat](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L272) | heartbeatAgentRuntimeInputSchema | Runtime token |
| POST | /runtime/diagnostics | [reportDiagnostics](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L280) | reportAgentRuntimeDiagnosticsInputSchema | Runtime token |
| POST | /runtime/tasks/:taskId/lease | [renewTaskLease](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L288) | renewTaskLeaseInputSchema | Runtime token |
| POST | /runtime/tasks/claim | [claimTask](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L293) | claimAgentTaskInputSchema | Runtime token |
| GET | /runtime/attachments/:attachmentId/content | [downloadAttachment](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L301) | — | Runtime token |
| POST | /runtime/tasks/:taskId/events | [appendEvent](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L314) | appendAgentEventInputSchema | Runtime token |
| POST | /runtime/tasks/:taskId/artifacts | [appendArtifact](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L327) | appendAgentArtifactInputSchema | Runtime token |
| GET | /workspaces/:workspaceId/agent-tasks/:taskId/artifacts/:artifactId/content | [readTaskArtifact](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L340) | — | Session（service再验租户/角色） |
| PUT | /runtime/tasks/:taskId/artifacts/:artifactId/content | [uploadArtifactContent](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L347) | — | Runtime token |
| POST | /runtime/tasks/:taskId/complete | [completeTask](../../../apps/api/src/local-runtime/local-runtime.controller.ts#L352) | completeAgentTaskInputSchema | Runtime token |
| GET | /workspaces/:workspaceId/production-queue | [list](../../../apps/api/src/projects/production-queue.controller.ts#L12) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/production-defaults | [defaults](../../../apps/api/src/projects/production-queue.controller.ts#L14) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/production-defaults | [save](../../../apps/api/src/projects/production-queue.controller.ts#L16) | saveProductionDefaultInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/production-batches | [enqueue](../../../apps/api/src/projects/production-queue.controller.ts#L18) | enqueueProductionBatchInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/production-batches/preview | [preview](../../../apps/api/src/projects/production-queue.controller.ts#L20) | productionBatchSelectionInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/production-queue/preparation-checks | [inspect](../../../apps/api/src/projects/production-queue.controller.ts#L22) | batchPreparationChecksInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/production-queue/recovery | [recover](../../../apps/api/src/projects/production-queue.controller.ts#L24) | queueRecoveryInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-projects/:projectId/confirm-production-topic | [confirm](../../../apps/api/src/projects/production-queue.controller.ts#L26) | — | Session（service再验租户/角色） |
| POST | /content-projects | [createProject](../../../apps/api/src/projects/project.controller.ts#L27) | createContentProjectInputSchema | Session（service再验租户/角色） |
| POST | /content-projects/from-agent | [createWorkFromAgent](../../../apps/api/src/projects/project.controller.ts#L36) | createWorkFromAgentInputSchema | Session（service再验租户/角色） |
| POST | /content-projects/from-inspiration | [createWorkFromInspiration](../../../apps/api/src/projects/project.controller.ts#L45) | createWorkFromInspirationInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects | [listProjects](../../../apps/api/src/projects/project.controller.ts#L54) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-projects/:projectId/archive | [archiveProject](../../../apps/api/src/projects/project.controller.ts#L64) | archiveContentProjectInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-projects/:projectId/restore | [restoreProject](../../../apps/api/src/projects/project.controller.ts#L80) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-task-runs | [listAiTaskRuns](../../../apps/api/src/projects/project.controller.ts#L90) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/ai-task-runs/:runId/diagnostics | [getAiTaskRunDiagnostics](../../../apps/api/src/projects/project.controller.ts#L96) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/ai-task-runs/:runId/retry | [retryAiTaskRun](../../../apps/api/src/projects/project.controller.ts#L106) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects/:projectId | [getProject](../../../apps/api/src/projects/project.controller.ts#L116) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects/:projectId/work-detail | [getWorkDetail](../../../apps/api/src/projects/project.controller.ts#L126) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects/:projectId/production-preflight | [productionPreflight](../../../apps/api/src/projects/project.controller.ts#L136) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-projects/:projectId/preparation-checks | [preparationCheck](../../../apps/api/src/projects/project.controller.ts#L142) | preparedProjectCheckInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/review | [reviewAsset](../../../apps/api/src/projects/project.controller.ts#L147) | reviewAssetInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects/:projectId/assets/:assetId/content | [assetContent](../../../apps/api/src/projects/project.controller.ts#L153) | — | Session（service再验租户/角色） |
| POST | /content-projects/generate-variants | [generateVariants](../../../apps/api/src/projects/project.controller.ts#L160) | generateVariantsInputSchema | Session（service再验租户/角色） |
| POST | /content-project-media-tasks | [createProjectMediaTask](../../../apps/api/src/projects/project.controller.ts#L169) | createProjectMediaTaskInputSchema | Session（service再验租户/角色） |
| POST | /content-versions | [saveVersion](../../../apps/api/src/projects/project.controller.ts#L178) | saveContentVersionInputSchema | Session（service再验租户/角色） |
| POST | /content-variant-review | [updateVariantReview](../../../apps/api/src/projects/project.controller.ts#L187) | updateContentVariantReviewInputSchema | Session（service再验租户/角色） |
| POST | /content-validations | [validateVariants](../../../apps/api/src/publishing/publishing.controller.ts#L34) | validateContentVariantsInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-projects/:projectId/review-readiness | [workReview](../../../apps/api/src/publishing/publishing.controller.ts#L43) | — | Session（service再验租户/角色） |
| POST | /publish-packages | [createPublishPackage](../../../apps/api/src/publishing/publishing.controller.ts#L48) | createPublishPackageInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-packages | [listPublishPackages](../../../apps/api/src/publishing/publishing.controller.ts#L57) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-packages/:packageId | [getPublishPackage](../../../apps/api/src/publishing/publishing.controller.ts#L67) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-packages/:packageId/archive | [archivePublishPackage](../../../apps/api/src/publishing/publishing.controller.ts#L77) | archivePublishPackageInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-packages/:packageId/restore | [restorePublishPackage](../../../apps/api/src/publishing/publishing.controller.ts#L93) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-packages/:packageId/offline-exports | [exportOffline](../../../apps/api/src/publishing/publishing.controller.ts#L103) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/offline-exports/:exportId/content | [downloadOffline](../../../apps/api/src/publishing/publishing.controller.ts#L109) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-packages/:packageId/manual-handoff | [getManualHandoff](../../../apps/api/src/publishing/publishing.controller.ts#L118) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-packages/:packageId/manual-handoff | [prepareManualHandoff](../../../apps/api/src/publishing/publishing.controller.ts#L124) | prepareManualHandoffInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-jobs/:jobId/manual-handoff | [recordManualHandoff](../../../apps/api/src/publishing/publishing.controller.ts#L130) | recordManualHandoffInputSchema | Session（service再验租户/角色） |
| POST | /publish-jobs | [createPublishJob](../../../apps/api/src/publishing/publishing.controller.ts#L136) | createPublishJobInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-jobs | [listPublishJobs](../../../apps/api/src/publishing/publishing.controller.ts#L145) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-metrics | [listPublishMetricSnapshots](../../../apps/api/src/publishing/publishing.controller.ts#L151) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-metrics/summary | [getPublishMetricsSummary](../../../apps/api/src/publishing/publishing.controller.ts#L157) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-jobs/:jobId/metrics | [createPublishMetricSnapshot](../../../apps/api/src/publishing/publishing.controller.ts#L163) | createPublishMetricSnapshotInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publishing-calendar | [getPublishingCalendar](../../../apps/api/src/publishing/publishing.controller.ts#L175) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publishing-channel-health | [getPublishingChannelHealth](../../../apps/api/src/publishing/publishing.controller.ts#L181) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publishing-adapter-checks | [listPublishingAdapterChecks](../../../apps/api/src/publishing/publishing.controller.ts#L187) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publishing-adapter-checks/run | [runPublishingAdapterChecks](../../../apps/api/src/publishing/publishing.controller.ts#L193) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publishing-provider-preflights | [listPublishingProviderPreflights](../../../apps/api/src/publishing/publishing.controller.ts#L199) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publishing-real-delivery-readiness | [getPublishingRealDeliveryReadiness](../../../apps/api/src/publishing/publishing.controller.ts#L205) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-jobs/:jobId/provider-preflight/run | [runPublishJobProviderPreflight](../../../apps/api/src/publishing/publishing.controller.ts#L211) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-jobs/:jobId/external-delivery/run | [runPublishJobExternalDelivery](../../../apps/api/src/publishing/publishing.controller.ts#L221) | runPublishJobExternalDeliveryInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/publish-jobs/:jobId/diagnostics | [getPublishJobDiagnostics](../../../apps/api/src/publishing/publishing.controller.ts#L237) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/publish-jobs/:jobId | [updatePublishJob](../../../apps/api/src/publishing/publishing.controller.ts#L247) | updatePublishJobInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/publish-jobs/:jobId/retry | [retryPublishJob](../../../apps/api/src/publishing/publishing.controller.ts#L263) | retryPublishJobInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notifications | [listNotifications](../../../apps/api/src/publishing/publishing.controller.ts#L279) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notifications/unread-count | [getUnreadNotificationCount](../../../apps/api/src/publishing/publishing.controller.ts#L285) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notifications/read | [markNotificationsRead](../../../apps/api/src/publishing/publishing.controller.ts#L291) | markNotificationsReadInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-preferences | [getNotificationPreferences](../../../apps/api/src/publishing/publishing.controller.ts#L305) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/notification-preferences | [updateNotificationPreferences](../../../apps/api/src/publishing/publishing.controller.ts#L311) | updateNotificationPreferenceInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notification-preferences/email-suppression/clear | [clearNotificationEmailSuppression](../../../apps/api/src/publishing/publishing.controller.ts#L325) | clearNotificationEmailSuppressionInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-preferences/routing-preview | [getNotificationRoutingPreview](../../../apps/api/src/publishing/publishing.controller.ts#L339) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-deliveries | [listNotificationDeliveryJobs](../../../apps/api/src/publishing/publishing.controller.ts#L345) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-deliveries/:deliveryId/diagnostics | [getNotificationDeliveryDiagnostics](../../../apps/api/src/publishing/publishing.controller.ts#L351) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notification-deliveries/:deliveryId/retry | [retryNotificationDelivery](../../../apps/api/src/publishing/publishing.controller.ts#L361) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notification-deliveries/:deliveryId/provider-events | [recordNotificationDeliveryProviderEvent](../../../apps/api/src/publishing/publishing.controller.ts#L371) | recordNotificationDeliveryProviderEventInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-delivery-providers | [listNotificationDeliveryProviders](../../../apps/api/src/publishing/publishing.controller.ts#L387) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/notification-delivery-readiness | [getNotificationDeliveryReadiness](../../../apps/api/src/publishing/publishing.controller.ts#L393) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/notification-delivery-providers/:providerId | [updateNotificationDeliveryProvider](../../../apps/api/src/publishing/publishing.controller.ts#L399) | updateNotificationDeliveryProviderInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notification-delivery-providers/:providerId/test | [testNotificationDeliveryProvider](../../../apps/api/src/publishing/publishing.controller.ts#L415) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/notification-deliveries/process | [processNotificationDeliveryJobs](../../../apps/api/src/publishing/publishing.controller.ts#L425) | processNotificationDeliveriesInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/audit-events | [listAuditEvents](../../../apps/api/src/publishing/publishing.controller.ts#L439) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/social-trending | [listSocialTrending](../../../apps/api/src/recommendations/recommendation.controller.ts#L33) | socialTrendingQuerySchema | Session（service再验租户/角色） |
| POST | /social-trending/import | [importSocialTrending](../../../apps/api/src/recommendations/recommendation.controller.ts#L43) | importSocialTrendItemInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/github-trending | [listGithubTrending](../../../apps/api/src/recommendations/recommendation.controller.ts#L52) | githubTrendingQuerySchema | Session（service再验租户/角色） |
| POST | /github-trending/import | [importGithubTrending](../../../apps/api/src/recommendations/recommendation.controller.ts#L62) | importGithubTrendingItemInputSchema | Session（service再验租户/角色） |
| POST | /inspiration-items | [createInspirationItem](../../../apps/api/src/recommendations/recommendation.controller.ts#L71) | createInspirationItemInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/inspiration-items | [listInspirationItems](../../../apps/api/src/recommendations/recommendation.controller.ts#L80) | — | Session（service再验租户/角色） |
| POST | /content-source-monitors | [createContentSourceMonitor](../../../apps/api/src/recommendations/recommendation.controller.ts#L86) | createContentSourceMonitorInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/content-source-monitors | [listContentSourceMonitors](../../../apps/api/src/recommendations/recommendation.controller.ts#L95) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/content-source-monitors/:monitorId | [updateContentSourceMonitor](../../../apps/api/src/recommendations/recommendation.controller.ts#L101) | updateContentSourceMonitorInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/content-source-monitors/:monitorId/run | [runContentSourceMonitor](../../../apps/api/src/recommendations/recommendation.controller.ts#L117) | — | Session（service再验租户/角色） |
| POST | /recommendation-runs | [runRecommendation](../../../apps/api/src/recommendations/recommendation.controller.ts#L127) | runRecommendationInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/recommendation-runs | [listRecommendationRuns](../../../apps/api/src/recommendations/recommendation.controller.ts#L136) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/topic-performance | [getTopicPerformance](../../../apps/api/src/recommendations/recommendation.controller.ts#L142) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/weekly-review | [getWeeklyReview](../../../apps/api/src/recommendations/recommendation.controller.ts#L148) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/distribution-performance | [getDistributionPerformance](../../../apps/api/src/recommendations/recommendation.controller.ts#L154) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/distribution-experiments | [getDistributionExperiments](../../../apps/api/src/recommendations/recommendation.controller.ts#L160) | — | Session（service再验租户/角色） |
| POST | /topics/from-candidate | [createTopicFromCandidate](../../../apps/api/src/recommendations/recommendation.controller.ts#L166) | createTopicFromCandidateInputSchema | Session（service再验租户/角色） |
| POST | /topics | [createTopic](../../../apps/api/src/recommendations/recommendation.controller.ts#L175) | createTopicInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/topics/extract-draft | [extractTopicDraft](../../../apps/api/src/recommendations/recommendation.controller.ts#L181) | extractTopicDraftInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/topics/:topicId/evaluate | [evaluateTopic](../../../apps/api/src/recommendations/recommendation.controller.ts#L195) | evaluateTopicInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/topics | [listTopics](../../../apps/api/src/recommendations/recommendation.controller.ts#L211) | — | Session（service再验租户/角色） |
| POST | /skills | [createSkill](../../../apps/api/src/skills/skill.controller.ts#L20) | createSkillInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/skills | [listSkills](../../../apps/api/src/skills/skill.controller.ts#L26) | — | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/skills/:skillId | [getSkill](../../../apps/api/src/skills/skill.controller.ts#L32) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/skills/:skillId | [updateSkill](../../../apps/api/src/skills/skill.controller.ts#L42) | updateSkillInputSchema | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/virtual-team-roles/:roleId/skills | [setVirtualTeamRoleSkills](../../../apps/api/src/skills/skill.controller.ts#L58) | setVirtualTeamRoleSkillsInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/system-settings | [getSystemSettings](../../../apps/api/src/system-settings/system-settings.controller.ts#L16) | — | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/system-settings | [updateSystemSettings](../../../apps/api/src/system-settings/system-settings.controller.ts#L22) | updateSystemSettingsInputSchema | Session（service再验租户/角色） |
| GET | /workspaces | [list](../../../apps/api/src/workspaces/workspace.controller.ts#L20) | — | 委托服务 / health / callback（须查看链接） |
| PATCH | /workspaces/:workspaceId | [update](../../../apps/api/src/workspaces/workspace.controller.ts#L25) | updateWorkspaceInputSchema | Session（service再验租户/角色） |
| GET | /workspaces/:workspaceId/members | [listMembers](../../../apps/api/src/workspaces/workspace.controller.ts#L35) | — | Session（service再验租户/角色） |
| POST | /workspaces/:workspaceId/members | [addMember](../../../apps/api/src/workspaces/workspace.controller.ts#L41) | addWorkspaceMemberInputSchema | Session（service再验租户/角色） |
| PATCH | /workspaces/:workspaceId/members/:memberId | [updateMember](../../../apps/api/src/workspaces/workspace.controller.ts#L51) | updateWorkspaceMemberInputSchema | Session（service再验租户/角色） |

## 附录 C — 响应与领域 DTO 字段定义索引

以下是客户端现有全部导出类型/接口的源码字段位置，不生成另一份易漂移的Schema。生产/审批/交接关键字段已在正文展开；其他页面的返回字段可从对应Record直接核对，服务端return仍是运行真相源。

[AuthResponse](../../../apps/web/src/lib/api/client.ts#L9) · [CurrentUserResponse](../../../apps/web/src/lib/api/client.ts#L15) · [WorkspaceRecord](../../../apps/web/src/lib/api/client.ts#L31) · [WorkspaceMemberRecord](../../../apps/web/src/lib/api/client.ts#L38) · [SystemSettingsRecord](../../../apps/web/src/lib/api/client.ts#L52) · [NotificationRecord](../../../apps/web/src/lib/api/client.ts#L75) · [NotificationPreferenceRecord](../../../apps/web/src/lib/api/client.ts#L87) · [NotificationRoutingPreviewRecord](../../../apps/web/src/lib/api/client.ts#L104) · [NotificationDeliveryJobRecord](../../../apps/web/src/lib/api/client.ts#L120) · [NotificationDeliveryProviderRecord](../../../apps/web/src/lib/api/client.ts#L145) · [NotificationDeliveryProcessRecord](../../../apps/web/src/lib/api/client.ts#L165) · [NotificationDeliveryReadinessRecord](../../../apps/web/src/lib/api/client.ts#L187) · [NotificationDeliveryDiagnosticsRecord](../../../apps/web/src/lib/api/client.ts#L253) · [NotificationDeliveryRetryRecord](../../../apps/web/src/lib/api/client.ts#L290) · [AuditEventRecord](../../../apps/web/src/lib/api/client.ts#L296) · [ChannelProviderRecord](../../../apps/web/src/lib/api/client.ts#L304) · [ChannelProviderExecutionQueueRecord](../../../apps/web/src/lib/api/client.ts#L362) · [VirtualTeamRoleRecord](../../../apps/web/src/lib/api/client.ts#L388) · [ChannelRecord](../../../apps/web/src/lib/api/client.ts#L399) · [SkillRecord](../../../apps/web/src/lib/api/client.ts#L433) · [AgentRuntimeRecord](../../../apps/web/src/lib/api/client.ts#L448) · [AgentConversationMessageRecord](../../../apps/web/src/lib/api/client.ts#L464) · [AgentConversationRecord](../../../apps/web/src/lib/api/client.ts#L475) · [AgentProfileRecord](../../../apps/web/src/lib/api/client.ts#L491) · [AgentProfileOptionsRecord](../../../apps/web/src/lib/api/client.ts#L513) · [AgentProviderOptionsRecord](../../../apps/web/src/lib/api/client.ts#L518) · [AgentTaskRecord](../../../apps/web/src/lib/api/client.ts#L547) · [AgentTaskDiagnosticsRecord](../../../apps/web/src/lib/api/client.ts#L603) · [LocalRuntimeReadinessRecord](../../../apps/web/src/lib/api/client.ts#L668) · [LocalRuntimeHealthEvidenceRecord](../../../apps/web/src/lib/api/client.ts#L703) · [LocalRuntimeRecoveryEvidenceRecord](../../../apps/web/src/lib/api/client.ts#L718) · [LocalRuntimeSupportSummaryRecord](../../../apps/web/src/lib/api/client.ts#L734) · [LocalRuntimeConfigurationEvidenceRecord](../../../apps/web/src/lib/api/client.ts#L750) · [LocalRuntimeSupportBundleRecord](../../../apps/web/src/lib/api/client.ts#L780) · [LocalRuntimeHandoffRunbookRecord](../../../apps/web/src/lib/api/client.ts#L909) · [LocalRuntimeProviderCoverageRecord](../../../apps/web/src/lib/api/client.ts#L970) · [LocalRuntimeDiagnosticReport](../../../apps/web/src/lib/api/client.ts#L991) · [TelegramConnectStartRecord](../../../apps/web/src/lib/api/client.ts#L1010) · [TelegramConnectPollRecord](../../../apps/web/src/lib/api/client.ts#L1024) · [VirtualTeamRecord](../../../apps/web/src/lib/api/client.ts#L1045) · [InspirationItemRecord](../../../apps/web/src/lib/api/client.ts#L1054) · [ContentSourceMonitorRecord](../../../apps/web/src/lib/api/client.ts#L1072) · [ContentSourceMonitorRunRecord](../../../apps/web/src/lib/api/client.ts#L1091) · [GithubTrendingPeriod](../../../apps/web/src/lib/api/client.ts#L1099) · [SocialTrendStatus](../../../apps/web/src/lib/api/client.ts#L1101) · [SocialTrendingItemRecord](../../../apps/web/src/lib/api/client.ts#L1103) · [SocialTrendingRecord](../../../apps/web/src/lib/api/client.ts#L1127) · [GithubTrendingItemRecord](../../../apps/web/src/lib/api/client.ts#L1159) · [GithubTrendingRecord](../../../apps/web/src/lib/api/client.ts#L1178) · [TopicCandidateRecord](../../../apps/web/src/lib/api/client.ts#L1207) · [RecommendationRunRecord](../../../apps/web/src/lib/api/client.ts#L1221) · [TopicRecord](../../../apps/web/src/lib/api/client.ts#L1238) · [TopicEvaluationRecord](../../../apps/web/src/lib/api/client.ts#L1255) · [TopicDraftRecord](../../../apps/web/src/lib/api/client.ts#L1276) · [TopicPerformanceRecord](../../../apps/web/src/lib/api/client.ts#L1293) · [WeeklyReviewRecord](../../../apps/web/src/lib/api/client.ts#L1332) · [DistributionPerformanceRecord](../../../apps/web/src/lib/api/client.ts#L1360) · [DistributionExperimentRecord](../../../apps/web/src/lib/api/client.ts#L1391) · [ContentGoalRecord](../../../apps/web/src/lib/api/client.ts#L1418) · [ContentMixRecord](../../../apps/web/src/lib/api/client.ts#L1420) · [ContentStrategyRecord](../../../apps/web/src/lib/api/client.ts#L1426) · [ContentSeriesRecord](../../../apps/web/src/lib/api/client.ts#L1454) · [ContentPlanItemRecord](../../../apps/web/src/lib/api/client.ts#L1470) · [ContentPlanRecord](../../../apps/web/src/lib/api/client.ts#L1490) · [ContentInventoryRecord](../../../apps/web/src/lib/api/client.ts#L1508) · [ContentProjectRecord](../../../apps/web/src/lib/api/client.ts#L1535) · [AgentWorkIntakeRecord](../../../apps/web/src/lib/api/client.ts#L1568) · [InspirationWorkIntakeRecord](../../../apps/web/src/lib/api/client.ts#L1578) · [ProjectMediaTaskRecord](../../../apps/web/src/lib/api/client.ts#L1587) · [WorkDetailRecord](../../../apps/web/src/lib/api/client.ts#L1595) · [AssetRecord](../../../apps/web/src/lib/api/client.ts#L1635) · [AgentInputAttachmentRecord](../../../apps/web/src/lib/api/client.ts#L1658) · [AiTaskRunRecord](../../../apps/web/src/lib/api/client.ts#L1668) · [AiTaskRunDiagnosticsRecord](../../../apps/web/src/lib/api/client.ts#L1704) · [AiTaskRunRetryRecord](../../../apps/web/src/lib/api/client.ts#L1714) · [AiProviderRecord](../../../apps/web/src/lib/api/client.ts#L1721) · [AiProviderRouteRecord](../../../apps/web/src/lib/api/client.ts#L1740) · [AiProviderReadinessRecord](../../../apps/web/src/lib/api/client.ts#L1753) · [PromptTemplateRecord](../../../apps/web/src/lib/api/client.ts#L1788) · [AiModelCatalogRecord](../../../apps/web/src/lib/api/client.ts#L1797) · [AiConsoleSummaryRecord](../../../apps/web/src/lib/api/client.ts#L1806) · [AiCostLedgerEntryRecord](../../../apps/web/src/lib/api/client.ts#L1820) · [ContentVariantRecord](../../../apps/web/src/lib/api/client.ts#L1837) · [ContentValidationRecord](../../../apps/web/src/lib/api/client.ts#L1858) · [PublishPackageRecord](../../../apps/web/src/lib/api/client.ts#L1869) · [PublishJobRecord](../../../apps/web/src/lib/api/client.ts#L1922) · [PublishMetricSnapshotRecord](../../../apps/web/src/lib/api/client.ts#L1952) · [PublishMetricsSummaryRecord](../../../apps/web/src/lib/api/client.ts#L1970) · [PublishingCalendarRecord](../../../apps/web/src/lib/api/client.ts#L2009) · [PublishingChannelHealthRecord](../../../apps/web/src/lib/api/client.ts#L2022) · [PublishingAdapterCheckRecord](../../../apps/web/src/lib/api/client.ts#L2055) · [PublishingAdapterCheckRunRecord](../../../apps/web/src/lib/api/client.ts#L2071) · [PublishingProviderPreflightRecord](../../../apps/web/src/lib/api/client.ts#L2077) · [PublishingProviderPreflightRunRecord](../../../apps/web/src/lib/api/client.ts#L2149) · [PublishingRealDeliveryReadinessRecord](../../../apps/web/src/lib/api/client.ts#L2154) · [PublishingExternalDeliveryRunRecord](../../../apps/web/src/lib/api/client.ts#L2205) · [PublishJobDiagnosticsRecord](../../../apps/web/src/lib/api/client.ts#L2265) · [ApiOptions](../../../apps/web/src/lib/api/client.ts#L2312) · [WorkReviewRecord](../../../apps/web/src/lib/api/client.ts#L3793) · [ProductionPreflightRecord](../../../apps/web/src/lib/api/client.ts#L3803) · [OfflineHandoffExport](../../../apps/web/src/lib/api/client.ts#L3840) · [ManualHandoffRecord](../../../apps/web/src/lib/api/client.ts#L3850) · [ProductionDefaultRecord](../../../apps/web/src/lib/api/client.ts#L3882) · [QueuePreparationRecord](../../../apps/web/src/lib/api/client.ts#L3883) · [QueueOperationResult](../../../apps/web/src/lib/api/client.ts#L3884) · [BatchSelectionInput](../../../apps/web/src/lib/api/client.ts#L3885) · [BatchSelectionPlan](../../../apps/web/src/lib/api/client.ts#L3886) · [ProductionQueueRow](../../../apps/web/src/lib/api/client.ts#L3887) · [ProductionQueueRecord](../../../apps/web/src/lib/api/client.ts#L3889) · [FeedbackAction](../../../apps/web/src/lib/api/client.ts#L3903) · [FeedbackEvidence](../../../apps/web/src/lib/api/client.ts#L3904) · [FeedbackCandidateRecord](../../../apps/web/src/lib/api/client.ts#L3905) · [FeedbackCandidatesRecord](../../../apps/web/src/lib/api/client.ts#L3906) · [FeedbackReviewRecord](../../../apps/web/src/lib/api/client.ts#L3907)
