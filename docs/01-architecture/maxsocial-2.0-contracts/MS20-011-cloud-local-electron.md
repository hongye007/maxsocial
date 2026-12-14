# MS20-011 — Cloud/Local与Electron macOS边界契约

**状态：设计完成、待评审，未实现。** 依赖003/004/008/009，并在本阶段完成MS20-037所需架构/威胁模型输入；不宣称已完成MS20-037全部桌面验收。当前Electron只有Runtime六项桥接、shell导航和本机服务启动，没有通用文件IPC、云同步或内置原文浏览器。

## 总体架构和实体关系

```mermaid
flowchart LR
 Web[Web renderer] --> API[Nest control plane / RBAC]
 Desktop[Electron renderer] --> API
 Desktop --> Preload[typed preload]
 Preload --> Main[trusted main / LocalFileAdapter]
 Main --> Disk[user-granted directories / cache]
 Main --> API
 API --> Meta[shared project/revision/file/task metadata]
 API --> Storage[StorageAdapter / managed bytes]
 Runtime[existing Runtime daemon] --> API
 Runtime --> Workdir[granted recipe input / task workdir]
```

```mermaid
erDiagram
 ContentProject ||--o{ FileReference : same_Web_Desktop
 FileVersion }o--|| StorageObject : authoritative_location
 AgentRuntime ||--o{ AgentTask : existing_execution
 AgentTask }o--|| CapabilityGrant : server_authority
 CapabilityGrant ||--o{ LocalHandle : device_bound_concept
 CommandReceipt ||--o| TransferPlan : durable_result_concept
 TransferPlan ||--o{ LocalJournal : device_progress_concept
```

LocalHandle、TransferPlan、LocalJournal是适配层/收据结果或本地日志概念，**不新增同名Prisma表**；server不保存真实路径。每个StorageObject一个权威backend/key；同FileVersion在Web/Desktop共享ID与SHA。本机cache只是可丢缓存，不是新版本；本机尚未上传结果标local_only/unbacked，不冒充server committed。

V1默认沿用API本地managed存储，无需S3/R2/OSS才能实现VS01。后续CloudAdapter实现相同接口，不更换业务ID。Desktop local-only部署仍通过本机API持有metadata/权限/文件根；浏览器不能直接访问file://。混合模式优先server权威版本，设备只做明确同步，不写另一个独立项目数据库。

## StorageAdapter / LocalFileAdapter接口（设计）

```ts
interface StorageAdapter {
  stage(input: {objectId: string; maxBytes: number; expiresAt: string}): Promise<StageHandle>;
  write(handle: StageHandle, bytes: AsyncIterable<Uint8Array>): Promise<VerifiedStat>;
  stat(objectId: string): Promise<VerifiedStat>;
  read(objectId: string, range?: {start: number; end?: number}): AsyncIterable<Uint8Array>;
  commitVerified(handle: StageHandle, expected: {sha256: string; byteSize: number}): Promise<void>;
  deleteFenced(objectId: string, gcGeneration: number): Promise<void>;
}
interface LocalFileAdapter {
  pick(purpose: 'import'|'prepared_project'|'export', constraints: PickConstraints): Promise<SelectionHandle>;
  stat(handle: SelectionHandle): Promise<SafeFileStat>;
  importToUploadIntent(handle: SelectionHandle, uploadId: string): Promise<TransferResult>;
  exportExactVersions(destination: SelectionHandle, manifest: ExportManifest): Promise<TransferResult>;
  revoke(handle: SelectionHandle): Promise<void>;
}
```

Folder/move/rename是008的metadata命令，不要求StorageAdapter把物理目录move/copy当组织操作。read Range规范start/end为字节闭区间，防越界、多个Range不支持时416；下载票据60秒，绑定workspace/subject/version/ref/method，不能用于写、跨版本或获取永久key。签名URL只有adapter已安全支持时返回，否则使用认证stream；服务端派发前重验grant/ref并更新accessLeaseUntil保护GC。不能把签名URL当不可撤销长期授权。

UploadIntent使用008的StorageObject staging+CommandReceipt，单请求200MiB为首版边界；multipart/resume为adapter能力声明，未实现时返回unsupported，不伪造断点成功。中断可用同uploadId/status确认，不能无界缓存大文件在renderer内存。传输SHA由写入端重算，不能接受客户端stat代替内容验证。

## Runtime handshake与任务边界

扩展已有heartbeat/readiness，不注册第二Runtime：`{protocolVersions,contractVersions,manifestDigests,capabilities,providers,storageCapabilities:{stream,range,multipart},localGrantDescriptors:[{handleId,projectId,purpose,expiresAt}],maxArtifactBytes}`。descriptor不含真实路径/凭据；本机配置仍负责目录允许根。API preflight按同一个Runtime判定完整能力，不跨多个在线runtime拼凑“ready”。

Web新任务提交preparedProjectHandle，server引用已授权descriptor，Runtime本机解析后执行既有prepared-project realpath/symlink/fingerprint检查；legacy preparedProjectDirectory仍仅原路径兼容，不扩展给任意新Web请求。grant必须同时匹配runtimeId/device/project/plan，不能换设备复用。没有已配本地目录时Web显示“需要桌面/Runtime授予工程”，不提供任意绝对路径浏览。

## Electron IPC（D01–D04）

沿用main/preload/renderer、contextIsolation、sandbox和禁止nodeIntegration；只增加typed、严格运行时schema、主frame+webContents+可信API origin+user gesture校验。D04继续调用现有RuntimeManager，不接收任意shell命令。当前validateSetupInput只校验HTTP(S)不够：新设计API origin必须匹配登录会话的已确认服务器配置，禁止携带session token注册到renderer临时传入任意主机。仅loopback开发HTTP，非loopback默认TLS且拒绝URL凭据/重定向到其他origin。

| IPC | 请求/响应 | 必须的本机验证 |
| --- | --- | --- |
| files:pick (D01) | project/purpose/allowlisted类型 → handle、显示名、大小 | 系统picker；单次手势；handle保存main私有内存/受保护journal；无path回传 |
| files:import (D02) | selectionHandle/uploadIntentId → transferId/progress | 校验handle所属会话/用户/device/project/purpose与大小/MIME；main流式读，API验证hash |
| files:export (D03) | exact version IDs/package digest/destinationHandle → manifest结果 | 用户显式选导出目的地；无任意覆盖；不执行下载文件 |
| runtime:* (D04) | 原6方法、redacted status/logs | trusted main frame+server origin pin；状态/日志不暴露token，start不代表grant可用 |

handle不可猜测、不可转移、最短作用域、超时/登出/导航撤销；重新打开需重新选择/验证。长传输必须有显式授予持续权限，不因重启自动扩大；需要OS安全书签时由main保管、重启复核，尚未实现，禁止把可读字符串路径当bookmark。

执行前realpath+lstat校验根和symlink，读取/写入时仍校验，避免检查后替换目录的TOCTOU。平台支持时使用fd/no-follow和临时文件原子替换；如果无法保证被授权对象稳定，拒绝操作或要求重新选择，而不是声明沙箱已安全。导出同名文件默认报conflict，覆盖需单独显式确认；不把下载完成视为发布。

## 同步/传输状态机与离线冲突

```mermaid
stateDiagram-v2
 [*] --> local_only
 local_only --> transfer_pending: explicit import or sync policy
 transfer_pending --> transferring: valid grant and network
 transferring --> verified: bytes hash matches
 verified --> synced: server version commit CAS
 transferring --> interrupted: disconnect or sleep
 interrupted --> transferring: same intent supported resume
 interrupted --> transfer_pending: explicit restart if no resume
 verified --> conflict: server head changed
 conflict --> synced: explicit new version or file fork
 transferring --> revoked: grant or membership revoked
 synced --> local_only: new local edits, original server version unchanged
```

synced是某一版本的传输结果，不是同路径以后永远同步。baseVersionId/expectedHeadVersionId比较server版本；并发本地/云端编辑不“最后写入覆盖”，保留双方字节，用户显式创建后继或新File并保存provenance。仅改本地文件名不创建新内容版本；外部程序改字节要重新hash，不能继承旧批准。冲突/断线保持本地journal，UI报告local-only/unbacked，不把cloud缺件当全部完成。

L01 transfer plan以CommandReceipt accepted结果冻结manifest/目的作用域，main保存transferId/版本/hash/偏移（adapter支持时）；完成需server verified+版本commit收据，客户端reported progress不决定Task completed。后台大传输若将来需用户可管理Task，必须扩展既有AgentTask capability，不另建FileTask调度系统。

### 撤销和后台行为

- 关闭mac窗口≠退出；当前before-quit会停止Runtime及本机服务，不能承诺应用退出后执行继续。设计启动/退出提示未完成任务，选择安全暂停/停止；OS驻留策略到MS20-039再实施。
- 网络断开/系统睡眠→传输interrupted，计算任务依既有lease watchdog停止或进入未知执行干预；醒来不自动重放生产，仅按010验证computed finalization。
- 角色/Runtime/handle/grant撤销触发新票据拒绝，已有进程最多到下一受控tool/lease边界停止；明确记录stop pending，不能宣称撤销瞬间操作系统已杀所有子进程。
- secrets使用主线程受保护配置，迁往macOS Keychain是设计目标；不向Web renderer或支持日志返回完整runtime.json。当前文件令牌权限和regex脱敏不等于已完成Keychain实现。

## 权限、异常、兼容与Threat Model

权限是server active membership ∩ project/file scope ∩ CapabilityGrant ∩ device-user handle。V可网页合法读取，不可调用import/export privileged IPC；server admin不能无手势取本机任意目录。IPC requester必须真正主frame，不能同origin iframe冒充；旧6方法逐步强化而非重建桥。

| 威胁 | 设计拒绝点 | 验收关联 |
| --- | --- | --- |
| XSS/iframe发任意path/command | strict IPC schema、main-frame/gesture、opaque handle，无shell入口 | AC011-01 |
| 注册到恶意API窃取session | origin pin/TLS/禁止跨origin redirect；凭据只到已确认origin | AC011-02 |
| symlink/目录替换、文件名穿越 | fd/realpath/lstat/边界重验、server ID key | AC011-03 |
| 旧ticket/被撤销权限续传 | 每次租约/读/commit检查，短期签名token用途绑定 | AC011-04 |
| hash伪造/未知媒体/缓存污染 | server hash/MIME/ffprobe，version和cache key固定 | AC011-05 |
| 并发sync覆盖已批准成片 | CAS conflict + 新版重审 + release pin不可改 | AC011-06 |

兼容：Web继续现有认证API、旧受保护content路径；Desktop复用runtime bridge和LocalServices启动配置；新文件能力通过feature capability发现，不要求没有Electron的Web实现本地picker。未支持multipart、后台常驻、公证更新、Web内嵌浏览器均明确unsupported/后续范围。

错误：IPC_UNTRUSTED403、GRANT_REVOKED403、STORAGE_UNAVAILABLE503、CHECKSUM_MISMATCH422、HEAD_CONFLICT409、RANGE_INVALID416；离线不缓存发布确认命令等待自动发送。只保存本地draft和transfer意图，联网必须重新授权/CAS。

## 验收标准（待实现）

AC011-01至06见上表；另 **AC011-07**：Web/Desktop同ProjectRevision/FileVersion/任务/审批和release digest一致，无第二数据真相；**AC011-08**：睡眠/退出/网络响应丢失不重复渲染或自动发布，恢复限已验证computed交付；**AC011-09**：导出、Range读与GC竞争受access lease和pin保护，过期handle不能换project使用。

与008共享对象和删除fence，与009共享权限交集，与010共享lease和恢复，与012共享本地未上传不在server备份的显式缺口；Electron签名/公证、安装升级仍是后续040，不能借本设计报告为可分发版本已完成。

## 适配层DTO边界补充

StageHandle为server内部`{objectId,adapterStageId,expiresAt}`，不暴露backend真实key；VerifiedStat为`{sha256,byteSize,detectedMime,media,state}`。SelectionHandle为main生成opaque nonce并私有绑定device/user/project/purpose/expiry；SafeFileStat只含显示名/大小/类型，路径仅main保留。TransferResult为`{transferId,state,verifiedManifestDigest?,bytesTransferred,errorCode?}`，progress不是server commit成功。

ExportManifest为`{workspaceId,projectId?,packageSnapshotDigest?,entries:[{fileVersionId,sha256,byteSize,relativeDisplayName}],expiresAt}`；relativeDisplayName拒绝绝对路径、..、控制符和设备特殊名，不能传任意destinationPath。目的目录只能来自D01 export purpose handle。PickConstraints限制accept类型/数量/总字节，不能提升本机用户本来无权读取的目录。所有DTO仍是待实现的typed schema，不声称preload现在已暴露这些接口。

deviceId是AgentRuntime注册metadata中拟定的受控设备标识，不新增Device或第二Runtime表；同一物理设备跨workspace仍是不同授权边界。localGrantDescriptor只能由对应Runtime bearer/受信main上报，不能由renderer自由构造。handleID即使泄露也必须同时匹配server grant、device/runtime、登录用户和本机purpose；没有这套校验时能力标unsupported，而不是临时接收任意路径。
