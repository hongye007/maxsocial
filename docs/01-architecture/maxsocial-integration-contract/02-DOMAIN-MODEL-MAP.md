# 新旧领域模型映射

## 目标主链

```text
Project
└─ Content
   ├─ ContentRevision
   ├─ File / FileVersion / FileReference
   ├─ Task / Run / Event / Artifact
   ├─ Approval
   └─ ChannelPost
      ├─ PublishAttempt
      └─ Publication
         └─ MetricsSnapshot
```

这是一组正式业务语义，不等于要求立刻创建同名数据库表。第一阶段先固定 DTO 和映射规则，再用真实数据盘点决定最小物理增量。

## 核心映射表

| 目标概念 | 当前承载 | 契约结论 | 状态 |
| --- | --- | --- | --- |
| Project | 无独立实体；`ContentProject` 同时承担分组、作品、执行容器 | 新增逻辑聚合边界；旧数据先投影为 1 Project : 1 Content | B |
| Content | `ContentProject` | 现阶段直接作为 Content 的物理兼容承载，保留原 ID | A/B |
| ContentRevision | `ProjectRevision` | DTO 重命名适配；不可与平台文案 `ContentVersion` 混用 | A |
| Brief | `ProjectRevision.brief` | Brief 是 ContentRevision 的不可变内容，不建可变 Brief 真相 | A |
| Skill / Template | `SkillVersion`、`TemplateVersion`，由 `ProjectRevision.skillSelection` pin | 只接受精确版本 ID 和 digest；显示身份可另取 Skill/Template | A |
| File / FileVersion | 同名模型 | `File` 是稳定身份，`FileVersion` 是不可变字节与生产血缘 | A |
| FileReference | 同名模型 | 所有生产/审批/发布引用必须指向明确 `versionId` | A |
| Task / Run / Event / Artifact | `AgentTask`、`AgentRun`、`AgentEvent`、`AgentArtifact` | API 使用简化名称；保留 retry root、run fence 和 artifact 血缘 | A |
| Approval | `ReviewDecision` | 必须绑定确切 `FileVersion` 或 `ContentVersion` 与双 digest | A |
| ChannelPost | 无独立记录；分散在 `ContentVariant`、Channel、PublishPackage JSON 和 PublishJob | 先提供稳定兼容 DTO；多轮发布存在歧义时标记，不按标题猜测 | B/C |
| PublishAttempt | `PublishJob` | 每次手动/自动尝试、重试都是独立 attempt | A/B |
| Publication | 无独立表；可由有效 `PublishJob` 回执派生 | `published` 状态本身不够，必须有有效回执和发布时间 | B |
| MetricsSnapshot | `PublishMetricSnapshot` | 精确关联 Publication 的来源 attempt；历史不可覆盖 | A/B |
| ReleaseSnapshot | `PublishPackage` | 内部不可变交接快照，不是 Content 身份，不直接出现在作品目录 | A/B |

状态说明：A 可直接复用；B 需要适配；C 当前缺少稳定业务能力。

## 语义不变量

### Project 与 Content

- Project 是一次创作主题/计划的聚合，可包含多个 Content。
- Content 是可独立生产、审批、发布和复盘的作品单位。
- 一个 Content 可有多个语言、形式或平台版本，但是否拆成多个 Content 由“能否独立审批和发布”判断，而不是标题判断。
- `ContentProject.id` 在兼容阶段继续作为 `content.id`；不得批量重写现有外键。

### ContentRevision

`ContentRevision` 是轻量、不可变的创作决策快照：

```text
Brief + sourceIds + SkillVersion pin + TemplateVersion pin
+ decisions + contentDigest + productionDigest
```

它不复制 File、Task、Artifact、Publication 或 Metrics。现有 `ProjectRevision` 已提供该语义。`ContentVersion` 继续只表示平台文案版本。

### File 与 Approval

- `File.headVersionId` 仅用于默认展示，生产、审批和发布不得隐式跟随 head。
- `ReviewDecision` 必须绑定一个 `fileVersionId` 或 `contentVersionId`，并记录 `contentDigest`、`dependencyDigest`。
- 新版本不会改写旧 Approval；它只会使当前候选显示“需重新审批”。

### ChannelPost、PublishAttempt 与 Publication

- ChannelPost 是 Content 在一个 Channel/账号上的长期发布工作单，承载当前草稿、选中版本、校验和独立状态。
- PublishAttempt 是一次执行尝试。重试创建新 attempt，通过 `rootJobId/retryOfJobId` 保留血缘。
- Publication 是已取得有效回执的发布事实，不是执行状态。
- 当前受控 Mock 可以产生 `PublishJob.status=published` 但没有 URL/外部 ID；这类记录只能是模拟 attempt，不能成为 Publication。

最小 Publication 判定：

```text
attempt.status == published
AND attempt.publishedAt != null
AND (validHttpsReleaseUrl OR nonEmptyExternalId)
AND receiptSource in {adapter, operator_reported}
AND selected ContentRevision/ContentVersion/FileVersion pins are resolvable
```

### PublishPackage

- 保留为内部 ReleaseSnapshot，冻结平台文案版本、文件版本、审批和目标信息。
- 旧包、重试包和重发包归入 Content/ChannelPost 历史。
- 目录显示 Content 名，不显示 `${title} publish package`。
- 不允许用标题或包名称判断两个包属于同一作品。

## 现有源码依据

- `ContentProject` 及其 variants/tasks/assets/packages：`packages/db/prisma/schema.prisma:686-745`
- `ContentVariant / ContentVersion`：`packages/db/prisma/schema.prisma:863-897`
- `PublishPackage`：`packages/db/prisma/schema.prisma:1031-1053`
- `AgentTask / Run / Event / Artifact`：`packages/db/prisma/schema.prisma:1108-1272`
- `PublishJob / Metrics`：`packages/db/prisma/schema.prisma:1308-1361`
- `ProjectRevision / Skill / Template / File / ReviewDecision`：`packages/db/prisma/schema.prisma:1628-1832`
- managed Creator Project 暂停旧发包：`apps/api/src/publishing/publishing.service.ts:508-533`

可浏览版本见 [领域映射交互图](domain-model-map.html)。
