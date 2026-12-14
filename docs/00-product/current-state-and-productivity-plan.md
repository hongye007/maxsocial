# MaxSocial Current State And Productivity Plan

Last updated: 2026-11-04

## Initial Baseline — 2026-11-04 (later verified slices below)

本轮直接核对当前工作区，不将已有未提交实现视为已交付版本，也不使用完成百分比。

| 层级 | 核对结果 | 验收边界 |
| --- | --- | --- |
| 代码基础 | 来源入库建作品、作品详情 API、媒体任务、资产、发布包与任务已有实现 | 存在接口不等于用户可连续完成操作 |
| 操作入口 | Works 已能选中作品，展示阶段、任务诊断与产物信息 | 仍需在作品内完成生产启动、预检、审批与发布交接 |
| 工程检查 | 修改前全仓 typecheck 与现有 test 通过 | shared/db/config/worker 原有测试脚本为空占位，不能算业务覆盖 |
| 发布判定 | 本轮统一作品详情、列表、库存的成功判定，并增加 shared 回归测试 | 当前包非取消任务须全部 published，至少有一个任务；失败记录上的链接不代表成功 |
| 运行环境 | Web 3000、API 4000 空闲；PostgreSQL 55432、Redis 56379 已占用 | 未确认占用者身份，未启动、替换基础服务，也未执行在线 smoke |
| 真实业务验收 | 本轮未进行真实生成、平台发送或端到端浏览器验证 | 不据此宣称生产闭环或商业 MVP 完成 |

P0.5 已补结构化发布替代链：只按同平台、同发布包的有效尝试聚合，并继续校验目标覆盖。
“任务均已终结”与“发布成功”须分开，failed 是终态，但不是成功。

### Execution Queue

按以下小步顺序推进，每步分别记录检查结果，不一次性改造全部能力：

1. **基线与判定修正（本轮）**：保留工作区改动；验证类型与现有测试；修正多平台部分成功被判完成的问题。
2. **P0.2 作品内启动生产**：接通已有媒体任务 API，作品内选择产出、检查 Runtime 能力、启动任务并显示进度。验收：同一作品中创建真实 project-bound task，无需复制 brief。
3. **P0.3 单一配方与产物审批**：先封装现有 GitHub 视频流程；定义角色、预览/成品、版本、来源及批准状态。验收：任务产物进入作品并经批准后方可选入发布包。
4. **P0.4 两个平台发布交接**：校验目标覆盖，集中呈现文案、媒体、原生入口、独立状态和发布证据。验收：一成功一失败不能判整体成功，两平台证据可追溯。
5. **P0.5 重试与中断恢复**：结构化原任务/替代任务关系，补租约、取消与幂等。启用真实本地目录前同步完成 CLI 授权边界验证。
6. **补齐 P0.1 确认项**：复用作品 brief 契约补 agent、series、goal、platforms、deadline，避免入口产生第二套字段。

发布判定回归覆盖：空任务、全取消、全部成功、部分等待、部分执行中、部分失败，以及失败记录携带发布链接。
完整闭环仍以本文末尾 Productivity Acceptance 为准。

## Purpose

This document is the current product execution source of truth. Earlier MVP and roadmap documents
remain useful for product intent and completed-work history, but they do not fully describe the
capabilities that were implemented ahead of the original phase order.

The immediate objective is not to add more independent features. It is to turn the existing agent,
trend, media-skill, work, and publishing capabilities into one repeatable production workflow that
reduces the operator's manual coordination cost.

## Current Product Reality

MaxSocial currently has four useful capability islands:

| Area | What works now | Product limitation |
| --- | --- | --- |
| Agent chat | Persistent agents, conversations, local Runtime tasks, progress events, CLI providers, and a create-work action | Chat does not yet guide a work through every production stage from one surface |
| Trend Radar | GitHub Trending and TL1 social trend views, filters, source degradation, and audited inspiration import | Saving inspiration is a dead end unless the user manually starts the next step |
| Media production | Versioned GitHub Trending V2 recipe, real rendering, structured binary uploads, authenticated previews/finals and explicit final approval | Prepared facts/media/narration remain inputs; general recipes and durable rerun recovery remain open |
| Publishing | Approved-final packages, per-platform manual handoff with copy/download/native entry, independent status and evidence, audit/notifications, metrics and archive | Manual evidence is operator-reported; multiple accounts per platform and adapter retry/recovery remain open |

Supporting foundations already exist:

- Workspace scoping, roles, audit events, and notifications.
- `ContentProject` work records with stages and optional agent ownership.
- `AgentTask -> AgentArtifact -> Asset` import for project-bound Runtime output.
- Publish packages that select project assets according to platform media requirements.
- Content strategy, series, two-week planning, inventory, and feedback records.
- Electron macOS shell and a separately operable local Runtime daemon.

These foundations mean the product does not need another broad rewrite. It needs a stronger
orchestration contract and a work-detail experience that exposes the existing backend chain.

## Primary Problem

Today the user still acts as the integration layer:

```text
find trend
-> remember or copy it
-> open an agent conversation
-> explain the context again
-> decide which Skill or local tool to run
-> find the generated files
-> decide which files belong to the work
-> reconstruct platform copy and media
-> publish manually
-> return to MaxSocial to record the result
```

This can produce content, but it does not yet improve production throughput reliably. The product
must preserve context, present the next valid action, and move output between stages without the
user copying data or locating files manually.

## Product Decision

`ContentProject` remains the single production spine. Trend items, agent conversations, local tasks,
assets, publish packages, jobs, metrics, and archive state attach to the same work.

Do not introduce a second "video project", "agent project", or Skill-specific workflow.

```text
Source or conversation
-> Work brief
-> Script and platform variants
-> Production recipe run
-> Runtime task and progress
-> Structured artifacts
-> Review and approval
-> Publish package
-> Platform publish jobs
-> Release evidence
-> Archive and metrics feedback
```

The primary operator surface is the work detail. Agent chat and Trend Radar are acquisition and
collaboration surfaces; they hand off into work detail instead of owning separate downstream flows.

## Target Operator Flow

### 1. Capture

The user can start from a GitHub or social trend, an imported inspiration item, an agent
conversation, a manually created idea, or a content-plan item.

Every source offers one primary action: **Create work**. The action preserves the source reference,
title, angle, source URL, selected agent, series, content goal, target platforms, and initial brief.

Acceptance:

- The new work opens immediately after creation.
- The source remains visible and traceable.
- The user does not re-enter source context in agent chat.

### 2. Decide

The work detail shows the linked agent conversation and a production brief containing audience,
objective, core angle, target platforms, expected formats, script requirements, media outputs, and
publish deadline.

The user can continue the linked conversation without leaving the work. Agent output can update a
draft brief or variants, but explicit confirmation advances the work.

Acceptance:

- Conversation context and work context stay linked.
- The work always shows one current stage and one recommended next action.
- Agent output never silently publishes or overwrites approved content.

### 3. Produce

The work detail exposes production actions, not provider internals:

- Generate platform copy.
- Generate voiceover.
- Create image post.
- Create GitHub Trending video.
- Render preview.
- Produce final media package.

Each action resolves a versioned production recipe. A recipe declares:

```text
recipe identity and version
required project inputs
required Runtime capabilities
Skill references
provider preferences
expected artifact manifest
timeout and retry policy
```

The first production recipe should wrap the existing GitHub Trending video Skill. `maxsocial-html` (`html-player`),
HyperFrames, FFmpeg, ElevenLabs/Doubao TTS, and similar tools are recipe implementation details executed by the local
Runtime (the legacy Remotion engine was removed in `8920d5e`). Users should select the desired output, not manually coordinate every provider.

Acceptance:

- Starting production creates a project-bound `AgentTask`.
- Runtime readiness is checked before dispatch.
- Progress, cancellation, failure reason, and safe retry are visible on the work.
- Long-running tasks renew a lease and do not appear falsely offline.

### 4. Review Artifacts

Runtime completion must return a structured artifact manifest instead of only file paths:

```text
artifact role: source | script | voiceover | cover | preview | final_video | publish_copy
content type and dimensions/duration
local or remote storage reference
recipe and task lineage
platform suitability
preview availability
```

Artifacts are imported as project `Asset` records. The user can preview, approve, reject, replace,
download, or rerun from the failed stage. Only approved final assets are selected for publishing.

Acceptance:

- The user never needs to browse the Runtime artifact directory to find the result.
- Preview and final output are distinguishable.
- Reruns preserve previous versions and lineage.

### 5. Package And Publish

After copy and required media are approved, the product creates or refreshes a publish package.
The package contains the exact title, body, media, checklist, and account target for each platform.

For manual platforms, the work detail provides a focused handoff:

- Copy title/body.
- Open the native platform destination.
- Download or reveal the selected media.
- Mark publishing as started.
- Record release URL and external ID.
- Mark success or failure with a reason.

For controlled adapters, the same package goes through preflight and explicit send confirmation.

Acceptance:

- Manual and automatic delivery share the same package and job states.
- Each platform has an independent status and failure reason.
- A work is publish-complete only when all required jobs are terminal.

### 6. Archive And Learn

Published work stays searchable with source, agent, recipe version, artifacts, channels, release
URLs, and metrics. Archive hides inactive work without deleting lineage. Metrics feed the existing
test/amplify/stabilize review and future trend/series decisions.

## Gap Analysis

| Gap | Current evidence | Required correction |
| --- | --- | --- |
| Trend-to-work handoff | GitHub Trending and social trends can import an `InspirationItem` and create a source-linked `ContentProject` in one action | Add a compact confirmation step for agent, series, goal, target platforms, and deadline |
| Agent-to-work continuity | Agent chat can create a work and stores conversation metadata | Surface the linked conversation and production actions inside work detail |
| Skill productization | Workspace Skills are text records; the GitHub video Skill lives as a local execution asset | Add a versioned production-recipe registry that references Skills and expected outputs |
| Production controls | Project media-task API exists, but the main Works UI does not expose a complete start/review/rerun flow | Add stage actions, Runtime preflight, progress, cancel, and retry to work detail |
| Artifact quality gate | Runtime artifacts become Assets automatically | Add artifact roles, versions, preview metadata, and approval/rejection state |
| Workflow state | `currentStage` plus JSON metadata provides a useful baseline | Enforce server-side stage transitions and derive completion from approved records |
| Long-task reliability | Runtime events are persisted, but long CLI turns can exceed timeout or have stale heartbeat | Add task lease renewal, interruption state, idempotent retry policy, and separate task/runtime health |
| Publish handoff | Packages and jobs exist and assets are selected | Build a compact per-platform handoff and release-evidence flow from the work detail |
| Feedback use | Immutable reviews, metric/decision provenance, topic/new-series proposals and confirmation feed the existing batch queue | Manual observations remain unverified; provider analytics and model-driven causal analysis are not implemented |

## Delivery Plan

### Slice P0.1: One-click Intake

Status: **首版已实现**（GitHub Trending、趋势热帖、已保存灵感 -> 真实作品）。

- Add **Create work** to GitHub Trending, social trends, and inspiration items.
- Preserve source lineage on Topic/ContentProject through explicit fields or a normalized source link.
- Select agent, goal, series, target platforms, and deadline in one compact confirmation flow.
- Open the newly created work detail.

Implemented in this slice:

- GitHub Trending and social trend rows expose **创建作品** alongside the existing source and save actions.
- The action imports or reuses the source inspiration, then creates `Topic` + `ContentProject` in one workspace-scoped transaction.
- Source URL, source platform, source title, and inspiration lineage are preserved on the created work.
- The UI opens `/works?workId=<projectId>` after creation; the work list/detail surface can select the new work.
- The initial default is `contentGoal=reach`, `currentStage=brief`, and source-provided platforms when available.

Next increment: add a compact confirmation flow for agent, series, goal, target platforms, and deadline before creation.

Exit test: GitHub trend -> work detail, with no copying or second data entry. **Passed by API smoke; browser session verification was unavailable because the local Codex browser credential was unavailable.**

### Slice P0.2: Work Production Console

Status: **作品内启动生产首个完整切片已验证（2026-11-04）**；完整配方及产物审批仍属于 P0.3。

本轮实现：

- 作品详情新增生产区：从已有变体正文或 brief 预填，可修改生产输入，选择配音、已有工程渲染或媒体流水线演练。
- `GET /workspaces/:workspaceId/content-projects/:projectId/production-preflight` 返回逐产出类型预检；只接受同一个 Runtime 同时满足工作区、在线/未禁用、两分钟内心跳、能力、目标执行器配置及凭据可用状态。
- 启动接口再次校验角色、工作区、归档状态及 Runtime 可用性；渲染须指定 Runtime 本地工程路径。该路径显式传给渲染器，不再静默回落到默认 index.html。
- 同一作品的生产启动在数据库事务内串行化，活动任务存在时拒绝重复；任务、阶段元数据与审计同时写入。此限制不是跨阶段幂等恢复机制。
- 详情每 3 秒串行刷新任务状态、最新事件、失败原因和产物；预检每 5 秒刷新。切换作品或卸载时取消后续更新；轮询不覆盖正在编辑的稿子。
- 预检断网阻止启动，恢复后可重检。任务完成明确提示检查执行报告，不将 dry-run 当真实成品。
- OpenMontage 执行器优先采用用户修改的 script，随后才使用原始 brief。

验证：全仓 typecheck、lint 和 test；新增 Runtime 预检单测；`pnpm smoke:work-production` 通过真实 API、数据库及 Chromium 完成预检、并发启动、领取、事件、失败、再次启动、完成/产物展示及断网恢复；既有 agent profile smoke 已适配新预检约束并通过。

边界：smoke 使用临时测试工作区和协议客户端驱动已有 OpenMontage dry-run 执行器，不进行付费生成、真实渲染、持续 daemon 进程管理或平台发送。真实配音与渲染仍受本机 provider、凭据和执行开关约束；长任务租约、取消、恢复在 P0.5。作品内配方、人工审批及发布交接尚未完成。


- Make work detail the production control center.
- Show linked conversation, brief, variants, assets, Runtime tasks, package, and platform jobs in one stage flow.
- Add actions for platform copy, GitHub video, voiceover, preview, and final package.
- Add Runtime capability preflight and actionable setup guidance.

Exit test: work detail -> project-bound media task -> visible live progress.

### Slice P0.3: Recipe And Artifact Contract

Status: **首个真实配方链路已实现并验收（2026-11-04）**。

- 版本化 typed registry：`github-trending-video@1.0.0`，引用既有 V2 Skill，固定脚本指纹、输入、产物角色与执行策略。
- 从作品详情选择配方，接收已锁定的本地 V2 工程；Runtime 授权目录预检及执行期边界检查，不依赖 API 访问本地 Skill 路径。
- 使用真实 HyperFrames delivery 渲染，产出原尺寸成品与全长低清预览，外加脚本、事实来源和 QA 报告。
- 多产物 binary upload 校验大小、SHA-256、视频属性；任务完成要求真正上传的预览和成品，API 构造 canonical manifest。
- Asset 显式保存 role、recipe/version、待审状态及审核人/时间/说明；默认不批准。已批准版本不可改判，替代输出另起新任务保留血缘。
- 作品内受权限保护的播放、下载、批准/驳回；发布包仅选已批准成品，排除预览、报告与未审核历史资产。
- `pnpm smoke:production-recipe` 已通过真实五项目历史样例：83.97 秒、1440×1920、30fps、H.264/AAC；浏览器启动、完整 Runtime tick、上传、播放、驳回/批准及发布包选材均实测。未执行外部发布。

本版明确以已准备工程为输入，不宣称已自动完成调研、文案、配音或所有视频类型。非视频成品角色、历史资产分类及旧发布包刷新属于后续扩展；当前迁移不自动批准旧资产或重写已有发布包。详见 [Production Recipes](../02-domain/production-recipes.md)。


- Introduce versioned `ProductionRecipe` records or an equivalent typed registry.
- Register the existing GitHub Trending video workflow as the first recipe.
- Define the Runtime task input and artifact manifest contract.
- Add asset role, approval state, lineage, preview metadata, and selected-for-publish state.

Exit test: one recipe run returns a preview and final video that can be reviewed without using Finder.

### Slice P0.4: Publish Handoff

Status: **已完成首个两平台人工交接闭环并端到端验收（2026-11-04）**。

- 作品内按平台呈现发布包标题/正文、复制、成品下载、原生入口、账号选择、独立任务状态和证据。
- 渠道任务可逐个平台准备并独立推进；单次请求内保持原子创建、并发幂等，并复核文案/成品审批、工作区与账号平台一致性。全部目标仍需成功回执后才算作品发布完成。
- 人工任务为 `manual_handoff`，只记录开始、失败、重开和发布证据；成功需 HTTP(S) URL 及说明，帖子 ID 可选。审计与通知保留历史。
- 原生入口不改变任务状态；人工任务拒绝自动适配器发送、通用任务改写及适配器重试路径。
- 列表原先的模拟“一键发布”改为“打开发布交接”，不再制造模拟成功任务。
- 统一详情、列表、库存完成口径：目标覆盖 + 所有必需任务成功 + 人工证据；部分成功、缺少第二任务或失败都未整体完成。
- `pnpm smoke:manual-handoff` 通过真实 P0.3 MP4 下载校验、文案复制、拦截原生入口、YouTube/TikTok 独立状态、失败重开、证据刷新/持久化及聚合状态检查。证据明确为测试模拟，未执行对外发布。

本版每个平台一个账号/任务；证据由操作人回填而非平台独立核验。P0.5 已补自动适配器重试替代链及 Runtime 恢复；平台侧未知结果仍需核对原请求。详见 [Manual Publish Handoff](../02-domain/manual-publish-handoff.md)。


- Refresh publish packages from approved variants and selected assets.
- Show per-platform checklist, media, title/body copy actions, destination link, and status.
- Support manual started/published/failed updates with release evidence.
- Keep adapter preflight and explicit confirmation for supported automatic providers.

Exit test: approved work -> two platform jobs -> release URLs -> publish-complete work.

### Slice P0.5: Reliability And Recovery

已完成租约/心跳、过期 fencing、两阶段取消、进程树终止、原子交付日志、checkpoint/restart 重试与任务/产物血缘。重复启动、领取、产物和完成请求幂等；未知执行阶段不自动重跑。真实进程、真实 MP4 与浏览器故障注入验收通过，未对外发布。详见 [Runtime Leases And Recovery](../02-domain/runtime-recovery.md)。

### P0 Full-Chain Acceptance — 2026-11-04

同一作品的作品内真实配方渲染 → 已提交上传响应丢失 → 独立进程 checkpoint 恢复 → 产物审批 → YouTube/TikTok 人工交接 → 部分失败不算完成 → 模拟证据回填和刷新持久化已串成可重复验收。恢复后的成品、发布包和两平台任务共享同一作品血缘，渲染执行次数为 1。

本轮修复上传响应丢失时源产物 ID 尚未落盘造成的血缘缺口。详见 [P0 Full-Chain Acceptance](../04-quality/p0-e2e-acceptance.md) 和机器记录；`published` 仅为测试工作区的模拟操作人报告，未实际对外发布。

### Slice P1: Throughput And Feedback

本轮交付批量吞吐：已确认选题／系列选择、最多 20 项原子入队、带修订的工作区／系列配方默认值、不可变输入快照，以及待执行／执行中／受阻／待审批／待交接／完成队列。继续复用 P0 的产物审批、两个平台人工交接、任务租约和 checkpoint／restart 血缘。

批次不以渲染完成或部分作品成功判整体完成；按每项有效重试链及其成品发布包计算。修正旧任务重试与新批次的并发重入、并发计划确认及短暂断线导致作品页清空的问题。具体协议见 [Batch Production And Queue](../02-domain/batch-production-queue.md)，真实双工程验收见 [P1 Batch Acceptance](../04-quality/p1-batch-acceptance.md)。未实际对外发布。

本轮补齐反馈：完整发布证据及最新有效指标 → 不可变复盘／人工覆写决策 → 选题／新系列提案 → 明确确认 → 既有批量生产和队列。来源指标、规则版本、理由、父复盘、新系列、作品、任务和资产均保留决策血缘。晚到修订不改旧复盘，提案不提前创建作品；仅部分平台成功不作为成功样本。见 [Performance Feedback Loop](../02-domain/performance-feedback-loop.md) 和 [P1 Feedback Acceptance](../04-quality/p1-feedback-acceptance.md)。

后续评估大规模分页、优先级／配额调度及真实平台拉数。不能从本轮完成推断自动编辑准备、自动审批或真实平台分发已完成。

## Explicit Non-Priorities

Until P0 is complete, do not prioritize:

- More provider catalog entries without a real user need.
- More agent role templates or a multi-agent team orchestrator.
- A second media studio or timeline editor.
- Fully automatic browser publishing.
- Broad analytics dashboards.
- New top-level navigation for each production stage.

## Productivity Acceptance

The integration program is successful when a user can complete this path:

```text
GitHub trend
-> create work
-> confirm brief with one agent
-> run GitHub video recipe
-> review preview and final video
-> approve platform copy and media
-> create two platform publish jobs
-> publish manually or through a controlled adapter
-> record release URLs
-> archive and retain searchable lineage
```

Required product metrics:

- Time from source selection to work creation.
- Time from work creation to first reviewable artifact.
- Manual copy/paste or file-locating steps per work.
- Production-task completion, timeout, cancellation, and retry rates.
- Percentage of approved works that reach a publish package.
- Percentage of publish jobs with release evidence.
- Recipe reuse count and median reruns per approved artifact.

The first target is not autonomous content production. It is a dependable operator workflow in
which MaxSocial preserves context and moves work between stages, while the user retains creative
and publishing control.

## Real Content Local Pilot — 2026-11-04

两期新选题使用当前官方来源、新脚本、新配音和独立工程，进入确认、系列默认值、批量队列、真实渲染、助手本地编辑检查和两平台交接准备。共两次执行、十份结构化产物、四个待交接任务；未发布、无回执和运营指标，批次仍未完成。修复 Runtime 未声明 shared workspace dependency 的启动问题。

详见 [本地真实内容试制记录](../04-quality/p1-real-pilot.md)。下一步优先将准备工程清单、静态资源和 SRT 锚点检查前移；真实平台上传与运营效果仍待实际账号、发布授权和真实数据，不能以本轮本地通过替代。

## Work Preparation Gate — 2026-11-04

作品内已加入 Runtime 本机工程检查和四组问题清单，覆盖锁定文档、资源、字幕锚点、配方版本。单件、批量和重启均需同作品／目录的最新有效检查，绑定检查 Runtime 和文件指纹；排队后文件变化在渲染前停止。检查任务不导入成品资产。

两期真实工程隔离副本已通过浏览器到真实渲染／上传／下载的端到端验收，并覆盖缺文件与错误锚点汇总、未检查与过期结果拦截、跨作品与跨 Runtime 拒绝、批量原子回滚、旧检查替代和断线表单保留。本轮无发布任务、无实际对外发布。详见 [工程准备预检验收](../04-quality/preparation-preflight-acceptance.md)。这一步验证技术准备完整性，未将外部研究、人工完整听审或发布审批自动化。

## Queue Operations — 2026-11-04

队列已集中显示工程检查、问题数、下一步与任务血缘。批量检查逐项返回结果；通过项须先预览包括／排除范围再确认，确认时状态变化整笔拒绝。已有生产被排除并引导恢复／审批，防止意外重复渲染。取消、checkpoint 和 restart 的集中操作保留原有幂等、租约和血缘，逐项失败不冒充全部成功。

两期真实隔离工程已验证“一件正常、一件缺资源→修复续跑→取消→无检查点拒绝→明确重启→已提交上传响应丢失→独立进程恢复”。总计两次实际渲染，原产物保留；两件仍待审批、批次未完成、无发布任务。记录见 [队列运营验收](../04-quality/queue-operations-acceptance.md)。

## Current-Version Work Review — 2026-11-04

队列已直达逐件审阅：显示当前成品和必需平台文案，文案按版本核对并明确审批，完成后才能准备发布包。新生产不会回退较早已批准成品；文案变更后旧包不因重新批准而自动有效。队列、作品阶段和交接入口按当前版本重新核对；旧产物、旧包与审批审计保留。准备包幂等且不创建发布任务。

两条真实成片导入加一次替代版本实际渲染已验证审批、驳回、版本冲突、断线恢复和包中媒体／文案一致性。本轮均为隔离测试，非用户对外发布批准。记录见 [当前版本审阅验收](../04-quality/work-review-acceptance.md)。

## Offline Handoff And Persistence — 2026-11-04

作品内已支持当前审批发布包导出持久化离线快照，包含 final、两平台精确文案、来源/脚本/QA、审批与任务重试血缘，以及独立 Node 文件校验。导出和下载均复核服务端字节，不依赖 Runtime 临时工程。旧导出保留历史，不自动成为当前版本或发布授权。

复用完整 P1 验收的同两件作品，在独立目录实际校验；隐藏 Runtime 工程/日志后重启 API、Web，并启动新的 Runtime 进程，验证队列、审批、下载和血缘不丢失，无新增 render、无对外发布。修复详情面板重复 React key。结果与恢复边界见 [离线交接与持久化验收](../04-quality/offline-handoff-acceptance.md)。尚未验证数据库灾难恢复或跨机器还原。

## Database And Server Artifact Recovery — 2026-11-04

已交付一致性数据库快照与服务端引用文件备份、可信清单校验、新空库/新目录严格恢复及失败保护。实际备份 55 张表和 249 份产物/离线归档，在独立 PostgreSQL 实例、卷与文件根还原；同两期作品队列、审批、下载、离线包和任务血缘一致。隐藏原服务端工作区文件期间仍通过恢复 API 和浏览器完成下载，原库未变，无新增渲染、无对外发布。修复新库 public schema 冲突和导入管道错误处理。见 [独立恢复验收](../04-quality/backup-restore-acceptance.md)。尚未覆盖跨机器配置、PITR 或未上传的 Runtime 计算结果。

## Reproducible Local Candidate — 2026-11-05

本地候选 maxsocial-local-rc.20261105.1 已补齐冻结依赖、44 项迁移 deploy/status/schema diff、编译 API/Worker 与生产 Web 启动路径；空库及昨日独立恢复库验证通过。独立目录完整静态门禁和真实 P1 两工程回归通过，两次实际渲染，无对外发布。源码按当前工作树逐文件固化，私有配置和业务数据排除；不将未提交历史混成一次提交。见 [本地候选手册](../04-quality/local-candidate.md)。

## Real Work Operator Trial — 2026-11-05

同两件候选作品已完成真实改稿、替代生产、重审和离线交接包导出。新增作品内版本化文案编辑与保存冲突保护，替代任务显式记录 supersedesTaskId，历史审批/包保留而不能冒充当前版本。两次实际替代渲染，日期/星数明确存档；10 项来源哈希、SRT、38 帧和新版全音轨本地 ASR 检查完成。记录 72 次正常自动 UI 动作、6 次负例；不将其当作真人速度测量。用户完整听审与发布批准仍待完成，无对外发布，见 [操作试用与内容验收](../04-quality/operator-trial-acceptance.md)。
