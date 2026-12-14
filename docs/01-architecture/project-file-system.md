# MaxSocial 项目文件系统规范

版本 1.2。本文定义本地目录、数据与存储模型对齐、项目与文件计数、命名、工程打包、云端同步、迁移清理和备份恢复的实施标准。现有数据库已有 `ContentProject`、`ProjectRevision`、`File`、`FileVersion`、`FileReference` 和 `StorageObject`，部分正式产物与离线交接包仍使用旧存储键。第一阶段交付桌面默认目录、旧库识别和工作区只读盘点。其余布局、模型调整、目录迁移和同步按第 7 节分阶段实施。

## 1. 领域对齐与计数规则

- **作品与目录身份。** 当前一个 `ContentProject.id` 代表一件独立生产、审核与发布的作品（对应集成契约中的 `Content`）。对话、视频与图文版本、任务重试、平台发布包均挂在同一 `ContentProject.id` 下；同一选题另建可独立审批发布的新作品时，才产生新的 `ContentProject.id`。本地路径中的 `<project-id>` 永久绑定 `ContentProject.id`；后续引入上层一对多选题/计划分组（`Project → Content`）时，仅增加逻辑聚合关系，不迁移磁盘目录。
- **「我的作品」计数。** 按当前账号在当前工作区有权访问的 `ContentProject` 记录由服务端统一计算，分别返回「未归档」与「已归档」总数，与分页、搜索词和当前列表已加载条数独立。默认展示未归档作品并按最近更新时间降序排列；归档视图按 `archivedAt` 降序排列，历史记录缺少 `archivedAt` 时以 `updatedAt` 兜底。
- **「项目文件」计数。** 按当前项目内未解绑（`detachedAt IS NULL`）且状态有效的 `FileReference` 对 `File.id` 去重计数。同一口播稿演进出三版时，项目文件列表计 1 项，版本历史展示 3 条 `FileVersion`。历史修订快照、工作区素材库、未采用候选、可重建缓存和离线交接包分别在各自查询范围内统计，不混入当前项目文件数。首版盘点以现有有效引用计数，排除已删除文件和旧格式的解绑记录，展示历史文件版本、引用用途和本机定位结果。旧资产记录另计，登记字节数来自托管对象记录。
- **「存储空间」计数。** 按实际存储后端的物理 `StorageObject` 汇总。同一存储位置内被引用的共享对象只计一次物理占用；界面分别显示「本机占用」「云端占用」「逻辑文件数」和「预计可释放空间」。
- **真相边界与模型前置补齐。** 继续使用 `ContentProject → ProjectRevision` 与 `File → FileVersion → StorageObject`，项目索引、权限和审批状态以 API 所属 PostgreSQL 为唯一权威。首次盘点沿用现有 Prisma 约束。共享素材和引用生命周期作为独立改动验收：
  1. `File` 允许脱离单一产出角色存在（`originProjectId` 可空以支持直接导入工作区素材库，同角色的多个素材使用独立槽位，保留每个项目唯一的正式成片入口及其版本历史，补充 `trashedAt`）；
  2. `FileReference` 支持多宿主引用闭环（`project`、`workspace_library`、`task_input`、`release`、`archive`、`asset_binding`）及软解绑字段 `detachedAt`。直接导入工作区素材时同时明确 `FileVersion.projectRevisionId` 和 `FileReference.projectId` 的无项目语义，确保从单个项目移除文件不会破坏其他项目引用、历史修订或发布包锁定；
  3. 迁移切换前兼容读取合法旧记录（`Asset`、`AgentArtifact`、`ContentVariant/ContentVersion`）。

## 2. 本地存放位置与 macOS 系统边界

| 内容 | 默认位置 | 职责与设置规则 |
| --- | --- | --- |
| 项目内容库 | `~/Documents/MaxSocial` | 「设置 → 存储 → 本地内容目录」可更改。所选目录即内容库根，切换前先展示最终路径并校验读写权限、剩余空间、文件系统类型与根目录标记。 |
| App 私有配置和设备状态 | `~/Library/Application Support/MaxSocial` | 由 App 托管，不随项目同步或导出。`local-services.json` 保存本地服务与内容根路径，`runtime/runtime.json`、`runtime/providers.json` 保存 Runtime 与供应商配置，本机目录安全书签（Security-Scoped Bookmark）与传输断点日志也保存在此。 |
| 可重建缓存与高频构建区 | `~/Library/Caches/MaxSocial` | 缩略图、流媒体读取缓存、渲染中间帧、引擎临时构建目录（如 `node_modules`/打包缓存）及自动化验收默认工作区（`acceptance/`，可通过 `MAXSOCIAL_ACCEPTANCE_DIR` 覆盖）。系统或 App 清理后可按需重建，不进入 iCloud 或 Time Machine。 |
| 待提交交付暂存 | `~/Library/Application Support/MaxSocial/runtime` 下按运行组织 | 唯一的待入库成片、离线草稿、待传字节和续传日志要存放在设备本地持久目录。交付校验完成后才可回收。 |
| 本机备份快照 | 内容库内的 `backups/`（可单独改到外置盘） | 保存一致性备份包。恢复演练必须输出到独立空目录。若备份仍在同一物理卷下，界面明确标注「本机同盘快照（不含异盘容灾）」。 |
| 交给用户的导出 | 导出时选定位置（首次默认内容库 `exports/`） | 导出可编辑工程或手动另存文件时使用。写入完成后交由用户管理，不纳入对象引用计数、自动同步或应用备份。 |

**macOS 初始化、iCloud 防护与异常兜底**

- **路径解析与防误建库。** Electron 主进程通过系统 API 解析 `Documents` 目录。首次安装且未自定义路径时初始化 `~/Documents/MaxSocial`。旧版本优先沿用显式设置的内容根（桌面配置优先于服务环境），其次识别仍有文件的旧默认目录 `~/.maxsocial/server-artifacts`。已登记目录迁移完成并通过校验后才切换。布局迁移引入内容库根标记，届时初始化接受空目录或携带同一库 ID 的目录，普通目录可选择专用子目录。
- **iCloud Drive 与 Time Machine 边界。** 初始化及打开内容库时检测目录是否位于 iCloud Drive（「桌面与文稿」同步）托管范围：
  1. 高频渲染缓存与依赖构建强制留在 `~/Library/Caches/MaxSocial`，禁止写入 `~/Documents`；
  2. 待交付成果和续传日志使用 App 私有持久目录。若内容库受系统云盘托管，界面提示系统可能释放本地副本；
  3. 读取本地 `StorageObject` 用 macOS Foundation 文件资源的下载状态判断是否需要取回，提示联网下载或在 Finder 中保留下载。对无法确认状态的文件标记「暂无法核查」。完整性验证等字节可读后再进行。
- **离线与权限异常。** 外置盘未挂载、目录授权失效、磁盘只读或 `maxsocial-store.json` 库身份不匹配时，阻断写入并展示具体原因与操作入口（重新挂载、重新授权目录、定位原内容库），同时保留待提交交付物，严禁静默回退新建一套空库。
- **凭据隔离。** 工作区默认模板、Skill、品牌、输出规格和同步策略随工作区保存；内容根路径、端口、代理、缓存上限及目录授权按设备保存。设备密钥与会话/Runtime Token 逐步迁入 macOS Keychain，服务端凭据加密存储。任何项目文件、清单、同步流和导出包严禁包含凭据、Cookie、私有配置或本机绝对路径。

新安装配置可在新建独立数据库时明确标记 `newContentStore: true`。这种配置没有显式存储路径时使用 Documents 默认位置，即使同一台 Mac 还留有旧版的托管目录。已有安装配置继续沿用原路径。

## 3. 内容库物理目录结构

```text
MaxSocial/
  maxsocial-store.json
  workspaces/
    <workspace-id>/
      projects/
        <project-id>/
          project.json
          revisions/
            <revision-id>/
              manifest.json
          runs/
            <run-id>/
              manifest.json
          packages/
            <package-id>/
              manifest.json
      objects/
        <sha256-prefix-2>/<object-id>
  backups/
    <utc-stamp>--<backup-id>/
  exports/
```

- **根标记（`maxsocial-store.json`）。** 记录 schema 版本、`storeId`、创建时间与最近维护状态。迁移、盘点和垃圾回收只处理持有合法根标记的内容库及库内受控路径（`workspaces/`），不触碰用户自行放入的其他文件。
- **只读投影清单（`project.json` / `manifest.json`）。** `project.json` 为数据库作品摘要的可重建投影（记录 `projectId`、显示标题、当前 `headRevisionId` / `confirmedRevisionId` 与更新时间）。修订、运行与发布包清单 在服务端事务提交后通过临时文件原子替换生成，手工修改磁盘 JSON 不会反向改写应用状态。
- **清单内容契约。** 清单记录所含文件版本的角色（`role`）、`fileId`、`fileVersionId`、`storageObjectId`、标准相对导出路径、`sha256`、`byteSize`、MIME/媒体属性、血缘来源（`provenance`）与权限范围。修订清单冻结 `parentRevisionId`、制作输入及 Skill/Template 版本。每次运行的结果清单记录输入修订 ID、任务/运行 ID 及本次实际产出的文件版本。重试生成新结果清单。待审和发布包锁定所选成片、封面、文案版本（`ContentVersion`）与具体审核决定（`ReviewDecision`）。生成新的运行结果时保留旧清单及其精确引用。
- **物理字节分片寻址（`objects/`）。** 正式字节按工作区隔离存储于 `workspaces/<workspace-id>/objects/<sha256-prefix-2>/<object-id>`，其中分片目录 `<sha256-prefix-2>` 固定取已验证内容 `sha256` 的前两位小写十六进制（`00`–`ff`），避免 CUID 时间前缀聚集导致单目录热点；文件名 `<object-id>` 使用持久 `StorageObject.id`。云端对象存储采用同构的工作区前缀键。历史旧路径对象在迁移完成前通过兼容适配器原位读取，迁移存储位置不改变 `FileVersion.id`、`StorageObject.id` 与 `sha256`。
- **受控离线交接包与工作区共享对象。** 服务端生成的不可变离线交接包（`handoff.tar`）作为受控 `StorageObject` 存入 `objects/`，并在对应 `packages/<package-id>/manifest.json` 及 `release` 引用中锁定，纳入备份与清理保护，不放入用户自由管理的 `exports/`。工作区素材库、收藏素材、跨项目引用与发布包在同一工作区内满足「相同 `sha256` + `byteSize` + 加密域」时共享底层 `StorageObject`，但各自保留独立的 `FileVersion` 血缘、来源与授权记录；严禁跨工作区物理去重。

## 4. 项目文件逻辑目录、命名与工程包规范

下表用于 App 内的「项目文件」视图及「导出可编辑工程」。应用内目录为基于引用与角色的逻辑视图，按实际存在条目展示；结构化简报、文案版本和审核记录在库内维护，导出时物化为标准文件。

| 目录 | 保存内容 | 标准文件名示例 |
| --- | --- | --- |
| `planning/` | 创作简报、内容方案和已确认决策 | `brief.json`、`outline.md`、`decisions.json` |
| `sources/` | 来源快照、取材记录、授权声明和使用位置 | `sources.json`、`material-bindings.json` |
| `assets/` | 实际采用的录屏、图像、音频、生成插图及外部导入原素材 | `screen--tinycharts--<file-version-id>.mp4`、`image--cover--<file-version-id>.png` |
| `content/` | 口播稿、图文正文、正式旁白、字幕及逐字对齐时序 | `script.md`、`copy.md`、`narration.mp3`、`subtitles.srt`、`caption-timing.json` |
| `production/` | 分镜或页面定义、时间轴、依赖锁定清单及场景工程源码 | `storyboard.json`、`timeline.json`、`pages.json`、`dependencies.json`、`engine/` |
| `outputs/` | 正式预览、封面、成片视频或图文轮播各页成品 | `preview.mp4`、`cover.png`、`final.mp4`、`page-001.png` |
| `review/` | 媒体质检结果及绑定确切版本的审核记录 | `qa.json`、`review-decisions.json` |
| `delivery/<platform>/` | 各平台规格校验、标题、配文和发布交接记录 | `title.txt`、`body.md`、`handoff.json` |

**命名、打包与安全约定**

1. **存储身份与显示名分离。** 工作区、作品、修订、任务、运行、文件版本和存储对象一律使用持久 ID。修改作品标题或文件显示名只更新元数据，不重写底层对象。同一项目允许存在显示名相同但 `File.id` 不同的文件。
2. **系统产物命名。** 单例角色使用小写 ASCII 与连字符（如 `caption-timing.json`、`final.mp4`），在同一修订或交付范围内唯一。可重复角色采用三位序号（如 `page-001.png`）或 `<role>--<slug>--<file-version-id>.<ext>`。文件扩展名以服务端实际嗅探验证的格式为准，不盲信上传声明。保留用户原始文件名用于界面展示，并在清单中映射标准导出路径。
3. **可编辑场景工程打包（`production/engine/`）。** 视频工程（Remotion / HyperFrames 等）和图文工程在对象存储与云同步中，将纯工程源码打包为确定性归档单文件（`engine.tar`，**严格排除** `node_modules`、构建缓存、`.git` 及环境变量秘密）作为一个 `FileVersion` 存储，配合 `dependencies.json` 锁定引擎、模板包、Skill 和依赖精确版本；仅在本地打开编辑/重渲染或导出可编辑工程时解压展开为 `production/engine/` 目录。字体与第三方模板仅在许可明确允许时随包内嵌，其余在 `dependencies.json` 记录版本、哈希与获取方式。
4. **能力分级标识与安全加载。** App 根据当前修订所持有的文件与依赖完整性，分别标识「可播放」（具备已验证预览/成片）、「可编辑」（具备文稿、时间轴/页面结构与源素材）、「可重新渲染」（同时具备完整 `engine`、锁定依赖及兼容的本地 Runtime 能力），缺项时逐条列出。导入或同步工程包时先校验清单摘要与全部字节 `sha256`，仅经显式授权的受控执行器可加载运行工程代码。
5. **版本序号与导出安全。** 修订在界面按序显示为 `r000001`、`r000002`……导出可编辑工程的根目录命名为 `<项目名>--r000003--<export-id>`，内含根级 `manifest.json`、独立校验脚本及当版所需字节；重复导出生成新 `<export-id>`，遇到同名目标拒绝静默覆盖。平台交接包继续兼容 `maxsocial.offline-handoff.v1` 格式。导出路径统一采用 UTF-8 NFC 规范化，保留中英文可读字符，剥离路径分隔符、控制字符、Windows/macOS 保留设备名及尾随空格或句点；单段文件名上限 180 UTF-8 字节，超长截断标题主体并完整保留字符边界、ID 后缀与扩展名；大小写不敏感文件系统（APFS 默认模式）下的折叠重名自动附加短 ID 消歧。日期目录采用 `YYYY-MM-DD`，机器时间戳统一使用 UTC `YYYYMMDDTHHmmssZ`，客户端按用户时区展示。

## 5. 流式传输与云端同步

- **运行模式与权威边界。**
  - **本机独立模式：** 本机 API 与本地 PostgreSQL 持有全部索引、权限与本地对象存储，无云端依赖即可完成全套创作与离线交接。后续接入云端工作区时，通过显式导入向导选择目标云工作区与迁移作品范围。
  - **云端工作区模式：** 云端 API 与数据库为唯一控制面权威，桌面端（Mac A / Mac B）与 Web 端共享完全一致的作品、修订、文件版本和审批 ID；设备本地内容库作为受控副本、离线固定存储和本地 Runtime 执行工作区运行，**不建立第二套独立的本地项目数据库做双向库同步**。
  - **存储适配器分工：** Cloudflare R2 或标准 S3 兼容对象存储作为正式 `StorageObject` 云端适配器；Google Drive 仅用于导出交接包投递与备份归档副本。云存储连通性测试与自动同步开关相互独立。
- **全链路流式与分片上传。** 将素材库上传从整包缓冲改为流式。分开验收素材上传的 32 MiB、Runtime 产物和对齐输入的 200 MiB 边界。超过现有上限前先确定字节计数类型、全链路限额和续传能力，Electron 主进程、Runtime 与 API 全程采用流式读写与哈希计算，支持长录屏与成片大文件传输。自动上传范围限于已纳入项目的源素材、文稿、工程包（`engine.tar`）、缩略图、预览/成片和审核证据；渲染中间帧、调试日志和未采用候选留在本机。上传按 `FileVersion` / `StorageObject` 增量去重执行：客户端携带幂等传输意图请求 staging，服务端核验工作区权限、文件大小、真实媒体格式与 `sha256`，全部必需对象 verified 后再原子提交 `ProjectRevision`。适配器支持 multipart 时持久化分片偏移以供断点续传，不支持时明确提示需整文件重传。
- **按需下载与状态呈现。** 作品列表优先拉取元数据与缩略图；预览与审片走受保护的 HTTP Range 流式播放（绑定短期读取租约 `accessLeaseUntil`）；进入本地编辑或重渲染时按清单拉取该修订缺失的源素材与 `engine.tar`。支持按项目开启「保留离线副本」。界面明确区分五种同步状态：「仅本机（未备份）」「同步中」「已同步」「同步失败」「版本冲突」。
- **离线容错与并发冲突。** 断网或睡眠期间的本地草稿与已完成待传产物持久保存在设备私有的 Runtime 持久目录中，界面显著标注「仅本机 / 尚未同步备份」。网络恢复后仅自动续传同一传输意图的文件字节，**绝不离线缓存或自动重放「确认发布」指令**。提交修订时以基准修订（CAS `expectedHead` / `generation`）校验：若云端已被其他设备更新，保留双方完整字节与草稿分支供用户选择合并或另建新修订，原已生效的 `ReviewDecision` 严格绑定原 `FileVersion`，任何新字节必须重新过审。

## 6. 目录迁移、旧结构兼容、归档清理与备份

- **更改本地内容目录（受控迁移）。** 首版只允许在空目录之间更改配置，现有库先盘点。迁移阶段先校验真实路径、文件系统、剩余空间和库身份，拒绝互相包含的源和目标根。盘点清单覆盖已登记对象、投影及需保留的旧路径；备份和用户导出单独处理。建立持久的维护状态，暂停领取任务并等待或暂存正在交付的内容。复制、核对字节和引用，在源与目标均冻结业务写入的状态下原子暂切配置。以只读模式核对项目列表、工程、待审播放及历史包下载，通过后提交切换并开放写入。验证前中断从维护记录恢复原设置。开放写入后若要回迁，先冻结并对账切换后新增的数据。旧副本在迁移验收后单独处理。
- **旧存储结构兼容与收敛。** 扫描并登记现有 `~/.maxsocial/server-artifacts`（`managed_artifact`）、`server-inputs`（`agent_input`）、历史 `offline-exports`、Runtime 目录及已获授权的准备工程目录。凡仍被 `ContentProject`、`AgentTask`、`ReviewDecision` 或 `PublishPackage` 引用的历史文件（含早期试跑/验收产物），一律原位建立兼容 `StorageObject` 映射或流式校验迁入新 `objects/`，在引用切换并通过校验前禁止列入可清理候选。新发起的自动化验收统一隔离在缓存区 `acceptance/`，若正式作品需采用其中文件，必须走正式导入登记。
- **归档与安全清理（GC 协议）。**
  - **归档：** 仅改变作品列表可见状态并写入归档修订快照（`ProjectRevision(kind=archive)`），完整保留历史工程、待审记录、已发布成片及离线交接包，不移动底层物理字节。
  - **空间清理：** 清理前先执行只读盘点，按真实引用闭包展示预计可释放空间及不可删对象的保护原因。以下对象受强制 Pin 保护，严禁物理删除：运行中/待续传任务引用、当前项目未解绑文件、工作区素材库活跃资产、待审/已批准版本、冻结的 `PublishPackage` 及离线交接包、归档快照、有效备份引用的对象，以及读取租约（`accessLeaseUntil`）尚未到期的流媒体对象。
  - **分级回收周期：** 已同步至云端且未开启「保留离线副本」的本地对象副本可安全释放为按需拉取状态；未提交且无引用的 staging / 临时文件超过 **24 小时**可回收；移入应用废纸篓的正式文件自 `trashedAt` 起至少保留 **30 天**，期间支持一键恢复。永久物理清理仅限工作区 Owner / Admin 显式确认触发，在排他删除围栏（`gcGeneration` fence）内二次复核零引用后执行，并写入审计事件。
- **一致性备份与隔离恢复。** 延续并扩展 `backup:store` 机制，在数据库快照锁窗口内一致保存 PostgreSQL 逻辑转储与全部受控字节（覆盖 `objects/`、兼容期 `managed_artifact`、`server-inputs` 及服务端持久化的 `offline-exports`），输出独立清单与外部信任摘要。设备私有目录内尚未上传入库的待传文件在备份面板单独提示「未纳入服务端备份」。恢复操作强制针对**全新空数据库与全新空存储目录**执行，先全量校验表行数、迁移摘要与每个对象的 `sha256`，待维护者在隔离环境核验无误且外发开关保持关闭后，再手动切换流量；严禁原位覆盖生产库。

## 7. 实施与验收顺序

| 阶段 | 实施范围 | 验收标准 |
| --- | --- | --- |
| **1. 默认目录、已有库识别与只读盘点** | 沿用现有文件模型，识别显式配置及旧默认根，落地 Documents 默认路径、权限计数及项目引用盘点。 | 新工作区使用 Documents 默认目录。已有库路径和历史引用可读。用既有作品核对项目数、文件引用及待审视频播放。 |
| **2. 清单投影、分片存储与可编辑工程导出** | 独立验收共享素材和多宿主引用模型，保留正式产出槽的版本行为。实现 `objects/<sha256-prefix-2>/<object-id>` 流式落盘、修订/发布包 `manifest.json` 原子投影、`engine.tar` 确定性打包，以及视频与图文「导出可编辑工程」。 | 一条视频作品和一组图文作品均可导出完整可编辑工程并通过独立脚本校验；修改项目或文件名不移动底层对象；局部补素材或改口播只新增受影响 `FileVersion`，历史待审包与离线交接包照常播放下载。 |
| **3. 旧结构兼容迁移与安全清理（GC）** | 对齐旧 `server-artifacts`、`server-inputs`、`offline-exports` 与历史被引用验收文件；实现更换本地内容目录的维护窗口迁移与中断回退；上线引用闭包盘点、30 天废纸篓与围栏式 GC。 | 更换内容库目录后作品数、版本引用、`sha256`、待审流式播放和交接包下载 100% 一致；模拟复制中断可无损回退原路径；跨项目共享文件单方移除不影响另一方，仍被引用的历史验收文件绝不进入可清理列表。 |
| **4. 云端增量同步、多机协同与隔离恢复** | 接入 R2/S3 正式存储适配器与大文件分片断点续传；打通多设备按需流式预览、工程拉取、离线固定与 CAS 冲突保护；完成扩展后的全量备份与隔离恢复演练。 | Mac A 制作至待审后，Mac B 可直接流式审片并拉取同版可编辑工程继续修改；断网续传、幂等重试与双端并发改稿均完整保留双方字节且不绕过重新审批；备份包在全新隔离环境 100% 校验恢复通过。 |

[创作系统](../00-product/creation-system.md) · [领域模型映射](maxsocial-integration-contract/02-DOMAIN-MODEL-MAP.md) · [文件版本与删除契约](maxsocial-2.0-contracts/MS20-008-file-system.md) · [本地与云端传输契约](maxsocial-2.0-contracts/MS20-011-cloud-local-electron.md) · [增量迁移与回滚契约](maxsocial-2.0-contracts/MS20-012-migration-rehearsal.md) · [备份与恢复](../02-domain/backup-restore.md) · [离线交接包](../02-domain/offline-handoff.md)
