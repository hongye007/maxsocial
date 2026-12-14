# VS01 最终产品验收报告

日期：2026-11-06。验收基线：codex/ms20-vs01-continuous@3a9e88e8。此前 M1–M5 工程链路记录不自动等同于产品验收通过。

## 结论

**建议：固定配方、预准备工程的内部试用有条件通过；不建议作为“新用户全程自助创作产品”无条件通过。等待产品负责人验收。**

本轮已验证的真实业务链路和数据一致性通过。新用户从空白项目到首次生产仍依赖界面外工程准备；任意 Brief 自动变成工程、AI 回复/工具结果应用、完整文件管理尚未完成。不得以已批准产物或栏目存在掩盖这些缺口。未启动 VS02、未合并主分支、未生产部署、未外部发布。

## 本轮实际操作

| 场景 | 执行方式 | 结果 |
|---|---|---|
| 首页→灵感箱→选择两条来源→创建 Project | 真实浏览器操作、真实 API/数据库 | 通过 |
| Brief 编辑、确认、刷新保持 | 真实浏览器；保存真实版本 | 通过 |
| 选择固定 GitHub V2 配方并确认 | 真实浏览器 | 通过 |
| 新项目启动生产 | 真实浏览器展开操作面板 | **发现阻塞：无工程准备 handle，按钮正确禁用；尚缺产品内准备入口** |
| 已完成主项目来源、Brief、Task/Run、产物与审批 | 真实浏览器逐视图检查、API与Prisma关联核对 | 通过 |
| 成片下载及所有五份文件校验 | 浏览器下载+API真实字节 SHA-256 对照入库值 | 通过 |
| Web 实际播放、刷新后审批保持 | 浏览器实际播放进度前进，再刷新 | 通过 |
| Electron macOS | 实际启动现有构建，读取同一新项目并播放批准版本 | 通过 |
| API/Web 重启 | 确认无 running/claimed 任务后，仅重启本验收服务 | 通过；项目/来源/任务/Run/版本/审批保留，Range206 |
| 上下文请求503 | 仅验收浏览器拦截该请求为503，非全局服务故障 | 显示错误，取消拦截并刷新后恢复原批准版本 |
| viewer 修改、跨工作区读取、错误审批哈希 | 真实 API 负例，不改变原审批 | 分别403、404、409 |
| 1440/1280/1024/768/430/375px | 实际切换视口 | 未发现横向页面溢出 |
| 旧核心业务 smoke:mvp | 对隔离环境真实 API 运行 | 通过 |

UI 操作脚本：scripts/accept-vs01-intake.mts、accept-vs01-product.mts、accept-vs01-restart.mts。Electron 使用已有 smoke-ms20-desktop.mts，以 MS20_PROJECT_ID 和 MS20_EVIDENCE_DIR 指定验收对象与目录。原自动化脚本关于“固定旧项目必在首页前六条”的假设已在本轮新验收脚本中移除；这是测试假设修正，不是业务逻辑修改。

## 关联完整性

主项目 cmw3x9nfs001dw5noz77xo8fq，生产任务 cmw3x9nvq0031w5nod19e6sm9。

已核对：两份 ProjectSource → 当前确认 ProjectRevision → SkillVersion/TemplateVersion → CapabilityGrant 的 project → AgentTask.projectRevisionId/runtimeId → 一次 AgentRun 与 Event → 五份 FileVersion 的 task/revision/Artifact → 项目范围 FileReference → ReviewDecision.fileVersionId。所有五份内容实际下载哈希匹配，当前主项目状态仍为 release_preparation，不是 published。

此前连续工程验收实际执行了固定 HyperFrames 渲染，本轮复用该真实已完成项目检查用户操作与持久化，**未重新渲染**，也未声称从空白项目全程自助渲染已通过。当前主项目的批准为内部自动化验收批准，不是内容负责人发布许可。

## 证据与覆盖边界

本轮 evidence/checks.json、restart.json、stage5-electron.json；intake/start/Brief、progress、blocked-production、mobile 与 Electron 截图均在同目录。关键命令结果见 evidence/verification.json。

既有渲染、上传响应丢失恢复、文件版本替代和旧审批失效证据来自 docs/02-development/ms20-vs01-continuous-evidence/ 与 docs/04-quality/ms20-vs01/，属于历史回归依据，不冒称本轮重新注入了 Runtime 中断。

未覆盖：生产部署、真实平台发布、付费模型生成、真实邮件/Google登录、安装包签名与公证、大文件压力、多人长期并发、过期授权后接续旧检查点。外部抓取平台规则与实际账号能力不在本轮验证范围。

## Git 与变更范围

验收前工作区干净；基线3a9e88e8，upstream origin/codex/ms20-vs01-continuous 为cdf463a2，fetch后0 behind/1 ahead（侧栏信息移除尚未推送）。本轮仅新增验收脚本、报告和证据，无业务代码修改、无数据库迁移。仅创建隔离验收工作区内的测试项目、消息权限账号和审计记录，没有删除用户数据。

原工作树 codex/local-runtime-foundation@991468bb、规划工作树 codex/maxsocial-2.0-blueprint@377deab7 均检查为干净，未修改。报告提交后仍不推送、不合并。最终报告提交 SHA 以本文件所在提交和最终回复为准。

## 可以实际使用的范围

已登录用户可保存灵感、归档/恢复、由真实来源创建版本化项目、编辑确认 Brief、固定可信配方；有已授权且已通过准备检查的工程和可用 Runtime 时可走既有生产链；已有真实产物可在 Web/Electron 预览、下载、查看血缘与精确审批。用户项目消息可保存并隔离，但没有 AI 自动回答。

仍属后续开发：产品内工程选择/准备闭环、任意自然语言创作与工程改写、项目 AI 受控执行与结果应用、完整文件树/上传/共享/安全删除、跨项目素材管理、定时发现、实时 AI 研究、跨平台趋势分析、新 Studio 全面发布交接和 Learn、设置高级子页的全面设计对齐。

对应问题见02，依赖建议见03。完成本轮后停止，等待产品验收。
