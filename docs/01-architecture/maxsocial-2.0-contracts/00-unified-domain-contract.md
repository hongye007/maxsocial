# MaxSocial 2.0 核心领域契约总纲

版本：`ms20-domain.v1`（draft）；日期：2026-11-05（Asia/Shanghai）。设计输入：`codex/maxsocial-2.0-blueprint@ac6a122d9640dc885854c83ad157faf709f2cddc`，fetch后与远端一致。本文及七项契约均为**待评审设计，未实现**；existing只表示基线已有模型/端点，不表示新增语义已经生效。本轮不修改Prisma、API、Runtime、Electron或配置，不运行生成、迁移、部署或发布。

## 共同决策与真相边界

1. 仍是ContentProject唯一作品；Topic、AgentProfile/Conversation/Task/Run/Event/Artifact、Asset、ContentVariant/Version、PublishPackage/Job全部保留。逻辑Task Engine、File System、Review Engine是现有服务内责任边界，不强制新微服务或第二套调度器。
2. 用一个新增 **ProjectRevision** 表示不可变Brief/来源选择/Skill配置/决策快照，不再单独建ContentBrief、CreationSession、ProjectStage表。对话直接复用AgentConversation，建议暂存在AgentEvent结构化metadata；用户应用才写ProjectRevision。
3. 文件稳定身份、物理字节、不可变版本、使用引用分别为File、StorageObject、FileVersion、FileReference；Folder只逻辑组织。Artifact继续用AgentArtifact，Asset作为素材语义保留，不新建RenderOutput或第二Artifact表。
4. Skill复用现有身份，增量SkillVersion、Template/TemplateVersion；ProductionDefault仍为默认配置，Task.input冻结最终pin。内置recipe的执行器、hash与协议继续使用；不要求VirtualTeam或新的Agent管理UI。
5. ReviewDecision追加精确版本决定；Asset.reviewStatus、Variant.status只作兼容投影，不能成为v2授权旁路。ReleasePackage是冻结的PublishPackage视图，不另建ReleasePackage表。ArchiveRecord是archive类型ProjectRevision+引用pin，不另建同名表。
6. Cloud与Desktop同一领域ID和服务端权限。Runtime临时目录、桌面cache/transfer journal不是另一份项目真相；字节未托管不等于已上传或可发布。

## 统一ERD（全图为设计；E=既有，N=拟增，X=既有字段增量）

```mermaid
erDiagram
 Workspace ||--o{ ContentProject : scopes
 Topic ||--o{ ContentProject : retained
 ContentProject ||--o{ ProjectRevision : revisions_N
 ContentProject ||--o{ ProjectSource : lineage_N
 ProjectRevision }o--o{ ProjectSource : sourceIds_snapshot
 InspirationItem o|--o{ ProjectSource : origin_E_to_N
 ContentProject o|--o{ AgentConversation : projectId_X
 AgentConversation ||--o{ AgentConversationMessage : messages_E
 ContentProject ||--o{ AgentTask : production_E
 AgentConversation o|--o{ AgentTask : context_E
 AgentTask ||--o{ AgentRun : attempts_E
 AgentTask ||--o{ AgentEvent : events_E
 AgentTask ||--o{ AgentArtifact : outputs_E
 AgentArtifact o|--o| Asset : material_E
 AgentArtifact o|--o| FileVersion : output_mapping_N
 Asset o|--o{ FileReference : library_binding_N
 Workspace ||--o{ File : files_N
 Folder o|--o{ FileReference : organizes_N
 File ||--o{ FileVersion : immutable_N
 StorageObject ||--o{ FileVersion : bytes_N
 File ||--o{ FileReference : usage_N
 FileVersion o|--o{ FileReference : pin_N
 ContentProject o|--o{ FileReference : project_scope_N
 PublishPackage o|--o{ FileReference : release_pin_N
 ProjectRevision o|--o{ FileReference : archive_pin_N
 Skill ||--o{ SkillVersion : immutable_N
 Skill ||--o{ Template : approaches_N
 Template ||--o{ TemplateVersion : immutable_N
 SkillVersion ||--o{ TemplateVersion : compatible_N
 ProjectRevision }o--o| SkillVersion : pins
 ProjectRevision }o--o| TemplateVersion : pins
 CapabilityGrant }o--|| ContentProject : authorizes_N
 CapabilityGrant }o--|| AgentRuntime : binds_N
 AgentTask }o--o| CapabilityGrant : input_pin_N
 ReviewDecision }o--o| FileVersion : subject_N
 ReviewDecision }o--o| ContentVersion : subject_N
 ContentProject ||--o{ ContentVariant : copy_E
 ContentVariant ||--o{ ContentVersion : copy_versions_E
 ContentProject ||--o{ PublishPackage : release_E
 PublishPackage ||--o{ PublishJob : per_target_E
 Workspace ||--o{ CommandReceipt : idempotency_N
```

ERD中ProjectRevision→sourceIds/Skill pin为不可变引用快照，物理设计用同workspace FK/约束验证；sourceIds快照数组使用同事务验证+deferred约束触发器，不伪称JSON数组有普通FK；不能把Mermaid的关系线当已存在Prisma关系。完整字段与约束分属007/008/009/010，迁移映射见012。`CommandReceipt`是幂等收据，不是业务Task或新消息队列。

## 实体/存储决策总表

| 领域概念 | 选定承载（设计） | 增量原因与限制 |
| --- | --- | --- |
| Project/lifecycle | ContentProject + generation/headRevisionId/confirmedRevisionId | 状态仍由现有项目、任务、审批、目标任务派生；禁止可任意写stage |
| Brief/decision/archive snapshot | ProjectRevision N | 内容版本属于平台文案，不能复用成Brief；archive是同一revision的kind，不增ArchiveRecord表 |
| Source/collection handoff | ProjectSource N + revision.sourceIds | 原始InspirationItem复用；集合管理不在本阶段建新系统，入口接收展开后的源ID |
| Conversation | AgentConversation.projectId X | 一对话至多绑定一项目，既有全局对话导入显式消息片段，不跨项目共享provider thread |
| Files | File/Folder/StorageObject/FileVersion/FileReference N | 各自负责身份/组织/字节/版本/引用；不是五套Asset；Asset/Artifact旧ID映射保留 |
| Skill/Template | Skill E + SkillVersion/Template/TemplateVersion N | 现有Skill是可变文字；PromptTemplate继续提示词版本，不冒充视觉模板 |
| Task/Run/Event/Checkpoint | AgentTask/Run/Event E；Task.projectRevisionId/capabilityGrantId/inputDigest nullable增量及input/result/metadata扩展 | checkpoint继续Runtime journal和result描述，不新建另一执行引擎 |
| Review/Approval | ReviewDecision N + 旧审批字段投影 | 追加决定精确锚定version/digest，不能用一个可变Asset状态代表多版本批准 |
| Execution/file grants | CapabilityGrant N | 可撤销、限项目/runtime/plan/操作/时效；本机目录handle另由main保管 |
| Release/export/archive | PublishPackage/Job E，freeze snapshot X；audit/offline bytes E | frozen package不可原位更新；导出/归档引用固定版本，禁止重复发布模型 |
| Idempotent commands | CommandReceipt N | 给多源创建、版本提交、批准/删除/授权等非Task命令提供持久唯一约束 |

共13种拟增记录。评审可调整物理表合并，但必须维持这些约束；本轮无迁移SQL。不要为了概念齐全再加AgentOrchestrator、FileTask、ContentBrief、ReleasePackage或ArchiveRecord重复表。

## 全局不变量（七契约共同引用）

| ID | 必须成立 |
| --- | --- |
| INV-01 | 所有对象/引用/命令按workspace隔离；跨workspace ID返回404且不泄露存在性 |
| INV-02 | ProjectSource、ProjectRevision、FileVersion、已发布Skill/Template版本、ReviewDecision和frozen release snapshot不可原位改内容 |
| INV-03 | 用户保存/应用和确认分开；AI只能提出建议/产物，不能以assistant角色批准或发布 |
| INV-04 | task.input绑定confirmed revision、源快照、FileVersion、Skill/Template、参数和授权摘要；运行后不改输入，改输入必须新任务 |
| INV-05 | 所有任务/产物变更服从run fence和lease；未知执行边界不自动重跑，重试保留父/根/产物血缘 |
| INV-06 | 批准作用确切subject版本+contentDigest+dependencyDigest；换版本/关键输入后不自动继承，历史决定仍在 |
| INV-07 | 当前有效发布需每目标都有已冻结包快照、有效批准和独立证据；部分成功、全失败或全取消不是整体成功 |
| INV-08 | 删除引用不删字节；GC必须在同一锁定检查下证明无活跃/历史发布/归档/备份/运行pin，保留期满足，且可重试 |
| INV-09 | Web从不提交任意本机路径；Desktop/Runtime目录由本机授权handle解析并复核，导入Skill不等于执行授权 |
| INV-10 | metadata/bytes可用性与task完成、审批、发布各自独立；checksum错或字节缺失不得伪装完整成果 |
| INV-11 | 幂等重放先重验当前权限，再返回原资源身份；同key异payload冲突，不能以重试绕过撤销 |
| INV-12 | 所有兼容写入口对已managed-v2对象走同一命令/审批门禁；不能新旧两个真相或以旧API绕过新授权 |

## 共同命令与一致性协议

HTTP新增命令统一以`/workspaces/:w`定域；既有路径保持原样（表中:w/:p仅参数缩写）。`X-MaxSocial-Contract: ms20-domain.v1`为拟定opt-in，不要求旧客户端发送。HTTP JSON只允许契约字段，未知字段400；限制请求大小与数组上限，秘密/绝对本地路径不得进入响应或审计。

- `Idempotency-Key`必需用于新写命令、二进制upload意图、版本提交、审批、授权、冻结、导出/删除；安全域为workspace+actor(subject user/runtime)+operation+key。长度16–128，服务端对规范化payload算SHA-256。
- CommandReceipt字段：id/workspaceId/subjectId/operation/key/requestDigest/status/resourceIds/resultDigest/createdAt/updatedAt。唯一上述四元组；状态accepted/completed/rejected；同事务写业务/收据/audit，业务事务失败则收据不制造成功。耗时操作202附operation资源，不占数据库事务等待渲染。task现有requestKey/claimKey/clientKey/completionKey约束仍有效，不改成两个执行队列。
- 项目控制命令带`expectedGeneration`，在项目行锁内比较并递增`generation`；`headRevisionId`是内容快照，不等于generation。任务进度不逐事件增加项目generation；启动/审阅/冻结另要求`expectedContextDigest`，事务内重读依赖防止状态在页面打开后变化。
- 原始输入payload在客户端保留草稿。409返回currentGeneration、currentRevisionId与可公开的冲突原因，不静默覆盖或自动合并。无权限不返回这些细节。
- 并发锁序：workspace policy/grant（需要时）→project→file identity/objects（按ID排序）→subject decision/package→task/run（按ID排序）；跨域操作遵守同序。Runtime既有task事务不反向取得project锁；需项目派生刷新由事务后读取完成，不在任务租约请求里嵌套项目锁。
- 不在事务内做外部API/大文件I/O。二进制先staging/hash验证，再短事务接引用；提交成功前均不可发布。重启后按DB的upload/receipt对象和文件清单reconcile，不能仅凭磁盘存在标成功。

### 摘要规范（统一，不各契约另算）

`contentDigest=SHA256(UTF8(canonicalJSON(payload)))`（二进制FileVersion的contentDigest直接取服务端计算的SHA256(bytes)，与sha256同值；provenance和MIME/用途约束进入dependencyDigest，不能伪称对JSON哈希验证了字节）；对象key递归按字典序排列，有限数字、-0转0、字符串不做语义修改，缺省值由schema展开，undefined拒绝，时间为UTC ISO；数组若有语义顺序保留，ID集合先排序去重。由服务端生成规范值，Runtime使用同版本序列化规则验证，不接受客户端自报hash替代字节验证。

`productionDigest`覆盖confirmed Brief生产字段、source快照hash、Skill/Template pin及配置、绑定FileVersion/hash、recipe版本；不含标题显示别名/编辑时间。`dependencyDigest`覆盖被审内容的productionDigest与平台/用途约束。`releaseDigest`覆盖有序平台/account target、copy version/hash、每个file version/hash、review decision IDs与目标约束版本。`preparedProjectFingerprint`继续使用既有配方算法，是额外前置检查，不替换上述摘要。

发布所需批准有效性的选择函数：subject当前版本/任务有效后继 + 已验证字节 + 最新ReviewDecision为approve + 当前依赖摘要一致 + 无撤销/隔离 + package对应版本完全一致。历史批准不删除；新编辑只是使新候选不匹配，UI显示“需重新审阅”，不能改写历史记录为“从未批准”。

## 错误契约

统一拟定错误体：`{error:{code,message,retryable,requestId,issues:[{field,code}],current?:{generation,revisionId}}}`。401认证失效；403同workspace但权限不足；404对象不可见/不存在；409并发/状态/幂等冲突；413字节上限；415 MIME不支持；422输入/质量/版本不兼容；423删除或发布被pin阻止；429配额/速率；503存储/Runtime暂不可用。`GRANT_REVOKED`403、`RUN_FENCED`409、`CHECKSUM_MISMATCH`422、`RANGE_INVALID`416。写超时只能以同key查询/重放，不能换key自动再执行。

新结构通过版本化adapter供旧ApiError读取message/issues；旧接口对未切换legacy对象保持既有错误形状。所有managed-v2入口必须同策略，不要求旧所有客户端一次升级。

## 统一权限矩阵（目标契约，不声称当前全部实现）

O=owner，A=admin，E=editor，P=operator，V=viewer；均需active membership。当前服务常用membership/requireRole，未实现独立项目ACL；本版先继承workspace，可见性由服务端reference scope限制，未来ACL只能收紧。

| 动作 | O | A | E | P | V | 额外条件 |
| --- | --- | --- | --- | --- | --- | --- |
| 查看项目/可见版本/来源 | ✓ | ✓ | ✓ | ✓ | ✓ | 存在同域合法ref或workspace library授权 |
| 建作品/改Brief/组织来源/会话 | ✓ | ✓ | ✓ | ✓ | — | generation/CAS；AI消息不是编辑人 |
| 上传/创建版本/素材引用 | ✓ | ✓ | ✓ | ✓ | — | MIME/size/quota/对象归属；用户不能写系统release pin |
| 审阅approve/reject/revoke | ✓ | ✓ | ✓ | ✓ | — | 精确版本+digest；不可由Runtime代做；V1允许自审并标同人 |
| 请求受控任务/取消/重试 | ✓ | ✓ | ✓ | ✓ | — | 已确认revision、workspace policy及局部grant，取消仅缩减权限 |
| 发布Skill可信版本/执行策略 | ✓ | ✓ | — | — | — | 不能将用户Skill自动标trusted；版本immutable |
| 用户Template草稿/副本版本 | ✓ | ✓ | ✓ | ✓ | — | 不覆盖官方版；不能扩张Skill权限 |
| 给自己请求一次执行授权 | ✓ | ✓ | ✓ | ✓ | — | 不超admin policy；本地资源需设备用户单独同意 |
| 修改workspace policy/撤销他人grant | ✓ | ✓ | — | — | — | 审计；grant本人可撤销自己的授权 |
| 准备发布包/预检 | ✓ | ✓ | ✓ | ✓ | — | 有效批准；不创建外发授权 |
| 实际send/人工published证据回填 | ✓ | ✓ | — | ✓ | — | 本轮不执行；明确快照确认及渠道权；比部分legacy人工接口更严格 |
| 下载 | ✓ | ✓ | ✓ | ✓ | ✓ | exact version scope；V下载不赋予包导出/发送权 |
| 导出离线发布包 | ✓ | ✓ | ✓ | ✓ | — | 用户显式导出，确定snapshot和目的地 |
| 去引用/逻辑删除/恢复/归档 | ✓ | ✓ | ✓ | ✓ | — | 有确认、pin检查；系统pin不能人删 |
| 永久GC/保留期变更/恢复操作 | ✓ | ✓ | — | — | — | 双阶段计划+显式确认+无pin；存储worker只执行已授权计划 |

Runtime bearer仅可报告健康、领取自己workspace且能力匹配任务、在当前run内写事件/产物与完成；不可创建批准、发布、改Brief、全库文件读取或授予自身权限。Electron设备用户授权与workspace角色是交集，admin也不能绕过本机目录同意。无主线程可信frame校验的IPC全部拒绝。

## API契约总表

所有扩展仍未实现。existing=基线端点存在；existing-extension=在原端点增量opt-in字段与门禁；proposed=拟新增；design-only=仅迁移设计；IPC不是HTTP。完整请求/响应/权限/错误见[api-contracts.json](api-contracts.json)及各契约。

| ID | 所属MS20 | 方法/路径 | 形态 | 请求 → 响应 | 权限 |
| --- | --- | --- | --- | --- | --- |
| P01 | 006 | `GET /workspaces/:w/content-projects/:p/context` | proposed | query: include=brief,sources,files,tasks,release → ProjectContext{generation,headRevisionId,confirmedRevisionId,viewDigest,lifecycle,blockers,nextActions} | read |
| P02 | 007 | `POST /workspaces/:w/content-project-intakes` | proposed | Intake{sources[1..50],briefDraft,conversationImport?,platforms,seriesId?} → 201 {projectId,topicId,revisionId,generation,sourceIds,conversationId?} | edit |
| P03 | 007 | `POST /workspaces/:w/content-projects/:p/revisions` | proposed | RevisionDraft{baseRevisionId,brief,sourceIds,skillSelection?,reason,suggestionId?} → 201 ProjectRevision{revisionId,ordinal,contentDigest,productionDigest} | edit |
| P04 | 007 | `POST /workspaces/:w/content-projects/:p/revisions/:r/confirm` | proposed | ConfirmRevision{expectedDigest,decisions[],acknowledgedWarnings[]} → 200 {confirmedRevisionId,generation,invalidatedEligibility[]} | edit |
| P05 | 006 | `POST /workspaces/:w/content-projects/:p/lifecycle-commands` | proposed | LifecycleCommand{command,reason,expectedContextDigest} → 200 ProjectContext | edit |
| S01 | 007 | `POST /workspaces/:w/content-projects/:p/sources` | proposed | AddSources{baseRevisionId,sources[1..50]} → 201 {sourceIds,draftRevisionId,generation} | edit |
| S02 | 007 | `POST /workspaces/:w/content-projects/:p/conversation-binding` | proposed | BindConversation{conversationId?,importMessageIds?,reason} → 200 {conversationId,importedSourceId?,generation} | edit |
| S03 | 007 | `POST /workspaces/:workspaceId/agent-conversations/:conversationId/messages` | existing-extension | Existing message schema + expectedProjectId + clientMessageId; user role only → 201 existing message record | edit |
| S04 | 007 | `POST /workspaces/:w/content-projects/:p/suggestions` | proposed | Suggestion{baseRevisionId,patch,sourceMessageId,producerTaskId} → 201 {suggestionId,status:proposed} (AgentEvent metadata, no canonical edit) | task-propose |
| F01 | 008 | `GET /workspaces/:w/files` | proposed | query: projectId?,folderId?,cursor?,limit=1..100,state=active\|trash → 200 {items:FileView[],nextCursor} | read |
| F02 | 008 | `POST /workspaces/:w/folders` | proposed | FolderCreate{projectId?,parentId?,name} → 201 Folder | edit |
| F03 | 008 | `PATCH /workspaces/:w/folders/:f` | proposed | FolderMove{expectedRevision,parentId?,name?} → 200 Folder | edit |
| F04 | 008 | `POST /workspaces/:w/file-upload-intents` | proposed | UploadIntent{projectId?,fileId?,parentVersionId?,filename,byteSize,declaredMime,sha256} → 201 {uploadId,expiresAt,byteEndpoint,maxBytes} | edit |
| F05 | 011 | `PUT /workspaces/:w/file-upload-intents/:u/content` | proposed | application/octet-stream, exact bounded bytes, server session or scoped upload ticket → 200 {uploadId,state:verified,sha256,byteSize} | upload |
| F06 | 008 | `POST /workspaces/:w/file-upload-intents/:u/commit` | proposed | CommitVersion{fileId?,expectedHeadVersionId,projectId?,intent:library_import\|project_reference\|edit_bound_input,role,provenance} → 201 {fileId,fileVersionId,storageObjectId,referenceId,draftRevisionId?} or same result | edit |
| F07 | 011 | `GET /workspaces/:w/files/:f/versions/:v/content` | proposed | scopeReferenceId; Range?; If-None-Match? → 200/206 binary; ETag=sha256, Content-Range/Length; 304 allowed | read-version |
| F08 | 008 | `POST /workspaces/:w/file-references` | proposed | FileReferenceCreate{scope:project\|workspace_library,projectId?,fileId,versionId?,mode:follow_head\|pinned,role,slot} → 201 FileReference | edit |
| F09 | 008 | `DELETE /workspaces/:w/file-references/:ref` | proposed | Detach{expectedReferenceRevision,confirmationToken} → 200 {detached:true,bytesDeleted:false} | edit-confirm |
| F10 | 008 | `POST /workspaces/:w/files/:f/trash` | proposed | Trash{expectedFileRevision,confirmationToken,reason} → 200 {state:trashed,purgeEligibleAfter,blockers[]} | edit-confirm |
| F11 | 008 | `POST /workspaces/:w/files/:f/restore` | proposed | Restore{expectedFileRevision,targetFolderId?} → 200 FileView | edit |
| F12 | 008 | `GET /workspaces/:w/files/:f/deletion-plan` | proposed | query: scope=reference\|file\|bytes → 200 {planDigest,pins[],references[],eligibleAfter,expiresAt} | read |
| F13 | 008 | `POST /workspaces/:w/storage-gc-requests` | proposed | GcRequest{objectIds,planDigest,explicitConfirmation} → 202 {requestId,state:pending}; worker rechecks pins transactionally | admin-gc |
| K01 | 009 | `POST /workspaces/:w/skills/:s/versions` | proposed | PublishSkill{manifest,promptSnapshot,expectedSkillRevision} → 201 SkillVersion{versionId,manifestDigest,trust:untrusted\|approved_builtin} | admin-registry |
| K02 | 009 | `POST /workspaces/:w/templates/:t/versions` | proposed | PublishTemplate{skillVersionId,configSchema,slots,defaults,expectedTemplateRevision} → 201 TemplateVersion{versionId,digest} | edit-template |
| K03 | 009 | `POST /workspaces/:w/content-projects/:p/execution-plans` | proposed | Resolve{confirmedRevisionId,skillVersionId,templateVersionId,overrides,fileBindings[],runtimeId} → 200 ExecutionPlan{planDigest,ready,blockers,resolved,requestedPermissions} (no task) | edit |
| K04 | 009 | `POST /workspaces/:w/capability-grants` | proposed | Grant{projectId,runtimeId,planDigest,operations,localGrantHandles[],limits,expiresAt,explicitConfirmation} → 201 {grantId,status:active,expiresAt} (no raw path or reusable secret) | grant |
| K05 | 009 | `POST /workspaces/:w/capability-grants/:g/revoke` | proposed | Revoke{reason,expectedRevision} → 200 {status:revoked,cancelRequestedTaskIds[]} | grant-revoke |
| T01 | 010 | `POST /content-project-media-tasks` | existing-extension | Existing recipe input + contractVersion + confirmedRevisionId,planDigest,grantId,expectedGeneration → 201 existing AgentTask + immutable input.contractV2 | execute |
| T02 | 010 | `GET /workspaces/:workspaceId/agent-tasks` | existing-extension | projectId?,cursor?,afterEventId?; existing no-query call retained → 200 TaskView[] or opt-in paged view with event cursor | read |
| T03 | 010 | `POST /workspaces/:workspaceId/agent-tasks/:taskId/cancel` | existing-extension | Existing reason + expectedActiveRunId?; contractVersion opt-in → 200 {status,cancelRequestedAt,artifactsRetained:true} | execute |
| T04 | 010 | `POST /workspaces/:workspaceId/agent-tasks/:taskId/retry` | existing-extension | Existing mode:checkpoint\|restart,reason + expectedInputDigest,grantId → 200 existing successor or 201 new AgentTask | execute |
| T05 | 010 | `POST /runtime/tasks/claim` | existing-extension | Existing claim schema + protocolVersion,acceptedManifestDigests → 200 {task,run,scopedTicket?}; null when none compatible | runtime |
| T06 | 010 | `POST /runtime/tasks/:taskId/lease` | existing-extension | Existing runId,phase,resumeFinalization + checkpointProof? → 200 {leaseExpiresAt,leaseDurationMs,cancelRequested,grantValid} | runtime-run |
| T07 | 010 | `POST /runtime/tasks/:taskId/artifacts` | existing-extension | Existing artifact schema + contractV2 lineage inputDigest/versionIds → 201 artifact or idempotent previous record | runtime-run |
| T08 | 010 | `PUT /runtime/tasks/:taskId/artifacts/:artifactId/content` | existing-extension | bounded binary + Runtime bearer → 200 existing artifact record (server-verified) | runtime-run |
| T09 | 010 | `POST /runtime/tasks/:taskId/complete` | existing-extension | Existing completionKey/runId + full output manifest & inputDigest → 200 existing task + resulting imported file references | runtime-run |
| T10 | 010 | `POST /runtime/tasks/:taskId/events` | existing-extension | Existing event + eventClientKey, inputDigest; no canonical mutation → 201 AgentEvent or idempotent previous event | runtime-run |
| R01 | 010 | `POST /workspaces/:w/content-projects/:p/review-decisions` | proposed | Review{subject:file_version\|content_version,id,action,contentDigest,dependencyDigest,expectedContextDigest,reason} → 201 ReviewDecision{decisionId,effectiveEligibility,generation} | review |
| R02 | 006 | `POST /workspaces/:w/publish-packages/:pkg/freeze` | proposed | Freeze{expectedContextDigest,items[platform,channelId,variantVersionId,fileVersionIds,decisionIds],confirmationToken} → 200 {packageId,snapshotDigest,frozenAt,state:ready} (no job send) | release-prepare |
| R03 | 011 | `POST /workspaces/:workspaceId/publish-packages/:packageId/offline-exports` | existing-extension | Existing export + snapshotDigest,confirmationToken → 201 {exportId,manifestSha256,packageSha256,downloadUrl} | export |
| A01 | 006 | `POST /workspaces/:workspaceId/content-projects/:projectId/archive` | existing-extension | Existing reason + expectedGeneration,archiveManifestDigest → 200 project + archiveRevisionId (no byte deletion) | edit |
| A02 | 006 | `POST /workspaces/:workspaceId/content-projects/:projectId/restore` | existing-extension | expectedGeneration,restoreTarget? → 200 context re-derived + availabilityBlockers | edit |
| L01 | 011 | `POST /workspaces/:w/local-transfer-plans` | proposed | Transfer{projectId,deviceId,fileVersionIds,direction,localGrantHandle,baseVersionIds} → 202 {transferId,manifestDigest,state,expiresAt} | local-transfer |
| D01 | 011 | `IPC files:pick` | proposed | {workspaceId,projectId,purpose,accept,maxBytes} from trusted frame + user gesture → {selectionHandle,displayNames,byteSizes}; never arbitrary renderer path | device-user |
| D02 | 011 | `IPC files:import` | proposed | {selectionHandle,uploadIntentId,projectId,expectedManifestDigest} → {transferId,state,progress}; uses F04–F06 | device-user |
| D03 | 011 | `IPC files:export` | proposed | {fileVersionIds,packageDigest?,destinationHandle,confirmationToken} → {transferId,state,manifestDigest}; main streams exact versions | device-user-export |
| D04 | 011 | `IPC runtime:setup/start/stop/restart/status/logs` | existing-extension | Existing typed methods; add runtime schema, pinned API origin, trusted main-frame/device validation → Existing redacted RuntimeStatus/Result; no bearer in renderer logs | device-runtime |
| M01 | 012 | `CLI-DESIGN migration plan / rehearse / reconcile / cutover / rollback` | design-only | MigrationPlan{sourceSchemaDigest,targetContractDigest,backupDigest,objectMap,phase,expectedGeneration} → MigrationReport{counts,hashes,orphanRefs,quarantined,rollbackPoint} (not executable script) | migration-admin |
| K06 | 009 | `POST /workspaces/:w/templates` | proposed | TemplateCreate{skillId,name,copyFromTemplateVersionId?} → 201 Template{templateId,draftOnly:true}; no task | edit-template |
| T11 | 010 | `POST /agent-tasks` | existing-extension | Existing generic task + same contractV2 revision/plan/grant validation as T01 → 201 existing AgentTask | execute |

## 状态机总图（不同实体的状态，不合并成一个进度百分比）

```mermaid
stateDiagram-v2
 state Project {
  captured --> brief_pending
  brief_pending --> planning: confirm exact revision
  planning --> producing: authorized existing task
  producing --> reviewing: verified required outputs
  reviewing --> release_preparation: effective decisions
  release_preparation --> ready_to_publish: frozen package and preflight
  ready_to_publish --> publishing: human release confirmation
  publishing --> partially_published: some required targets succeed
  partially_published --> published: all required targets succeed
  publishing --> published: all required targets succeed
  published --> learning
  learning --> archived: snapshot pins
  archived --> planning: restore and rederive actual phase
 }
 state Task {
  pending --> claimed
  claimed --> running
  running --> cancel_requested
  cancel_requested --> cancelled
  running --> interrupted: lease expired
  running --> completed: verified imports committed
  running --> failed
  interrupted --> running: guarded same-run finalization only
 }
 state Bytes {
  staging --> verified: checksum and media validation
  verified --> committed: metadata/reference transaction
  committed --> quarantined: integrity failure
  committed --> gc_pending: no pins and retention passed
  gc_pending --> purged: fenced recheck then physical delete
 }
 state VersionReview {
  unreviewed --> approved: exact subject and dependency digest
  unreviewed --> rejected
  approved --> revoked: append decision
  approved --> historical: current head/dependencies changed
 }
```

总图是索引图，不能将Project内示例restore箭头固定为planning；真实restore必须从历史snapshot和现有任务/证据重算。blocked/failed作为Project健康overlay，详情见006；Task retry创建后继任务而非图上把failed改回pending。File状态（active/trashed）和StorageObject状态独立；完整GC及复原见008。

## 统一评审门禁

七项契约均需实体关系、状态、接口、权限、异常、兼容和AC编号；[08交叉校验](08-cross-contract-validation.md)逐条联结，不能仅声明“见其他文档”。输入源码哈希、API引用、依赖DAG和场景覆盖检查仅验证文档一致性，不等于实现测试通过。P2完成后停止，等待评审，不能直接开始VS01或迁移。

## 共用输入/确认约束补充

ID均为opaque非空ASCII标识（最长128）；digest为64位小写SHA-256。时间为有效UTC ISO，不接受客户端赋值createdBy/confirmedBy等审计身份。ProjectRevision JSON上限64KiB，Brief字段字符串最长4000、outline/facts/openQuestions各最多50项，sources最多50；整个JSON命令服从既有API 1MiB总上限。快照超过上限应导入受控FileVersion后引用，不截断事实来源。统一共享新DTO由后续实现，旧Zod限制不在本轮改动；兼容brief投影为最多4000字符的清晰摘要而非第二份可独立修改正文。

引用的confirmationToken为**拟定**服务器签名预览token，包含workspace/actor/project/action/subjectDigest/expectedGeneration/expiresAt/nonce，5分钟有效，不能独立授予角色权限。来源：P01或既有package-read的action preview、K03 execution plan、F12 deletion plan；令牌只说明用户将确认哪份快照，不声称密码学证明人实际阅读。提交动作时结合当前session/角色/CAS/digest重新校验并以CommandReceipt防重。准备preview不派Task或执行删除/发送。原始grant/Runtime bearer不复用为确认token。

FileVersion与AgentArtifact origin按(workspaceId,legacyArtifactId/agentArtifactId)唯一映射，图中的输出关系为0..1，不因重传创建另一FileVersion；如需由同成果生成不同派生文件，必须新Artifact或明确derivedFromVersion，不偷换幂等映射。Release snapshot为权威内容，系统FileReference是同事务维护的引用索引；发现两者不一致时阻断GC/发送并报INTEGRITY_ERROR，不能选择较少引用的一边删字节。

API permission短名映射：read/read-version对应合法作用域读取；edit/edit-template/review/execute/release-prepare/export对应矩阵各行；edit-confirm需要精确删除预览确认；admin-registry/admin-gc分别O/A登记/GC；grant为本人受policy限制授权，grant-revoke为本人或O/A；runtime/runtime-run仅当前Runtime范围；device-user及device-user-export是server权限与本机用户授权的交集；migration-admin仅设计的运维O/A。下载/上传票据只承载单一方法/对象/时效，不能继承这些权限类别的全集。

全量共享文件头更新与项目版本采用是两步：F06 edit_bound_input原子生成项目draft，其他项目不自动采用；ProjectRevision.fileBindings/Task.input/release始终精确pin。FileReference.follow_head仅资料浏览候选，不能作为执行输入的浮动版本。dependencyDigest必须覆盖对应provenance/rights和用途规则版本，元数据更正不能成为隐式审批继承路径。

对纯手工创作，planning可经“提交审阅”进入reviewing，前提是当前confirmed revision及需审copy/FileVersion已完整，不要求为无计算的手工编辑伪造AgentTask。阶段事实来自真实编辑/文件/人工决定；如选择Skill执行则仍必须经过真实Task/Runtime。
