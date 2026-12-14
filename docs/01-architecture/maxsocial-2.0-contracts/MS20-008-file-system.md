# MS20-008 — 文件版本、共享引用与删除安全契约

**状态：设计完成、待评审，未实现。** 依赖004/007/010。当前只有Asset/AgentArtifact及server managed bytes、文案ContentVersion、离线tar与备份；新文件记录并未存在。优先把旧存储适配成File视图，不复制Runtime或媒体流水线。

## 实体关系

```mermaid
erDiagram
 Workspace ||--o{ File : identity
 File ||--o{ FileVersion : immutable_content
 StorageObject ||--o{ FileVersion : verified_bytes
 File ||--o{ FileReference : shared_use
 FileVersion o|--o{ FileReference : exact_pin
 Folder o|--o{ FileReference : placement
 Folder o|--o{ Folder : parent
 ContentProject o|--o{ FileReference : project_scope
 AgentTask o|--o{ FileReference : input_pin
 PublishPackage o|--o{ FileReference : release_pin
 ProjectRevision o|--o{ FileReference : archive_pin
 AgentArtifact o|--o| FileVersion : output_origin
 Asset o|--o{ FileReference : library_semantics
 FileVersion ||--o{ ReviewDecision : exact_approval
```

## 字段和约束（拟增5种文件记录）

| 记录 | 关键字段与约束 | 真相边界 |
| --- | --- | --- |
| File | id/workspaceId/defaultName/kind/headVersionId/revision/state=active或trashed/createdBy/createdAt/trashedAt | 稳定逻辑身份，改显示名不改内容/审批；不保存任意物理path |
| FileVersion | id/workspaceId/fileId/ordinal/parentVersionId/storageObjectId/sha256/byteSize/detectedMime/media/provenance/agentArtifactId?/contentDigest/createdBy/createdAt | 唯一(fileId,ordinal)，parent必须同file；不可改字节字段；verified对象才可成版 |
| StorageObject | id/workspaceId/backend/key/sha256/byteSize/state/ingestOwner/ingestExpiresAt/gcGeneration/retentionUntil/accessLeaseUntil/integrityAt | backend/key仅server/adapter可见；staging→verified→committed后可被版本引用；每对象一个权威位置 |
| FileReference | id/workspaceId/fileId/versionId?/mode/ownerKind/ownerKey/ownerFk/role/slot/folderId?/displayName?/revision/createdAt/detachedAt? | owner采用closed union和真实FK列，exactly-one合法owner；唯一(ownerKey,fileId,role,slot)；pinned必须versionId且同file |
| Folder | id/workspaceId/projectId?/parentId?/name/revision | parent同workspace/scope，不能构成环；目录仅逻辑组织，不移动物理字节 |

FileReference ownerKind=`workspace_library|project|task_input|release|archive|asset_binding`。物理FK列分别projectId/taskId/packageId/archiveRevisionId/assetId；workspace_library由workspace FK承载。`ownerKey`仅服务器从kind+ID构造，不能靠泛型任意entityId跳过FK。role/slot区分脚本、参考、封面、final等用途。task_input/release/archive必须pin确切FileVersion；project工作引用可follow_head；release/archive/task引用不可经通用F08由用户伪造。Folder只可放project/workspace的用户可组织引用，不能移动系统pin。

FileVersion.provenance含sourceSnapshotIds、projectRevisionId、taskId/runId/root/retry/sourceArtifactId、Skill/Template/recipe pin、provider/tool版本、人工输入/AI标记、license/rights声明及来源；未知许可为unknown，不默认为可发布。多项目共享同File时使用多个FileReference，不把Asset.projectId改成万能数组。旧Asset作为project material/library语义保留，通过asset_binding连接。

同workspace+hash+byteSize+encryptionDomain可做**服务端**物理dedup；不能跨workspace去重泄露存在性，也不能因猜中hash获得文件引用。相同字节、不同创作来源可共享StorageObject但保留不同FileVersion及provenance。detectedMime/媒体探测/病毒扫描hook未通过不可对外提供；v1沿用200MiB上传上限，通用大文件/分片属于011以后适配。

## 生命周期与版本状态机

```mermaid
stateDiagram-v2
 state FileIdentity {
  active --> trashed: explicit plan and confirmation
  trashed --> active: restore within retained bytes
 }
 state StorageBytes {
  staging --> verified: bytes hash MIME media match
  verified --> committed: version and refs transaction
  staging --> expired: upload timeout cleanup
  verified --> expired: uncommitted staging retention
  committed --> quarantined: integrity mismatch
  committed --> gc_pending: no pins and retention satisfied
  gc_pending --> committed: new legal pin before delete fence
  gc_pending --> deleting: transactional exclusive fence
  deleting --> purged: physical delete confirmed
  deleting --> deleting: retry failed physical delete
 }
 state VersionHistory {
  version_1 --> version_2: create immutable successor
  version_2 --> version_3: explicit edit or replacement
 }
```

版本箭头不是变更旧行；写新FileVersion+CAS File.headVersionId，旧输出、审批和release pin保持。共享File.head变化时，follow_head引用的新候选需重新审核；pinned引用继续指旧版但旧release是否可继续发送由006/010当前资格和显式历史发布策略决定，不能自动跟到新字节。

## 接口契约与上传提交

**F01–F13**见总表；F05/F07的transport详011。`UploadIntent`是StorageObject staging+CommandReceipt表达的服务端意图，不另造UploadTask/UploadIntent表。上传ID是opaque服务器ID，Web不提交objectKey/磁盘路径。

```json
{
  "fileId":"file-existing",
  "parentVersionId":"fv-1",
  "projectId":"project-a",
  "filename":"script-v2.md",
  "byteSize":2048,
  "declaredMime":"text/markdown",
  "sha256":"64-lowercase-hex"
}
```

F04返回uploadId、有效期、byteEndpoint、上限，不返回本机路径或长期云凭证。F05流式写staging、检查sha/size/MIME及媒体属性；重复相同内容返回同verified结果，异内容同key冲突。F06需要expectedHeadVersionId（创建新File时null）、expectedGeneration（有项目关联时），在project→file/objects锁顺序下核验上传人/域/verified状态/parent，创建不可变Version、更新File head、建立project ref、写audit/receipt。对头版本冲突，staging保留到期可显式创建分支副本，不覆盖另一编辑者。

T07–T09产物导入复用同一commit服务，agentArtifactId映射唯一或content-matched幂等，不重复建File。当前已托管的旧产物可直接注册StorageObject pointing to原managed ID key，边界验证后无需复制字节。

F08用户创建project引用必须已有源FileVersion读权限，权限取交集而不是知道ID即可共享。versionId跟file不符422；跨域404。F09去引用只置detachedAt，返回bytesDeleted=false。恢复引用可F08新ref或受控复原，历史pin不可消失。F10先trash全File须无其他活跃project/library用户引用；有其他用户scope只能F09移除当前ref，不能把共享File隐藏给全部项目。

### 读取与可见版本

File可见不等于所有历史版本可见：project用户只能读其合法live/pinned引用覆盖的版本和明确授权历史；workspace_library授权可读该library公开的版本集。源文件从别项目引用时需当时合法读权和同域写权；引用不能放大访问到未授权版本。URL、下载和预览都验证scopeReferenceId，不仅前端File树过滤。

F07返回hash ETag、正确Range/206、Content-Length/Disposition；unsupported range416。历史已purged字节返回410（已知有权元数据），缺失/损坏返回503 STORAGE_UNAVAILABLE或INTEGRITY_ERROR并隔离，禁止返回空文件当成功。

## 删除和GC的严格协议

默认设计保留期：trash至少30天；未提交staging24小时；审批/安全决定及已发布引用的保留策略默认不自动清理，需workspace policy评审。并非当前已生效配置。approved/released/archive/backup pin永不因“最后一个界面引用删除”自动解除。

1. F12只读返回planDigest、references/pins、最早eligibleAfter和短期确认描述；显示此操作是去当前引用还是删除File。引用清单按调用者权限脱敏，不泄露别项目内容。
2. F09/F10有明确用户操作确认，事务内重查generation/ref修订。若系统pin存在，可将用户引用移除，但不能因此清理文件；全File trash仅无其他活跃用户引用且保留历史pin。
3. F13仅O/A显式授权GC计划，worker持受限delete scope；扫描candidate需File已trash、保留期届满，且所有未释放Version历史/published/review/Task/Archive/Backup pins满足策略。计数缓存只是加速，不能作删除证明。
4. 在按ID排序的StorageObject锁内重算引用闭包与政策版本，把gc_pending→deleting并增加gcGeneration。新ref/new version提交必须锁同对象，deleting或purged拒绝；不能在delete I/O期间放进新引用。gc_pending尚未取得deleting fence时，新合法pin可取消候选。
5. 为已授权流读取/临时签名URL保存保守`accessLeaseUntil`，新读取必须在对象未deleting时原子延长；GC等其到期再fence。不能删除正在下载或尚有效URL所需字节。
6. 物理删除在事务外，以objectId/gcGeneration幂等执行；失败留deleting重试，确认provider stat不存在后才purged。元数据/事件/sha仍保留tombstone；没有“先删DB再删文件”。恢复purged文件不承诺可成功，只能从备份导入新版本并保持来源。
7. 任何全库/工作区删除都需同样闭包与备份保护，不直接依赖旧Cascade。一项目去引用不能删另一项目、旧发布包或归档仍需的字节。

## 审批、归档和恢复连接

R01绑定FileVersion而不是File.head。替代版本不会继承旧decision；Asset/Variant旧status同事务投影，shared File被不同项目使用时ReviewDecision按project/purpose隔离。archive用ProjectRevision(kind=archive)+系统ref固定当时版本与release；不移动磁盘目录、不创造ArchiveRecord表。restore先验证这些版本及字节hash/availability，失败保留snapshot并给blocked，不重渲染替代丢失成果。

备份必须覆盖File/Version/Ref/Object/Folder映射、ProjectSource/Revision/Review、managed bytes和server-inputs。Runtime未上传working dirs另列`local_only_unbacked`，不能假设DB恢复可重建。MS20-012定义清单、映射与孤儿对账，未执行。

## 权限、异常与兼容

文件编辑O/A/E/P；viewer可合法读，无upload/trash/export授权。永久GC/retention只O/A，Runtime只自己run输出写入；云票据/本地handle都不能调用GC。恶意path、symlink、MIME伪装、同域无ref、越权share、过期票据均拒绝并审计。

409 HEAD_CONFLICT/CONTEXT_CONFLICT保留staging与草稿；423 REFERENCE_PINNED阻止物理清理；413/415/422分别大小/MIME/hash；404不可见引用；存储故障503不推进task或approval。Range/hash访问不能把secret路径返回用户。

旧Asset content/AgentArtifact content继续通过same adapter读原ID，managed-v2版本/引用guard不可绕过。未知/外部file://只登记unmanaged引用，不能凭路径直接迁成verified；旧AgentArtifact clientKey映射保留；不默认对历史资产赋final_video或approved。

## 验收标准（待实现）

- **AC008-01**：同File被项目A/B共享字节；A去引用后B预览/hash不变，系统pins不减少。
- **AC008-02**：创建v2后v1和旧包仍是v1 hash，当前新候选需重新审阅，source/Task血缘完整。
- **AC008-03**：head并发提交一成一冲突，未验证/MIME伪造/坏hash不能成版或completed。
- **AC008-04**：GC与新增引用/读取/归档/备份pin竞态只有合法一方成功，不出现悬空可下载引用。
- **AC008-05**：归档/独立恢复含精确所有引用版本；缺字节blocked，不能生成伪恢复成功。
- **AC008-06**：跨workspace或无source ref共享被拒绝；viewer合法Range读但不能任意历史版本/物理key。
- **AC008-07**：两个相同hash不同来源保留provenance；dedup不能成为探测他人文件的接口。

交叉约束：007的source/Brief只引用精确version；009授权只给计划所需version；010完成/审批消费verified；011云本地不改上述ID；012回填对账及删除安全先于GC启用。

## 项目编辑与共享File头版本的边界补充

File.head是文件视图的最新版本，ProjectRevision.fileBindings是确切生产输入，两者不能隐式等同。F06 intent=edit_bound_input时，必须同事务创建替换绑定的draft ProjectRevision并返回draftRevisionId，head变动使当前候选需重新确认/审阅；旧confirmed revision和已运行Task输入仍固定，不原位修改。intent=project_reference仅增加候选资料，不自动改已确认输入；library_import可无projectId，需workspace编辑权。UI必须明确“新版尚未应用”或展示新draft，不能在Canvas显示v2却悄悄执行v1。

其他项目B的pinned输入不会因A改File.head自动换版。B的follow_head资料引用可看到新版可用，但正式采用仍经P03/P04生成确认版本；Task/release/archive引用始终pin旧确切版本直到用户明确创建新候选。T09任务输出导入不使用用户edit_bound_input意图，不生成改写生产输入的draft，以免产物完成反向改变自身inputDigest。

FileVersion.provenance/许可记录不可变；更正来源或许可需要同字节的新Version或独立受审决策并重算dependencyDigest，不通过改metadata逃避重审。StorageObject.ingest保存expectedSha256，verified时server重新计算sha256；两者不同拒绝commit，不能把expected hash当已验证。
