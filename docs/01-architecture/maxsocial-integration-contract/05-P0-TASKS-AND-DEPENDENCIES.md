# P0 开发任务及依赖

## 依赖顺序

```text
P0-00 baseline
  → P0-01 vocabulary
    → P0-02 compatibility projection
      ├→ P0-03 publishing semantics
      └→ P0-04 workspace aggregate
            → P0-05 contract tests
              → P0-06 read-only inventory
```

P0-00 已完成；P0-01 至 P0-06 是下一批开发。数据库迁移不属于这批任务。

## 任务表

| ID | 目标 | 页面 | API / Service | 数据模型 | 前置 | 验收标准 | 预计范围 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P0-00 | 固定正式仓库与分支 | 全部 | 无 | 无 | 无 | origin=`hongye007/maxsocial`；所有开发分支已包含于 main；报告有证据 | Git/GitHub + docs，已完成 |
| P0-01 | 冻结 Project/Content/Revision DTO 词汇和 ID 语义 | Projects、Workspace、Creation | shared schemas + API DTO | `ContentProject`、`ProjectRevision` | P0-00 | API/schema/client 对同一 fixture 生成一致 snapshot；不混用 ContentVersion | shared + API + Web types，小 |
| P0-02 | 实现兼容投影器和歧义分类 | Projects、Publishing | `ProjectCompatibilityProjector` | 上述模型、Package/Job | P0-01 | `legacy_1to1/derived/ambiguous/orphaned` 可重复；不按标题归并 | API read model，中 |
| P0-03 | 固定 ChannelPost/Attempt/Publication 语义 | Publishing、Analytics | publishing projection service | Variant/Version、Package/Job、Metrics、Channel | P0-02 | 两渠道独立；无回执 Mock 不生成 Publication；重发保留旧回执指标 | API publishing adapter，中 |
| P0-04 | 实现 Project Workspace 有界聚合 GET | Project Workspace | `GET .../projects/:id/workspace` | 全部只读关联 | P0-02、P0-03 | 一次响应可渲染首屏；有 ETag；查询上限和权限测试通过 | API + shared contract + Web adapter，中/大 |
| P0-05 | 建自动化契约测试与 fixture | 无直接 UI | API/schema/client tests | 测试数据库 | P0-01..04 | 第 06 文档全部 P0 case 通过；不调用外部 AI/发布 | tests + fixtures，中 |
| P0-06 | 生成只读迁移 inventory | 管理诊断，不进常规 UI | CLI/read-only report | 现有生产形态的副本/fixture | P0-02、P0-03、P0-05 | 每条 Package/Job 分类；计数守恒；同输入结果稳定；无写 SQL | scripts + docs，小/中 |

## 每项详细门禁

### P0-01 DTO 词汇

- 在 `packages/shared` 定义 `ProjectWorkspaceV1`，Web 和 API 共用。
- `ContentRevision` 对外适配 `ProjectRevision`，不得重命名数据库表。
- 所有 ID 是 opaque string；只允许明确的 compatibility provenance 暴露物理类型。
- `schemaVersion` 必须是响应必填字段。

### P0-02 Compatibility Projector

- 输入仅接受已加载的显式关系，禁止 projector 自行做无界查询。
- 投影结果必须包含 reason codes 和 source IDs。
- 标题、时间窗口只能作为诊断提示，不能改变 classification。
- 对同一 snapshot 结果排序稳定，便于 digest 和 snapshot test。

### P0-03 发布语义

- 提供 `deriveChannelPosts`、`derivePublishAttempts`、`derivePublications` 纯函数层。
- 从 `PublishPackage.packageItems` 读取版本 pin 时必须 schema validate。
- `controlled_mock_provider` 记录无有效回执时只标记 simulated attempt。
- Publication 的 metrics 只来自其 source attempt 的 snapshots。
- 保留 `rootJobId/retryOfJobId`，重试不覆盖原 attempt。

### P0-04 聚合读取

- 一个事务或一致性读取窗口内完成主要数据库读取。
- 每个 collection 有明确 take 上限；完整历史用链接。
- 服务端检查 workspace membership，跨 workspace ID 不泄露存在性。
- Web 删除多接口业务 join，只保留聚合 DTO 的显示映射。

### P0-05 测试

- 使用固定 seed 和受控 clock。
- 不启动真实 Runtime，不调用付费模型，不访问平台 API。
- contract snapshot 中移除随机 ID/时间，保留关系和状态。
- schema、API、Web decoder 三层使用同一 fixture corpus。

### P0-06 Inventory

- 只允许 SELECT/read-only Prisma client。
- 输出 JSON + Markdown 摘要，包含 `mapped/ambiguous/orphaned` 数量和原因。
- stable ID/digest 不足时报告，不生成猜测性 UPDATE。
- 先在测试库和脱敏备份演练；生产执行需另行审批。

## 不在 P0

- 新建 Project/ChannelPost/Publication 物理表；
- 生产数据库迁移或自动回填；
- 重做 UI；
- 新 Runtime 或新任务调度器；
- 自动发布或浏览器自动化；
- 全量 Analytics 重构。
