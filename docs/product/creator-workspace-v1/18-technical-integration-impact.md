# 18 — 技术接入影响与约束

日期：2026-11-05。基线：`8752e0c431ac44009b7f1583a5b86cac3553c95c`。状态：Phase 1.5 产品探索，待评审；非正式业务实现。以本轮统一任务书为准，旧00–11及历史原型只作证据，不覆盖。

## 实体核查

| 概念 | 当前真实对应 | 不能误判 |
| --- | --- | --- |
| ContentProject | 独立Prisma模型，topicId必需，brief字符串、currentStage/stageMetadata | 可继续作为唯一项目，不另起入口项目体系 |
| ProjectStage | currentStage字符串+聚合checklist，无独立表 | 五阶段UI投影，不新增重复状态机 |
| ContentArtifact | AgentArtifact+Asset，AiTaskRun.output+ContentVersion文本 | 没有同名通用Artifact表，不盲增一套 |
| Asset / AssetVersion | Asset存在；通用AssetVersion不存在 | 文本ContentVersion，二进制新任务/新Asset；先适配角色/版本关系 |
| AgentConversation | 存在，workspace/agentId，task可带projectId+conversationId | 无直接project FK，不能凭同Agent猜关联 |
| AgentTask / ProductionJob | AgentTask/Run及ProductionBatch/Item存在；ProductionJob不是现有表 | 统一任务中心是投影，AiTaskRun/发布job不强塞新表 |
| PublishPackage / PublishJob | 存在，快照+独立平台job | 不能改完成语义或丢重试血缘 |
| DiscoveryOpportunity | 无同名模型；TopicCandidate/RecommendationRun/Trend/sourceMonitor相关 | 定时/事件research并未因此实现 |
| InspirationItem | 存在，sourceUrl/category/tags等 | 没有完整多源关系、Inbox回收/归档状态契约 |
| CreationSession | 无独立模型，AgentConversation可复用讨论部分 | 会话不等于创作整理状态或转换事务 |
| ContentBrief | Project.brief字符串，不是结构化版本实体 | ContentVersion只覆盖平台文案，不自动覆盖整个Brief |

## 本轮G编号（以本任务书为准）

旧06–11的G-04=资产库、G-05=分页、G-06=素材准备，与本轮编号不同。旧文档不改；本轮记录写“Redesign G-xx”，不要混淆。

| 编号 | 本轮问题 | 接入建议 / 必须验证 |
| --- | --- | --- |
| G-01 | 项目内容编辑/保存 | 复用ContentVersion与精确mutation，补Brief/平台/来源更新并发预期；明确保存成功、旧审批/包失效与未知结果恢复 |
| G-02 | Conversation↔Project | 先按明确task/intake关系兼容旧数据；定义主会话/多会话/跨阶段上下文，必要时增量relation而非重建聊天 |
| G-03 | Tool执行↔Artifact应用 | 统一typed action/result envelope：workspace/project/sourceTask/artifact/baseVersion/confirmedIntent；server权限+版本校验；撤销为新revision，不覆盖旧内容 |
| G-04 | Opportunity↔Inbox来源 | 复用RecommendationRun/TopicCandidate/InspirationItem能力，补run/trigger/source-edge与去重键；新定时/事件研究需预算、频率、幂等、安全抓取和通知 |
| G-05 | Session→Project | 多源快照、sourceRevision、用户确认及幂等转换；扩展Topic→Project事务，保留链接/讨论/上传身份，失败不半建项目 |
| G-06 | Brief修订/确认→项目 | 定义14字段JSON契约、revision/baseRevision、confirm actor/time/source digest及Project引用；先ADR评估metadata vs revision表，不预设重复模型 |

另保留旧问题：全局资产安全上传/复用、长历史分页、已准备工程以外的自动素材生产。它们不被新编号悄悄消失，仍是Phase2/后续切片约束。

## 能力接入矩阵

现有intake/work-detail/preflight/preparation-checks/media-task、saveVersion/review-readiness/createPackage/manual-handoff、queue/defaults/recovery、metrics/feedback可复用。SourceMonitor manual_run_once仅生成灵感文本，不做外部搜索；Scheduled/Trend触发研究需要受控新编排，不借worker通知scheduler冒充完整研究引擎。

统一Queue是AiTaskRun/AgentTask/批量/发布准备的展示适配，原状态各自权威。UI queued映射pending，waiting_approval为聚合就绪/批准阻塞，不把它写AgentTask.status。activeRun/lease、requestKey/completionKey、root/retry/sourceArtifactId继续保留。

新原型Session/Brief/Opportunity类型不是migration草稿，Demo权限和恢复不等于真实服务端隔离/持久化。

## 不可破坏的能力

Workspace/RBAC、当前version/task/digest审批、preview/final区分、旧包失效、全平台覆盖、部分成功不整体完成、租约fencing/中断交付/取消/幂等重试、managed bytes/hash、离线包/DB+文件还原与审计通知。新Canvas切模式只切投影；主Agent不得绕过专用recipe/production接口。

## 冲突与替代方案

- 多模式编辑远超现有HyperFrames配方：先只读媒体/参数与非破坏性变体任务，逐种接provider；不造全视频编辑器或全AssetVersion表先行。
- 长期项目上下文超最近8条×2000字符：先可核对的项目摘要/选中资源与版本；再评估检索，不直接承诺全历史记忆。
- 自动研究与成本风险：先run-once、显式范围、频率/预算/结果上限和去重，再受控scheduler；默认不自动建Project/发布。
- 任意URL与文件会引入SSRF、抓取授权、恶意文档/提示注入：隔离提取、内容视为资料、allowlist工具、存储权限与文件验证；不是浏览器直接把外链发送到生产Agent。
- 旧记录多源信息缺失：展示unknown/legacy，不迁移出虚构来源。

本轮不实施生产契约、Schema/API/Runtime/配置。必要新增项以ADR+兼容读写+验收单独提交后续评审。
