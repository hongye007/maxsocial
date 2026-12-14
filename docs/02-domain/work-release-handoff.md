# 作品定稿与发布交接（创作 · 发布中心 · 工具库）

状态：P0–P3 均已实施并通过验证。
关联：[MS20-006 项目生命周期](../01-architecture/maxsocial-2.0-contracts/MS20-006-project-lifecycle.md)、[Manual Publish Handoff](manual-publish-handoff.md)、[MaxSocial 2.0 Blueprint](../00-product/maxsocial-2.0-blueprint.md)。

## 1. 要解决的问题

1. 作品创作与发布中心都在维护状态、都做审核，用户在两边来回跳；作品永远停在「发布中」关不掉；补一个平台会把整个作品打回「脚本」。
2. 工具库产出要先变成作品、再在作品里走完流程，才能进发布中心。
3. 人物复刻是多模式大表单，中间产物不可见，链路关系靠用户自己记。

根因：系统没有一个明确的**交接物**。本设计引入「定稿」作为唯一交接物。

## 2. 核心决策

| # | 决策 | 理由 |
|---|---|---|
| D1 | **作品创作的终点是「定稿」**。定稿 = 冻结一个修订：成片 + 封面 + 主文案。到定稿，创作进度即完成。「打包/发布」不再是创作阶段。 | 创作是有终点的；发布是开放的（平台随时可加），两者不能共用一条进度条。 |
| D2 | **平台文案在发布中心做**。创作只维护一份主文案（标题、简介、话题）。在发布中心添加平台时，AI 基于定稿主文案生成平台版，用户在发布中心确认。 | 平台集合会变化，不应阻塞创作；平台适配本就是发布动作。 |
| D3 | **发布中心以「发布目标」为单位**：一个作品 × 一个平台（渠道）= 一个目标，独立推进、独立成败。随时可加目标，加目标不影响创作状态。 | 符合 Blueprint「部分成功不折叠为成功、失败平台不阻塞其他平台」。 |
| D4 | **「已发布」是推导结果，不是手动状态**。作品分组由服务端从定稿与发布目标推导，加新平台会自动从「已发布」回到「发布中」。 | 作品不需要"关闭"，也就不存在关不掉。 |
| D5 | **只有一条回退：「要求修改成片」**。生成新修订 v2（创作显示「修改中」），已发布目标保留 v1 回执；v2 定稿后，未发布目标可一键切到 v2。只改平台文案不触发回退。 | 对齐 MS20-006 的 reopen 语义：不抹掉已发布事实。 |
| D6 | **工具库产出可直接成为定稿**：「直接发布」创建轻量作品（来源=工具库，无简报/会话）并生成定稿 v1，直接打开发布中心选平台。 | 所有来源（创作/工具库/上传）统一为「定稿 → 发布」。 |
| D7 | **人物复刻改为「产物链」**：动作视频 → 角色 → 定妆图 → 生成 → 成片。模式由用户所选素材推断；中间产物以卡片呈现，可重生成、可回溯。在生产代码中直接重做（API 不变），不另做原型。 | 现有 API 已覆盖全部步骤，问题集中在前端交互与状态组织。 |

## 3. 整体流程

```mermaid
flowchart LR
  subgraph 生产
    A["作品创作<br/>简报→脚本→素材→成片审阅"]
    T["工具库<br/>人物复刻 / 超分"]
    U["上传成片"]
  end
  A -->|确认成片| M(["定稿 vN<br/>成片+封面+主文案"])
  T -->|直接发布| M
  U --> M
  M --> P["发布中心<br/>发布目标 × N"]
  P -->|要求修改成片| A
  P --> R["复盘"]
```

### 3.1 作品创作（创作状态）

```mermaid
stateDiagram-v2
  [*] --> 创作中
  创作中 --> 已定稿: 确认成片（冻结修订 vN）
  已定稿 --> 修改中: 要求修改 / 主动修改（生成 vN+1 草稿）
  修改中 --> 已定稿: 确认新成片（vN+1）
  修改中 --> 已定稿: 放弃修改（回到 vN）
```

- 步骤条：方向与简报 → 脚本与样式 → 成片与审阅 → **定稿**（4 步）。
- 定稿后右侧显示只读「发布概况」：每个平台一个状态标签（待适配/待发布/发布中/已发布/失败），点击跳发布中心对应目标。主按钮「去发布」。
- 「修改中」时顶部提示：`v2 修改中 · v1 已发布到 抖音、小红书`，并展示发布中心提出的修改意见。

### 3.2 发布目标（发布状态，每个平台一条）

```mermaid
stateDiagram-v2
  [*] --> 待适配: 添加平台（AI 生成平台文案）
  待适配 --> 待发布: 确认平台文案（冻结发布包）
  待发布 --> 发布中: 发布 / 开始手动交接
  发布中 --> 已发布: 回执（链接/ID）
  发布中 --> 失败
  失败 --> 待发布: 重试
  待发布 --> 已取消
```

- 每个目标绑定一个定稿版本；目标的发布包确认后冻结，改动需新建包（PACKAGE_FROZEN）。
- 定稿出现新版本时，未发布的目标显示「v2 可用」，可批量切换；已发布目标不变。

### 3.3 作品列表分组（服务端推导）

| 分组 | 规则 |
|---|---|
| 创作中 | 无定稿，或存在修改中的新修订（同时显示已发布数） |
| 待发布 | 已定稿，无目标或目标均未发布 |
| 发布中 | 至少一个目标已发布且存在未完成目标，或有目标在发布中/失败；显示 `2/3 已发布` |
| 已发布 | 所有未取消目标均已发布 |
| 已归档 | 手动归档 |

推导统一在 `packages/shared` 中实现 `deriveWorkLifecycle(project, variants, jobs)`，API 与 Web 共用；按「每个平台的最新任务」跨所有发布包计算，替换现在两套算法（`isWorkReleaseComplete` 只看最新包、projector 看全部包）。

## 4. 关键用户路径

1. **创作 → 发布**：成片审阅通过 → 点「确认成片」→ 定稿 v1 → 「去发布」→ 发布中心作品页，默认按选题目标平台预建目标并生成平台文案 → 确认 → 发布 → 回执。
2. **后补平台**：发布中心作品页「+ 添加平台」→ 生成该平台文案 → 确认 → 发布。作品创作不受影响；列表自动回到「发布中」，发完回到「已发布」。
3. **发布中心要求修改**：目标或作品页「要求修改成片」+ 意见 → 作品进入「修改中 v2」，意见置顶在对话中 → 确认新成片 → 发布中心提示切换未发布目标到 v2。
4. **工具库直接发布**：复刻完成 → 成片卡「直接发布」→ 轻量作品 + 定稿 v1 → 发布中心选平台。
5. **工具库用于作品**：成片卡「用于作品」→ 选择作品 → 产出进入该作品素材区（替代分散的「归档至作品」下拉）。

## 5. 人物复刻：产物链

```mermaid
flowchart LR
  V["① 动作视频"] --> C["② 角色<br/>人像 / 三视图 / 定妆照"]
  C --> R["③ 定妆图<br/>预览·重生成·微调<br/>保留原背景（开关）"]
  R --> G["④ 生成<br/>默认参数，高级折叠"]
  G --> O["⑤ 成片<br/>超分2K·存素材·直接发布·用于作品"]
```

- **路径推断**：选定妆照 → ③ 跳过；选人像/三视图 → ③ 自动生成预览。「保留原视频背景」是 ③ 的开关。取代原「3 模式 × 全自动」。
- **失效传播**：上游卡片变化，下游卡片标记「需更新」，生成按钮提示将重算哪些步骤。
- **一键生成**：沿链路跑到底，各步产物仍填入卡片，可从任一步重跑。
- **中间产物不自动入库**：仅在用户点击「存入素材库」时入库。
- **复刻记录**：右侧列表以「一次复刻」为单位，展开可见整条产物链，支持「复制这条链」（同角色换动作）。
- **三视图、超分**复用同一卡片组件，链路更短。
- **工程**：拆分 `character-swap-page.tsx`（2,704 行、78 个 useState）为 pipeline 状态 + steps 卡片 + run-history；移除遗留「角色替换」状态与 `?tool=swap`；修复「送入人物复刻」把三视图当定妆图；全部使用 tokens/primitives。

## 6. 数据与接口变更

| 项 | 变更 |
|---|---|
| 定稿 | ContentProject 增加 `finalizedRevisionId`、`finalizedAt`；`status=approved` 语义固定为「已定稿」。确认成片时写入并审计 `work.finalized`。 |
| 建发布包 | 不再把项目改回 `reviewing`（`publishing.service.ts:705`）。 |
| 添加平台 | 新接口 `POST /workspaces/:id/content-projects/:projectId/release-targets`：只为新平台生成变体，不修改项目 `status/currentStage`（替代发布中心调用 `generateVariants`）。 |
| 发布包冻结 | 删除 `syncVariantToPublishPackages` 对已有包的回写；仅影响未建包的目标。 |
| 审核唯一 | 移除发布中心自动 approve 文案（`publishing-workspace-page.tsx:766-773`）；平台文案确认即目标进入「待发布」。作品对话中的发布素材编辑收敛为跳转发布中心。 |
| 要求修改 | 新接口 `POST .../content-projects/:projectId/revision-requests`（意见、来源目标），创建草稿修订并审计。 |
| 生命周期 | `deriveWorkLifecycle` 进 `packages/shared`；项目列表/详情/首页统一使用。 |
| 工具库 | `promote-to-work` 改为创建轻量作品并直接定稿，返回发布中心地址；任务从 `SystemSetting` JSON 迁移到 Prisma `ToolJob`（含 `parentJobId` 表示产物链）；补齐审计事件。 |
| 链接参数 | 统一使用 `workId`（发布中心）与 `projectId`（作品），回跳携带来源目标/阶段。 |

## 7. 实施顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0 止血** | 建包不重置状态；添加平台走新接口不改创作状态；停止回写已有发布包；`deriveWorkLifecycle` + 列表「已发布」分组 | 加平台不退回脚本；发完所有平台作品进入「已发布」；再加平台回到「发布中」 |
| **P1 定稿边界** | 「确认成片」定稿；创作步骤条改 4 步；发布概况只读面板；要求修改 → v2；未发布目标切版本 | 两边各管各的，回退只有一条路径 |
| **P2 工具库直达** | 轻量作品 + 定稿；成片卡三出口；ToolJob 表与审计 | 复刻成片两步内进入发布中心 |
| **P3 人物复刻重做** | 产物链 UI、拆分组件、复刻记录 | 无模式切换；中间产物可见可回溯 |

每阶段的冒烟测试需保持 hermetic，并加入 `scripts/run-smoke-suite.mjs`。

### P0 实施记录

- 判定“已进入发布”：作品存在任一未归档发布包（`apps/api/src/publishing/release-freeze.ts`）。进入发布后，生成平台文案、保存文案、审阅文案都不再把项目状态/阶段往回拉（只允许前进到 `approved`）。本阶段沿用现有 `generate-variants` 接口完成“添加平台”，独立的 `release-targets` 接口放到 P1。
- 建发布包 / 对话内准备发布不再把 `approved` 降为 `reviewing`。
- 发布包冻结：`ready` 或已有真实任务的包不再被文案编辑回写；对话内编辑冻结包返回 `PACKAGE_FROZEN`。
- `summarizeWorkRelease`（`packages/shared/src/work-lifecycle.ts`）跨全部发布包、按平台最新任务推导；作品列表接口返回 `release`，创作列表新增「已发布」分组。
- 验证：`release-freeze.test.ts`、`tests/work-lifecycle.test.mjs`、`smoke-publishing.mjs` 中的“添加平台保持发布状态”检查。

### P1 实施记录（定稿边界与修改回退）

- 数据模型：`packages/db/prisma/schema.prisma` 为 `ContentProject` 增加 `finalizedAt`、`finalizedVersion`、`finalizedVideoVersionId`、`finalizedRevisionId`、`revisionRequestedAt`、`revisionRequestNote`、`revisionRequestSource`（迁移 `20261210000000_work_finalization_and_tool_jobs`）。
- 后端：`apps/api/src/projects/work-finalization.ts` 实现 `finalizeWork`（幂等递增版本号 + 审计 `work.finalized`）、`unfinalizeWorkIfMaster`、`requestWorkRevision`（系统消息置顶 + 通知 + 审计 `work.revision_requested`）、`withdrawWorkRevision`；`creator-review.service.ts` 与 `conversation-release.ts` 在通过正式成片时自动定稿；`project.controller.ts` 新增 `POST .../release-targets`、`POST .../revision-requests`、`POST .../revision-requests/withdraw`；`listProjects` 返回服务端推导的 `lifecycle`。
- 前端：创作列表更新为 `创作中 / 待发布 / 发布中 / 已发布 / 已归档`；创作步骤条收敛为 4 步（终点为「定稿」）；定稿后右侧展示只读「发布概况」；「修改中」顶部展示修改意见与撤回入口；发布中心新增定稿版本徽标、「要求修改成片」抽屉，且「添加发布渠道」对已定稿/已有发布包作品改走 `POST .../release-targets`。
- 验证：`work-finalization.test.ts`、`tests/work-lifecycle.test.mjs`（9 项）、`smoke:work-handoff`（已接入 `scripts/run-smoke-suite.mjs` 核心链）。

### P2 / P3 实施记录（工具库直达发布与人物复刻产物链）

- 任务持久化与谱系：新增 Prisma 表 `ToolJob`（含 `parentJobId`），`ToolJobStore` 替代 `SystemSetting` JSON 数组并保留一次性幂等迁移；补齐全部工具任务创建、入库、直发、附加作品与删除的 `AuditEvent`。
- 三个出口：`promoteJobToWork` 通过 `createFinalizedToolWork` 直接产出已定稿（`status: 'approved'`、`finalizedVersion: 1`）的轻量作品并返回 `publishingUrl: '/publishing?workId=...'`；新增 `POST .../jobs/:jobId/attach-to-work` 支持「用于作品」且不改变目标作品状态。
- 人物复刻重做：将 2,704 行单文件拆分为 `motion-pipeline.ts`（纯 reducer、角色自动推断路径、上游变更失效传播）、`step-card.tsx`、`motion-pipeline-view.tsx`（5 步产物链：① 动作视频 → ② 角色 → ③ 定妆图 → ④ 生成 → ⑤ 成片）、`sheet-pipeline-view.tsx`（修复三视图送入人物复刻误当定妆图的问题）、`upscale-pipeline-view.tsx`、`run-history.tsx`（谱系展开与「复制这条链」）、`toolbox.css`（全量使用 design tokens，零内联样式与硬编码色值）。
- 验证：`tool-job-store.test.ts`、`motion-pipeline.test.ts`、`eslint --max-warnings=0`、以及 1440×900 深/浅色主题浏览器巡检。
