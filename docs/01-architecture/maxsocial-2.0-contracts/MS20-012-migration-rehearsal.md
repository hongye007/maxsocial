# MS20-012 — 增量迁移、演练与回滚契约

**状态：仅设计和演练方案，未执行。** 依赖006–011；基线ac6a122d，54个Prisma模型/44迁移保持原样。没有生成或运行SQL，没有连接数据库、拷贝业务文件、启动恢复环境。

## 映射关系与迁移状态机

```mermaid
flowchart LR
 Old[现有Prisma / managed files / input files / audit] --> Inventory[只读清点与证据分级]
 Inventory --> Backup[一致性备份和新环境还原验证]
 Backup --> Expand[新增记录和可空字段 / 保留旧接口]
 Expand --> Backfill[幂等映射 old IDs to versions refs]
 Backfill --> Verify[影子读取 对账 权限与hash]
 Verify --> Switch[逐项目managed-v2原子切换]
 Switch --> Observe[回归和可回退窗口]
 Observe --> Contract[后续评审才考虑收缩]
 Verify --> Quarantine[异常隔离不猜测]
 Switch --> Rollback[停止新写 回退受控读路径]
```

```mermaid
erDiagram
 MigrationPlan ||--o{ MappingEntry : planned_not_table
 MappingEntry }o--|| LegacyEntity : sourceId_digest
 MappingEntry }o--|| DomainRecord : targetId_digest
 MigrationReport ||--o{ Reconciliation : counts_hashes_pins
 BackupManifest ||--o{ StorageObject : retained_bytes
 ProjectRevision ||--o{ FileReference : archive_manifest
```

MigrationPlan/MappingEntry/Report不是新增业务模型；演练文件记录checkpoint和旧ID→新ID。线上幂等依靠目标实体的legacy origin唯一键、CommandReceipt和事务；不能只依赖操作者本机映射CSV防重复。

## 统一迁移映射表

| 现有源 | 目标/增量载体 | 回填和校验规则 | 不能做的自动推断 |
| --- | --- | --- | --- |
| Workspace/User/Membership | 原ID不变 | 相同workspace角色、disabled状态与认证边界 | 不把viewer提升为编辑者 |
| Topic | 保留原topicId关系 | 原title/sourceURL/targetPlatforms保留；不因“新版无Topics页”删表 | 不删除来源/历史候选 |
| InspirationItem、Topic.sourceUrl、Project.stageMetadata.inspirationItemId | ProjectSource N | 有明确ID按实际源快照；唯一(projectId,legacyOriginKey,snapshotDigest)，同域验证；时间未知null | 不按相似标题匹配或伪造采集指标 |
| ContentProject.brief/stageMetadata/运营字段 | ProjectRevision N；Project X generation/headRevisionId/confirmedRevisionId | 原brief变legacy draft revision并记录原值hash；原status/stage不覆盖 | 非空brief≠已确认；不存在的决策不补成人工已批准 |
| AgentConversation、messages、Project.stageMetadata.conversationId | 原Conversation X projectId；Message X clientMessageId | 只在唯一明确归属时绑定；多项目/模糊关系只建来源snapshot待确认 | 不复制provider thread到多个项目，不搬走旧消息 |
| AgentTask/Run/Event | 原模型和所有root/retry/run IDs保留；Event X clientKey | input/result原文不改，legacy版本标记；新task才冻结contractV2；old event不造clientKey | 不把interrupted转pending/已成功，不自动重跑 |
| AgentArtifact managed bytes | StorageObject + File/FileVersion + FileReference N | 以workspace/artifact ID建立唯一origin映射，stream校验sha/size，原key可原位适配；Asset对同artifact复用 | file://或storageUrl有值≠字节已托管 |
| Asset | 原Asset保留，连接FileReference(asset_binding/project) | agentArtifactId一致先复用映射，source/role/recipe/review原值保留；无hash可只读探测后登记verified | 不默认unclassified变final_video；不为多项目copy字节 |
| server-inputs的Asset(source=agent_input) | 独立StorageObject后端/导入适配 | 私有根检查、字节hash/大小、权限、原source保留；纳入新版备份 | 原备份未含input字节不能说已恢复完整 |
| Runtime本机目录/未上传成果 | local_only availability descriptor | 只记录可证明存在和owner/device/grant，不把path暴露Web；有授权后才导入 | 不把用户全磁盘扫描或未上传目录当server files |
| ContentVariant/ContentVersion | 原ID不变；可在文件视图提供copy资源引用 | 文案title/body canonical hash，currentVersionId原关系；不另拷一份会漂移正文 | 不用ContentVersion取代Project Brief revision |
| Asset/Variant审批字段与AuditEvent | ReviewDecision N或legacy_attestation只读视图 | actor/time/subject版本/hash/dependencies齐全才可映射可信旧决定；缺任一项保留历史状态但v2 eligibility=pending_reconfirmation | 不能默认approve新FileVersion，不捏造旧审核者/事实 |
| Skill + VirtualTeamRoleSkill + 本机SKILL | 保留Skill/role；SkillVersion N | mutable内容冻结为untrusted/data_only；builtin manifest从固定registry及脚本hash产生；旧input.skillBundle保持 | 安装存在≠trusted可执行；不强制新建VirtualTeam |
| PromptTemplate | 原workspace/key/version保留 | SkillVersion可引用prompt exact版本；不转换视觉模板 | 不把prompt版本当完整生产权限 |
| typed productionRecipes | builtin SkillVersion + Template/TemplateVersion N | recipe ID/version/builder/validator hash/template v2不变；每workspace只镜像身份，canonical builtin digest一致 | 不替换旧执行器或创建第二ProductionRun表 |
| ProductionDefault/Batch/BatchItem | 原模型/修订/输入快照保留 | defaults向新selection提供初值；新batch items补contract pins，旧item不改历史 | 不升级历史任务到最新Template、不重排已执行批次 |
| PublishPackage/Job | 原ID保留；Package X contractVersion/frozenAt/snapshotDigest | 旧packageItems原样；可证明版本/批准/字节完整后建立冻结兼容快照；新freeze用新包，不原位refresh | 缺少平台、失败或全取消不能补published |
| 离线导出AuditEvent + handoff.tar | 原export ID和包hash保留 + 系统FileReference pins | 清单逐件核对与archive refs对账；导出索引不能随日志清理丢失；下轮backup纳入 | tar存在≠完整校验或发布授权 |
| project/package archivedAt | ProjectRevision(kind=archive)+FileReference pin | 先构建可证明manifest；不改变旧归档/发布证据；byte缺失标incomplete | 不自动解归档、重渲染或删除历史包 |
| PublishMetricSnapshot/FeedbackReview/Decision/ContentPlan | 原ID和冻结来源保留 | 发布包/Project映射连贯，指标时间与人工决策provenance不改 | 模拟回执不转为provider-verified |
| Channel/Credentials/SystemSettings | 保留密文/脱敏机制 | 原channel/account target、外发开关默认关闭；新grant policy单独评审 | 不迁移时打开真实外发、不把凭据复制进file snapshot |

### 新记录与字段预算（设计）

新增13种记录见总纲：ProjectRevision、ProjectSource、File、Folder、StorageObject、FileVersion、FileReference、SkillVersion、Template、TemplateVersion、ReviewDecision、CapabilityGrant、CommandReceipt。

既有增量字段：ContentProject.generation/headRevisionId/confirmedRevisionId；AgentConversation.projectId；AgentConversationMessage.clientMessageId；AgentEvent.clientKey；PublishPackage.contractVersion/frozenAt/snapshotDigest。archiveRevisionId/primaryConversationId及migration provenance沿既有受控metadata保存。AgentTask X projectRevisionId/capabilityGrantId/inputDigest为nullable FK/摘要列，与input.contractV2一致；Task input.contractV2、Run/Artifact metadata扩展，不另建Run/Event/Checkpoint表。

FK必须验证同workspace，推荐复合唯一(workspaceId,id)+复合FK；闭集多态FileReference/ReviewDecision以CHECK exactly-one owner/subject + FK约束保证，不依赖JSON字符串。ProjectRevision.sourceIds为JSON快照数组，不能声称普通FK可约束数组：设计deferred constraint trigger校验同project/workspace，ProjectSource禁止日常hard-delete；不额外创建第二套Source实体。新增Legacy origin映射键采用目标字段/唯一约束（例如FileVersion `(workspaceId,legacyArtifactId)`、ProjectSource legacyOriginKey、ProjectRevision legacyOriginKey），正式DDL由实施任务产生并评审，不在本轮写Prisma。API前置验证不替代约束，partial/null唯一要设计真实索引。

## 演练接口与计划结构（M01，设计文档，不是已提供CLI）

```json
{
  "schema":"ms20.migration-plan.v1",
  "sourceCommit":"ac6a122d",
  "sourceSchemaDigest":"sha256-from-readonly-inventory",
  "targetContractDigest":"sha256-contract-bundle",
  "phase":"inventory",
  "scope":{"workspaceIds":["isolated-test-workspace"],"allowExternalDelivery":false},
  "backup":{"manifestDigest":"trusted-checksum","restoreTarget":"new-empty-isolated-environment"},
  "reconciliation":{"requireExactIds":true,"hashEveryReferencedObject":true,"rejectBrokenPins":true}
}
```

拟定操作plan/rehearse/reconcile/cutover/rollback，只作为下一阶段工具需求，不给“运行即可”的实际迁移命令。输出`{inputDigests,countsByModel,countsByWorkspace,legacyToNewMapDigest,bytesVerified,missingBytes,unknownApprovals,brokenRefs,quarantined,externalDeliveryEnabled:false,rollbackPoint}`；任何不确定项不能被归到success总数。

## 分阶段演练步骤与准入/准出

1. **只读Inventory**：记录源码/schema/迁移列表摘要、所有域行数、status/approval分布、全部托管/输入/离线引用字节清单与hash、运行中任务/发布未知结果。输出含不完整项，不读取秘密plaintext、不抓取外部源。准出为100%源ID可追踪，缺失项明确隔离。
2. **一致性Backup与Restore演练**：复用operations/backup的snapshot锁/pg_dump及trusted manifest，**先设计并实现input bytes等覆盖扩展后**才声称新版backup完整。还原到新空库+新目录，关闭所有external send、模型/付费生成、worker发送调度，不复用原卷/原路径。旧工具只支持旧schema时以旧工具验证原备份，再以新工具在隔离副本演练expand；不能拿新schema hash直接骗过旧恢复校验。
3. **Expand**：仅新增记录/nullable字段/安全索引，保留旧表/ID/enum。演练Schema与代码兼容矩阵：旧app读旧对象，新app shadow读新对象；不让旧binary写managed-v2。迁移期间活动Task先收敛到安全边界或等待，不kill重跑；严禁live external send。
4. **Backfill**：分workspace可恢复批次，锁/映射key/收据保证重复执行不重复Version/Ref。从copy/source/task/artifact关联确定映射；未知批准/缺字节进入quarantine。物理字节优先原位映射，不移动现有根。新pin建立完成前禁止任何GC。
5. **Shadow verify**：旧读与新读在同快照比较Project/Task/RootRetry/版本/审批/包/下载；counts和hash全量对账，同项目current版本与scope一致。不能只比较总行数或source URL字符串。检查workspace隔离、无secret泄漏、null FK、多态owner约束和共享字节闭包。
6. **切换演练**：按project在维护写窗口短事务更新managed-v2标识、revision指针、generation和路由adapter策略；该project所有新旧写接口同刻使用新命令服务。一次只一个写权威，不长期双写批准状态。API仍读旧ID，旧客户端无新必需字段则UPGRADE_REQUIRED。
7. **失败/回滚演练**：验证下表，回滚后旧作品/离线包仍可下载，新增v2记录保留只读。未经过证据核对不能删新数据“回到干净”。
8. **收缩阶段**：至少经过一次完整独立恢复和VS01/P0/P1回归、旧引用/客户端已退役审查后另行批准；本阶段禁止drop/rename、历史migration改写、自动删除原字节。

### 回滚矩阵

| 失败时点 | 回滚动作设计 | 必须保留 |
| --- | --- | --- |
| Expand前 | 停止、保留Inventory，原环境不动 | 源库/文件与备份 |
| Expand/Backfill中 | 停映射worker，旧read/write仍权威；不用删新增表恢复服务 | 完整映射、失败日志、quarantine、原ID |
| Shadow不一致 | 不切换，修映射再幂等重跑 | 差异样本与字节hash |
| 已切managed-v2但尚无新v2写 | 阻止命令后原子回退project标志/读adapter，确认generation | 新记录只读及旧投影 |
| 已有新v2写/审批/frozen包 | 先冻结新写；旧binary不能表达新version/pins时仅回退到兼容读模式或修复前进；必要时独立恢复副本并对账增量，不覆盖原库 | 新决定、任务、文件、冻结包和安全事件；不把新批准映射成宽泛旧批准 |
| 真实发布结果未知（将来） | 保留job/idempotency/external evidence，人工核对，不发补偿删除/重发 | 已发表事实和unknown状态 |

## 权限、异常和验收

只允许经授权O/A运维角色发起迁移演练；运行账号最小DB/存储权限且不含发布凭据；工具不能从Web任意操作路径/URL。MIGRATION_DRIFT409、BACKUP_INCOMPLETE409、INTEGRITY_ERROR422、REFERENCE_PINNED423等立即停止当前phase，保留可恢复记录，不把quarantine计为已迁移成功。

- **AC012-01**：空隔离环境演练重复backfill两次，目标ID/ref不重复，源历史ID与task血缘不变。
- **AC012-02**：两项目共享文件、新版本审批、旧包/归档/备份pin完整；独立restore后hash及权限一致。
- **AC012-03**：缺input/Artifact字节、模糊conversation、多源误归属、无审批证明均隔离，不猜测补全。
- **AC012-04**：模拟DB/字节/manifest损坏、迁移中断、切换后CAS冲突，按回滚矩阵收敛且不覆盖源库。
- **AC012-05**：managed-v2的旧approve/update/delete/task API不能绕过新门禁，legacy读取保持兼容。
- **AC012-06**：运行中/未知执行任务不被重排，原lease/重试链和离线包hash保留；外部发送和付费调用总数0。
- **AC012-07**：完整覆盖Input→Organize→Store→Version→Review→Release→Archive→Restore，量化所有缺口，不用总数一致替代引用闭包验证。

所有AC为下一阶段演练/实现验收规格，本轮只验证设计一致性，没有执行迁移或还原。
