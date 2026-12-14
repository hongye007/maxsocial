# Creator Home V2 — 验收与交付记录

日期：2026-11-05。范围：隔离原型首页、导航、任务入口、公共语言/展示组件。没有修改数据库、迁移、核心API、Runtime、权限或生产部署配置，没有真实生成、计费或发布。用户本轮授权本地提交，禁止推送、合并与部署。

## 入口和组件

评审URL：`http://127.0.0.1:55618/prototypes/creator-studio/home`。保留所有原型路由；`/start`不删除，由首页主要操作、灵感库、发现和项目入口进入。Baseline/A/B及旧55616历史原型源文件保留。

| 组件/文件 | 职责 |
| --- | --- |
| src/home-v2.tsx | 欢迎区、紧凑项目、机会价值/来源/收藏/组合、派生待确认、最近作品、真实指标空态 |
| src/exploration-app.tsx | 四组可折叠导航、统一语言与Copilot、36px任务入口；删除重复的顶部任务数量和首页泛化标语 |
| src/interface-messages.json | 中英界面词典，独立于项目和用户内容 |
| apps/web/src/lib/environment/display-locale.tsx | 展示语言Context、偏好持久化、语言控件；不按语言重挂载组件 |
| 现有环境/Badge/SaveIndicator | 复用实际环境与预览模式、领域状态和草稿保存边界 |
| src/ui.tsx / src/exploration.css | 复用Button、Icon、面板行为和语义token，补首页响应式布局 |

语言入口位于右上角，在“工作空间与设置”也可配置。默认简体中文，支持English，使用现有maxsocial-locale存储键/cookie；修改界面语言不会翻译脚本、研究结果、来源标题、用户观点、标签或文件名，也不调用模型。HTML lang、日期格式、可访问名称与界面语言保持一致。

## 数据真实性与接入差距

- 当前是独立原型，没有连接真实业务数据服务。Demo Preview使用已标记的共享DemoStore，不新建平行数据体系。
- Production Preview首页的项目、发现、任务和表现使用未接入空状态，不将演示项目/回执/计数伪装为真实数据。切回Demo可恢复原有工作上下文；真实运行环境始终是Prototype。
- 最新记录时间来自任务的执行/完成时间或项目创建时间；当前Demo版本没有统一updatedAt，不伪造“刚刚编辑”。进度使用已有版本/来源和任务状态，不编造百分比。
- 需要确认只派生未确认Brief、尚未处理的失败/中断、当前版本视频审阅和待平台交接。被后续重试承接的历史失败不再重复提醒，但原任务与血缘保留。
- 发现来源、理由和角度属于内容资料，不随界面语言篡改。无热度/增长率/平台指标时不填数值或生成表现结论。
- 真实Project列表聚合、项目更新时间契约、Discovery后台定时/热点研究、真实任务汇总和平台指标连接仍需正式接入。相关既有API与生产能力见18文档；本轮没有声称接通。

## 功能入口验收

| 入口 | 去向及保证 |
| --- | --- |
| 开始创作 / 与AI讨论想法 | 同一/start→Session→Brief→项目体系 |
| 继续创作 / 最近作品 | 原Project ID，按已知状态进入对应阶段 |
| 收藏机会 | 复用saveOpportunity，相同机会去重进入Inbox |
| 组合机会 | 复用useOpportunity，保留各opportunity/source ID，进入同一Session，不自动建项目 |
| 待确认Brief | /brief，来源变化门禁保留 |
| 失败/中断 | /queue，重试后原失败留在历史、首页提醒移除 |
| 当前成片审核 / 平台交接 | 同一项目review/publish-learn，原版本/批准/包状态不变 |
| 平台账号 / 发布复盘 | /settings、/publishing，无假连接或真实平台请求 |
| 底部任务 / Copilot | 按需面板，窄屏模态可Escape关闭；正式外观缺服务时显示未连接 |
| 四组导航折叠 | 不删除路由或功能，开始创作改全局操作 |

## 测试和证据

最终机器记录在 `prototypes/creator-workspace-exploration/evidence/home-v2/`，产品结构在20文档。测试状态以目录内acceptance.json、regression/acceptance.json和工程报告为准。

- verify-home-v2.mts：紧凑结构、入口、双语/刷新、未保存脚本/Copilot草稿保持、Product未连接边界、来源组合/收藏去重、失败重试提醒、选项原始值保持、四组折叠、24种语言×外观×宽度交互组合。
- verify.mts：复用原有完整10组创作链路，改为通过词典定位界面，不靠旧英文导航；结果另存home-v2/regression，不覆盖历史截图。
- 四组既有正式前端测试、环境单测、正式站隔离构建/18路由巡检和静态保留边界；后者仍为未登录/拦截API，不冒充真实workspace全量CRUD回归。
- 截图before.png为重构前；desktop-zh-demo.png / desktop-zh-product.png / desktop-en-demo.png / desktop-en-product.png为双语双外观；1440/1280/1024/768/430/375分别生成中英两种外观的实际页面截图。

本轮发现并修复：英文偏好刷新后部分ARIA回退中文（改直接订阅Context，不使用全局可变语言）；翻译option导致原始筛选值变化（显式保留value）；已被成功重试承接的历史失败仍占首页提醒（只统计未被承接的失败）；语言切换不再依赖重挂载编辑器。

## 工程复现

仓库根目录运行，依赖使用已有workspace，不新增运行依赖：

```sh
node prototypes/creator-workspace-exploration/scripts/start.mjs --build
PROTOTYPE_PORT=55618 node prototypes/creator-workspace-exploration/scripts/start.mjs --serve
EXPLORATION_URL=http://127.0.0.1:55618 node apps/runtime-cli/node_modules/tsx/dist/cli.mjs prototypes/creator-workspace-exploration/scripts/verify-home-v2.mts
EXPLORATION_URL=http://127.0.0.1:55618 node apps/runtime-cli/node_modules/tsx/dist/cli.mjs prototypes/creator-workspace-exploration/scripts/verify.mts
node node_modules/typescript/bin/tsc -p prototypes/creator-workspace-exploration/tsconfig.json --noEmit
node node_modules/eslint/bin/eslint.js prototypes/creator-workspace-exploration/src prototypes/creator-workspace-exploration/scripts apps/web/src/lib/environment --max-warnings=0
node apps/runtime-cli/node_modules/tsx/dist/cli.mjs apps/web/src/lib/environment/environment.test.tsx
node apps/runtime-cli/node_modules/tsx/dist/cli.mjs prototypes/creator-workspace-exploration/scripts/verify-static.mts
pnpm --filter @maxsocial/web typecheck
pnpm --filter @maxsocial/web lint
pnpm --filter @maxsocial/web test
```

新构建写`.next-home-v2`，旧`.next-build`保留。先在空闲候选端口验证，再切换55618，不在用户正在访问的旧构建目录覆盖编译。正式Web使用临时副本构建，不覆盖其.next。服务启动检查端口冲突，不终止无关进程。

## 提交与停止

本轮本地提交包括先前未提交、被V2复用的原型/环境治理基础及本次V2/双语/验收成果；旧原型与证据原样纳入，不回退用户工作。完成后核对git status干净，不Push/Merge/部署，不进入Phase2。真实数据接入和作者试用效果仍等待产品评审。

## 最终结果

- 首页9组、完整链路10组全部通过；24种语言/外观/屏宽组合没有横向溢出，环境提示与页头/主区边界不重叠。
- 设置页与顶部语言控件同步，刷新后偏好和可访问名称正确；未保存正文、助手草稿、项目ID保持。
- 构建、正式Web/原型类型检查、Lint、静态校验、环境单测与四组既有正式前端测试通过；正式站隔离构建和18路由巡检通过（未登录，接口拦截）。
- 原型外部业务请求、写请求、真实模型调用、真实发布均为0；历史42文件和6媒体文件校验通过。
- 重构前及首页双语双模式响应式截图29张；新完整链路截图41张。新增证据独立保存在home-v2，历史验收材料不覆盖。
- 55618已切换到V2独立后台预览，并实测首页/Studio HTTP 200、中英切换及刷新偏好。无需停止正式服务。

最终工程汇总：`evidence/home-v2/engineering-report.json`；实时入口核验：`live-55618.json`。源码/证据逐文件清单：`evidence/home-v2/changed-files.txt`。本地提交的实际ID见本分支最新Git记录，不将提交自身的hash写入待提交文件。
