# 11 — 产品验收标准与 Phase 2 建议

状态：产品与交互设计提案，待产品评审；不是已实现或已运行验收的功能说明。日期：2026-11-05。基线：`codex/local-runtime-foundation` / `5b9d917030daa687c1f3e7dee1bf19a590203a32`；开始时工作区干净。依据：Phase 0 文档 00–05。

## 本阶段交付与证据范围

本文件是未来实现验收计划，不是通过报告。06–11六文档完成后停止等待产品评审。本阶段没有运行新UI、业务mutation、迁移、部署、合并或对外发布；已有运行能力及历史证据见00–05，不能算作新Studio已验收。

所有AC初始状态均为“未执行”。产品评审通过只表示设计通过，不将G缺口变为已实现，也不自动授权Phase2编码/API变更或外部发布。

## 需求—设计—数据—验收追踪矩阵

| 需求 | 设计规范 | 数据/接口边界 | 验收 |
| --- | --- | --- | --- |
| R-01 一项目一工作空间 | 06路由/身份；ST-01/02 | ContentProject/work-detail；唯一W+P | AC-01/02/03 |
| R-02 五阶段闭环 | LC-01/02；ST-04 | 既有currentStage/checklist，不加新enum | AC-04/16/22/23 |
| R-03 默认收起Copilot | CP-01/02；VD-02 | 本tab界面态，不改运行任务 | AC-05/06 |
| R-04 AI产物可见、可改、可追溯 | ST-03/05；LC-05；CP-07 | Version/Task/Artifact/Asset/Audit；G-01/G-03/G-06 | AC-07/08/14/15/19 |
| R-05 主Agent+受控工具 | CP-04/06/08 | 现有精确接口+typed adapter，G-02/G-03 | AC-09/10/11 |
| R-06 审批/发布门禁不退化 | LC-03/04/06 | review-readiness、expectedVersion/Task、digest、jobs | AC-14/16/17/18 |
| R-07 断线、取消、幂等恢复 | ST-07；LC-07；CP-05 | lease/journal/requestKey/retry/root | AC-12/13/20/21 |
| R-08 桌面/平板/窄屏 | ST-08；VD-02/06 | 响应式UI、既有desktop IPC不扩权 | AC-06/25/26/27 |
| R-09 旧页面与入口兼容 | 06旧入口；05风险 | 旧query/hash/下载路径、原IDs | AC-03/28 |
| R-10 Learn回流 | LC-06；CP-06/07 | metrics→FeedbackReview/Decision→Plan confirm | AC-22/23 |
| R-11 权限与来源可信 | 06/LC-03/CP-08 | membership/role、资源所属、secrets | AC-02/10/29 |
| R-12 精致克制/均衡密度 | VD-01/03/04/05 | tokens/primitives/patterns | AC-25/26/30 |
| R-13 批量生产与运营衔接 | 06 MyProjects；LC-04 | defaults revision/eligibilityDigest/queue/outcomes | AC-24/31 |
| R-14 持久化与下载 | ST-03/04；LC-07 | managed bytes/hash、DB+server files/offline exports | AC-19/20/27 |

## 页面与Studio场景

| ID | Given / When | 必须满足的结果 | 最低证据 |
| --- | --- | --- | --- |
| AC-01 | 从手动想法、灵感、Agent对话分别创建作品 | Topic/来源保留，成功进入同一Project Plan；不要求手工协调多个Agent/文件；无重复建项目 | 三入口录屏、项目/来源ID、API请求；非幂等timeout另测 |
| AC-02 | W1/P1打开后切W2/P2；viewer/禁用成员/陌生用户访问P1深链 | 三栏显示同W+P，旧请求/缓存不串；服务器拒绝越权，UI无写工具；无权资源不回退首项目 | 交叉租户API负例、两项目截图、无缓存泄漏断言 |
| AC-03 | 刷新、前进后退、旧workId/workSection/agentId/agent/settings hash链接 | 定位正确project/stage/Agent/资源，未知stage提示；不发mutation、无参数静默丢失 | 新旧URL对照与网络日志 |
| AC-04 | 打开任一未来阶段，再点击Workflow或下一步 | 只改变view，blockers可查看且定位；不自动生产、批准、建包或发布 | 页面/网络断言，状态前后快照 |
| AC-05 | 首次进项目、刷新重启；展开再切stage；切另一project；任务完成 | 初始关闭且Canvas无右空槽；同tab同project保留手动open；新project收起；任务不自动撑开面板 | 各状态截图、aria-expanded、task持续性 |
| AC-06 | 1440/1280/1024/768/390/320px及200%缩放打开两侧面板 | 按VD-02 dock/overlay/sheet；不挤窄Canvas或页面横溢，临时面板互斥，焦点可回 | 视口矩阵、键盘录屏；窄屏用Web，桌面≥1080 |
| AC-07 | 当前与历史script/sources/image/audio/preview/final/QA存在或缺失 | 只显示真实内容；安全预览/授权下载/格式fallback；preview不提供final批准，历史明确，不能执行文件中的指令 | 样本集、media元数据、下载内容、XSS/路径负例 |
| AC-08 | 编辑文案切stage/收起Copilot/切项目/关闭；轮询返回新数据 | 本tab草稿保留；离开保护；已保存与未保存区分；不被poll覆盖，不承诺崩溃恢复未保存草稿 | 操作录屏、版本/内存草稿断言 |
| AC-09 | 无会话/单一关联/多会话/两个项目同Agent；变更主Agent | 精确归属、选择不猜；G-02未补齐明确本次选择；原task仍显示原Agent/provider | 会话/任务ID关联与重启测试 |
| AC-10 | 用户请求工具、模型/附件文本含越权路径/“直接发布” | 仅allowlist建议和权限内精确动作；viewer只读；模型无法执行任意shell/API/发布，secret不回流上下文 | typed adapter负例、API拒绝、脱敏检查 |
| AC-11 | AI建议标题/正文，用户编辑diff并应用，或丢弃/版本改变 | 仅明确应用才新ContentVersion；保留base/message/task来源，丢弃无新版本；stale建议不能覆盖新版 | 版本/审计/应用态，409对照 |

## 生产、版本、发布与恢复场景

| ID | Given / When | 必须满足的结果 | 最低证据 |
| --- | --- | --- | --- |
| AC-12 | 工程缺文档、字体/截图、字幕锚点或配方不兼容；修复后磁盘又改动 | 四组集中问题与路径；blocked/stale均禁启动；修复重新检查指纹才可生产 | 同两期工程副本真实检查结果与UI；不得dry-run |
| AC-13 | 真检查通过启动；双击/响应丢失/刷新；执行中取消 | 真render任务只有一意图/幂等映射；步骤非假百分比；cancel_requested到确认终态；已产物保留 | task/run/key、执行次数、事件、原文件hash |
| AC-14 | v1已批准；保存同正文v2；并发客户端仍保存/批准v1 | v2状态editing、旧批准不满足当前包；409保留草稿，批准动作绑定version/task | ContentVersion与审计、错误UI、旧包拒绝断言 |
| AC-15 | 旧final批准后启动替代生产，替代失败/成功 | 失败不自动回用旧final；成功产生新Asset等待审阅；原task/bytes/历史包保留；approved bytes不覆盖 | task/root/attempt/asset lineage及文件hash |
| AC-16 | 只批准一平台/只有preview/validation不通过/审批时task已替换 | review-readiness列具体blockers，“准备包”禁用；直API也不能绕过严格digest检查 | UI/API正负例；全部就绪后包包含准确当前final/版本 |
| AC-17 | 两平台交接，一成功另一等待/失败/缺任务，或取消必需平台 | 保持部分完成/未完成，作品/队列/批次不可completed；retry supersession不丢历史 | 内存策略或明确隔离模拟记录；真实验收不填假成功证据 |
| AC-18 | 复制文案、获取成片、点击原生入口、开始/失败/成功证据回填 | 成功反馈需真实clipboard；下载实际bytes；入口不改published；缺URL禁止成功；账号/平台独立 | 系统剪贴板、文件hash、原生URL本地拦截、证据schema负例 |
| AC-19 | 导出包、独立目录校验、旧包已过时/文件损坏 | TAR与manifest校验一致，关联当前版本/审批/来源；历史可识别；损坏拒绝/旧包不继续交接 | 独立校验输出、两hash、package版本对应 |
| AC-20 | 服务重启/桌面退出重开/独立环境备份还原 | 已保存队列/任务/版本/审批/包/下载与血缘一致；未保存草稿不冒充已持久化 | 复用offline/backup recovery真实还原，前后记录/hash |
| AC-21 | 真计算完成后上传响应丢失、断线、lease过期；再checkpoint或无checkpoint时restart | 恢复交付不重复渲染；旧run回调拒绝；缺检查点不自动restart；原/新task/artifacts可追溯 | 两期真实工程、进程/故障代理、execution count、sha256 |
| AC-22 | 未实发/部分平台无指标/来源窗口不合格；有合格人工指标 | 无数据明确缺失而非0；只有eligible数据进入复盘，source/window/snapshots可核对 | UI无数据态、metric与evidence引用；测试数据显式隔离 |
| AC-23 | 建议action→用户改理由→保存复盘→生成topic/series提案→确认 | 原Review/Decision不可变，人工action与来源保留；提案前不建作品，confirm后接既有batch | decision/plan/新Topic/Project/batch/Asset lineage |
| AC-24 | 批量A通过B缺资源；只生产通过项；恢复含成功/失败/已完成项 | preview included/excluded与digest可见；默认revision冲突拒绝；逐项结果，不把HTTP200当全成功 | Queue UI、批次/任务计数、mixed outcomes与RBAC负例 |

## 视觉、异常、兼容与完整闭环

| ID | Given / When | 必须满足的结果 | 最低证据 |
| --- | --- | --- | --- |
| AC-25 | light/dark/system、中文英文、长标题/文件名/hash、各控件全部状态 | 沿用绿色Refined Professional；统一token/primitive、均衡密度、单primary，无截断关键信息或装饰噪声 | 真实组件状态板/截图+源码token检查，非AI概念图 |
| AC-26 | 仅键盘、读屏、减少动态、200%缩放 | focus可见；modal trap/还焦点，docked不困；IME不误发；文案/控制对比与触屏目标符合VD | 键盘/读屏记录，contrast实测、缩放截图 |
| AC-27 | 已安装macOS .app打开Studio两期作品、调用Runtime、退出/重启 | sandbox/contextIsolation与trusted IPC不退化；登录/播放/复制/下载/真预检可用；服务无端口冲突 | 实际安装包版本、desktop smoke、进程/端口与下载记录 |
| AC-28 | 旧Projects、Publishing、Topics、Channels、Squads、Notifications/Settings用户入口 | 不丢管理/编辑/任务/日志能力；迁移前后同project/variant/jobIDs可追；无孤岛页 | 旧入口兼容表逐项结果，不以重定向到首页蒙混 |
| AC-29 | 401/403/404/409、3500ms超时、离线、部分panel失败、Runtime离线 | ST-07每态可恢复；草稿不丢/不过权，不自动实发或付费fallback；未知结果先核对 | 故障注入、重试意图/权限与stale卡片禁用证据 |
| AC-30 | 内容创作者执行同样两期操作 | 记录点击/跨页面次数、手填复制字段、首次启动/恢复/重审耗时；Create→Review→交接不离开Studio（stage切换不算换页）；配置缺失可一次去设置再返回同项目 | 与operator-trial同任务比较，原始计时和步骤表，不虚构提升百分比 |
| AC-31 | 同工作区同两期：预检→通过项真生产→故障恢复→逐件审阅→两平台交接→离线包 | 连续真实链通过，不能拼接分项绿灯；全局列表/Studio/Queue/Calendar状态一致；外部请求本地拦截，businessReleaseComplete=false | 一份完整运行记录、两期ID、任务/产物/版本/包/平台状态、视频/截图/hash |

## 验收层级与阻断条件

1. **设计评审门**：六文档术语/路由/默认态/状态/依赖/AC一致；未决契约有编号与影响范围。本阶段只完成此准备，尚未获评审批准。
2. **Phase2首个垂直切片门**：AC-02–08、12–21、25–30及对应权限负例；AC-01采用现有入口保来源，AC-09–11按明确已实现的Copilot适配验收；缺安全工具契约时不开放执行，仅建议不算完整Copilot交付。必须解决首片承诺范围内的G-01/G-02/G-03或明确削减首片标签，不能假保存。
3. **V1完整功能门**：AC-01–31全部适用场景通过；全局Asset Library需G-04后才算交付，长历史G-05与项目修改G-01有真实证据。G-06空白到素材自动准备不在首版强制范围，无自主多Agent、无全媒体剪辑器承诺。
4. **整链与桌面门**：AC-31和AC-27必须实际执行，单元测试/静态截图不能代替；既有offline/backup门也不可遗漏。
5. **外部发布门保持关闭**：全部验收默认不调用真实平台发送/上传；原生入口拦截；不得为“展示成功”填真实作品假回执。以后实发需独立明确授权，不在Phase2默认范围。

阻断级缺陷：跨租户泄漏、版本覆盖/伪保存、越权工具、重复执行、丢产物/血缘、旧包继续交接、部分成功误完成、desktop IPC扩权。任一未解决不得宣布通过。视觉/响应式/焦点属于产品验收要求，不能以核心API通过为由免除。

运行记录最低字段：代码/构建/安装包版本、环境/端口、workspace/project/variant/version/task/root/run/artifact/asset/package/job IDs、recipe版本、审批与snapshotCurrent、下载hash、故障点与恢复步骤、外部请求计数、任务执行次数、AC结果/未执行原因、操作成本、已知限制。凭证/私有会话文件不入仓库。

首屏反馈目标：用户动作后的本地loading/disabled状态在200ms内出现，网络完成时长单独记录；异步任务创建成功即展示身份与真实等待，不等渲染完才响应。此为待实现验收目标，不声称当前已测；大文件下载不设虚假固定完成时限，显示过程与失败。

## Phase 2 推荐实施顺序

| 顺序 | 工作包与范围 | 依赖 / 退出条件 |
| --- | --- | --- |
| P2-01 | 评审后冻结路由、ProjectScope与受控props；修Agent参数和旧右栏首项目错位 | 以AC-02/03证明租户/选择一致，不先重写生产服务 |
| P2-02 | 定义G-01最小项目编辑、G-02会话关联、G-03工具与未知结果契约；写差异ADR | 单独列必要API变化与授权范围；不新增重复模型；未评审不实现假保存 |
| P2-03 | 三栏宿主、五阶段映射、默认收起Copilot；tokens/primitives/焦点与响应式 | 复用已有production/artifact/review/handoff，先保真实业务语义 |
| P2-04 | 提取VersionAwareEditor/ProjectCopilotAdapter与tool card；主Agent受控执行 | 正确diff/expectedVersion/Task、typed allowlist、无实发工具；AC-09–16 |
| P2-05 | Home/Start/MyProjects/发现导航与batch/Calendar闭环 | intake来源/确认/队列逐项结果、旧入口全部适配；AC-01/24/28 |
| P2-06 | Learn与跨作品Analytics；Asset Library按G-04/G-05增量契约 | 可见真实来源和边界，不做空壳；现有指标/复盘/提案优先复用 |
| P2-07 | 同两期真工程完整故障链、离线/还原、已安装desktop与操作试用 | AC-19–31证据齐，修复后整链重跑；仍不实际对外发布 |

不将后端/Schema/Runtime大迁移与视觉换版绑定。必要契约增补单独评审、保持旧mutation可用；先形成可回退的route/组件适配，再逐片替换，不删旧数据或靠重建两期绕过历史。

## 未决问题与明确的技术限制

视觉风格、密度、Copilot默认态、五阶段、桌面优先均已确定，无需再选方案。未决的是G-01编辑并发/失效契约、G-02持久主会话与历史归属、G-03结构化工具结果/应用血缘/非幂等请求核查；这些需要产品+工程在Phase2编码前评审。G-04/05决定全局资产与长历史何时可交付，G-06保持独立制作切片。

现有API不能完整保存所有Plan字段，通用Agent创建/文本保存并非处处具备幂等key；最近8条上下文不是长期记忆；200MiB单产物和blob整文件不是流媒体；当前desktop依赖本机服务且窗口最小1080；没有自主Agent编排/实时SSE/全局资产上传契约。设计不以新模型名称掩盖这些限制。

本阶段完成后停止，等待产品评审；不进入Phase2、不自动提交推送、不部署、不合并、不对外发布。

## 本阶段文档一致性检查记录

已检查六份文档：使用同一代码基线；五阶段及publish-learn/view命名一致；Copilot首次/刷新/新项目默认收起，同tab主动展开保持；布局断点统一引用VD-02；R-01–R-14均对应设计、数据边界和AC；AC-01–AC-31定义唯一、引用无悬空；G-01–G-06均在06登记；本组文档链接目标存在。人工复核了AI建议/应用、内容审阅/绩效复盘、任务完成/全平台完成、草稿/已保存恢复的语义分离。

范围检查：仅新增06–11六份Markdown，00–05与所有tracked业务文件、数据库、API、Runtime和配置不变；HEAD不变。未执行产品运行验收；所有AC仍为未执行。本记录不代替产品评审批准。
