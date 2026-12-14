# MS20-VS02 实施状态

更新：2026-11-07。VS02 已获开发授权；本文件不是再次申请阶段批准。

## 基线与当前里程碑

- 基线为 VS01 验收提交 `d122ae55`。VS02 在 `codex/ms20-vs02-self-service` 开发。
- P0-01 在已连接的 macOS Runtime 上通过验收。四种用户素材模板和 GitHub 榜单 V2 已从作品内跑通真实渲染和预览。
- P0-02 的共用 Brief 差异比较已覆盖 GitHub V2、KVS 单图与轮播、自由图文与视频。GitHub V2 保留旧快照门禁。P0-03 已跑通本地真实模型、提议应用与授权后重新生产。P0-04 的项目素材文件管理已通过本地 API 和 Web 验收。
- 首页已应用浅灰和中性炭灰配色。真实工作区浏览器验证覆盖主题切换、刷新保留和窄屏，Web 类型检查和 lint 通过。此轮只将配色落到前端，Figma 的项目行级操作和分类创作入口仍在设计稿。

## 下一步决定

GitHub 榜单 V2 已可在作品内补齐条目、来源、脚本和已有图片。受控 Runtime 生成并校验准备快照，再由用户授权现有固定配方渲染。P0-02 已将 Brief 影响分析扩展到四种原生生产模板。

验收从空作品开始，覆盖缺项提示、素材修正、用户确认、Runtime 真实渲染、成品预览与刷新后的版本一致性。GitHub V2 已完成差异比较和重跑提示。项目 Copilot 已使用本地模型生成回复和提议；确认应用后由原生产授权链重新渲染。项目素材文件管理已覆盖精确版本和共享保护。验收止于本地预览。

## 实施拆分与文件影响

| 任务 | 实施内容 | 现有入口与预期改动 | 验收 |
|---|---|---|---|
| P0-01a | 首版准备配方输入/输出及精确版本，保留旧渲染版本 | `packages/shared/src/index.ts`、`apps/api/src/creator-projects/creator-skill.ts` | 不修改既有 manifest/hash；新准备输入来自真实 Brief/source/file pins |
| P0-01b | 工作台 readiness、缺项、准备计划预览、显式授权 | `creator-project.controller.ts`、`creator-execution.service.ts`、`creator-production.tsx` | 不收任意本机路径；无 Runtime/缺输入/权限不足逐项显示；重复确认不重复执行 |
| P0-01c | 既有 Task/Run/Event 执行工程准备，生成不可变输入快照 | `apps/runtime-cli/src/runtime-executor.ts`、现有 runner、prepared-project checker | 使用现有租约/取消/恢复；不得复制历史工程冒充新创作 |
| P0-01d | Desktop Runtime 准备和授权入口 | `apps/desktop/src/main/runtime-manager.ts`、现有 typed preload/Runtime 设置组件 | 无终端、无工程师配置；本机授权绑定设备/用户/项目；Web 不获取任意磁盘路径 |
| P0-02 | Brief/config 差异、影响预览、确认后新配置修订、重跑步骤 | 项目修订/计划/授权/生产 UI、精确版本审批 | 旧 Run/Artifact/FileVersion 保留；变化必须新快照/授权；不继承旧审批 |
| P0-03 | 项目上下文、模型执行、结构化建议、预览和确认应用 | 既有 conversation、AI provider、Task/Grant、ProjectRevision | 无伪 AI 回复；模型不代替用户确认；冲突拒绝；付费需产品内授权 |
| P0-04 | 上传/导入、目录、精确版本共享引用、移动/归档/恢复/删除保护 | 既有 File/StorageObject/FileVersion/FileReference、认证 stream、Desktop adapter | workspace 隔离；引用字节不被删；CAS；上传中断/校验失败不可成为有效版本 |

数据库：准备快照和目录元数据优先复用现有字段，仅对缺失的持久化约束采用增量迁移。CommandReceipt 继续承担幂等收据，不增加第二套任务引擎。

## 依赖与自动推进规则

P0-01 配方范围 → 输入/授权契约 → 产品内准备 → 固定渲染 → 文件导入；P0-02 依赖同一准备输入模型，不能只比较 Brief 文本却继续渲染旧工程。P0-03 复用准备的受控工具与版本应用机制；P0-04 的生产输入绑定须与准备配方共享精确 FileVersion 语义。

产品范围确定后按上述依赖连续实施，每个任务完成测试、证据和独立提交，不再等待逐项批准。禁止生产部署、真实对外发布、删除旧工程、重建 Runtime。

## 验证与证据

启动阶段执行：Git status、branch、log、fetch、远端 ahead/behind；阅读真实配方注册、执行器、工程检查器、执行授权、Web 启动 UI、Electron Runtime 管理和领域契约。没有执行 build/typecheck/E2E；因为启动阶段只有状态/冲突记录，不应把 VS01 历史测试当成 VS02 通过。

后续必须新增：全新用户、无预置工程目录、两条真实来源、Brief 确认、准备/授权/执行、五类真实产物及预览；刷新/服务重启；Brief 变化与受影响步骤；重复请求/断线恢复；viewer/跨 workspace；Web/Electron macOS。旧 VS01 全链作为回归基线。

## 提交记录

内置 Skill、默认模板、自由创作和真实渲染分别由 `0aff1ed2`、`ee86454f`、`c33225f9`、`17c234c0` 交付。配色与本次盘点的提交以本文件最新 Git 记录为准。

## KVS 内置目录增量

素材库 → Skill 增加 KVS 视频、KVS 图文，源自 [kvs-skills 固定提交](https://github.com/hongye007/kvs-skills/tree/4fa2e5b14cc707cd8db68642e208ee07ea4f2728)。仓库内置两份入口说明和 MIT 许可；保留原文、SHA-256 与模式链接。未复制示例音视频、截图、Logo、第三方 JS 或执行脚本。

读取走现有会话和 workspace 成员校验（`GET /workspaces/:workspaceId/builtin-skills`），不写库，不增加迁移。目录明确标为工作流参考，不参与 legacy Skill 角色绑定或 Runtime 执行授权；既有 GitHub V2 配方及其 pin 保持不变。图文入口提供单图和轮播，视频入口提供 GitHub 榜单、产品/AI 工具口播和 HUD V1 的工作流参考。通用视频与图文生产仍需受控准备、媒体提供方及真实产物验收；本增量不关闭 P0-01。

验证：API build、API/Web TypeScript 与 lint 通过；独立本地 API HTTP 验证两条目录记录、原文 SHA-256、未登录与非成员拒绝。未调用模型或生产任务。

## KVS 创作默认模板

新建作品默认选择 GitHub 榜单 V2。建项事务同时固定现有可信 Skill 和模板版本。素材库「模版」也可进入单图配文（1080 × 1350）或轮播（4–6 页）的建项流程。模板标识保存在版本化 Brief 中。已有 Brief 仍可使用原流程。图文生产面板显示执行器接入状态，服务端拒绝把图文模板绑定到 GitHub 视频配方。

验证通过：共享包和 API 构建、API/Web 类型检查和 lint。浏览器使用本地 API 验证素材库模板跳转、单图建项及刷新保留、默认视频配方自动固定。此增量覆盖创建入口与版本绑定。图文渲染以及视频工程自动准备仍待完成。

## 自由创作 Skill

素材库「Skill」内置自由创作入口，提供图文和视频两种版本化流程。Brief 展示所选流程并保存版本。用户可以从原创主题开始，也可以附加已有灵感。图文流程覆盖事实与素材授权、文案和版式、预览与审校。视频流程增加脚本分镜、音轨字幕、预览与成片检查。流程目前提供人工创作指引，自动生产仍待接入。

增量迁移 `20261106110000_free_creation_optional_sources` 仅允许两个自由创作流程的 Brief 使用空来源列表。现有来源范围、父版本和已确认版本校验继续生效。迁移已在本地验收库应用。浏览器验证图文和视频均可从素材库进入、无来源建项、刷新后保留流程、保存新 Brief 版本。API 验证两个流程均拒绝绑定 GitHub 榜单执行器。共享包和 API 构建、API lint、Web 类型检查和 lint 通过。

## P0-01 可运行增量：用户素材到成品预览

已验证 KVS 单图、KVS 轮播、自由图文与自由视频四条作品内生产路径。作品确认 Brief 后，在「操作与进度」上传 PNG/JPEG、填写配文或脚本、检查计划、授权并启动。大图在浏览器内压缩。计划锁定素材字节、配文、来源、Brief、工作流、模板及执行器版本。Runtime 就绪需要新能力标识及本机 FFmpeg/FFprobe。执行复用现有任务租约、事件、产物上传、恢复日志与文件版本入库，无数据库迁移。

图文将用户提供的画面适配为 1080 × 1350 PNG，并提供独立文案。轮播输出 4–6 张。自由视频以 2–6 张图片按序制作无声竖屏 MP4，每张 3 秒，同时输出低分辨率预览和独立脚本。画面、文本与来源记录都可在项目内查看。此增量覆盖用户提供素材的本地制作，不包含模型生成、配音和字幕。GitHub 榜单 V2 的工程自动准备仍是 P0-01 的未完成项。

本地验收脚本 `scripts/accept-vs02-native-production.mts` 需要 `API_URL`、`WEB_URL`、`VS02_FIXTURE_DIR`（含既有验收会话与 Runtime 配置）和 `VS02_EVIDENCE_DIR`。在空闲的本地验收 Runtime 上，用 `apps/api/node_modules/.bin/tsx scripts/accept-vs02-native-production.mts` 运行。脚本使用 FFmpeg 生成测试素材，验证浏览器压缩与上传、非法输入拒绝、确认授权、重复启动请求返回同一任务、真实 Runtime 计算、单次运行、FileVersion 的 Brief 与模板血缘、下载 SHA-256、浏览器图片解码与视频播放。证据目录输出四张预览截图及结果 JSON。API 和 Runtime 既有测试通过，相关构建、类型检查与 lint 通过。未执行发布。


## P0-01 GitHub 榜单 V2 作品内准备验收

从无灵感来源的空作品建项。确认 Brief 后补齐 5–7 个仓库、来源、Star 数、中文简介、口播及图片。上传后保存独立的 FileVersion，准备任务锁定 Brief、来源、文件版本和校验值、配方版本。现有 Task、Run、租约、事件和交付日志负责执行。macOS 本机中文语音生成音轨和字幕时序。准备完成前执行 V2 检查与 HyperFrames 检查，随后由用户另行授权渲染。旧工程入口继续兼容。

两条增量迁移已在本地验收库应用，分别支持上传文件血缘和默认 V2 空作品。桌面 Runtime 构建带入固定版本的模板和校验脚本。准备过程使用本机字体并校验 GSAP 版本和摘要。首次运行仍需已连接的 macOS Runtime、系统语音、FFmpeg/FFprobe、Python 和 HyperFrames 工具链。完整的新机依赖安装尚未验收。

脚本 `scripts/accept-vs02-github-preparation.mts` 使用真实项目的归档图片与来源作为用户上传输入。在无预装 Codex Skill 的 Runtime 环境跑通空作品、缺项、五张图片的版本、授权、真实渲染、入库、刷新和播放。输出为 62.87 秒、1440 × 1920、带音轨的 MP4。产物与下载字节 SHA-256 一致。API 和 Runtime 回归、相关类型检查与 lint、Desktop Runtime 构建通过。未使用付费模型或执行对外发布。


## P0-02 GitHub V2 Brief 变更影响

当前 Brief 与最近一次校验通过的准备快照比较。界面显示字段原值与新值，以及来源、配方、口播和素材的复核提示。用户可以复用上次条目、口播和精确图片版本作为草稿，确认后重新准备、检查计划并授权。更换 Brief 版本后，服务端拒绝使用旧准备快照。历史任务、成片和审批继续绑定原版本。

脚本 `scripts/accept-vs02-github-brief-impact.mts` 以实际渲染完成的作品为输入。验收先审批原成片，再修改并确认 Brief，验证前后值、重新准备提示、旧快照拒绝和草稿复用。原 Task、FileVersion 校验值与审批 ID 均保留。API 构建、lint 和 Web 类型检查、lint 通过。当前实现针对 GitHub V2，其他生产模板的影响规则与配置比较仍待接入。

## P0-02 共用影响分析验收

同一比较器处理 Brief 字段、来源和固定配方版本。原生模板对比上次成功执行绑定的修订；界面展示旧值、新值和需复查的材料，历史产物和已确认修订保持独立。使用 `scripts/accept-vs02-native-brief-impact.mts` 对四种模板各自真实 Runtime 成品回归，确认旧 FileVersion、摘要、任务血缘与原确认版本均保留。API 构建、lint、测试及 Web 类型检查和 lint 通过。无迁移。


## P0-03 项目 Copilot 与提议应用

- 项目「运行记录」提供 AI 回复和简报提议。接入 Runtime 进程配置的本地 OpenAI 兼容推理服务，通过 `MAXSOCIAL_COPILOT_PORT`（IPv4 回环端口）和 `MAXSOCIAL_COPILOT_MODEL`（模型 ID）启用。服务需独立准备模型，不得转发项目数据到外部推理服务。无能力心跳时仍可记录消息。
- 复用 AgentConversation、Task、Run、Event 和交付恢复。任务绑定选中 Runtime、项目、原消息和基础修订。模型仅获得项目简报、来源、固定 Skill 和近期对话的上下文。运行结果不能新增 Artifact。客户端通过同一任务接口取消或重试。
- 模型提议限定五项 Brief 字段。接口只接受原提议的结构化内容，用户确认后追加草稿，CAS 防止覆盖新修订。草稿沿用原 Skill、来源和历史审批。正式生产仍需重新确认 Brief、解析配方、用户授权并派发已有 Runtime 任务。
- `scripts/accept-vs02-copilot.mts` 使用 macOS 本地 MLX Qwen2.5-3B-Instruct 量化模型。真实对话识别当前作品主题，浏览器验收提议差异和确认，接口验证相同请求重放、跨项目拒绝、旧提议拒绝。应用后在 Brief 未确认时禁止制定生产计划，随后真实生成新版图文产物并核对旧版本摘要。证据 `/tmp/maxsocial-vs02-native-evidence/copilot-brief-proposal.png`。
- 当前 Copilot 不提供直接修改生产参数、执行工具或更换配方的提议类型。模型安装及服务配置仍由 Runtime 环境承担，Electron 安装包内配置流程尚未验收。无迁移、付费调用或对外发布。


## P0-04 项目素材文件验收

- 「产物与审阅」提供项目素材文件区。支持 multipart 上传、嵌套逻辑目录、移动、预览/下载、追加版本、同工作区项目间精确版本引用、归档和恢复。
- 复用 File、FileVersion、StorageObject、FileReference、CommandReceipt 和现有认证流。目录位置保存在项目元数据。文件上传用服务端生成的键、内容摘要和当前 Brief 建立来源，后续版本使用 head CAS。无数据库迁移。
- 引用解除保留原引用记录与审计。删除需要先归档并明确确认，事务内拒绝仍有活动共享引用或审批的文件；逻辑删除保留字节和版本血缘。生成产物继续使用原精确审批链。
- `scripts/accept-vs02-project-library.mts` 本地通过。覆盖未登录、类型伪装、目录穿越、请求重放、旧 head 冲突、无效共享目标、共享旧版本与当前 head 隔离、归档期间共享可读、恢复和删除保护。Playwright 验证版本预览和刷新恢复。证据 `/tmp/maxsocial-vs02-native-evidence/project-library-version.png`。
- 当前上传上限为 32 MiB。PDF 支持下载。物理回收、断点续传、独立桌面导入，以及云端大文件传输，均留待后续扩展。进程意外终止后，未提交的写入可能留下不可读的孤立字节，需由未来存储对账清理。

### 构建与提交记录

API 构建、lint、测试，Runtime 类型检查、lint、测试，Web 类型检查、lint、生产构建，以及 macOS Desktop 使用的 Runtime 打包通过。P0-03 与 P0-04 的本地验收脚本已在集成代码上顺序重跑。

- `04e8d473` 共用 Brief 影响分析。
- `20d61bc3` 真实项目 Copilot 和结构化 Brief 提议。
- P0-04 项目素材文件的实现、验收脚本和本节随同一个提交。

## P0-04 项目素材进入生产配方

- 原生 KVS 单图、轮播、自由图文、自由视频和 GitHub 榜单 V2 可在作品内选取已上传或共享的 PNG/JPEG 精确版本，单张上限 2 MiB。原生配方保留原有直接上传入口；素材库上传后立即刷新作品内可选版本。选择按添加顺序进入配方，文件新版本不会替换已选择的旧版本。
- API 根据工作区、作品、活动引用、文件状态与受管存储权限解析 FileVersion，并在准备时核验字节大小和 SHA-256。配方授权绑定快照，启动事务重新检查同一引用。归档或撤销共享后，旧授权不能启动新任务；已提交准备或生产的素材保留内部固定引用，解除普通共享后仍禁止删除依赖的素材。保留引用不授予预览或再生产权限。
- 原生 Runtime 校验输入摘要，产物来源报告和 FileVersion 血缘保留输入版本与摘要。GitHub V2 复用现有工程快照和 Runtime；原来的审批、历史执行和成品版本沿用原链路。无数据库迁移。
- 本地验收开启 `VS02_LIBRARY_MATERIALS=1`。四个原生模板使用真实 FFmpeg Runtime，GitHub V2 使用真实工程准备与 HyperFrames 渲染。Playwright 走作品内选材、计划检查、授权、启动和预览，验证共享旧版本不跟随源文件 head、未共享访问拒绝、授权后撤销拒绝、历史引用删除保护及成品下载摘要。证据目录为 `/tmp/maxsocial-vs02-material-production-evidence` 与 `/tmp/maxsocial-vs02-github-library-evidence`。
- macOS 已安装的 `~/Applications/MaxSocial.app` 版本为 0.1.1，内置入口为 `127.0.0.1:55577`。它的本地配置指向主工作区的 `codex/local-runtime-foundation`，该端口的进程也从旧工作区运行。VS02 构建使用独立端口和独立用户数据启动 Electron，实际点击验证新版素材选择。截图为 `/tmp/maxsocial-vs02-material-production-evidence/macos-vs02-material-picker.png`。已安装 App 和原本地配置保留。
