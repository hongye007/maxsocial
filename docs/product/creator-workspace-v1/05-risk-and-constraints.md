# 05 — 风险、兼容约束与防退化计划

审计日期：2026-11-05（Asia/Shanghai）。代码基线：`codex/local-runtime-foundation` / `8bff78ab6661bb271dc01fdc44d37f8f20b54857`。

## 风险清单

优先级：P0=可导致权限/产物/审批/发布语义破坏，P1=主要工作流错误或迁移成本，P2=体验与扩展。下列是实际代码风险和待验证假设，不把静态发现称为已复现线上事故。

| 级别 | 风险及证据 | 必须采取的约束 / 后续验证 |
| --- | --- | --- |
| P0 | 把“任务 completed”当“作品发布完成”；现有 queueState 与 manual-handoff 分离 | 原样复用 requiredPlatforms/current snapshot/retry supersession；部分成功、缺平台、取消必须覆盖 |
| P0 | 新Canvas绕过版本审批；saveVersion/Review 依赖 expectedVersionId/expectedTaskId/digest | 精确版本 mutation；新版本立即失效旧审批/包；并发/同文新版本/替代生产失败都测 |
| P0 | 任务重启重复计算或丢失交付；lease/journal/controlled-process 已有故障验收 | 不重写 scheduler；保留 fence、requestKey、checkpoint/restart区别及血缘；断线/响应丢失/过期回调回归 |
| P0 | workspace切换引入泄漏；大量页默认 workspaces[0]，Agent选择逻辑不同 | 缓存键含workspace；切换abort旧请求；服务端membership/role必须保留，跨租户访问全部拒绝 |
| P0 | 通用Agent任务门禁比媒体入口宽；createTask基础requireMembership而非统一editor角色 | Copilot不开放泛型任意task.input；后续单独审计viewer/skill/附件/recipe绕过面，不声称当前已证明漏洞可利用 |
| P0 | local/reference artifact误作final；Asset种类存在不代表字节可读 | 仅managed当前批准final入包；不要直开任意storageUrl或本地文件路径 |
| P0 | 桌面扩权；Electron以trusted origin IPC控制Runtime | 不移除sandbox/contextIsolation/senderFrame检查，不增任意exec/readFile桥；保留token脱敏和本机profile权限 |
| P1 | agentId vs agent参数不一致 | 统一适配及旧链兼容；对两个不同Agent验证定位同会话，不默认首个 |
| P1 | /projects主编辑与ContextPanel分别选项目，右栏固定第一件 | 受控project/variant和共享data owner；两项目切换/返回/刷新/深链回归 |
| P1 | workSection=review只有写入未见消费 | 明确新stage路由消费与scroll/focus；不要把query存在当深链完成 |
| P1 | 多个3秒轮询、Promise.all失败扇出 | 去重scoped query与stale状态；一panel失败不清草稿或许可危险写入；测慢网/离线/恢复 |
| P1 | apiRequest默认3.5秒，超时不等于服务端没提交 | 保留幂等key重试、返回当前task/package；不能无脑重新创建 |
| P1 | work-detail tasks take20/packages take10、事件截断及queue limit | 当前状态选择不能依赖可见历史窗口；长期历史需分页，重构前验证多轮生产/重试 |
| P1 | Conversation无project FK，agentId/profileId部分String关联；最近上下文8条截断 | 明确主会话与项目摘要，旧数据fallback可见；不能宣称所有历史能自动恢复 |
| P1 | 配方依赖本机Skill SHA、目录grant、HyperFrames及字体/截图/音频 | 首链保留已准备工程预检；升级recipe而非静默替换Skill；两期独立目录真实回归 |
| P1 | 大文件整blob载入、单产物200MiB限制 | 不宣称流式/任意大媒体；后续下载进度、取消、内存及Range需求独立评估 |
| P1 | 离线包和备份同时依赖DB+文件，包可能过时 | 校验snapshotCurrent与sha256；独立目录校验、重启和独立还原必须覆盖 |
| P1 | /publishing已redirect，目标IA拟恢复运营页 | 经明确迁移决策再改；保留旧works链接/query/hash和包任务定位 |
| P1 | 人工指标/模拟回执被误解为真实平台验证 | 保留source/window/decision lineage；无实发就是未完成，不制作假运营成果 |
| P2 | 全局CSS11876行、巨型settings/chat/works组合 | 分段抽组件+tokens，避免全面一次重写；尺寸/暗色/语言回归 |
| P2 | Drawer缺focus trap/恢复与固定英文Close | 新三栏与抽屉验收键盘/焦点/i18n；不可把aria-modal当行为实现 |
| P2 | 本机桌面非可移植一体安装器 | 当前依赖本地Node/Docker/checkout/私有profile，未签名公证；V1不顺带部署公开版 |

## 不可破坏的系统不变量

1. Workspace 是所有私有记录的边界；前端菜单隐藏不替代服务器鉴权，禁用成员不能继续读写。
2. 原项目、原任务、retry/root、run、artifact、Asset、版本、包、job和decision/source引用保留；禁止为了迁移“清理历史”。
3. 一作品同类活跃生产任务防重复；requestKey 内容不同冲突；lease过期与过时run不能写入新的当前结果。
4. 工程真实检查、目录授权、fingerprint、配方/Skill版本及provider readiness不省略；preview绝不能入final发布集合。
5. 审阅的是具体当前版本与生产attempt，不能对“作品整体”打一个永久approved标签。
6. 包是快照；修改同文新版本、替代生产或目标平台变化仍需判断旧包失效；已批准成片不可原地编辑撤销来改写历史。
7. 每个平台独立任务与证据，部分成功不能整体完成；native入口不代表已发出，人工任务不调用自动adapter。
8. 核心mutation写audit/notifications；审批、取消、恢复、交接与高风险动作的confirmation不能随UI精简移除。
9. 离线包/还原需同时恢复DB、managed artifacts及血缘；文件哈希必须与metadata一致。
10. Runtime/AI/provider可选，核心SaaS记录不依赖某特定CLI；没有自动发布授权。本项目仍禁止实际对外发布。

## 后续变更的回归矩阵（建议，未执行）

| 场景 | 复用证据 / 脚本 | 新工作台额外断言 |
| --- | --- | --- |
| intake→项目 | smoke-recommendations.mjs、smoke-work-production.mts | 来源不丢，同一project进入Canvas；工作区与角色负例 |
| 真工程预检 | smoke-preparation-preflight.mts | 缺字体/截图/字幕锚点集中展示，阻止启动；工程改动后旧检查失效 |
| 真渲染+manifest | smoke-production-recipe.mts、github-trending-recipe.test.ts | preview/final/script/sources/QA角色与字节一致，不dry-run替代 |
| lease/断网/取消/重试 | smoke-runtime-recovery.mts、runtime-runner.test.ts、controlled-process.test.ts | 页面切换/刷新不重发；响应丢失不多一次渲染，checkpoint/restart分开 |
| 文案/成片重审 | smoke-work-review.mts、smoke-operator-trial.mts | 草稿不被poll覆写、旧expectedVersion冲突、当前task切换阻止旧审阅 |
| 两平台交接 | smoke-manual-handoff.mts、smoke-p1-chain.mts | copy/download/原生入口本地拦截；一成一败不整体完成；证据必填 |
| 批量与逐项结果 | smoke-production-batches.mts、smoke-queue-operations.mts | included/excluded与eligibilityDigest、部分恢复不能显示全成功 |
| Learn→新计划 | smoke-feedback-contract/e2e/ui.mts | 原指标/decision/project lineage不丢，未经confirm不建新作品 |
| offline/backup | smoke-offline-handoff.mts、smoke-backup-recovery.mts | 独立校验、服务重启与独立还原后版本/下载/队列一致 |
| 桌面 | smoke-desktop.mts + desktop unit tests | 实际安装.app，login/两视频播放/clipboard/download/Runtime/IPC拒绝不退化 |
| 导航/可用性 | 新建后续E2E | 首项目/第二项目/不同workspace/旧query/hash/前进后退/小屏/焦点/暗色/i18n |

不能仅把已有分项测试绿灯相加。最终沿用同两期真实工程，在同一工作区串完批量预检→通过项生产→故障恢复→逐件审阅→双平台交接→离线导出，并额外在桌面入口连续操作。业务发布仍不完成、外部请求仍拦截。测试产生的数据、模拟证据和真实内容必须分别注明。

## 兼容与回滚

采用适配器/渐进组合，不在V1首片删除旧页面、Schema或controller。旧 `/works?workId`、`drawer`、`planAgentId`、`/agents` 参数、settings hash、旧包/任务/产物下载链接需保留。客户端新stage命名映射已有currentStage，不批量重写历史字段。迁移前后同一项目ID、版本ID、task lineage应可对比。

只改前端组合的回滚应恢复旧route/组件入口；若未来必须改持久模型，另写ADR、向后兼容读取、迁移和独立恢复验证，不在本审计授权中实施。新读取API可以增量提供，旧mutation和安全门禁保持稳定。

## 本阶段边界与待确认项

- 本次未重新运行写入式E2E、实际外部平台OAuth/上传/发布、真实付费生成或部署；历史证据范围见00。
- V1首链覆盖已准备工程还是从空白idea到工程准备自动化：建议前者；后者必须单独列研究/Script/素材/付费TTS的契约与授权。
- 通用资产库、多人审批、项目主会话、长历史分页与服务端聚合是后续需求/契约评审，不预设必须新增表。
- 目标导航可以先隐藏未实现页；不能以空UI交付作为完整功能验收。

本阶段到此停止。下一阶段仅在用户明确授权后按04的切片顺序实施。
