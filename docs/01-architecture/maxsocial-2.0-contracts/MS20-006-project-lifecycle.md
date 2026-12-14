# MS20-006 — Project生命周期契约

**状态：设计完成、待评审，未实现。** 依赖001–005；共同规范及INV编号见[总纲](00-unified-domain-contract.md)。现有证据：`ContentProject.status/currentStage/stageMetadata`、`project.service.ts`、`production-queue-state.ts`、`publishing/work-review.ts`、shared work release聚合；旧枚举不改名、不首轮替换。

## 实体关系与真相来源

```mermaid
erDiagram
 ContentProject ||--o{ ProjectRevision : immutable_context
 ContentProject ||--o{ AgentTask : executes
 ContentProject ||--o{ ContentVariant : copy
 ContentProject ||--o{ PublishPackage : frozen_releases
 PublishPackage ||--o{ PublishJob : required_targets
 ContentProject ||--o{ ReviewDecision : exact_subject
 ProjectRevision ||--o{ FileReference : archive_pins
```

ProjectRevision、ReviewDecision、FileReference为拟增；其他为既有。生命周期是项目上下文的服务端派生视图，不再建ProjectStage/ProductionProject表。`generation`仅控制命令CAS；`phase`、`health`、`release.aggregate`各自表达不同事实。

`ProjectContext.lifecycle={phase,health,confirmedRevisionId,phaseReason,blockers[],nextActions[],observedAt}`；blocker为`{code,entityType,entityId?,severity,remediationActionId}`。`nextActions`是当前权限允许的命令提示，不是工作流自动执行授权。`release={packageId?,revisionId?,aggregate,requiredTargets[],targetStates[]}`；历史发布不因新编辑被抹除。

## 生命周期状态机

```mermaid
stateDiagram-v2
 [*] --> captured
 captured --> brief_pending: source and draft persisted
 brief_pending --> planning: current head confirmed
 planning --> producing: authorized task accepted
 planning --> reviewing: manual authored current versions submitted
 producing --> reviewing: required outputs verified
 reviewing --> planning: request change or new confirmed inputs
 reviewing --> release_preparation: exact current approvals
 release_preparation --> ready_to_publish: freeze and preflight
 ready_to_publish --> publishing: explicit release confirm
 publishing --> partially_published: partial required success
 partially_published --> publishing: retry remaining targets
 partially_published --> published: all required success
 publishing --> published: all required success
 published --> learning: record learning activity
 learning --> archived: archive snapshot and pins
 planning --> archived: no active work and explicit archive
 archived --> brief_pending: restore with unconfirmed draft
 archived --> reviewing: restore current review basis
 archived --> published: restore complete evidence basis
```

`blocked|failed`不是新phase枚举：health可为ok/blocked/failed/attention；保存原phase、失败对象和下一步。排队是producing中的Task pending；等待用户为blocker，不强行新增Task enum。未画出的安全命令也服从以下guard，不允许客户端直接patch phase。

### 投影计算和映射

按顺序：archivedAt/status→archived；headRevisionId≠confirmedRevisionId→brief_pending；没有已声明生产/手工编辑计划→planning；当前confirmed revision的有效生产任务未完成→producing；当前输出/文案尚缺有效ReviewDecision→reviewing；有效批准但未有匹配冻结包→release_preparation；包匹配且逐目标预检有效→ready_to_publish；当前release已开始→publishing/partially_published/published；满足published且有复盘行为→learning。

若有旧revision的活动任务/平台job，必须另外展示`activeHistoricalWork`并阻止不兼容的新启动；不能因为主phase变brief_pending就隐藏旧任务或遗失证据。新草稿不修改旧frozen包；旧任务证据回填仍可进行，但不自动满足新revision发布完成。

| 旧持久值 | 新展示/guard | 兼容限制 |
| --- | --- | --- |
| planning/currentStage=brief | brief_pending或planning | 依据确认快照，不能凭字符串认定Brief已确认 |
| generating、editing | producing / planning / reviewing | 看当前任务及版本，不把editing恒映射成生产完成 |
| reviewing、approved | reviewing / release_preparation | approved旧字段不是新确切版本批准的充分证据 |
| failed | 原phase+health=failed | 提示失败任务，显式retry，不抹历史产物 |
| archived | archived | 快照存在且所引用字节可用性另列；缺字节不假恢复成功 |
| stageMetadata published等 | 根据包/目标/有效证据重算 | 不信任孤立JSON标记 |

### 关键guard与原子性

- confirm：P04锁project，必须head revision/digest未变，记录确认人/决策、更新confirmed指针与generation；只使依赖改变的当前输出/审批变为不适用于新候选，不删决定。
- start production：T01必须当前head已确认、planDigest相符、grant有效、同project无不兼容活动生产、prepared check有效、Runtime就绪；同requestKey同payload仅一个Task。
- enter reviewing：Task completed且必需role都有服务端verified FileVersion；仅执行器退出0不足够。
- ready_to_publish：R02冻结确定版本、审核、平台/账号集合和rights/preflight摘要；预检过期/账号断开时health=blocked，不自动发送。
- publishing/success：每个平台独立PublishJob，不阻塞其他合法目标。requiredTargets随冻结包固定，不能通过取消失败目标把分母删掉；取消/移除目标必须新revision/新freeze并显式确认。空目标、全取消、仅部分成功均非published；manual evidence标记operator_reported，不伪称provider_verified。
- reopen：P05 `reopen`创建新draft revision引用旧源/文件，不恢复旧task为pending，不改已发布事实；已经发出的release不可回滚成“未发”。
- archive：A01事务内拒绝活动Task/发布job，固定archive kind ProjectRevision与FileReference pins、当前release digest；归档不清理文件、不撤销平台帖子。
- restore：A02解除逻辑归档，核验pins/可用性并重算phase，缺文件返回blocker/部分恢复说明而非published成功；不得启动渲染或外发。

## 接口契约

引用总表 **P01/P05/R02/A01/A02**，现有单件/队列/归档接口将经同一命令服务适配。

```json
{
  "command": "reopen",
  "reason": "调整角度，保留上一版发布记录",
  "expectedGeneration": 12,
  "expectedContextDigest": "sha256-current-context"
}
```

P05 command只允许`reopen|mark_learning|submit_for_review`；confirm/start/archive/review/release各走专用API，不提供“mark_published”捷径。成功返回`{projectId,generation,lifecycle,release,headRevisionId,confirmedRevisionId}`；R02返回固定packageId/snapshotDigest/frozenAt，无send副作用。

冻结包扩展现有PublishPackage.packageItems记录contractVersion/revisionId/targetSet/精确copy和files/decision IDs/hash；frozenAt之后不原位refresh，旧创建/更新接口若命中managed-v2冻结包必须返回PACKAGE_FROZEN并要求新包。无第二张ReleasePackage表。

## 权限、异常、兼容

read继承workspace；编辑/确认/归档O/A/E/P，发布发送或published证据回填O/A/P，Runtime不能推进human decision。权限由服务端重验，UI禁用不是门禁。旧人工发布接口允许E的历史行为对legacy记录保留；managed-v2采用更严矩阵，不能经旧路径绕过。

409 CONTEXT_CONFLICT保留用户草稿，409 TRANSITION_BLOCKED带可见blockers；423 REFERENCE_PINNED用于不合法归档清理/删除；503 STORAGE_UNAVAILABLE不重写原archive。两个并发archive/restore通过generation和CommandReceipt收敛到一个结果。取消失败平台不算成功，发布结果未知时保留unknown/provider-check-needed，不重发。

旧status/stageMetadata用于兼容读取与投影，投影与v2命令同事务更新；新客户端不得直接patch旧字段。legacy无确认/版本证据返回migration_pending，旧作品保持可读，不能自动赋予新批准。

## 验收标准（待实现测试）

- **AC006-01**：相同任务completed但缺final上传，phase不能进入review-ready；失败终态不能发布完成。
- **AC006-02**：YouTube成功、TikTok失败/缺证据/取消时只显示partial；改变分母需新确认快照。
- **AC006-03**：新draft或confirmed revision不抹历史发布；旧活动任务仍显示并阻止冲突启动。
- **AC006-04**：archive拒绝活动任务；restore缺字节有blocker且不启动任务。
- **AC006-05**：并发确认/冻结返回一个成功及一个CAS冲突或同key同结果；旧API无法改v2 frozen包。
- **AC006-06**：Web与Desktop同project、generation、phase与release digest一致；接口不得把Demo状态当数据。

交叉约束：007定义revision/source输入，010提供审批及任务事实，008保护archive/release pins，009/011定义启动授权，012对legacy状态只建立可证明映射。

submit_for_review只声明手工当前copy/FileVersion准备进入人工审阅，必须当前head已确认、subject版本齐全、bytes verified；不生成Task、不批准、不改变frozen包。使用P05同样generation/contextDigest检查。
