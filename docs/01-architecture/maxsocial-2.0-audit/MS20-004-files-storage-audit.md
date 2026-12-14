# MS20-004 — 文件、存储与完整生命周期

基线b41a47cf。文件必须覆盖创建→组织→存储/同步→版本→审阅→发布→归档→恢复，不能仅把本地路径渲染成附件列表。本轮没有访问业务数据库或修改实际文件根。

## 现有对象与物理字节

| 对象 | 元数据/字节位置 | 访问与安全 | 能力边界 |
| --- | --- | --- | --- |
| AgentTask输入文本附件 | Asset(source agent_input)，默认`~/.maxsocial/server-inputs`（MAXSOCIAL_AGENT_INPUT_DIR） | user创建，Runtime bearer按workspace下载；文本大小700KiB，文件名清理、0600 | 不是通用媒体上传；备份当前不收录这一独立字节根 |
| Runtime执行工作目录 | runtime-artifact-store.ts：任务目录、Skill快照、attachments、工作文件 | Runtime本机，config.ts解析artifact dir；文件权限与安全文件名 | 非服务端文件树、未必云端可用；未上传中间文件不在DB恢复范围 |
| AgentArtifact | DB taskId/runId/clientKey/kind/byteSize/storageUrl/metadata | 可为仅引用；只有maxsocial-artifact://ID标识托管字节 | 不能把任意file://或外部URL当可下载已托管文件 |
| 服务端托管产物 | managed-artifacts.ts：MAXSOCIAL_SERVER_ARTIFACT_DIR，默认`~/.maxsocial/server-artifacts/<workspaceId>/<artifactId>` | ID白名单生成路径，上传≤200MiB，流式SHA-256/大小，视频ffprobe；临时写再rename | 本地磁盘适配，非S3/R2/OSS；没有multipart/resume、跨设备sync或短期签名URL契约 |
| Asset | 单projectId、AgentTask/Artifact FK、role/reviewStatus/recipe、metadata | workspace/project/task约束，作品asset content需membership | 不是可多项目引用的File；metadata哈希不等于统一FileVersion |
| 内容版本 | ContentVariant currentVersionId→ContentVersion(title/body) | 保存时版本冲突保护；审阅绑定当前copy | 只覆盖平台文案，不是二进制版本树或Brief版本 |
| RenderOutput | 未发现独立Schema/接口 | 渲染由RuntimeExecutionResult + AgentArtifact表达 | 不新增第二种渲染产物实体替换现链 |
| 发布包 | PublishPackage.packageItems/checklist + PublishJob，引用精确copy/version/media | work-review digest、审核、目标覆盖、任务分平台 | 通用包记录可更新，不能称所有包都是已锁定不可变ReleasePackage |
| 离线交接包 | `<workspace>/offline-exports/<exportId>/handoff.tar`，audit记录manifest/包sha256 | 导出重校验字节/审批，workspace认证下载，payload含verify.mjs | 有不可变导出快照，但不是统一Export/File模型；审计保留影响包索引和备份 |
| 数据库与产物备份 | operations/backup.ts，database.dump+artifacts.tar+manifest | 快照锁、trusted manifest hash、schema/migration/table counts/逐件hash | 只收托管AgentArtifact和已审计离线包，不收外部URL、输入字节根和未上传Runtime结果 |
| 原型上传 | browser objectURL + sessionStorage元数据 | 页面离开/reload需重选二进制 | 不能用于真实素材持久化或备份恢复 |

## 按生命周期审计

| 环节 | 已有能力与证据 | 2.0缺口/决定 |
| --- | --- | --- |
| 创建/导入 | 受控文本输入、Runtime产物binary upload；prepared-project复制工程 | 通用用户图片/视频/文档导入、来源许可、失败重传；复用现有hash与workspace检查 |
| 组织 | projectId、role/kind、source、任务血缘；原型tags/集合 | 无统一Folder/FileReference/跨项目引用/移动改名；逻辑目录不得强制等同磁盘目录 |
| 存储 | 托管本地字节与受保护读取；byteSize/sha256、视频媒体探测 | cloud/local StorageAdapter、Range/断点、配额、病毒扫描hook；当前controller返回完整StreamableFile，不能宣称Range已完整支持 |
| 版本 | 文案ContentVersion；替代任务另起Asset并保留旧审批/包 | 稳定File身份+immutable FileVersion+StorageObject；新增版不覆盖已批准字节，不能以filename唯一化 |
| 预览/审阅 | preview/final_video显式区分、作品内播放、Asset审批、copy当前版 | 审批当前以final_video为主；图片/音频/文档通用审批和comment锚点需扩展 |
| 发布/导出 | exact copy+approved final、每平台任务、离线校验 | 保留package digest；新FileVersion需锁定引用与hash，避免包引用漂移 |
| 归档 | ContentProject/PublishPackage archivedAt/reason/previousStatus；活动任务/发布job阻止项目归档 | 是逻辑隐藏和恢复，不是物理搬运或完整ArchiveRecord；不能归档时清理仍被包引用字节 |
| 恢复 | restore恢复状态；DB+managed bytes独立还原历史通过 | 通用文件软删除/回收站、引用计数、retention、恢复冲突与云本地同步未实现 |

## 当前保护与剩余风险

- uploadArtifactContent先写临时文件校验，再在fenced事务内rename/update storageUrl；数据库与文件系统不是同一原子事务，rename后DB失败/进程崩溃可能留孤立字节。需要reconciliation，不以“临时名”直接删除所有未引用文件。
- readTaskArtifact检查托管标识、workspace/task以及文件大小；不是每次读取重新SHA-256。导出/备份会做哈希验证。未来storage stat/integrity策略需明确。
- reviewAsset只允许当前成品；已批准资产不可改判，新产物另起任务（project.service.ts reviewAsset；publishing/work-review.ts）。不把当前Asset updatedAt当版本控制。
- projectId/agentTaskId关联有SetNull，Workspace/部分上游有Cascade；未来删除策略不能沿现有FK盲删共享StorageObject。当前没有经引用闭包验证的垃圾回收服务。
- 输入附件 `file://`根使用路径resolve/prefix检查，未达到prepared-project的realpath+逐目录symlink拒绝强度；保留本机可信根假设并在MS20-011/043补负例，不宣称所有文件路径均已抗链接绕过。
- 离线包凭SHA256SUMS检测损坏，不是数字签名；应独立保存可信manifest哈希。包准备/导出不是发布授权。
- 备份持有SHARE锁会阻塞写入；大容量扩展须评估窗口、原子对象与增量策略。不能把现有3.4GB历史成功推广为任意规模SLA。

## 统一File System的增量方案（设计，不建表）

1. 保留Asset/AgentArtifact ID和所有包/任务关系；物理字节作为StorageObject候选，现有托管根先由LocalManagedAdapter封装，不迁移磁盘布局作为第一步。
2. File是用户可组织的稳定逻辑身份；不可变版本绑定storageId/hash/媒体属性；FileReference关联workspace/project/task/run/release。Asset作为可复用素材语义，不另复制同一二进制。
3. Folder仅逻辑目录；01 Research等为可配置初始化规则，Skill可以扩展，UI不得暴露原daemon真实路径。
4. 旧Asset先生成映射清单：一Asset→File/Version候选；重复artifact引用建立引用而非copy；记录unclassified和仅本地引用待补传，不能虚构已托管字节。
5. 删除先去引用/软删除；只有所有项目、产物、发布包、离线导出、归档保留闭包都释放，且保留期过后才GC；运行中任务和备份pin阻止回收。
6. expand→可重复backfill→计数/hash/旧ID对账→双读影子核验→切换→保留回滚；不首轮rename/drop表。失败回退旧读路径，禁止dual-write出两份不同审批真相。
7. MS20-008先给ERD和API/ACL/retention契约；MS20-011定义Web/本地边界；MS20-012提供演练与回滚脚本设计。本轮不执行这些迁移。

## 恢复覆盖账本

历史`backup-restore-2026-11-04.json`：55表/249引用文件，独立空库/新文件根，原库未覆盖；queue、审批、下载、offline bundle与血缘对比。源码恢复拒绝原库、非空库/既有目录、坏清单/坏hash、路径穿越与链接。当前保证不覆盖输入文本字节、未上传成果、外部源内容、云对象、PITR和跨机器依赖配置。

新验收应逐环节验证：双项目共享File→新版本→旧审批失效→包锁定旧版本→去掉一个项目引用另一仍下载→归档→独立备份恢复→hash及权限一致。先在隔离库设计，再申请进入下一阶段执行。
