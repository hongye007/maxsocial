# MS20-VS01 持续开发状态

2026-11-06。当前里程碑：**M1–M5 全部完成内部验收**。本轮持续执行，中途未以小任务结束。

分支 codex/ms20-vs01-continuous，基线 f06ccb5d；初始工作区干净，保留原工作区与既有分支。

| 里程碑 | 结果 | Commit SHA | 已完成与验证 |
|---|---|---|---|
| M1 | PASS | ca5b8270 | 两条真实归档灵感；并发同 key 仅一个项目；不可变来源快照；Brief 后继版本与明确确认 |
| M2 | PASS | d007e062 | 真实 SkillVersion/TemplateVersion 固定；后继 Brief 再确认；不新建执行引擎 |
| M3 | PASS | 202542ba | 原 Runtime 实际渲染，非 dry-run；准备检查/授权/Task/Run/Event；并发启动同任务且一条 Run |
| M4 | PASS | 45ee6c41 | 五份 Artifact/FileVersion/FileReference；全部真实下载 SHA-256 一致；来源/修订/任务/Run 血缘保留 |
| M5 | PASS | c9256f35 | 新版 UI 真实视频播放；确切 FileVersion 审批并校验数据库；375px 响应式；仅 release_preparation，未发布 |

## 代码、文件与数据库

复用先前实现（6a163d00、337c5484、67242ba0、f0f151e9 等），未重复新增 Project/Brief/Task/Runtime/File 模型。当前使用既有 50 项迁移；**本轮无新增数据库迁移**。新验收数据只写独立本地验收库。

新增/修改：scripts/smoke-ms20-continuous.mts、scripts/verify-ms20-continuous-restart.mts、scripts/smoke-ms20-desktop.mts、scripts/smoke-health.mjs，以及本状态文档和本轮 evidence。连续脚本的自动提交只在 MS20_COMMIT_MILESTONES=true 时启用；没有 opt-in 时仅验证和写证据。本次已授权运行逐阶段提交。

## 本轮实际链路

两个已保存的真实归档来源 → 新 ContentProject → Brief 后继版本/明确确认 → 固定 SkillVersion/TemplateVersion → 成功的本机工程预检 → 显式内部渲染授权 → 原 Runtime 实际 HyperFrames 渲染 → 一条 Run、真实 Event → 五个 Artifact/FileVersion/FileReference → 所有下载 SHA-256 一致 → 新版 Web 播放与确切版本审批。

当前项目：cmw3x9nfs001dw5noz77xo8fq；Task：cmw3x9nvq0031w5nod19e6sm9。M5 后派生状态为 release_preparation，未准备发布包、未对外发布，不能标 published。

## 最终工程与回归

全仓 pnpm build（NODE_ENV=production）、pnpm typecheck、pnpm lint、pnpm test、smoke:mvp：通过。实际 Electron macOS 在同一新项目播放当前批准版本：通过。API/Web 重启后来源、版本、任务、Run、文件及审批仍完整，鉴权 Range 下载返回206：通过。375px 无横向溢出。详情见 evidence/engineering-checks.json、summary.json、restart.json。

发现并修复：旧健康检查仍断言 ms-dashboard；现在验证 /dashboard 确实重定向 /home 并提供项目导航，不为通过测试退回旧 UI。

## 风险与准确范围

这次完成的是固定可信 github-trending-video@1.0.0 / v2 工程的真实业务纵向切片，不是整个 MaxSocial 2.0 已完成。已有准备工程提供锁定脚本、资源与配音；没有付费模型调用，没有外部发布，没有生产部署。任意自然语言自动改写工程、真实 AI 对话执行、全面文件夹/上传/共享/删除、过期授权接续恢复仍按设计账本推进，不能冒称已实现。

## 可运行演示与下一步

http://127.0.0.1:55632/projects?projectId=cmw3x9nfs001dw5noz77xo8fq

API 55631、Web 55632 已使用构建产物重新启动，原 55618 原型未更改。选“运行记录”查看来源执行上下文，选“创作简报”查看确认版本，选“产物与审阅”预览/下载五份真实文件并查看确切审批，右侧展开操作与进度。

本轮达到用户停止条件1：五个里程碑完成。后续范围应沿用设计实施账本，不把本次完成等同于全产品重设计完成。未推送本分支、未合并、未对外发布。

## 最终产品验收 — 2026-11-06

已完成独立产品检查，见 [最终产品验收报告](../04-quality/vs01-product-acceptance/01-product-acceptance-report.md)。工程里程碑通过不等于产品自助路径完整。建议内部固定工程试用有条件通过，尚不建议全自助产品无条件通过；新用户产品内工程准备与实际输入可见性仍是整改项。已知问题和 VS02 依赖仅形成建议，未启动 VS02。等待产品负责人验收。
