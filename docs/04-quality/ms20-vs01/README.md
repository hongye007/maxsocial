# MS20-VS01 真实创作闭环

状态：已完成内部开发验收，等待用户评审；未提交外部发布、未部署生产。独立分支 codex/ms20-vs01，设计基线 377deab7。

## 已完成的真实能力

两条真实归档 InspirationItem → 同一 ContentProject / 不可变 ProjectSource → ProjectRevision 中的版本化 Brief 与确认 → 固定 SkillVersion / TemplateVersion → 受控 CapabilityGrant → 原 AgentTask / AgentRun / AgentEvent / Runtime → 五份结构化 Artifact → 稳定 File / 不可变 FileVersion / 项目范围引用 → 精确内容及依赖审批。

全部是持久化 API/数据库和实际 Runtime 结果，不使用原型状态或预设 AI 回答。真实来源日期 2026-11-04，不能当成即时热榜。固定工程在本地实际执行 HyperFrames，两次生产、两套五份结构化文件、一个稳定成品 File 身份的两个版本。

- 第一版成片约 66 秒，下载哈希与入库值一致，真实浏览器播放和审批。
- Brief 新版确认后，第一版审批保留历史但不适用于新候选。
- 第二次渲染注入“上传成功但响应丢失”；持久化 computed 检查点恢复成功，恢复时执行器被禁止，未重复渲染；只有一个 Run、五个 Artifact 和五个新 FileVersion。
- 原、新字节均可按精确版本下载；第二版独立批准，旧版本可浏览但不能冒充当前候选。
- 浏览器真实双源建项、保存、确认、固定配方授权、启动、取消和版本选择；项目隔离；1440/1280/1024/768/430/375px 无横向溢出。
- 实际 Electron macOS 加载同一工作区、FileVersion、审批和可播放成片，复用现有 preload / Runtime 桥，未重建执行系统。

## 验收与证据

- [实施计划](implementation-plan.md)、[决策账本](decision-log.md)
- [阶段二](stage2-acceptance.md)、[阶段三](stage3-acceptance.md)、[阶段四](stage4-acceptance.md)、[阶段五](stage5-acceptance.md)
- evidence/stage5-acceptance.json：真实完整链路、故障恢复、版本和分辨率。
- evidence/stage5-migration.json：基线 44 项迁移且存在旧作品，增量升级 47 项后数据保持；独立库保留。
- evidence/stage5-final-guards.json：服务重启后状态保持、旧批量/运营修改绕过被拒绝、下载引用/Range 校验。
- evidence/stage5-electron.json / stage5-electron-macos.png：真实 Electron 截图和验证。
- evidence/stage5-cancel-ui.json / .png：真实排队任务取消，其他项目审批不变。

## 本次本地访问

Web：http://127.0.0.1:55632/projects/workspace?projectId=cmw3rmqsr001dw5pccz1ng6h9

API：127.0.0.1:55631；独立 PostgreSQL：127.0.0.1:55630。Web 为已构建的 next start，API 为 dist/main.js，均脱离测试进程运行。原 55618 原型服务及其他工作区未修改。需要已登录验收工作区的会话；不把 token/密码写进交付文档。私有会话、数据库配置和实际文件保留在本机独立验收目录，不提交 Git。

## 可复现步骤

1. 在独立工作树安装锁定依赖：`pnpm install --frozen-lockfile`。
2. 复制 .env.example 到私有 .env，设置独立 DATABASE_URL、API_URL、WEB_URL、NEXT_PUBLIC_API_URL、API_PORT / MAXSOCIAL_API_HOST 和托管输入/产物目录。检查所有端口，不停用其他项目。
3. 对新空库运行 `pnpm --filter @maxsocial/db run deploy`、`pnpm db:generate`。已有业务库先备份并在副本演练；本次未迁移用户原库。
4. 保持所有外部发送、付费模型开关关闭。内部验收仅设置受信任工程目录、固定 Skill 目录以及 MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED=true。工程检查必须通过；不下载替代执行脚本。
5. 构建必须使用 NODE_ENV=production，避免将 .env 中的开发 NODE_ENV 注入 Next 生产构建：`NODE_ENV=production node packages/db/node_modules/dotenv-cli/cli.js -e .env -- pnpm build`。类型、lint、测试：`pnpm typecheck && pnpm lint && pnpm test`。
6. API：`node packages/db/node_modules/dotenv-cli/cli.js -e .env -- node apps/api/dist/main.js`。Web 在 apps/web 下加载 ../../.env 后运行 next start 指定独立端口，NODE_ENV=production。Electron 使用现有 apps/desktop 构建，MAXSOCIAL_DESKTOP_WEB_URL 指向同一 Web，独立 MAXSOCIAL_DESKTOP_USER_DATA；不创建第二套服务。
7. 阶段验收脚本位于 scripts/smoke-ms20-*.mts。当前 fixture 脚本含明确本机验收根和工程目录，是内部可复现实验脚本；跨机器须配置/替换 fixture 路径，不是通用安装器。阶段二会新建账号与 workspace；不要对已有验收状态无目的重跑以覆盖私有会话。
8. 已完成渲染的文件复核支持 MS20_REUSE_RENDER_TASK；恢复复核支持 MS20_REUSE_RECOVERY_TASK；它们复用真实 Task，不伪造渲染完成。生产任务和本机授权依然须有效，不能用这些参数绕过服务端门禁。

## 明确限制

本次是固定可信视频配方的第一条真实纵向链路。Brief 是目标和确认记录；当前固定工程配方从已准备工程读取锁定脚本，不承诺任意 Brief 文案改动会自动重写视频工程。内容改稿需更新授权工程并重新预检、生产和精确审批，自动工程改写属于后续接入。

完整文件夹、跨项目共享编辑、删除/GC/保留期、任意用户 Skill 执行、云同步、完整发布包 v2、发布和 Learn 未实现。managed-v2 项目的旧发布包、可变版本审批、通用派发/批量派发等绕过路径明确拒绝；旧项目继续走原实现。审批通过只进入 release_preparation，不代表包已准备或平台已发布。未做安装包签名/公证或分发。

恢复边界：本次证明了有效授权下的持久化产物交付恢复与幂等。授权过期、撤销或输入版本变化会阻断恢复，不静默续权；原任务和检查点保留。过期后用新授权继续交付旧检查点的完整交互尚未接入，不应声称任意时长中断均可自动恢复。
