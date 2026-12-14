# 数据兼容策略

## 目标

在不删除旧模型、不迁移生产数据、不重建 Runtime 的前提下，让新版 UI 使用稳定的 `Project → Content → ChannelPost → Publication` 语义，并保证旧任务、文件、发布包、回执和指标可追溯。

## 分阶段策略

### Phase 0：DTO 和读模型先行

1. 冻结目标 DTO、状态枚举、ID 语义和 digest 规则。
2. 用兼容适配器从现有表生成 Project Workspace aggregate。
3. 旧数据默认使用 `legacy_1to1`：一个 `ContentProject` 映射为一个逻辑 Project 和一个 Content。
4. 对无法确定 ChannelPost 归属的记录返回 `ambiguous`，不做自动归并。
5. UI 只读新聚合契约，不直接把 PublishPackage 当作品。

本阶段不新增表，不执行迁移。

### Phase 1：双读、单写旧模型

- 新 UI 的写命令仍落到现有 `ContentProject / ProjectRevision / FileVersion / ReviewDecision / PublishPackage / PublishJob`。
- API 负责把旧写入结果投影回新 DTO。
- 每个响应带 `compatibility.mode` 和 `viewDigest`，便于发现不稳定映射。
- 新旧 UI 不能分别维护一套业务状态；所有命令必须经过相同服务门禁。

### Phase 2：最小持久化增量

只有只读盘点和契约测试证明以下信息无法从稳定 ID 唯一恢复时，才提出迁移：

- Project 对多个 Content 的分组关系；
- Content + Channel + account 的持久 ChannelPost 身份；
- Publication 的规范化回执身份。

建议的最小增量是关系记录，不复制旧内容：

```text
ProjectMembership(projectId, contentProjectId, ordinal)
ChannelPostIdentity(contentProjectId, channelId, contentType, stableKey)
PublicationReceipt(publishJobId, receiptSource, canonicalUrl/externalId, versionPins)
```

这些只是待验证的物理候选，不在本轮创建。

### Phase 3：回填与切换

1. 先生成只读 inventory，按稳定 ID 和 digest 输出 `mapped / ambiguous / orphaned`。
2. 在隔离数据库演练，结果可重复且计数守恒后才允许迁移评审。
3. 回填只新增关系，不重写原 ID，不删除旧包、job、metrics。
4. 切换期保持兼容读，直至新旧聚合结果逐项一致。

## 兼容模式

| mode | 含义 | UI 行为 |
| --- | --- | --- |
| `native` | 已有明确 Project、Content、ChannelPost 身份 | 正常展示和操作 |
| `legacy_1to1` | 一个旧 ContentProject 投影为一个 Project + Content | 正常展示，提示由兼容层承载 |
| `derived` | 通过稳定外键和不可变 snapshot 唯一推导 | 可操作，保留 provenance |
| `ambiguous` | 存在多个候选，无法唯一关联 | 只读隔离，要求人工确认 |
| `orphaned` | 子记录的父级或版本 pin 已不可解析 | 隔离并报告，不自动修复 |

## 稳定关联规则

允许作为归属依据：

1. 显式 FK：`projectId`、`publishPackageId`、`channelId`、`variantId`、`publishJobId`。
2. 不可变版本 pin：`ProjectRevision.id`、`ContentVersion.id`、`FileVersion.id`。
3. 血缘 ID：`taskId/runId/agentArtifactId`、`rootJobId/retryOfJobId`。
4. 已冻结 package item 中的 exact version ID 和 digest。

禁止作为自动归属依据：

- 相同标题、作品名或 `${title} publish package`；
- 创建时间接近；
- 相同平台但账号未知；
- 当前 head version；
- Mock `published` 状态。

## 现有五条记录的处理

审计中出现的五条同名发布记录不得直接归并。只读 inventory 应逐条输出：

```json
{
  "publishPackageId": "...",
  "contentProjectId": "...",
  "variantVersionIds": ["..."],
  "fileVersionIds": ["..."],
  "publishJobIds": ["..."],
  "channelIds": ["..."],
  "rootJobIds": ["..."],
  "classification": "mapped | ambiguous | orphaned",
  "reasonCodes": []
}
```

只有 `contentProjectId + version pins + channel/account` 一致且重试血缘可闭合时，才可归入同一 Content/ChannelPost 历史。

## 写入兼容规则

- 所有命令要求 workspace scope、角色检查和 `Idempotency-Key`。
- ContentRevision 写入使用 `expectedGeneration + baseRevisionId` CAS。
- Task 输入冻结 confirmed revision、Skill/Template pins、FileVersion IDs 和 digest。
- Approval 追加写，不更新历史决定。
- 重发创建新 ContentRevision/ContentVersion/FileVersion、ReleaseSnapshot 和 PublishAttempt；旧 Publication 和 Metrics 不变。
- 发布隐藏或删除只产生渠道能力对应的 attempt/receipt，不删除历史 Publication。

## 回滚

Phase 0/1 仅新增 API 适配代码，关闭 feature flag 即回到旧读接口；不需要数据回滚。任何 Phase 2/3 迁移都必须先具备反向清理新增关系记录的脚本，并证明不会触碰旧业务行。
