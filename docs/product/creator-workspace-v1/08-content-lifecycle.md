# 08 — 内容生命周期与状态规范

状态：产品与交互设计提案，待产品评审；不是已实现或已运行验收的功能说明。日期：2026-11-05。基线：`codex/local-runtime-foundation` / `5b9d917030daa687c1f3e7dee1bf19a590203a32`；开始时工作区干净。依据：Phase 0 文档 00–05。

## 状态原则（LC-01）

五阶段是**界面导航与工作目标**，不是新的数据库状态机。页面stage、ContentProject.status/currentStage、AgentTask.status、Asset.reviewStatus、ContentVariant.status、PublishPackage.status、PublishJob.status和反馈数据分别表达不同事实。禁止增加同名业务模型来支撑阶段名称，也禁止用导航点击直接写状态。

后台真相参考：[02实体与API](02-domain-and-api-map.md)、`packages/db/prisma/schema.prisma`、`apps/api/src/publishing/work-review.ts`、`manual-handoff.ts`、`projects/production-queue-state.ts`。

## 五阶段与现有数据投影

| 产品阶段 | 展示对象 / 现有阶段 | 进入条件 | 就绪/完成事实（非新字段） |
| --- | --- | --- | --- |
| Discover | InspirationItem/Topic来源，brief阶段前的素材上下文 | 已有workspace/project或创建前来源选择 | 用户选择或手动说明来源；自动采集成功不等于事实已核实 |
| Plan | Project.brief、Topic.targetPlatforms、goal/series/plannedFor/hypothesis；currentStage常为brief | 项目可读 | 已确认目标/选题，必需平台和生产输入可用；不将“确认选题”解释成内容审批 |
| Create | script/assets/preview/final与AgentTask/Run/Artifact/Asset | 可读；生产动作另验权限/Runtime/工程 | 当前真实生产完成且产物可访问；这仅解锁Review，不等于批准 |
| Review | 当前final、平台ContentVariant/Version、ContentValidation、review-readiness | 可预览待产出清单 | 当前task终态completed、final按要求批准、全部requiredPlatforms文案批准及校验通过，digest稳定 |
| Publish & Learn | package/release + jobs/metrics/feedback/plan | 可先查看阻塞项；交接需严格包快照 | 发布子状态按全目标证据；Learn按数据/决策/提案分别展示，不因复盘完成替代发布完成 |

Discover/Plan都可能投影为现有brief，Create包含多个现有阶段，Learn无currentStage对应值。因此不批量重写currentStage为新slug，不从它推导发布成功。无显式stage深链时按服务端nextAction/readiness建议定位。

## 工作目标与人工门禁图

```mermaid
flowchart LR
  D[Discover 来源] --> P[Plan 目标与确认]
  P --> C[Create 检查与执行]
  C --> R[Review 当前版本审阅]
  R --> H[Publish & Learn 交接与复盘]
  H --> N[提案预览与人工确认]
  N --> P
  R --> E[修改草稿或生成替代版本]
  E --> C
```

图示是工作路径，非数据库自动转换。只修改平台文案时可保存新ContentVersion后回Review，不必重渲染；修改工程/媒体则必须重新检查、执行和审阅。任何返回或前进箭头都不跳过对应服务端门禁。

## 工作区摘要的展示优先级（LC-02）

这是UI摘要算法，不写入新status：

1. 无权限/已归档→只读或不可访问；归档是覆盖态，非删除历史。
2. 数据未确认/过时→“状态待同步”，冻结危险写入，不用上一次绿灯继续。
3. 当前任务cancel_requested→“取消中”；running/claimed→“生产中”；pending→“等待执行”，Runtime不可用附阻塞原因。
4. failed/interrupted/cancelled且尚无有效替代完成→“生产待处理”；历史final不兜底当前失败attempt。
5. 当前产物可审而审批未完成→“待审阅”；缺文案/缺final给具体blocker，不显示所有content都坏了。
6. 当前review与包满足门禁但平台未完→“待交接”或“部分完成 x/y”；按job显示失败与待办。
7. 所有当前必需平台满足既有release-complete策略→“已记录发布”；说明来源和证据。未实际发出的本地验收不使用此事实状态。
8. 指标/复盘/提案独立附加状态：无指标、待复盘、已记录决策、提案待确认。没有指标不将已发布作品降为失败。

MyProjects、Studio、Home和Queue用同一事实源；render completed永远不能直接显示作品Completed。

## 实体状态与可操作范围（LC-03）

| 实体 | 当前实际状态 | 产品显示/允许动作 | 关键约束 |
| --- | --- | --- | --- |
| ContentProject | planning/generating/editing/reviewing/approved/failed/archived | 解释工作状态，archived只读、允许授权恢复 | 没有published枚举，别补一个客户端假的字段 |
| ContentVariant | draft/editing/ready_for_review/approved | 编辑、保存版本、提交审阅、批准 | approve仅ready_for_review或已approved；新save重置editing |
| Asset（配方final） | pending/approved/rejected等字符串字段 | 当前managed final可approve/reject；显示审阅人/时间/说明 | 已批准不可原位reject改历史；替代产生新Asset；preview不供final审批 |
| AgentTask | pending/claimed/running/cancel_requested/completed/failed/interrupted/cancelled | 排队、运行、请求取消、终态、恢复/重试 | completed需完成协议；cancel_requested不是cancelled；不能前端自行设终态 |
| AgentRun | running/completed/failed/interrupted/cancelled | 展示一次执行和租约/失败细节 | task意图与run执行不同，不用新ProductionRun替代 |
| PublishPackage | 现有draft/ready/archived等 | 草稿阻塞、当前可交接、历史包 | ready也须snapshotCurrent；包状态不是永久授权 |
| PublishJob | scheduled/publishing/published/failed/cancelled | 待交接/交接中/已记录发布/失败/取消 | 原生入口点击不改状态；manual published需URL证据 |
| ProductionQueue聚合 | waiting/running/blocked/review_ready/publish_ready/completed | 根据task/review/package/platform覆盖展示 | 无全目标完成不completed；批次必须逐件满足 |
| FeedbackReview/Decision | 不可变记录及人工action，不是审批枚举 | 查看证据、后续复盘、新提案 | performance review不是内容批准，不能混用组件状态 |

任何“可执行”仍取决于服务端workspace权限与资源版本，UI不能扩大权限。新Studio写操作至少符合既有媒体/审阅的owner/admin/editor/operator范围，viewer只读；通用Agent端点权限较宽是Phase2安全评审点，不借机暴露给viewer写工具。

## 关键转换表（LC-04）

| 触发 | 前置检查 | 持久结果 / 用户反馈 | 冲突或失败 |
| --- | --- | --- | --- |
| 创建作品 | 来源归属、topic/intake schema、当前workspace | 原Topic→Project，显示来源，进入Plan | 非幂等intake响应不明先查询核查，不自动创建第二个 |
| 修改运营字段 | 最新Project+角色 | existing operations更新goal/series/date/hypothesis | 不将Brief/平台字段塞入不支持接口；G-01单独设计 |
| 确认选题 | 内容确认token、series/计划归属 | confirm-production-topic或既有plan confirm | 未confirm不能批量enqueue；确认不是批准文案 |
| 工程检查 | Runtime新鲜/能力/provider/recipe、授权目录、无冲突active task | prepared_project_check任务及fingerprint/checklist/issues | 不完整或输入改动→blocked/stale；再次检查不自动render |
| 启动生产 | 当前project未归档、无active、fresh检查、recipe版本/指纹、用户确认 | AgentTask+input快照+stageMetadata，保存requestKey | 409刷新阻塞；timeout同key核查，不换key重算 |
| 任务完成/交付 | activeRun/lease/completionKey、manifest/bytes校验 | Artifact→Asset，保留root/retry/run/batch/feedback | upload响应丢失恢复交付，不重复计算；旧run不能覆盖 |
| 请求取消 | 当前task可取消、明确原因/confirmation | cancel_requested→服务端确认cancelled | 保留产物；未确认不得让UI认为任务已停 |
| 恢复交付/checkpoint | 真实journal/checkpoint、有效来源task与授权 | 创建关联retry任务并复用保留产物 | 不存在checkpoint拒绝，绝不自动fallback restart |
| restart | 人工确认可能重新执行、原因 | 新task/attempt，指向retry/root，旧记录保留 | 不原地把原任务改pending，不自动后台重算 |
| 保存文案 | base expectedVersionId、未归档、editor权限 | append ContentVersion，更新currentVersionId、status=editing | 409保留我的草稿；非幂等响应不明先核对当前版本 |
| 批准文案/final | 当前version/task、就绪、审阅说明 | 审阅字段/审计；刷新review digest | 替代任务出现或版本改变就拒绝过时审批 |
| 准备包 | requiredPlatforms完整、approved final/文案/校验、reviewDigest、requestKey | packageItems固定当前task/final/variant versions | 不匹配→409；保留旧包但不能当前交接 |
| 准备平台交接 | package ready + snapshotCurrent、target/account/平台覆盖 | per-platform manual PublishJob | 无频道/缺final/旧copy阻断，不半包蒙混 |
| 回填证据 | 该job当前可操作、confirmation、note、published需releaseUrl | 对应job状态和证据、audit | 缺URL不能published；单平台成功不改变另一平台 |
| 导出离线包 | 当前包/审批读取一致、requestKey、文件可读 | 不可变TAR快照+双hash | bytes损坏拒绝；旧导出保留标历史，不能称当前最新 |
| 记录指标/复盘 | eligible jobs、时间窗、source、evidenceDigest、人工决策 | snapshots→不可变FeedbackReview/Decision | 缺指标明确缺失；证据变化需重新核对 |
| 提案→下一轮 | decision lineage、proposal预览、plan confirm | 现有Series/Topic/Project+后续batch | 提案生成不是确认，不自动批量生产 |

## 版本失效与回退矩阵（LC-05）

| 改动 | 保留的历史 | 当前需重做 | 不允许的便利操作 |
| --- | --- | --- | --- |
| 相同正文保存新ContentVersion | 旧版本/批准/包/任务证据 | 新版审阅、validation关联核对、当前包快照 | 文本相同就继承批准 |
| 当前生产启动替代task | 旧final和历史批准/包 | 以新attempt评估，完成后重新审final与包 | 新任务失败时回落旧final继续发 |
| 已准备工程脚本/字幕/资源改变 | 先前fingerprint/检查记录与产物 | 新检查、新生产与新final审批 | 修改磁盘文件但复用旧passed检查 |
| 目标平台/Brief生产语义改变（G-01） | 旧Topic/Project关系、原执行快照 | 契约须重评requiredPlatforms/检查/包，不静默改旧快照 | 只改标签而保留旧发布授权 |
| 仅goal/series/计划日期改变 | 原资产/版本/任务 | 仅重算相关运营投影；若实际影响输入则重新明确意图 | 无差别删除所有产物 |
| 某平台交接失败/重试 | 原job失败、retry/root、release证据 | 按现有retry supersession确定当前job | 删除失败记录或把新job伪装原成功 |
| 后续反馈决策修正 | 原review/decision/evidence | 新review/parent链与新提案 | 覆盖原decision使下游来源不一致 |

“旧审批失效”指其不再满足当前版本发布条件，旧审计不删除、不改写成未发生。脚本/图片/音频修改采用新草稿/新工程/新生产记录；不能在已批准Asset文件上原位覆盖。

## 发布与Learn的完成语义（LC-06）

requiredPlatforms取既有服务端策略，不由前端可见的jobs随意缩小。只有当前有效包、每一必需目标的有效job满足既有完成策略并有证据，才显示发布完成；重试链、取消、历史包和平台重复项均遵守manual-handoff/release helper。取消一个必需平台不能使分母从2自动变1。

无外部发布授权的验收终点是“可交接/包可下载/未完成发布”，不是published。模拟部分成功只用于策略测试或明确隔离测试数据，不给真实作品填假回执。

Learn可阅读“尚未发布/缺少指标”说明；真实复盘候选仍受现有资格策略约束。只有符合窗口、来源、终态证据的指标进入FeedbackReview。决策和提案不反写历史内容状态；确认后生成新项目，通过结构化来源关系进入下一轮。

## 中断和重启恢复（LC-07）

- 关闭浏览器/Copilot不会停止服务端任务；关闭桌面应用可能停止自带Runtime，依既有lease/recovery语义恢复，而不是许诺后台永远运行。
- 重启读取Project/Task/Run/Artifact/Asset/版本/包/job/queue，重新核对readiness。已保存内容可恢复，未保存内存草稿不作崩溃恢复承诺。
- Runtime恢复先交付journal中真实结果；无检查点才由用户决定restart。界面展示“沿用保留产物”或“重新计算”，保留所有task血缘。
- 审批/下载/离线包与备份的持久性依赖数据库和服务器文件同时存在，不能只备份浏览器localStorage。
