# MaxSocial 2.0 — 统一工程实施方案

状态：第一阶段审计交付，待产品/工程评审。基线b41a47cf。只形成设计，不授权进入下一阶段。

## 采用的工程结构

继续使用现有Next Web、Nest业务控制面、Prisma PostgreSQL、Runtime daemon和Electron main/preload/renderer。ContentProject是唯一作品身份；AgentTask/Run/Event/Artifact是执行历史；Asset/Variant/Version/PublishPackage/Job是现有交付与发布真相。禁止第二套Agent Runtime、视频项目或团队编排引擎。

新版顶层UI只有首页、发现、Inbox、项目、素材库、发布与复盘、任务中心、设置。VirtualTeam/AgentProfile可保留数据和兼容resolver；不再建设Virtual Teams或独立Agent Management UI。原始MVP文档中团队优先的范围，以2.0蓝图和本方案为准。

```mermaid
flowchart LR
  D[真实Discovery / 已保存灵感] --> S[多来源快照与确认]
  S --> P[唯一ContentProject / 版本Brief]
  C[既有Conversation] --> P
  P --> K[Skill + Template精确版本与权限]
  K --> T[既有AgentTask / Run / Event]
  T --> R[既有Runtime / Electron桥]
  R --> A[AgentArtifact / 托管字节]
  A --> F[File身份 / 版本 / 引用适配]
  F --> V[精确版本人工审核]
  V --> L[既有发布包 / 每平台任务]
  L --> M[证据 / 指标 / 复盘]
  M --> D
  F --> B[归档 / 备份 / 独立恢复]
```

File、Skill版本和Brief版本节点均为待审契约，不代表当前数据库已有；AgentArtifact可通过适配映射进入File视图，保持旧ID和下载接口。

## 设计门槛：MS20-006至012

| 门槛 | 需要定稿的契约 | 禁止绕过的现有约束 |
| --- | --- | --- |
| 生命周期006 | 当前stage/status→新版展示状态、阻塞、部分发布、reopen | completed render≠发布完成；failed终态≠成功 |
| 来源007 | 一/多灵感、集合、对话、URL、采集时间/指标快照→同project | 不能用字符串拼接摘要替代来源ID关系；原始来源不随建项目删除 |
| 文件008 | File/StorageObject/Folder/Version/Reference/Artifact/Archive映射ERD | 先映射Asset/AgentArtifact/离线包，不直接照概念清单建8张表 |
| Skill009 | existing recipe manifest + Free Creation计划、pin、trust、权限 | 不强制创建VirtualTeam、不执行任意导入脚本、不覆盖默认历史版本 |
| 任务010 | Task/Run/Event/checkpoint/approval状态适配与一致性 | 复用lease、fence、root/retry链和幂等；未知计算阶段不自动重跑 |
| 边界011 | Web请求/本地目录grant、typed IPC、storage adapter、流访问 | renderer无任意文件路径访问、session token不得交任意服务 |
| 迁移012 | expand/backfill/verify/switch/rollback及schema备份清单 | 无验证的rename/drop、旧审批迁移为默认批准、共享字节误删均禁止 |

每个契约至少包含payload、响应/错误码、权限、版本/幂等、迁移兼容、正反例；设计可以提供DTO/ERD示例，但不能在评审前执行Schema变更。

## 第一条可实施的端到端开发任务

**MS20-VS01：两个真实已保存InspirationItem → 一个作品 → 版本Brief → 既有GitHub V2 Skill/Template → Runtime → 文件视图 → 精确产物审批。**

它是MS20-013/014/015/016/017 + 018/019/020 + 022/023/025的最小联合切片，不宣称任一大任务全集完成。仅使用真实数据库与已有本地准备工程；无实际外发、无需新增五平台采集器、无需自由创作通用引擎。来源可以通过既有GitHub/X导入，切片不要求实时平台在线。

### 输入与可复用能力

- 同workspace两个真实InspirationItem，保留各自ID、URL、title、capturedAt、metricsSnapshot；选已有系列/目标平台，不要求新团队。
- 用既有createProject的Topic+ContentProject事务结构扩展幂等多源创建，旧单条from-inspiration接口保持兼容。
- Brief revision采用006/007审定载体与并发期望revision；不把ContentVersion误当Brief版本。
- Skill映射到github-trending-video@1.0.0/template v2，保存resolved配置摘要；继续使用原preparation-check/preflight/task API和Runtime执行器。
- 已准备工程作为受授权输入，不为了该切片生成收费配音或视频。

### 交付行为

1. Inbox选择两条，显示来源与Brief草稿；确认后一次事务创建一个作品、两条可追溯来源及Brief revision。双击/超时重试不重复建作品。
2. 立即打开新项目；会话读取该project上下文，任务与草稿按project隔离。AI建议是待应用修订，不自动覆盖已确认Brief。
3. 选择固定Skill/Template，展示输入缺口；未准备/变更工程、缺Runtime、无权限均阻止启动。模板选择本身不派任务。
4. 用户确认后创建现有project-bound AgentTask，任务进度来自真实events。租约、取消、checkpoint恢复沿用现链。
5. 完成后按artifact manifest导入File视图，preview/final/script/sources/QA有明确角色；原下载接口与旧AssetID仍有效。目录是逻辑组织，不让用户找daemon路径。
6. 预览后人工批准确切产物版本；替代版本不继承旧审批，历史资产仍可查看。到此停止，不自动创建发送或外发任务。

### 必须通过的验收

| 场景 | 可测判定 |
| --- | --- |
| 多源/幂等 | 2 source引用、1 Project、明确Brief revision；并发同requestKey返回同结果，异payload冲突 |
| 权限 | 跨workspace source/项目/file/runtime拒绝；viewer不能执行不允许的写入，需契约角色表 |
| 状态真实性 | Runtime无能力、过期check、失败或中断不显示完成；包未发送不显示发布成功 |
| 版本 | 并发Brief编辑报冲突；旧Skill/Template pin不随默认值变化；批准仅作用当前版本 |
| 文件 | 下载size/hash吻合；preview不能选为final；全文件可关联project/task/run/recipe/source |
| 恢复 | 上传已提交响应丢失→既有checkpoint重新交付，无第二次渲染，原任务与产物血缘保留 |
| 产品连续性 | 不复制Brief、不手工找文件；切换项目保留草稿，错误/断网可恢复 |
| 回归 | existing P0/P1 chain、review/offline/backup相关检查通过；不破坏旧作品和旧包读取 |

完成标志是同一条真实API/DB/Runtime/文件/审批链的证据，不是新UI dry-run或分别跑单元测试。外发开关关闭；测试拦截外部导航，不调用live-publish smoke。操作成本记录动作数与复制/找文件次数；未经真人试用不声称真实节省分钟数。

## 后续分期与范围

1. **契约评审**：006→007/010→008/009/011→012（依赖详见07）；输出版本化协议与兼容策略。
2. **VS01纵切**：只补多源、Brief pin、现有Skill与文件适配薄层以及必要工作区，不全面换导航/所有页面。
3. **File System扩展**：016/018–021补上传、文件组织、共享引用、版本、归档/恢复；同步补backup覆盖，禁止清理仍被旧包引用的字节。
4. **Skill扩展**：022/023做可信manifest和Template；024 Free Creation先生成待确认计划，执行权限仍受控。
5. **发现/收件箱**：026/027补真实定时/follow/集合，再028完成从发现到项目；不是把七平台Demo改成实时标签。
6. **发布与复盘**：029–032复用当前Review/Package/Job，扩展多类型文件审批与不可变Release snapshot；独立平台失败/成功保持分离。
7. **表面整合与桌面**：033–036采用真实聚合、固定导航和全局Copilot；037架构已提前参与011，038–040再实施文件IPC/背景恢复/签名公证。
8. **运行可靠性**：041–044从每切片起纳入权限、审计、备份、回归，最后跑完整闭环。不得把安全和备份推迟到所有数据已迁完之后。

## 兼容和回滚

- 只在既有表边增量扩展，保持Topic/Asset/Agent*/Package/Job历史ID、外部链接与审计。
- 文件导入使用幂等旧ID→新reference映射表/契约，不复制文件充作迁移成功；按count/hash和孤立引用清单对账。
- 旧路由只在新表面真实业务通过后兼容跳转；不要先删旧Works而阻断两工程审批、恢复和下载。
- 双读影子比对输出不一致即停止切换；业务source-of-truth只一处，避免新老审批双写分叉。保留当前回滚读路径与候选构建。
- 数据恢复采用已验证新空库+新文件根，不覆盖原库；新增input bytes、FileVersion/Reference纳入下一版备份清单。

## 实施风险与待评审决定

| 优先级 | 问题 | 推荐决定 |
| --- | --- | --- |
| P0 | 宽权限CLI与任意Skill导入 | 第一切片只运行固定可信recipe；普通导入不取得执行grant |
| P0 | Asset单projectId不支持共享File | File/Reference增量适配，保留Asset语义；禁止复制一套Project |
| P0 | Brief与Conversation项目关系弱 | 在007定稿版本化Brief/来源/会话关联，避免仅靠JSON无约束长期扩展 |
| P0 | 备份不含server-inputs与未上传结果 | 声明覆盖账本；先保留输入根，增量备份设计后再允许删除 |
| P1 | Desktop本机profile依赖、未公证 | 明确开发版与可分发版边界，复用shell而非重建 |
| P1 | 定时发现与通用模板仅规划/原型 | 不承诺七平台实时或通用Skill已完成；逐provider验证 |

待评审：File/Brief/Source关系的最终物理载体；文件保留期/配额与云优先策略；可信Skill分发与权限授予形式；桌面签名/更新策略。推荐默认均已给出，下一阶段先产契约，不因这些问题擅自改生产系统。
