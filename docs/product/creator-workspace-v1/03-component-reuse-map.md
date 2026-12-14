# 03 — 组件复用与重构清单

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 复用原则

以真实导出、props、effects 和调用 API 为依据；以下“可复用”不等于无须回归。tokens→primitives→patterns→features→routes 的既有层次继续保留。实际只有 AppShell/PageHeader/RightPanel/MarkdownMessage 等 patterns，规划中的 SplitWorkbench/EntityTable/StatusTimeline 未找到实现。

## 已存在公共层

| 组件/模块 | 路径（均为 apps/web 下） | 判断 / 约束 |
| --- | --- | --- |
| Button | src/ui/primitives/button.tsx | 直接复用 primary/secondary/ghost/danger、size/disabled/isLoading；异步 busy 仍由 feature 控制，不假定自带请求管理 |
| Input / Select | src/ui/primitives/input.tsx / select.tsx | 复用 label/error/aria-describedby；复杂编辑器另组合，不复制新 input 样式 |
| Badge / Panel / Skeleton / EmptyState / Toast | src/ui/primitives/ 对应文件 | 直接复用状态与反馈；状态文案保持领域来源 |
| Drawer | src/ui/primitives/drawer.tsx | 需要增强后复用：Escape/遮罩/aria-modal 已有；缺 focus trap/焦点恢复、Close 文案固定英文 |
| AppShell | src/ui/patterns/app-shell.tsx | 外层复用并重构 nav groups、active matching、插槽；现有 rightPanel 可插内容，但不是现成三栏 Canvas |
| PageHeader / RightPanel | src/ui/patterns/ | 保留通用语义和样式；右栏不能独立选第一作品再请求 |
| MarkdownMessage | src/ui/patterns/markdown-message.tsx | 复用安全内容渲染与对应测试，不为 Copilot 写另一套不安全 HTML |
| ThemeProvider / ThemeScript / tokens | src/design/themes/、src/design/tokens/ | 稳定层，避免大范围替换；保留 light/dark/system 行为 |
| I18nProvider / t / messages | src/lib/i18n/ | 保留；当前局部硬编码双语分支不能当作完整 i18n 已治理 |
| AuthStatus / AuthForm / NotificationBell | src/features/auth/、notifications/ | 复用会话与通知入口，项目迁移不重写鉴权模型 |

## 项目链可复用组件

| 组件 | 现状 | 下一阶段处置 |
| --- | --- | --- |
| PublishingPage | 1931 行，集作品列表/策略/计划/动作/详情辅助组件 | 重构为 MyProjects 列表、项目数据 owner、独立详情布局；先移动组合边界，再优化视觉，不改 API 状态机 |
| PublishingContextPanel | 独立读取作品/包/jobs + Detail | 重构：接收选定 project 和同源缓存，停止与主列各自拥有选择状态 |
| WorkProductionPanel | props detail/onStarted，5秒预检、目录、启动、任务事件/恢复 | 直接保留业务交互与 gates，移为 Create stage；抽取读取 hook 后复用，避免删除目录权限检查 |
| WorkArtifactsPanel | props assets/currentTaskId/canReview/onReviewed；blob video、download、审阅 | 复用为 Project Assets/Review 的资产视图；后续扩展图片/音频预览，当前别假装支持通用媒体编辑 |
| WorkReviewPanel / 内部 CopyReview | 3秒读取、digest包创建、逐版编辑/确认 | 复用状态与 mutation；提取 CopyReview/版本编辑组件时保留 expectedVersionId 与未保存草稿 |
| WorkHandoffPanel | per-platform job、copy/download/native/证据、离线包 | 直接复用为项目 Publish stage；统一 refresh 后再接跨作品 Publishing |
| ProductionQueuePanel | defaults/selection/preview/check/enqueue/recovery/outcome | 保留业务，放 My Projects 队列；不能当 Canvas 主编辑器 |
| FeedbackPanel / FeedbackLineage | metrics→review→proposal，来源说明 | Learn 项目切片与 Analytics 聚合复用；不要把 performance review 当内容审阅 |
| ProjectWorkbenchPage | 780 行，独立平台文案编辑/生成/保存/审阅 | 复用其中 editor/历史；先补明确 project/variant 受控 props，旧 route 作为兼容适配器 |
| ProjectWorkbenchContextPanel | mount 时拿列表、固定 projects[0] | 不能直接复用为 Copilot 项目上下文，需要重构选择与数据 owner |
| AgentChatPage | 2320 行，profiles、conversation、tasks、附件、provider UI | 复用 message merge/任务结果工具、Markdown、attachment逻辑；先提取 ProjectCopilotAdapter，不能直接把整页塞右栏 |
| GithubTrendingPanel / SocialTrendingPanel | workspaceId、来源、导入/建作品，带数据源降级 | 直接复用发现列表/选择，intake 后必须打开相同 project |
| TrendRadarPage | 发现+推荐+复盘混合 | 重构组合，保留 operations 功能直到新 Learn/Analytics 达到等价 |
| CalendarPage | 多视图、schedule/reschedule、job controls | 保留跨作品运营能力；从项目 stage 返回时传 project/package/job 上下文 |
| ChannelListPage / VirtualTeamConfigPage | 独立管理页，Settings 的频道表单另有实现但共用API | 可提取统一管理表单后复用，VirtualTeam/AgentProfile 只在 UI 对齐，不合并语义 |
| SettingsPage | 3434 行，嵌入管理/Runtime/AI/logs | 重构设置 section 容器和数据读取，保留旧 hash；不把 Runtime 管理放每个项目中重复一套 |
| DashboardPage | 库存、待处理、近期作品、审计 | Creator Home 基础可复用；将“继续工作”指向明确 project 的 nextAction |
| MessagesPage / NotificationsPage / LogsPage / AiConsolePage | 已有业务页、运维深度不同 | 本轮不触碰稳定服务行为；从目标运营/设置 IA 逐步提供导航别名 |

## 需要新建的组合能力（建议，非本阶段实现）

| 组件/契约 | 责任 | 不应承担 |
| --- | --- | --- |
| ProjectWorkspaceLayout | projectId 唯一上下文、左 Workflow/Assets、中 Canvas、右 Copilot；窄屏折叠 | 不新写发布/租约状态机 |
| ProjectScopeProvider / hooks | workspace/project 键、abort/去重、刷新、permissions、当前 task/package/version | 不将 localStorage/客户端 role 当授权来源 |
| ProjectWorkflowRail | 读取既有 checklist/readiness、阻塞原因、阶段跳转 | 不把 currentStage 当已完成证明 |
| CreativeCanvasHost | 按阶段装配 brief/script预览、文案编辑、media preview、review/handoff | 不在 V1 首链实现完整视频剪辑器 |
| ProjectCopilotAdapter | 明确会话绑定、项目摘要、可确认工具动作、应用到作品预览 | 不实现自动多 Agent DAG 或绕过审阅 |
| StartCreatingIntake | 想法/热点/灵感/对话入口，复用 existing intake，成功转 project | 不让用户先手建 Topic 再手工拼项目，也不抹掉 Topic 来源 |
| AssetBrowser（先项目只读） | 按 role、当前/历史任务、source/lineage 展示 | 不把 local path 当可访问 URL，不自动把 preview 放入发布包 |
| VersionAwareEditor | 受控 variant/version、草稿、冲突提示、save/review | 不用轮询覆盖正在编辑的文本 |
| ProjectActivity / TaskProgress | 复用 events/diagnostics/lease/error 与恢复动作 | 不丢弃原 task/artifact 的取证链 |

## 稳定层：优先不触碰

- `packages/shared/src/index.ts` 的 recipe/artifact/confirmation schemas；在 UI 重构中保持请求兼容。
- `apps/api/src/publishing/work-review.ts` / `manual-handoff.ts`：当前快照、平台覆盖与部分成功语义。
- `apps/api/src/local-runtime/task-leases.ts`、`apps/runtime-cli/src/task-journal.ts` / `controlled-process.ts`：fencing、交付恢复和进程取消。
- `apps/desktop/src/preload/index.ts` / `src/main/index.ts`：受信来源、sandbox、contextIsolation、窄 IPC；三栏 UI 不应增加本地任意文件或命令接口。
- 鉴权、download stream、备份/还原脚本、schema/migrations。需要变化时单独列契约差异与安全回归，不随视觉改造顺手改。

## 样式与可访问性债务

`apps/web/app/globals.css` 11876 行，feature 多处直接使用 ms-* 类；新 layout 应复用 semantic tokens 和公共 primitive，避免堆另一套页面 CSS。现有硬编码文案/inline dimensions、drawer 焦点、键盘三栏顺序和小屏折叠应纳入后续验收。单看组件名字不能推断已满足 UI guide 的所有行为要求。

## 实际文件清单

下表按导出和职责分层列出，业务组件见上表。无列出的通用 Dialog/Tabs/Tooltip/Table 不能当现成组件引用。

| 公共源文件 | 实际导出的组件/契约 |
| --- | --- |
| [src/ui/patterns/app-shell.tsx](../../../apps/web/src/ui/patterns/app-shell.tsx#L1) | AppShellProps, AppShell |
| [src/ui/patterns/markdown-message.tsx](../../../apps/web/src/ui/patterns/markdown-message.tsx#L1) | MarkdownMessage, normalizeMarkdownForChat |
| [src/ui/patterns/page-header.tsx](../../../apps/web/src/ui/patterns/page-header.tsx#L1) | PageHeaderProps, PageHeader |
| [src/ui/patterns/right-panel.tsx](../../../apps/web/src/ui/patterns/right-panel.tsx#L1) | RightPanelProps, RightPanel |
| [src/ui/primitives/badge.tsx](../../../apps/web/src/ui/primitives/badge.tsx#L1) | BadgeProps, Badge |
| [src/ui/primitives/button.tsx](../../../apps/web/src/ui/primitives/button.tsx#L1) | ButtonProps, Button |
| [src/ui/primitives/drawer.tsx](../../../apps/web/src/ui/primitives/drawer.tsx#L1) | DrawerProps, Drawer |
| [src/ui/primitives/empty-state.tsx](../../../apps/web/src/ui/primitives/empty-state.tsx#L1) | EmptyState |
| [src/ui/primitives/input.tsx](../../../apps/web/src/ui/primitives/input.tsx#L1) | InputProps, Input |
| [src/ui/primitives/panel.tsx](../../../apps/web/src/ui/primitives/panel.tsx#L1) | PanelProps, Panel |
| [src/ui/primitives/select.tsx](../../../apps/web/src/ui/primitives/select.tsx#L1) | SelectProps, Select |
| [src/ui/primitives/skeleton.tsx](../../../apps/web/src/ui/primitives/skeleton.tsx#L1) | Skeleton |
| [src/ui/primitives/toast.tsx](../../../apps/web/src/ui/primitives/toast.tsx#L1) | ToastProps, Toast |
| [src/design/themes/theme-provider.tsx](../../../apps/web/src/design/themes/theme-provider.tsx#L1) | ThemeMode, ThemeProvider, useTheme |
| [src/design/themes/theme-script.tsx](../../../apps/web/src/design/themes/theme-script.tsx#L1) | ThemeScript |
