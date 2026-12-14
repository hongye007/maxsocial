# MS20-003 — Runtime与Electron审计

基线b41a47cf。代码静态追踪与历史验收复核；未启动daemon、外部模型或Electron应用。

## 可直接复用的真实执行链

```text
Web project action → API预检/项目/工作区权限
→ AgentTask(input snapshot, projectId, conversationId, requestKey)
→ Runtime token + heartbeat + capability/provider report
→ 原子claim → AgentRun + activeRunId + lease
→ Runtime task workspace / controlled subprocess
→ AgentEvent + recovery.json(computed checkpoint)
→ AgentArtifact metadata → binary upload/checksum → server managed bytes
→ complete fence + Asset import
→ project exact-version review → existing PublishPackage/Job
```

| 部件 | 代码位置/实现 | 验证级别与复用 |
| --- | --- | --- |
| 注册/禁用/令牌 | `local-runtime.service.ts` registerRuntime/requireRuntime/disableRuntime，token SHA-256 | 有实现+历史local-runtime/desktop记录；保留workspace绑定和禁用检查，不暴露明文 |
| 任务领取/租约 | `task-leases.ts`、service claimNextTask/renewTaskLease、task-lease-reaper.service.ts | 有实现+runtime-recovery/P0证据；90秒默认租约可配置，过期interrupted/cancelled，旧run fencing |
| 并发与幂等 | AgentTask(workspaceId,requestKey)、retryOfTaskId唯一；Run(runtimeId,claimKey)；Artifact(taskId,runId,clientKey) | 保留请求摘要与内容冲突检查，不另外开任务引擎 |
| Runtime daemon | `runtime-background.ts`、`runtime-process.ts`、`runtime-launch-agent.ts`、main.ts | background start/stop/status、PID/日志、LaunchAgent和锁；进程健康不等于任务可恢复 |
| 执行路由 | provider-registry.ts、runtime-executor.ts | codex_cli/claude_cli/opencode_cli、doubao_voice、hyperframes、openmontage；声明能力不等于凭据就绪 |
| 真实视频配方 | github-trending-recipe.ts、prepared-project-check.ts | 历史两工程真实渲染+上传+审批；必须准备完整锁定工程，不是从主题全自动生成视频 |
| TTS/普通渲染 | doubao-voice-executor.ts、hyperframes-executor.ts | 有真实适配与开关；本轮不验证计费/凭据，不扩大provider范围 |
| OpenMontage/mock | openmontage-executor.ts、mock-executor.ts | 可演练；不能把dry-run当成片或付费生成成功 |
| 恢复日志 | task-journal.ts、runtime-runner.ts | 0600临时写+fsync+rename，computed阶段可重交付；execution未知不自动重跑 |
| 取消/超时 | controlled-process.ts、runtime-runner.ts | AbortSignal、watchdog和进程树终止；cancel_requested不是立即cancelled |
| 输出导入 | local-runtime.service.ts appendArtifact/uploadArtifactContent/completeTask | 哈希、大小、媒体探测、run fence；Asset保持task/artifact血缘 |

AgentTask实际状态为pending/claimed/running/cancel_requested/interrupted/completed/failed/cancelled；AgentRun为running/interrupted/completed/failed/cancelled。蓝图中的queued/succeeded/waiting_for_user不是已存在同名枚举；必须以适配映射处理，不直接替换持久值。Checkpoint目前是Runtime本地journal而非服务端通用Checkpoint表。AgentEvent是追加业务事件，不是不可篡改的外部审计存证。

## 项目与对话接入缺口

AgentConversation有agentId/providerThreadId/providerSessionId/workDir/memorySummary/metadata，没有projectId外键。AgentTask可同时有projectId/conversationId；`createWorkFromAgent`保存conversation来源metadata。Context读取为近期消息（service常量8条），不等于无限长期记忆。MS20-007/017应明确既有会话附着、项目隔离、摘要、消息→任务→产物关系；避免新建平行Chat实体或要求用户到Agent管理页重新介绍项目。

## Electron实际能力

| 层 | 已实现 | 尚缺/限制 |
| --- | --- | --- |
| main | BrowserWindow、同origin导航、外部HTTP(S)交系统浏览器、禁止webview、匿名跳登录 | 不是原生内置浏览器；不把prototype iframe当Electron浏览器 |
| 安全选项 | contextIsolation=true、nodeIntegration=false、sandbox=true；IPC senderFrame origin检查 | 同origin可信仍不等于每个项目/本地文件授权；新IPC必须参数schema+grant检查 |
| preload | typed `maxsocialDesktop.runtime` 6方法：setup/start/stop/restart/status/logs | 无native picker、通用文件CRUD、sync或任意shell API；不能假定已有 |
| RuntimeManager | user token以子进程环境传注册，start/stop/restart、状态与provider诊断、日志脱敏 | 复用，不再写一套daemon；运行状态与server授权撤销同步需负例覆盖 |
| LocalServices | userData/local-services.json、loopback与路径校验、启动器ready IPC、故障重试 | 打包应用依赖本机profile指定Node/源码/环境/Docker；不是完全自包含离线安装 |
| 生命周期 | mac关闭窗口保持app；before-quit等待runtime.stop再停本地服务 | 真正退出会停Runtime，不能宣称退出后任务仍后台运行；睡眠/升级/崩溃恢复需补验收 |
| 打包 | electron-builder dmg/zip arm64/x64配置、hardenedRuntime | dmg sign:false，未找到完整公证/自动更新/干净机器发布证据 |

依据：`apps/desktop/src/main/index.ts`、`runtime-manager.ts`、`local-services.ts`、`runtime-validation.ts`、`src/preload/index.ts`、`src/shared/desktop-api.ts`、`electron-builder.yml`。保持Web和Electron同一个ContentProject/API模型；本地能力通过adapter暴露，不让renderer直接读磁盘。

## 安全门槛（记录，不在本轮修复）

1. **高：任意Skill执行边界。** `local-cli-agent-executor.ts` Claude带bypassPermissions/dangerously-skip-permissions，Codex有danger-full-access / dangerFullAccess。当前属于可信本地执行，不是OS沙箱。不能让新增“导入Skill”继承这些权限；MS20-009/011/022/043必须明确trust、工具白名单、目录grant、外发门禁和确认策略。
2. **高：Desktop注册目标。** validateSetupInput只验证HTTP(S)和长度，不限制API URL到可信服务，且签名TypeScript不等于runtime payload schema；同origin脚本能调用桥。需设计服务allowlist/TLS、身份与授权确认，不能将session token交任意URL。
3. **中：本地路径与诊断隐私。** Runtime API返回安全诊断仍可能包含配置路径，现有regex脱敏不是所有provider秘密的证明。支持包、日志和文件名都要测凭据/用户内容泄漏。
4. **中：脚本/供应链。** 配方固定builder/validator哈希和HyperFrames版本是现有保护；npx工具依赖仍需可复现缓存、版本锁和下载失败策略。不要把Skill名字当作可信执行签名。
5. **中：窗口与授权边界。** setWindowOpenHandler允许同origin新窗口，不等于用户手势/主frame验证；设计新文件/导出IPC时需绑定webContents/frame/session与项目grant。

## 证据与下一步

历史：`docs/04-quality/acceptance/desktop-2026-11-05.json`（packaged、preloadBridge、untrustedIpcBlocked、两真实成片、platformDelivery=false）、`p0-e2e-2026-11-04.json`及runtime-recovery文档；测试源码 `runtime-runner.test.ts`、`controlled-process.test.ts`、`runtime-manager.test.ts`、`local-services.test.ts`。这些是历史验收与测试存在，不是本轮执行结果。

MS20-010定义现有Task/Run状态与新版UI语义映射，保留根任务/重试链；MS20-011+037先完成IPC/本地授权威胁模型；MS20-039才增加睡眠、断网、退出和撤销恢复验收。不建设Virtual Teams或独立Agent Management UI。
