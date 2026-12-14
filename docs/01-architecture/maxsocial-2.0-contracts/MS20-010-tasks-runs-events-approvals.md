# MS20-010 — Task/Run/Event、恢复与精确版本审批

**状态：设计完成、待评审，未实现。** 依赖003/006。复用AgentTask/Run/Event/Artifact、lease/fence、journal与现有审批，不建设新队列或第二Runtime。当前实际枚举pending/claimed/running/cancel_requested/interrupted/completed/failed/cancelled不改名。

## 实体关系与输入冻结

```mermaid
erDiagram
 ContentProject ||--o{ AgentTask : owns
 ProjectRevision ||--o{ AgentTask : input_revision
 AgentTask ||--o{ AgentRun : claims
 AgentTask ||--o{ AgentEvent : append_only
 AgentTask ||--o{ AgentArtifact : delivers
 AgentArtifact o|--o| FileVersion : canonical_output
 CapabilityGrant ||--o{ AgentTask : bounded_authorization
 FileVersion o|--o{ ReviewDecision : version_approval
 ContentVersion o|--o{ ReviewDecision : copy_approval
 ReviewDecision }o--|| ContentProject : purpose_scope
```

新增ReviewDecision，其他N见总纲。AgentTask.input.contractV2冻结`{contractVersion,projectRevisionId,productionDigest,sourceSnapshotDigests,skillVersionId,templateVersionId,manifestDigest,resolvedConfiguration,fileBindings[{fileVersionId,sha256,role}],executionPlanDigest,grantId,recipeId/version}`。授权秘密不存input，只有ID/digest；任务snapshot不可改。AgentRun继续具体claim，provider/tool版本、run输入digest和grant验证摘要记启动AgentEvent/result，不为UI定义再造Run模型。

### ReviewDecision字段（拟增）

`id/workspaceId/projectId/subjectType/fileVersionId?/contentVersionId?/action=approve|reject|revoke/contentDigest/dependencyDigest/purpose/actorUserId/reason/supersedesDecisionId?/requestKey/createdAt`。exactly-one subject FK，same-workspace/project可用引用检查；同project+subject+purpose序列在subject锁内串行，最新决定ID可追溯。purpose含`production_review|release:<platform>`，生产审核不自动授权所有平台；发布包可复用的decision必须满足目标用途或显式通用release purpose及约束。

Actor只能活跃用户，不能Runtime；当前版本改动不删旧decision、不更新旧批准为假历史。历史approved资产映射为legacy attestation，证据充分才可映射review authority；证据不足必须重新审阅（012）。旧Asset/Variant状态只由同一决定写服务投影。自审允许但记录sameCreatorReviewer，不声称双人合规。

## Task状态机与UI映射

```mermaid
stateDiagram-v2
 [*] --> pending
 pending --> claimed: atomic claim and run
 pending --> cancelled: cancel before claim
 claimed --> running: active lease
 claimed --> interrupted: lease lost
 running --> completed: verified imports and completion committed
 running --> failed: execution or integrity failure
 running --> interrupted: network lease expired
 running --> cancel_requested: user or grant revoked
 claimed --> cancel_requested
 cancel_requested --> cancelled: acknowledged stop or expiry fence
 interrupted --> running: same run guarded finalization only
 failed --> retry_successor: explicit new task
 interrupted --> retry_successor: checkpoint or restart explicit
 cancelled --> retry_successor: explicit eligible retry
```

retry_successor是新AgentTask，不是新增enum或复活旧task。原rootTaskId/retryOfTaskId/attempt、Run claimKey/Artifact clientKey/completionKey继续有效。用户UI可显示queued=pending、succeeded=completed、waiting_for_user=有human blocker的派生提示；不得把Task持久值直接替换为蓝图标签。activeRunId仍是唯一当前权威，过期run消息即使晚到也不能改变当前状态。

## 接口契约

**T01–T10、R01**见[总表](00-unified-domain-contract.md)。普通文本Skill任务继续`POST /agent-tasks`（既有）使用相同contractV2校验；T01为首个媒体配方切片，不强行让所有任务走媒体端点。API清单新增语义均待实现。

```json
{
  "workspaceId":"w", "projectId":"p", "kind":"render",
  "confirmedRevisionId":"rev-2", "expectedGeneration":7,
  "planDigest":"sha256-plan", "grantId":"grant-1",
  "recipe":{"id":"github-trending-video","version":"1.0.0","preflightTaskId":"prep-1"},
  "contractVersion":"ms20-domain.v1"
}
```

示例为v2逻辑输入；兼容适配器必须提供旧执行器要求的script/output/Runtime本机目录等字段，不向Web暴露目录。旧preparedProjectDirectory字段保留legacy调用，managed-v2由011的handle+Runtime resolver填入，不凭缺字段直接认为旧API接受示例。T01接收启动确认并在transaction锁定project→task创建，重新校验plan/refs/grant/Runtime/准备fingerprint；返回201 task即已入队，非完成。

T02读取project作用域任务和events cursor；旧无分页调用仍保留原数组响应，新opt-in可`{items,nextCursor,eventsCursor}`，不得无版本切换破坏旧client。客户端串行轮询；新SSE不是本阶段必需。

T05 claim事务绑定run、lease、runtime并检测manifest版本和grant；协议不支持contractV2的Runtime不能claim新任务。旧runtime可继续legacy可信任务。T07/T08/T09沿用上传与完成链，新增file import与receipt；T09先非锁读project归属，再事务按project→file/object→task锁顺序提交，lease/event仍task-only，不能持task锁反向拿project；completed只能在所有必需上传verified、manifest一致、canonical FileVersion/refs成功后写入。

T10 eventClientKey拟增可选AgentEvent.clientKey及`unique(taskId,runId,clientKey)`，旧无key事件照读；事件追加不可修改历史message。AgentRun仍非任意事件runId，服务端校验task/active run。事件顺序以服务端(cursor(createdAt,id))，provider时间仅metadata，不靠客户端时间防重。

## 恢复协议与竞态矩阵

| 边界 | 设计处理 | 禁止行为 |
| --- | --- | --- |
| 执行尚未知结果、journal=executing | lease到期interrupted，保留文件；用户显式restart并确认可能重复成本 | 自动假定未执行并重跑 |
| 本地computed且服务器尚未完成 | 校验journal runtime/workspace/input/输出hash；若同run、未取消/未有successor、grant仍有效，允许finalization-only恢复 | 将中断run回到任意执行阶段 |
| 已有successor或grant撤销 | 拒绝旧run上传/完成，保留journal与字节供审计；新授权后显式checkpoint successor | 用旧票据续命或覆盖新run |
| upload已提交、响应丢失 | 同clientKey/sha/size查回原Artifact/Version并重交付；不render | 换key再次登记相同结果丢失血缘 |
| completion已提交、响应丢失 | 同completionKey返回completed及同输出ID，仍重验调用权限 | 重新执行或返回“无任务”清掉历史 |
| cancel与完成同时发生 | 同task/run锁决胜；取消先赢禁止新增有效输出，computed结果留staging/历史；完成先赢返回已完成、不可伪cancelled | 两个相反终态、取消删除已上传成果 |
| Runtime禁用/成员撤销/目录grant失效 | lease续租回grant invalid，停止进程树，最终状态有reason；已computed成果保留，不自动发布/批准 | 因“后台任务”而忽略撤销 |

当前同run finalization恢复在service已存在`resumeFinalization`、无successor和run所有权检查；新增checkpointProof/input digest/grant检查是拟加强，不宣称已有服务实现全部。Task journal当前为本地文件，服务端只存checkpoint descriptor（existing result/事件扩展），不是跨机器可恢复执行的保证。

`checkpoint descriptor={version,taskId,runId,runtimeId,inputDigest,phase:computed,manifestDigest,outputs[{clientKey,sha256,byteSize}],createdAt}`。不能包含原始绝对路径/secret；本机路径仅journal保存。journal丢失/换设备且字节未上传→CHECKPOINT_UNAVAILABLE；明确restart是新任务，重新预检和授权。已上传完整成果可做server finalization reconciliation，无需假造本地checkpoint。

## 精确审批状态机

```mermaid
stateDiagram-v2
 [*] --> unreviewed
 unreviewed --> approved: human exact digest
 unreviewed --> rejected
 rejected --> approved: new human decision after actual review
 approved --> revoked: append revoke for same subject
 approved --> inapplicable_to_current: new head or changed dependencies
 inapplicable_to_current --> unreviewed: new subject/context review needed
```

inapplicable_to_current是资格投影，不修改旧decision。原版本在原上下文的批准保留；新版本哪怕字节相同但productionDigest不同，也需判定用途兼容，默认不自动继承。revoke不修改已发表帖子，只阻止未执行发送/新包；若已有外部请求未知，不重发，进入人工核对。

R01需`expectedGeneration/expectedContextDigest`、subject exact id/contentDigest/dependencyDigest、action/reason。事务锁project→版本/decision，重读当前有效任务后继、字节状态、scope和用途；409 APPROVAL_STALE返回可公开变化原因。success返回decisionId和当前eligibility，不返回“发布已完成”。

## 权限/兼容/异常

Task execute/cancel/retry与Review权限O/A/E/P，V只读。Runtime只能当前grant/run写事件/产物，不能approve。重试grant必须匹配相同inputDigest；不同Brief或模板创建新生产任务并可记录supersedesTaskId，而不是checkpoint retry偷换输入。

新增Generic File review优先复用既有Asset/Variant review API adapter；managed-v2旧approve入口补expected current version/digests或拒绝UPGRADE_REQUIRED，不能只按assetId默认批准。legacy现有已批准成品不允许原位reject继续保持；v2 revoke是附加决定及派生阻断，不改旧审批历史。

RUN_FENCED409不可盲重试；CHECKPOINT_UNAVAILABLE409要求用户restart；GRANT_REVOKED403必须新授权；ARTIFACT_MISSING409等待上传/检查，不把failed当completed；外部结果不确定返回`operator_intervention` blocker而非伪可重试。

## 验收标准（待实现）

- **AC010-01**：同claim/lease/clientKey/completionKey重复只一个效果；旧run晚到请求不能修改新任务。
- **AC010-02**：响应丢失computed恢复，render次数1、原/重试Task/Run/Artifact/FileVersion血缘完整。
- **AC010-03**：executing未知阶段不自动重跑；restart重验grant/fingerprint，checkpoint输入变更拒绝。
- **AC010-04**：取消/完成/撤销并发只有一个合法终态，字节保留且没有自动审批。
- **AC010-05**：Approval绑定exact file/copy version+hash+dependencies；编辑产生新资格，旧审批不可借用。
- **AC010-06**：v2无兼容manifest的旧Runtime不领取；legacy任务和已存事件保持可读。

与008共享bytes commit、FileReference pin与review主体；与009/011共享撤销与授权验证；与006共享部分成功而非覆盖项目状态；012先建立旧审批证据分级与回填映射，不能默认approve。
