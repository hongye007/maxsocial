# VS01 阶段五：完整真实验收

日期：2026-11-06。基线 377deab7，独立开发分支 codex/ms20-vs01。用户原工作区、规划工作区及其未提交状态均保留。仅新建隔离数据库与本地服务，不迁移生产数据库。

## 完整流程

1. 浏览器选两条 2026-11-04 真实归档仓库来源，填写目标/受众/观点，创建并确认一个新的 ContentProject。另一个项目上下文不出现该项目文件。
2. 已渲染项目在同一界面修改 Brief、保存新 ProjectRevision 并确认。固定 Skill/Template 继续指向已有不可变版本。旧审批仍可追溯，但立即不能用于当前候选，服务端拒绝重新批准旧依赖。
3. 复用原工程准备检查任务 ID，服务端核对目录授权、完整资源、脚本和字幕锚点的指纹/时效；构建计划后显式授予仅内部配方渲染的授权。相同生产 requestKey 并发请求只有一个 Task。
4. 原 Runtime 实际执行第二次 HyperFrames 渲染。故障注入在真实二进制上传提交之后抛出连接异常，任务没有冒充完成。执行器结果已保存在 computed journal。
5. 下一次原 Runtime tick 禁止调用执行器，仅恢复产物交付，任务成功完成。核对一个 Run、五个 Artifact、五个新增 FileVersion。原有稳定 File ID 不变，ordinal=2，原版 byte/hash 保留可下载。
6. 浏览器审阅新视频、批准确切 FileVersion，切换到旧版显示历史批准，再切回新版。API phase=release_preparation，明确“尚未发布”。服务重启后队列、版本、确认和审批保持。
7. 独立另一项目通过相同真实 Web 计划/授权/入队后点击取消，原 API 返回 cancelled，没有执行渲染；主项目批准状态不变。发现并修复取消按钮缺少既有 API confirmation 字段的问题。
8. 实际 Electron macOS 启动并加载同一 Web/API，验证 preload 桥、同一 Project ID、当前版本批准及真实视频元数据，未启动新的 Runtime 引擎。

证据：evidence/stage5-acceptance.json、stage5-final-guards.json、stage5-cancel-ui.json、stage5-electron.json 和对应截图。A 项目 cmw3rmqsr001dw5pccz1ng6h9；第二次真实任务 cmw3s26ca00c4w5pcr0g939ao；成品 File cmw3rrohf005xw5pc5pepektr；当前 FileVersion cmw3s4m2700dcw5pcndhnj70s。

## 权限、版本和兼容

- 精确审批绑定 sha256、依赖摘要、当前已确认 ProjectRevision、最新生产 Task 和 FileVersion；错误 hash、过时版本、viewer 审批和 preview-as-final 被拒绝。
- 新对象不允许从 legacy 批量派发、运营决策修改、通用 Task 创建、可变 Asset 审批和旧发布包路径绕过门禁。旧批量预览给明确 excluded reason；直接调用返回冲突且任务数不变。
- 文件下载必须提供真实项目范围引用，鉴权后流式读取固定版本；测试完整字节、Range 206、无引用 404、无效 Range 416。
- ProjectSource、ProjectRevision、SkillVersion、TemplateVersion、FileVersion 不可原位修改；ReviewDecision 追加历史。既有 Runtime lease/heartbeat/cancel/retry/journal 保留。
- 修复多 workspace 初始选择读取当前已选 workspace；防止旧项目异步刷新覆盖新打开项目。未另建会话/Brief/Task/Runtime 体系。

## 迁移与工程检查

独立演练库先从 377deab7 应用 44 项历史迁移，插入旧 Workspace、Topic、ContentProject，随后应用新增三项迁移。旧标题/Brief/status 完全保持，headRevisionId=null、generation=0，未擅自升级旧项目。新空库也已完整应用 47 项迁移。未删除旧模型/字段，未执行用户原库迁移。

通过的检查：

| 检查 | 结果 |
|---|---|
| 全仓 pnpm build，NODE_ENV=production，加载私有环境 | PASS，含 Web/API/worker/shared/db/Electron |
| pnpm typecheck | PASS；最终 Web 小修后再次 typecheck |
| pnpm lint | PASS；最终 Web 小修后再次 lint |
| pnpm test | PASS，含原 API、Runtime、Desktop、shared 与端口冲突测试 |
| pnpm smoke:mvp | PASS，旧认证/工作区/通知/核心链/权限/禁用 Google 边界；未真实外发 |
| Project/Source/Brief、固定 Skill/Template 授权脚本 | PASS，真实 API、DB、浏览器 |
| 真实渲染、文件、审批、故障交付恢复 | PASS，两次内部渲染 |
| 实际 Electron macOS | PASS，同域模型和版本/播放 |
| 增量升级 44→47，旧数据保持 | PASS，独立库 |
| 1440/1280/1024/768/430/375 响应式 | PASS，无横向溢出 |
| git diff --check | PASS |

生产构建发现共享 DTO 源文件 `.js` 重导出不能被当前 Turbopack 源码路径解析；将新 DTO 归入既有 shared/index.ts，保持对外导出不变，不额外配置解析器。另发现把 .env 开发 NODE_ENV 注入生产构建会导致预渲染异常，使用明确 NODE_ENV=production 复验通过，启动说明已标出。未修改真实生产运行配置。

## 不宣称完成的能力

固定已准备工程真实渲染不等于任意 Brief 自动改写镜头工程。用户修改确认记录会使审批失效，但实际文稿/镜头变更仍要在受信工程更新后重新预检。自由创作 Skill、完整文件夹与共享、删除/GC、Cloud 同步、v2 发布包和 Learn 仍是后续范围。旧审批历史不自动变成新版本批准。测试审批仅是内部验收，不代表平台发布许可。外部发布为零，付费生成调用为零。

授权恢复边界：本次故障恢复发生在明确有效的授权时段内；过期/撤销/输入变化时后端阻断，不自动续权，保留历史与本地检查点。新授权接续旧检查点的完整交互尚未实现，后续须按契约单独验收。
