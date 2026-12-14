# 06 — Creator Workspace 信息架构

状态：产品与交互设计提案，待产品评审；不是已实现或已运行验收的功能说明。日期：2026-11-05。基线：`codex/local-runtime-foundation` / `5b9d917030daa687c1f3e7dee1bf19a590203a32`；开始时工作区干净。依据：Phase 0 文档 00–05。

## 已确认边界与规范归属

Refined Professional（精致、克制、专业）、均衡密度、桌面优先、兼顾平板与窄屏；可折叠右侧 Copilot **默认收起**，保留快捷入口。这些是确定项，不在本轮提供其他视觉方向。

本组设计只新增 06–11 六份文档，不改业务代码、Schema/Migration、API、Runtime、配置、部署或合并。所有新路由、组件和交互是未来实施规范，不代表已创建。Phase 0 的六段产品阶段建议由本阶段确定的**五段**界面导航替代：Discover → Plan → Create → Review → Publish & Learn；内部现有字段不迁移。

| 文档 | 唯一负责的规范 |
| --- | --- |
| [06 本文](06-information-architecture.md) | 页面职责、导航、路由与实体边界、能力依赖 |
| [07 Studio](07-creator-studio-interaction.md) | 布局、点击/键盘、Canvas、草稿与异常交互 |
| [08 生命周期](08-content-lifecycle.md) | 状态语义、门禁、回退、版本与任务血缘 |
| [09 Copilot](09-ai-copilot-interaction.md) | 会话、上下文、工具、执行确认、产物应用 |
| [10 视觉](10-visual-design-system.md) | tokens、尺寸、断点、组件、可访问性 |
| [11 验收](11-product-acceptance-criteria.md) | 场景编号、通过标准、证据、Phase 2 顺序 |

冲突处理：权限/版本/发布门禁以 08 为准；面板尺寸和响应式以 10 为准；页面上下文以本文为准。当前服务端契约是实施约束，设计需要的新能力必须标记依赖，不允许靠前端假成功满足。

## 页面树与导航

```text
Workspace（当前租户明确显示，切换需处理草稿）
├─ Creator Workspace
│  ├─ Creator Home                  /dashboard
│  ├─ Start Creating                /create（设计目标）
│  ├─ My Projects                   /works
│  │  ├─ Projects / Series / Queue  ?view=projects|series|queue
│  │  └─ Creator Studio             /works/[projectId]（设计目标）
│  └─ Publishing Calendar           /calendar
├─ Discover & Create
│  ├─ Trends & Inspiration          /trend-radar
│  ├─ AI Team                       /agents
│  └─ Asset Library                 /assets（设计目标，依赖 G-04）
└─ Operations
   ├─ Publishing                    /publishing（设计目标，现状为重定向）
   ├─ Analytics                     /analytics（设计目标）
   ├─ Team & Channels               /settings#team、/settings#channels
   └─ Settings                      /settings
```

Creator Studio 是作品详情，不再作为第二个项目列表；全局导航在 Studio 收为 52px 图标栏，左侧留给项目 Workflow / Assets。全局页面保留有分组标题的 216px 导航。页面导航只切页面，Workflow 只切同一项目阶段，不能复用一个“左栏”同时承担二者而不标注。

不可用页面不发布空壳主导航。Asset Library 在 G-04 完成前只提供项目内 Assets；Analytics 可先用现有人工指标/复盘聚合。AI Team 不显示“自主协作运行中”等不存在能力。

## 各页面具体结构与主要动作

| 页面 | 从上到下结构 | 主动作 / 去向 | 状态与例外 |
| --- | --- | --- | --- |
| Creator Home | workspace标题；“继续创作”近期列表；待处理（检查/审阅/交接）；库存摘要；近期活动 | 单一“开始创作”；作品行“继续”到同project nextAction | 空→引导创建；无权限工作区不展示旧缓存；任务失败不显示为内容失败总数 |
| Start Creating | 来源选择（想法/灵感/已有对话）；目标描述；平台选择；折叠的系列/日期/负责人；创建摘要 | “创建作品”后立即进入 Studio Plan；非AI聊天中转页 | 缺平台可保存计划，但不得假定生产已准备；API不支持的字段不静默丢弃；超时见下文 |
| My Projects | 标题与创建入口；Projects/Series/Queue视图；搜索、目标/系列/阶段过滤；作品行与下一步 | 打开作品；Queue→检查/生产/恢复；Series→确认计划后入队 | 0条教用户创建；空筛选可清除；归档单独过滤；Queue逐件outcome |
| Publishing Calendar | 月/周/日/列表；时区；平台/状态过滤；发布任务；选中任务详情 | 打开 Studio Publish & Learn 定位job；重排已支持任务 | plannedFor内容计划与scheduledFor发布任务分标；无job不虚构日历事件；显示时区 |
| Trends & Inspiration | 社交/GitHub/灵感视图；搜索来源过滤；列表；选中来源预览；创建作品摘要 | “用于新作品”或在当前Studio“引用此来源”（后者依赖G-01） | 采集降级显示来源/更新时间；未导入不当作已保存；已有项目引用不能新建另一作品冒充关联 |
| AI Team | 主Agent资料列表；能力/provider状态；配置；独立历史会话 | 配置主Agent；现有会话→创建或继续其明确关联作品 | 无profile引导设置；不按同agentId自动合并不同项目对话；保留VirtualTeam配置入口 |
| Asset Library | 工作区、project、role、当前/历史筛选；资产行；来源/血缘预览 | 打开所属Studio Assets；只对可读资产下载 | G-04完成前不提供全库查询/上传假按钮；本地路径显示“仅Runtime可访问” |
| Publishing | 跨作品平台任务表；待交接/失败/已记录；平台/频道过滤；包与版本说明 | 返回Studio明确package/job；运营动作复用精确接口 | 当前 `/publishing` 重定向是兼容现状，Phase2实施时才调整；部分成功不汇总为作品完成 |
| Analytics | 时间窗口与来源；指标列表；按作品/平台聚合；复盘/决策；提案 | 打开Studio Learn；生成提案后显式确认 | 无真实指标显示无数据，非0表现；人工/测试来源显式，不声称实时同步 |
| Team & Channels | team成员/角色；频道身份与状态；原生入口与高级设置 | 管理成员/频道；配置后返回原项目 | viewer只读，权限以服务端；缺频道阻止相应交接不阻止文案编辑 |
| Settings | account/preferences；高级Runtime/media/skills/AI；邮件/审计 | 配置后返回原Studio stage | 所有旧hash兼容；不要求每项目重复配置Runtime/secret |

## 项目身份、路由和恢复约定

规范路径示例：`/works/{projectId}?workspaceId={workspaceId}&stage=create`。`stage` 只取 `discover|plan|create|review|publish-learn`；最后一段通过 `view=publish|learn` 切换（缺省 publish）。`variantId`、`versionId`、`assetId`、`conversationId`、`packageId`、`jobId` 为可选定位参数，全部须属于该workspace/project；不可因参数无效跳到第一件作品。

- 唯一业务身份为 workspaceId+projectId；当前用户校验租户归属后才加载内容。无workspaceId的历史链接可在服务端确认project归属后补全，绝不盲选首workspace。
- 显式指定stage永远只是查看请求，不代表写入currentStage或完成度。无stage时按服务端 blockers/nextAction定位；未知stage退到Plan并提示“链接阶段无效”。
- 指定资源过时/不属于当前生产但同项目：允许只读历史查看，醒目标历史；跨项目/租户资源拒绝，不进行查找式探测。403/不存在合并为无权访问或不可用，不泄露标题。
- 查询定位缺失不得清空已确认项目；资产/版本切换不启动任务；刷新和后退不得触发mutation。
- 浏览器后退恢复stage、筛选和选中资源；草稿保护见07。Copy/分享链接剔除token、私有目录、脚本内容等敏感值。
- “返回作品库”保留过滤/滚动（同tab会话）；跨设备只承诺保存的业务数据和合法深链，不承诺本地草稿/面板宽度同步。

## 旧入口适配表

| 旧入口 | 目标行为（Phase2） | 禁止行为 |
| --- | --- | --- |
| `/works?workId=P` | 校验后进入Studio同P；原过滤可放returnTo白名单 | 新建项目或打开第一件作品 |
| `workSection=review` | 明确消费并映射stage=review | 只写参数但不定位 |
| `drawer=strategy|plan`、`planAgentId` | MyProjects打开既有策略/计划面板，保留指定Agent验证 | 丢计划来源或绕过confirm |
| `/projects` | 无选择时保留兼容选择器；有合法projectId/variantId适配Studio编辑 | 原右栏固定projects[0] |
| `/agents?agentId=A` / `?agent=A` | 统一识别为同一profile；显式conversationId优先且校验 | 猜测最近其他项目会话 |
| `/squads`、`/virtual-teams`、`/channels`、settings hashes | 保留入口与管理能力，提示现有归属而非删页 | 合并AgentProfile与VirtualTeam数据库模型 |
| `/publishing` | 新运营页就绪前保留redirect；就绪后提供原作品库入口 | 半成品替换导致旧jobs不可访问 |
| 包/任务/产物下载路径 | 继续使用现有鉴权和资源ID | 把metadata中本地路径变成公开链接 |

## 数据边界与依赖登记（跨文档唯一编号）

E=已存在服务端能力；A=前端适配/组合设计；G=需Phase2先明确或补齐的契约。不能把A/G标成当前实现。

| 编号 | 缺口/决策 | 复用与首片降级 | 评审后实施门禁 |
| --- | --- | --- | --- |
| G-01 | 已建项目Brief/标题/目标平台/来源引用的受控更新，脚本工程修改回传 | 当前operations接口仅goal/series/plannedFor/hypothesis；现有Brief、目标平台与工程脚本先只读；文案版本可编辑 | Studio完整编辑体验必须先定义最小更新、并发预期、审批/包失效规则；不得创建第二份ContentBrief表或假保存 |
| G-02 | project主会话绑定与恢复 | 先按Task.projectId+conversationId、intake metadata展示明确候选；多候选让用户选 | 无可靠持久绑定前标“本次会话选择”；不可宣传跨重启主会话偏好已保存 |
| G-03 | 受控工具建议→动作/应用的类型契约及非幂等端点响应不明处理 | 现有精确接口+按钮适配；模型文本不执行；AI草稿映射ContentVersion前有diff | 确认动作必须绑定project/资源版本/预期字段；无幂等或可可靠查询的动作，响应不明先核查，不能盲重发 |
| G-04 | 全工作区素材列表/安全上传/已有素材引用 | 只读项目Asset/Artifact、既有下载；聊天700KiB文本附件不是媒体上传 | 列表/上传/引用API与RBAC、存储、文件验证评审后才开放全库功能 |
| G-05 | 长历史分页与当前任务可靠选择 | work-detail当前take20 tasks/take10 packages；先明确当前状态源 | 不以截断列表推断不存在活跃任务或旧资产可作为当前；长历史需契约补齐 |
| G-06 | 已准备工程以外的研究/脚本/图片/TTS自动准备 | 首片使用两期真实工程、现有配方1.0.0；无新增付费合成/生图 | 若要从空白想法自动成片，单列制作/付费/版本契约，不作为首片承诺 |

不新增ContentBrief、ProductionRun、Review或Analytics同名业务模型。Asset替代版本继续由新任务/新Asset表达，文本由ContentVersion，执行由AgentTask/Run，复盘由FeedbackReview/Decision。

## 产品评审重点

本轮评审对象是页面职责、三栏默认状态、编辑/审阅/交接交互与验收门槛；视觉方向和Copilot默认收起不重开。G-01/G-02/G-03是完整交互落地的契约门禁，G-04/G-05/G-06按首片范围决定后续切片。Phase2建议见11；本阶段不实施这些缺口。
