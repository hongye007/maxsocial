# MS20-007 — 来源、会话与版本Brief契约

**状态：设计完成、待评审，未实现。** 依赖006；当前from-inspiration仅一个inspirationItemId，Conversation无projectId，Brief为String。现有`createWorkFromAgent`将conversationId放stageMetadata，不能推断正式外键已存在。

## 实体关系与字段

```mermaid
erDiagram
 InspirationItem o|--o{ ProjectSource : frozen_origin
 AgentConversationMessage o|--o{ ProjectSource : explicit_excerpt
 FileVersion o|--o{ ProjectSource : source_document
 ContentProject ||--o{ ProjectSource : owns
 ContentProject ||--o{ ProjectRevision : owns
 ProjectRevision }o--o{ ProjectSource : snapshot_selection
 ContentProject o|--o{ AgentConversation : binds_projectId
 AgentConversation ||--o{ AgentConversationMessage : messages
 AgentTask }o--o| AgentConversation : execution_context
```

- **ProjectSource N**：id/workspaceId/projectId/sourceKind/inspirationItemId?/originConversationId?/originMessageIds?/fileVersionId?/snapshot/snapshotDigest/capturedAt/createdBy/createdAt。snapshot含原title/url/platform/author、原capture/metric observation time、metrics（无数据为null）、retrievalMethod、选中角度、事实/用户观点区分、source availability。原对象可删除/变化，不改此快照；FK删除设null而非cascade删snapshot。关系列与snapshot必须同域。
- **ProjectRevision N**：id/workspaceId/projectId/ordinal/parentRevisionId?/kind=`content|archive`/brief/sourceIds/skillSelection?/decisions/contentDigest/productionDigest/createdBy/createdAt/confirmedBy?/confirmedAt?。唯一(projectId,ordinal)，sourceIds只能是本project已存ProjectSource。kind=archive另含releaseDigest/filePins/previousPhase；不作为生产输入。内容不可变，confirm标记只允许一次原子从null写入；更改确认决定应产生后继revision。
- ContentProject X：generation、headRevisionId、confirmedRevisionId；head指当前草稿或已确认content revision，archiveRevisionId放既有stageMetadata受服务控制。旧brief/title/targetPlatforms兼容投影随确认更新，不各自成为新的编辑主写入口。
- AgentConversation X：nullable projectId FK + metadata.contractVersion；单conversation至多一个项目，不新增ProjectChat实体。一个项目可有历史线程，primaryConversationId由project metadata的受控指针指定；事务加project锁保证一个primary，聊天默认绑定primary，不依赖可为空唯一列的漏洞。
- 建议Suggestion不新增表：AgentEvent.metadata记录schemaVersion/suggestionId/baseRevisionId/patch/sourceMessageId/status，project关联由Task明确。用户P03应用时ProjectRevision.decisions记录来源suggestionId，事件仍是历史建议，不以修改旧event标“批准”。

### Brief结构

`{topic,objective,audience,coreArgument,angle,outline[],platforms[],format,language,deadline?,constraints[],successSignal,resourceNeeds[],facts[],openQuestions[]}`；facts项必须`{claim,sourceIds[],verification:unverified|source_supported|human_checked}`；decisions项`{field,value,actorUserId,at,reason}`由服务端填写actor/time，不接受AI自报人审。缺未知字段可空但必须openQuestions明确；生产所需字段由006/009 schema guard要求。截止时间存UTC并保留用户时区，来源时间不拿now伪补。

## 状态机与交互

```mermaid
stateDiagram-v2
 [*] --> source_captured
 source_captured --> draft_revision: intake or add sources
 draft_revision --> confirmed_revision: exact digest human confirm
 confirmed_revision --> draft_revision: create successor, never mutate prior
 state Suggestion {
  proposed --> applied: user P03 creates revision
  proposed --> dismissed: user decision event
  proposed --> stale: base revision changed
 }
```

来源从当前revision移除仅新建不含该sourceId的revision，旧版本/任务引用保持。去重依据同workspace canonical source identity + snapshotDigest；相同URL不同capture/metrics快照不合并掉历史。同一source可被多个项目各自保留ProjectSource快照，字节通过FileReference复用，不复制二进制。

## 接口契约

**P02/P03/P04/S01/S02/S03/S04**，共同幂等/CAS详总纲。

```json
{
  "sources": [
    {"kind":"inspiration","inspirationItemId":"src-a","expectedUpdatedAt":"2026-11-05T01:00:00Z"},
    {"kind":"inspiration","inspirationItemId":"src-b","expectedUpdatedAt":"2026-11-05T02:00:00Z"}
  ],
  "briefDraft": {"topic":"Agent能力与边界","objective":"解释采用条件","platforms":["youtube","tiktok"]},
  "conversationImport": {"conversationId":"chat-original","messageIds":["message-1"],"mode":"snapshot"}
}
```

P02一次事务建Topic+ContentProject+2 ProjectSource+draft ProjectRevision+CommandReceipt+audit；来源超时变化/无权任一项整笔拒绝，不建半作品。返回201 `{projectId,topicId,revisionId,generation,sourceIds,conversationId?}`；状态brief_pending，不自动派Task。最多50来源，按ID去重后至少1；纯想法作为kind=note，允许无外部URL。新项目初始generation由服务端给定，不信任客户端id。

P03完整保存草稿（不是任意JSON Patch写库），baseRevisionId+expectedGeneration必需；sourceIds/Skill config在同事务验证。用户应用AI patch先本地预览/差异，服务端验证所有字段、记录suggestion provenance。相同base并发只有一个成功；冲突保留草稿并返回当前head，不自动把两个不同观点合并。

P04确认当前head、expectedDigest、关键decisions和warnings；事务内重新验证需要的源和选项。确认后可生成execution plan，不自动启动任务。编辑确认内容只能另起P03 revision。只改展示标题/备注不改productionDigest；改变coreArgument/事实/输入文件/Skill pin必须重算。

S01捕获新来源并生成draft successor，不改变旧snapshot；remove通过P03选择sourceIds。URL只允许HTTP(S)、拒绝embedded credentials/敏感凭据query，不自动抓取；后续抓取必须独立授权SSRF-safe tool，不能让“收藏链接”任意请求本机或云metadata地址。事实验证标记不因AI摘要生成变成human_checked。

S02：未绑定对话可绑定本project；已绑定别项目返回CONVERSATION_BOUND。已有全局聊天用于多个项目时，显式选message片段导入ProjectSource+新primary Conversation，providerThreadId/sessionId不跨项目复用；原thread和消息不移动、不删除。先前metadata关系无法证明唯一归属的仅作source_import待用户确认。新Conversation沿用AgentProfile默认或现有单助手配置，不要求Agent Management UI。

S03沿用消息API；新增projectId验证、clientMessageId持久幂等（AgentConversationMessage新增可空clientMessageId，唯一conversationId+clientMessageId，纳入012），用户只能提交role=user，assistant/system由已授权Runtime或服务端写。读会话时同样检查project scope。S04由当前task/run提出建议；写建议不修改Brief或设置confirmed。

## 权限/异常/兼容

O/A/E/P可intake、改Brief、确认、绑定会话；V只读可见来源。Runtime只对任务授权的project提出建议，不能写human decision。跨workspace conversation/source返回404；同workspace但禁用成员403；源已变化409 SOURCE_UNAVAILABLE/CONTEXT_CONFLICT；source fetch错误不把创作主题丢失，保存为unverified note需用户明确接受而非自动退化。

旧from-inspiration保留single入参并桥接P02；旧from-agent保留thread来源信息；旧Project.brief作为migration-only initial revision，确认状态为legacy_unverified，绝不凭旧非空brief自动确认新contract。对managed-v2，旧写brief/operations API只能改变其原本有权的显示/运营字段，改变生产字段必须走revision/CAS，未知客户端返回UPGRADE_REQUIRED而非静默改库。

## 验收标准（待实现）

- **AC007-01**：两源同key并发仅一个Project、两份snapshot、一个draft revision；异payload相同key409。
- **AC007-02**：源被编辑/归档/删除后，原快照和任务引用仍可读；移除source只影响后继revision。
- **AC007-03**：全局conversation导入两个项目后thread分别隔离，原消息保留；直接绑定他项目失败。
- **AC007-04**：AI suggestion可比较/应用/拒绝；陈旧base不覆盖当前Brief，AI不能填人工confirmed。
- **AC007-05**：并发确认与保存遵循generation，Brief版本与任务绑定一致；切换项目不串消息。
- **AC007-06**：metrics/capturedAt缺失保持null/unknown，不生成伪热度；URL收藏不触发network工具。

交叉校验：006消费head/confirmed；008消费source fileVersion固定ref；009使用confirmed生产字段；010把revision/source digests冻结进Task.input；011限制网络/路径；012保留旧source/thread快照而不猜测关系。
