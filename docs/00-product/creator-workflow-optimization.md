# Creator Workflow Optimization

状态：P0 工作台与 Creator 发布兼容层已实施并通过全链路验收

日期：2026-11-08（Asia/Shanghai）

## 目标

把已有 UI、业务模型和 Runtime 收敛为一条可重复的创作路径，不重做页面，不删除旧模型，不把探索性对话、执行任务和发布记录混成同一种业务对象。

```text
灵感或自由对话
-> 方向与 Brief
-> 制作计划（Skill / Template / Recipe）
-> 生产执行（Task / Run / Artifact）
-> 精确版本审阅（FileVersion / ContentVersion / Approval）
-> 渠道适配（ChannelPost）
-> 有效回执（Publication）
-> 指标复盘
```

`Project -> Content -> ChannelPost -> Publication` 是产品语义。兼容期继续由 `ContentSeries -> ContentProject -> PublishPackage / PublishJob` 提供物理数据；UI 只能消费服务端兼容投影，不按标题或发布包名称归并作品。

## 产品原则

1. 灵感来源是可选上下文，不是创建作品的硬门槛；外部想法可以直接开始对话。
2. 创建后的记录在 Brief 确认前属于探索中的作品草稿。只有确认的 Revision 可以进入生产。
3. 对话负责澄清和建议，结构化 Brief、任务、文件版本、审批和发布回执负责成为事实。
4. Skill 是生产能力，Template 是具体结构或视觉方案；二者必须固定到版本。
5. 一个 Project 可以包含多个独立 Content；每个 Content 的生产、审批和渠道状态单独计算。
6. 一个 Content 可以有多个 ChannelPost。一个渠道发布成功不得推进其他渠道。
7. 只有存在有效平台回执或人工回填证据的成功尝试才能投影为 Publication。

## 分阶段方案

### P0-A：统一工作台读模型（本轮已实施）

- “我的作品”工作台同时读取现有 Creator Context 和 `ProjectWorkspaceV1`。
- 进度统一为：方向与 Brief、制作计划、生产执行、成品审阅、发布与回执。
- 来源不再作为完成创作的必选步骤。
- 通过兼容 Project 打开多个 Content，并在同一工作台切换。
- 展示当前 Content 的各渠道独立状态、兼容阻塞和真实发布计数。
- `nextActions` 根据服务端阶段返回 Brief、生产、审阅、发布或复盘入口。

验收：双 Content 夹具可独立派生进度；同一 Content 的两个渠道中，一个已发布、另一个发布中时，整体不得显示发布完成。

### P0-B：对话收敛与计划确认（已有能力，继续加固）

- AI 先提出 2-5 条关键事实，用户逐项选择认同、部分认同或不认同。
- 用户可以随时自由输入或添加附件。
- 事实稳定后生成完整创作计划，再由用户确认当前 Brief Revision。
- 对话输出不能直接修改文件、开始生产或发布。

验收：计划确认前不能生产；旧提议不能覆盖新的 Brief Revision；失败任务可诊断和重试。

### P0-C：精确生产与审阅（已有能力，继续加固）

- 生产任务固定 confirmed revision、SkillVersion、TemplateVersion、Recipe 和输入 FileVersion。
- Runtime 返回 Task / Run / Event / Artifact 血缘。
- 只有精确 FileVersion 或 ContentVersion 审批可以进入发布包。
- 重跑保留旧文件版本、旧审批和旧任务。

验收：替换文件后旧审批变 stale；发布包不能静默切到新的 head version。

### P0-D：渠道发布闭环（兼容层已实施，UI 持续接入）

- 每个 ChannelPost 独立保存平台、账号、内容类型、表单、校验、发布方式和尝试历史。
- 离线发布提供素材、平台入口和链接回填；接口发布显示适配器进度。
- 浏览器执行画面只在真实浏览器会话存在时展示。
- 发布链接、external ID、实际发布时间和版本 pins 形成 Publication。

验收：无有效回执的 mock 成功不能生成 Publication；重发创建新尝试和新回执，旧链接与指标保留。

## 2026-11-08 实施结果

- confirmed Brief 可以为目标平台创建或复用确定性 `ContentVariant / ContentVersion`，不调用模型、不产生 AI 费用。
- 平台必须属于 confirmed Brief；越界平台在服务端拒绝。
- managed Creator 的文案编辑必须提交当前 `ContentVersion`，保存新版本后旧审批自动失效。
- 平台审批写入 `ReviewDecision(subjectType=content_version)`，依赖精确 `ContentRevision`、平台和当前成品 `FileVersion`。
- `PublishPackage` 不再无条件拒绝 managed Creator，但必须同时满足当前 Revision、当前成品 FileVersion、全部当前 ContentVersion 和媒体投影一致。
- 发布包审计记录 `contentRevisionId` 和 `resolvedFileVersionIdsByVariant`；Project Workspace 投影使用这些 pins，而不是标题或包名。
- 本地上传后提升为成品的 FileVersion 会建立兼容 Asset 投影，仍以 FileVersion 作为权威版本；审批同步到投影，供现有人工交接复用。
- 整体审批只有在当前成品已批准，且所有已存在的平台当前版本均已批准时才为 `approved`。

新增可重复验收命令：

```bash
API_URL=http://localhost:4001 pnpm smoke:creator-release
```

实际验收已通过：自由创作 intake、Brief 确认、临时 MP4 精确版本导入与审批、双平台确定性草稿与审批、版本钉住发布包、一个渠道有人工证据而另一个保持发布中、编辑重发、旧链接和旧指标保留。测试媒体和报告只写入系统临时目录；外部发布为 `false`，付费模型调用为 `0`。

## 后续任务

### 逐镜头素材准备

已确认口播与分镜后，Copilot 输出结构化的逐镜头素材需求，区分公开搜索、AI 制作说明草稿和必须由用户提供的真实素材。公开图片依次用最多三个通用英文词组查询 Wikimedia Commons 与 Openverse；每项保留来源、作者和许可信息，并允许只重搜该项。选择参考前，操作人需确认已核对来源页许可与署名。搜索候选只是链接，不自动导入为项目文件。用户提供的文件通过项目素材库上传并保存 FileVersion 引用；文字说明也可记录。搜索运行和逐项选择以独立对话事件持久化，旧单词搜索记录继续可读。

目前没有通用的图片、音频生成执行接口。`create` 项仅保存可审阅的制作说明草稿，并明确标记媒体尚未生成；生产配置仍需真实文件。公开搜索源故障与零结果不等同于素材完成。

| 优先级 | 任务 | 前置依赖 | 验收 |
| --- | --- | --- | --- |
| P0 | 让发布工作台直接读取 `ProjectWorkspaceV1.channelPosts` | P0-A | 页面不再以 PublishPackage 作为作品身份 |
| P0 | 为 Brief 确认、生产启动、审批和发布命令统一 generation/digest CAS | 现有 Revision | 过期页面不能覆盖新版本 |
| P0 | 增加真实“草稿项目”语义，避免未确认探索混入正式生产统计 | 产品状态确认 | 未确认草稿可恢复、归档但不能生产 |
| P1 | 项目级新增 Content，并保留 Content 独立名称、类型和语言 | 稳定 Project 身份 | 一个项目创建两个作品并独立执行 |
| P1 | ChannelPost 平台表单由能力注册表驱动 | 发布适配契约 | 抖音视频和图文显示不同字段及校验 |
| P1 | 复盘只读取 Publication 版本 pins 和 MetricSnapshot | 有效回执 | 指标可追溯到具体发布版本 |

## 全链路验收场景

使用隔离测试数据库，不触发真实付费生成或外部发布：

1. 从自由对话创建一个作品草稿。
2. AI 输出关键事实；用户逐项反馈并补充信息。
3. AI 生成计划；用户确认 Brief Revision。
4. 固定制作方案，创建 Task / Run，并导入带血缘的 Artifact / FileVersion。
5. 审批精确成品版本。
6. 创建两个平台的 ChannelPost。
7. 一个平台通过人工证据绑定有效链接形成 Publication；另一个保持发布中。
8. 编辑后产生新 Revision 和重发尝试；旧 Publication 与指标保持可查。
9. 验证跨 workspace 拒绝、ETag、查询上限和无回执 mock 隔离。

媒体和具体作品产物只能写入测试临时目录或本地创作目录，不进入 MaxSocial 代码提交。
