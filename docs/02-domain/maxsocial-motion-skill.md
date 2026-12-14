# 自研制作 Skill（maxsocial-motion）方案

> **当前实现状态（2026-12 更新）**：旧 Remotion 引擎、模板与 `remotion-*` 运行时文件已于提交 `8920d5e` 移除。`maxsocial-motion` 已正式切换为纯 MIT 零依赖的 **`maxsocial-html` v2（`html-player`）6 层舞台引擎**（HTML5 + Canvas2D + Three.js WebGL PBR，`index.html` + `window.MAXSOCIAL_PLAYER.seek(t)` 确定性逐帧渲染 + Playwright 2s 巡检门禁 + `video-sound-design.ts` 声音母带），最新规范见 `skills/maxsocial-motion/SKILL.md`。下文保留早期方案设计背景与分工原则作为演进参考。

状态：P0–P3 已实现并试跑达标（定制档按工作区开关开放）；P4 开放模式试跑 3/4 通过、零返工为主，“创意”档按工作区开关开放（2026-11-21）。本文回答三个问题：为什么要自研制作 Skill、它和编导 Skill 怎么分工、做到什么程度才能交给用户。

## 1. 背景

现在的视频样式只能从固定模板里选（`remotionTemplates`，当前 3 个）。模板是锁定哈希的 Remotion 代码包，配色和字体写死在 `src/styles.ts`；AI 能传入的只有内容（`remotionInputSchema`：标题、口播、镜头描述、章节版式），没有样式字段。所以风格数量等于模板数量。

创作 Skill 路线（`apps/runtime-cli/src/creative-skill-production.ts`）已经能让制作 Agent 按口播现写画面，但只接 Shotcraft 和 Lemo 两个第三方包，并且要求工作区先安装。我们不打算依赖这两个包。

这条路线的大部分工作由 MaxSocial 自己完成，Skill 只占"写画面"这一段：

| 环节 | 负责方 |
| --- | --- |
| 官网素材、用户图片识别、配音、逐字时间戳、字幕 | MaxSocial |
| 按口播与素材写 Remotion 工程（镜头、动效、版式、主题） | 制作 Agent，按 Skill 指南 |
| 渲染、规格与黑屏检查、编译失败修复（每轮 3 次）、独立验收返工（4 轮）、素材缺口补采 | MaxSocial |
| 版本锁定、可编辑工程打包、验收报告 | MaxSocial |

因此自研的成本主要在 Skill 内容本身，接入改动较小。

## 2. 目标与不做的事

目标：

- 提供一个 MaxSocial 自有、锁定版本的制作 Skill，支撑用户侧的"定制"和"创意"两档样式。
- 让 AI 默认决定样式，用户只确认或更换。
- 不引入新的第三方许可依赖。

不做：

- 不让 Agent 从空白开始写画面。只给组件库和规则，自由度收窄换取成功率。
- 不改编导结果：口播、配音、已确认样式都是制作阶段的锁定输入。
- 不在没有试跑数据前把新档位开放给用户。

## 3. 与编导 Skill 的分工

| | 编导 `video-direction` | 制作 `maxsocial-motion` |
| --- | --- | --- |
| 解决 | 说什么：体裁、受众、承诺、口播、每段的镜头意图、制作路线 | 怎么呈现：版式、动效、转场、主题（配色、字体、圆角、节奏） |
| 阶段 | 草稿（`project_copilot`），产出待审方案 | 确认后制作（`render`） |
| 产出 | `direction`、`beats`、`notes`、`productionRoute` | Remotion 工程、`shots.json`、`design.md` |
| 约束 | 口播服从内容，路线服从现有能力 | 不改口播、配音和已确认样式 |

衔接点只有两个：

- `productionRoute.kind = 'skill'` 时走制作 Skill；编导 Skill 的降级规则保持不变。
- `beats[].visual`（观众看到什么在发生）是制作 Skill 的镜头需求，制作 Skill 只决定实现方式。

制作 Skill 不重复编导规则（体裁、字数预算、钩子）。两个 Skill 分别迭代、分别锁定哈希。

## 4. 用户侧样式档位

| 档位 | 实现 | 速度 | 稳定性 | 依赖 |
| --- | --- | --- | --- | --- |
| 标准 | 现有模板原样套用 | 快 | 高 | 已有 |
| 定制 | 本 Skill，受限模式：只能组合组件库，主题由 AI 生成 | 中 | 较高 | 本方案 |
| 创意 | 本 Skill，开放模式：可在组件库基础上新增镜头组件 | 慢 | 波动 | 本方案，最后开放 |

交互规则：

- 草稿直接给出推荐，例如"推荐：标准 · 截图动效"，附理由；用户点确认即可开始制作。
- 其他档位放在"换一种做法"里，各自注明耗时和返工风险。
- 当前不可用的档位显示不可选及原因，不能等用户点了再报错。
- 第一步先改界面：默认采用草稿已经给出的 `videoDraft.template`（`project-conversation.tsx` 中的 `RemotionDraftDecision`），这一步与本 Skill 无关，可以先上。

## 5. Skill 包结构

放在 `hongye007/maxsocial-skills` 的 `skills/maxsocial-motion/`，按现有方式内置到 `skills/` 并锁定 SHA-256（`packages/shared/src/skill-releases.ts`）。桌面 Runtime 构建时已经复制整个 `skills/` 目录（`apps/desktop/scripts/build-runtime.mjs`）。

```
skills/maxsocial-motion/
  SKILL.md                 入口：职责、输入输出、硬性规则、自检
  guides/
    layout.md              竖屏安全区、截图裁切与可读性、信息密度
    motion.md              推近、高亮、状态变化、转场各自的使用场景与时长
    typography.md          字体白名单、字号层级、中文排版
    pacing.md              按口播时间戳编排、阅读停顿、避免循环推近
    failures.md            已知失败案例与修正方式（来自验收记录）
  themes/
    <theme-id>.json        3–5 套主题：配色、字体、圆角、阴影、节奏参数，附样片
  template/
    package.json           锁定 Remotion 4.0.539 依赖
    package-lock.json
    tsconfig.json
    src/kit/               从 product-capture-promo 抽出的组件：Footage、Browser、Reveal、Captions 等
    src/motions/           语义动效包 semantic-motion（focus-region、state-change、reveal-result、step-relay…）
```

组件库直接来自 `templates/remotion/product-capture-promo`（`kit.tsx`、`motions.tsx`、`design.tsx`，约 580 行）和语义动效包，不从零编写。`styles.ts` 里的硬编码主题改为读取 `themes/*.json` 或 Agent 生成的主题对象。

### 主题对象

定制档的核心是主题参数化。主题由 zod schema 约束后再交给 Agent 使用：

- 颜色：ground、paper、ink、muted、line、accent 及其浅色；文字与背景须通过对比度检查（正文 ≥ 4.5:1）。
- 字体：只能取白名单（PingFang SC、Noto Sans CJK SC 等本机可用字体）。
- 圆角、描边、阴影、动效时长：限定数值范围。
- 来源：AI 按内容生成，或来自参考视频提取（`reference-extraction` 的 `appearance`），两者产出同一结构。
- 工作区品牌色存在时作为约束输入，避免生成结果过于通用。

主题对象进入 `planDigest`，确认后锁定，保证可复现和"换样式沿用配音"。

## 6. 受约束的创作

| 受限模式（定制） | 开放模式（创意） |
| --- | --- |
| 只能使用 `src/kit` 和 `src/motions` 里的组件 | 可以新增本地组件，但须优先复用组件库 |
| Agent 负责：按镜头选组件、排时间、套主题、裁切素材 | 同左，另可设计新镜头 |
| Runtime 检查源码只从组件库导入 | 检查新组件不引入外部资源和新依赖 |

两种模式共用 `creative-skill-production.ts` 的现有约束：只用项目内素材、不得虚构操作和结果、不改包依赖、不自行渲染、写 `shots.json` 和 `design.md`、时间轴覆盖完整音频。

## 7. 接入改动

1. `packages/shared/src/skill-packages.ts`：`adapter` 增加 `maxsocial-remotion`（或复用 shotcraft 的工程格式；推荐新增，避免与上游语义混淆）。
2. `apps/api/src/local-runtime/skill-packages.ts` 的 `creativeSkillCandidates`：除已安装的 `package_registry` 包外，在 Runtime 具备能力时追加内置 `maxsocial-motion` 候选，并列出其主题。
3. `apps/runtime-cli/src/creative-skill-production.ts`：
   - 读取内置 Skill 目录，按锁定哈希校验；
   - 安装锁定依赖的路径与 shotcraft 相同（`npm ci --ignore-scripts`）；
   - 受限模式增加"只从组件库导入"的源码检查；
   - 主题对象写入 `production-input.json`。
4. `creativeSkillChoiceSchema`：增加可选 `theme` 和 `mode: 'constrained' | 'open'`。
5. 审计与锁定：主题、模式进入 `planDigest` 与审批记录。

预计接入 1–2 天；Skill 内容（组件抽取、主题、指南）第一版 1–2 周。

## 8. 无口播视频

网站或产品介绍常见"只有音乐和画面文字、没有人声"的形式。当前两条 Remotion 路线都不支持：

- `remotionInputSchema` 要求 `narration` 至少 2 段；
- 模板路线和创作 Skill 路线都在制作时强制生成 ElevenLabs 配音，并用配音时长和逐字时间戳驱动字幕与镜头时间轴；
- 模板本身能渲染无配音的画面（示例 `episode.json` 里 `narration: null`，字幕有显式时间），缺的是生产链路。
- `creation-duration.ts` 只对图文卡片给出了"无声卡片按停留时长估算"的规则。

处理方式：增加"文字驱动"时间轴，与配音驱动并列。

| 项 | 有口播 | 无口播 |
| --- | --- | --- |
| 草稿 | `beats[].narration` | `beats[].onScreenText`（画面文字），编导 Skill 增加对应字数预算 |
| 时长依据 | 配音实测时长 | 每段文字阅读时长：中文默认每秒 6.5 字（最快 8 字），每段至少 1.5 秒；草稿有目标时长时按比例贴合目标，可读性下限优先 |
| 时间轴 | 供应商逐字时间戳 | 按阅读时长计算的段落时间，可对齐音乐节拍 |
| 声音 | 配音 + 侧链闪避的背景音 + 音效 | 背景音乐为主（不做闪避）+ 音效 |
| 确认环节 | 口播稿 + 试配音 + 样式 | 画面文字 + 样式；跳过试配音 |
| 验收 | 字幕与配音一致 | 文字在停留时间内可读、不被遮挡 |

需要的改动：

1. shared：`remotionInputSchema` 增加 `voice: 'narrated' | 'none'`，`none` 时以 `onScreenText` 代替 `narration`。
2. 编导 Skill：体裁表增加"无口播"变体，触发词如"不要配音""纯音乐""无人声"；字数按阅读速度计算。
3. Runtime：`timedCaptions` 增加按阅读时长生成时间轴的分支；`remotion-sound-design.ts` 的背景音在无人声时改为主音轨。
4. 界面：确认面板标题由"口播稿和样式"改为"画面文字和样式"，不显示试配音，也就不会因配音服务不可用而卡住确认按钮。
实现说明：草稿字段为 `videoDraft.voiceMode`（`narrated | none`），制作输入为 `remotionInputSchema.voice = 'none'`（缺省即有口播，旧方案摘要不变）。无口播时 `narration` 数组承载画面文字，不新增 `onScreenText` 字段；Runtime 用 `readingTiming()`（`remotion-timeline.ts`）生成与配音时间戳同结构的字符时间，并写入静音音轨，使渲染、声音包装和输出检查沿用原流程。

5. 默认仍为有口播；无口播只在用户明确要求或体裁适合（如纯产品展示、品牌短片）时由编导提出，并写成可修改的假设。

无口播能力同时适用于标准模板和本 Skill，可以独立于本 Skill 先做。

### 制作计划与失败文案（2026-11-22）

视频链路打通后，计划文本和失败提示仍沿用了旧的"先配音、再对齐、再出片"流程，容易把用户带进不存在的步骤。已收敛为以下规则：

- **一条路线**：视频计划只描述一条制作路线，用确认面板上的同一套词：`标准模板 · <模板名>`，或 `定制 · <主题> · 受限/开放`。不再把"内置 Skill 主题"和"模板路线 product-capture-promo"写在同一句里；Skill 内部用哪个模板渲染属于实现细节，不进入用户计划。
- **配音在制作里**：口播和逐字时间戳由制作阶段一起生成，计划步骤不得出现"实测配音""锁定时间轴""校音"等用户动作，也不再默认追加一个"立即生成完整配音"按钮。只有交付物本身就是配音音频（播客、纯音频稿）时才保留旧的完整配音步骤。
- **确认后自动执行**：用户确认计划后由系统开始制作，步骤不要求用户启动、轮询或盯制作任务。
- **假设必须可判断**：视频计划的前提至少写明目标平台与画幅、时长依据、缺失的真实素材及替代方案（例如没有录屏时改用截图推近）。
- **失败可读**：执行服务的原始错误（如 Codex 额度用完、429、未登录、超时）经 `packages/shared/src/failure-copy.ts` 的 `explainFailure()` 归类，界面上先给结论和下一步（含额度恢复时间与用量设置链接），原始信息折叠在 details 里，不再把整段英文错误直接铺在消息末尾。

## 9. 验收标准

用 10–20 个真实项目试跑（网站宣传、GitHub 项目介绍、教程、无口播各占一部分），每个项目分别跑标准模板和本 Skill 受限模式，记录：

| 指标 | 开放给用户的门槛（建议，待定） |
| --- | --- |
| 首次渲染成功率（不需编译修复） | ≥ 60% |
| 编译修复后渲染成功率 | ≥ 95% |
| 独立验收通过率（4 轮内） | ≥ 80% |
| 平均验收轮次 | ≤ 2 |
| 平均制作耗时 | ≤ 模板路线的 4 倍 |
| 人工盲评：比模板更贴合内容 | ≥ 60% 的样本 |

未达门槛时只在内部开启。失败样本整理进 `guides/failures.md`，作为下一版 Skill 的输入。

## 10. 分期

| 阶段 | 内容 | 依赖 |
| --- | --- | --- |
| P0 | 界面默认采用 AI 推荐的模板（已实现） | 无 |
| P1 | 无口播时间轴（已实现：标准模板；创作 Skill 路线暂不支持，会直接报错） | 无 |
| P2 | 抽取组件库、主题参数化、3 套主题、指南初版；接入 `maxsocial-remotion` 适配器（已实现：无口播端到端通过验收；有口播端到端待配音服务可用后验证） | 无 |
| P3 | 受限模式试跑与验收，达标后开放"定制"档 | P2 |
| P4 | 开放模式试跑，达标后开放"创意"档 | P3 |

P0、P1、P2 互不依赖，可以并行。

### P1 遗留

- 无口播规则写在 Copilot 写稿提示（`project-copilot.ts`）和 `requestsSilentVideo()` 中；`skills/video-direction/SKILL.md` 的"无口播"变体随下一次 `maxsocial-skills` 发版补入，并同步哈希。
- 创作 Skill 路线遇到 `voice: 'none'` 直接报错，在 P2 适配器里支持。
- 同一 Runtime ID 只能有一个进程在线；旧代码进程认领新字段的任务会因 `unrecognized_keys` 失败。

### P2 实现说明

- Skill 包：`skills/maxsocial-motion/`（`SKILL.md`、`guides/` 五份、`themes/` 三套、`template/` 组件库工程）。组件库从 `product-capture-promo` 复制并改为读取 `theme.json`，原模板保持不变以便复现历史作品（两份源码暂未合并，见风险表）。
- 锁定：`packages/shared/src/motion-skill.ts` 的 `bundleDigest`（全部文件）与 `entrySha256`；`scripts/pin-maxsocial-motion-skill.mjs` 重新计算，Runtime 执行前校验（`motion-skill-bundle.ts`）。
- 主题：`packages/shared/src/film-theme.ts`，含字体白名单、阴影格式限制和对比度检查；内置 `paper-studio`、`night-keynote`、`warm-editorial`。
- 适配器 `maxsocial-remotion`：候选在 Runtime 具备 `maxsocial_motion_skill_v1` 且工作区设置 `maxsocialMotionSkill = {"enabled": true}` 时才出现；确认时校验身份、主题并锁定 `theme`/`mode`；Runtime 复制组件库、写入主题、作者 Agent 只写 `src/index.tsx`（受限模式），渲染前用 `motion-skill-source.ts` 检查组件库未改、导入范围和字面量颜色。
- 无口播：走 `readingTiming()` 与静音音轨，渲染后以背景音乐为主混音。
- 内部开启（本地）：`insert into "SystemSetting" (id,"workspaceId",key,value,scope,"updatedAt") values (gen_random_uuid()::text,'<workspaceId>','maxsocialMotionSkill','{"enabled":true}','workspace',now());`

### P2 任务拆分（组件库与适配器）

| # | 任务 | 完成标准 |
| --- | --- | --- |
| 2.1 | 从 `product-capture-promo` 抽出 `kit`、`motions`、`design` 到 `skills/maxsocial-motion/template/src`，模板改为引用同一份源码 | 模板重新打包后样片与 0.2.0 一致或差异可解释；新版本号与哈希登记 |
| 2.2 | 主题 schema（shared）：颜色、字体白名单、圆角、阴影、节奏；对比度检查 | 单元测试覆盖越界值、低对比度、非白名单字体被拒绝 |
| 2.3 | `styles.ts` 改为读取主题对象；3 套内置主题 + 样片 | 3 套主题各渲染一段样片，进资产库 |
| 2.4 | `SKILL.md` 与 `guides/`（layout、motion、typography、pacing、failures 初版） | 内置到 `skills/`，锁定 SHA-256，API/Runtime 校验通过 |
| 2.5 | 适配器 `maxsocial-remotion`：shared 枚举、`creativeSkillCandidates` 追加内置候选、`creative-skill-production.ts` 执行分支、`creativeSkillChoiceSchema` 增加 `theme` 与 `mode` | 主题与模式进入 `planDigest`；受限模式源码导入检查生效 |
| 2.6 | 适配器支持 `voice: 'none'`（复用 `readingTiming`） | 无口播项目可走本 Skill |
| 2.7 | 冒烟：有口播、无口播各一期跑通到"成片待审" | 适配器测试加入 `pnpm smoke:video-direction` |

### P3 任务拆分（受限模式试跑，开放"定制"档）

| # | 任务 | 完成标准 |
| --- | --- | --- |
| 3.1 | 准备 10–20 个试跑项目（网站宣传、GitHub 介绍、教程、无口播）（已建清单 6 个，首轮跑 4 个） | 样本清单与素材固定，可重复跑 |
| 3.2 | 试跑脚本：每个项目跑标准模板和受限模式，记录第 9 节指标（已完成：`scripts/motion-skill-trial*.mjs`） | 生成对比报告（成功率、轮次、耗时、验收结论） |
| 3.3 | 人工盲评（待人工） | 记录"比模板更贴合内容"的比例 |
| 3.4 | 失败样本归档到 `guides/failures.md`，迭代 Skill（首轮 5 类已归档，规则待写入 SKILL.md） | 第二轮指标优于第一轮 |
| 3.5 | 界面开放交付档位（已实现）：确认面板可选"标准模板 / 定制"，定制下选主题与受限/开放模式，显示预计耗时；消息接口下发工作区是否可用与主题列表 | 浏览器验证通过：选"定制 + 暖色杂志 + 开放模式"后，制作任务按该选择生成 |

### P4 任务拆分（开放模式，开放"创意"档）

| # | 任务 | 完成标准 |
| --- | --- | --- |
| 4.1 | 开放模式规则：允许新增本地组件，禁止外部资源与新依赖 | 源码检查覆盖外部 URL、新 import、包文件改动 |
| 4.2 | 用 P3 同一批样本试跑开放模式 | 指标对比受限模式 |
| 4.3 | 成本与耗时上限：轮次、超时、界面耗时提示 | 超限任务不交付并说明原因 |
| 4.4 | 达标后开放"创意"档 | 浏览器验证 |

### P3 两轮结果（2026-11-21）

| 指标 | 模板基准 | 第一轮 | 第二轮 | 门槛 |
| --- | --- | --- | --- | --- |
| 渲染成功率 | 100% | 100% | 100% | ≥95% ✅ |
| 首次渲染成功 | 50% | 50% | 50% | ≥60% ❌ |
| 验收通过率 | 0% | 75% | **100%** | ≥80% ✅ |
| 平均验收轮次 | 1.8 | 2.5 | **1.5** | ≤2 ✅ |
| 平均验收意见 | 1.5 | 0.3 | **0** | — |
| 平均耗时 | 1430s | 1752s | **1087s** | ≤4× ✅ |

第一轮到第二轮的关键改动：去掉镜头结尾整屏淡出、入场动画缩到 0.3s、把五类失败写成 SKILL.md 硬性规则（`5d22c00`）。画面类问题全部消失。

裁定：五项门槛四项达标。首次成功率 50% 未达标，但它反映的是"第一版几乎总要被验收 Agent 微调一次镜头安排"，不影响用户看到的成片质量（交付前必过验收），因此不阻塞开放；改善措施仍列入 P4 前的迭代项。

### P4 开放模式结果（2026-11-21）

| 指标 | 结果 | 门槛 |
| --- | --- | --- |
| 渲染成功率 | 4/4（100%） | ≥95% ✅ |
| 首次渲染成功 | 3/4（75%） | ≥60% ✅ |
| 验收通过率 | 4/4（100%） | ≥80% ✅ |
| 平均验收轮次 | 1.5 | ≤2 ✅ |
| 平均耗时 | 1310 秒 | ≤4× 模板 ✅ |

| 样本 | 结果 | 耗时 | 返工轮次 |
| --- | --- | --- | --- |
| 网站宣传 · 无口播 | 通过 | 833 秒 | 0 |
| 单项功能 · 无口播 | 通过 | 903 秒 | 0 |
| 品牌短片 · 无口播 | 通过 | 2648 秒 | 2 |
| 流程讲解 · 无口播（含操作录屏与点击坐标） | 通过 | 856 秒 | 0 |

- 开放模式下作者 Agent 新增本地镜头组件未失控；`motion-skill-source.ts` 拦住了越界导入和外部资源。
- 与受限模式对比：通过率同为 100%，均值耗时 1310 秒 vs 1087 秒。开放模式更慢，收益体现在需要自定义镜头的样本（品牌短片返工 2 轮后通过）。
- 裁定：开放"创意"档（工作区开关，非默认）。默认推荐仍为受限模式，用户明确要求开放模式时才切换。
- 第四项样本前三次失败的根因都不是画面或 Skill：官网调研证据校验的键顺序与浮点尾数、以及 API 守护进程 PATH 缺少 ffprobe 导致视频产物上传 400。三者已修复，修复后一次通过。

执行顺序：P2 → P3 → P4 严格串行（后者依赖前者的产物和数据）。P2 内部 2.1–2.4 可先于 2.5 并行推进。

## 11. 风险

| 风险 | 对策 |
| --- | --- |
| 生成画面通用、缺少辨识度 | 品牌色约束、主题样片、`creativeFeedbackFocus` 积累工作区偏好 |
| 制作耗时与模型成本高 | 受限模式优先；限制轮次；界面写明预计耗时 |
| 截图缩小后看不清 | `layout.md` 规定裁切与最小字号，验收专项检查 |
| 组件库与模板两处维护 | 模板改为引用同一组件库源码，打包时复制 |
| Skill 文本改动未同步哈希 | 沿用内置 Skill 的哈希校验，API 和 Runtime 拒绝不一致的文件 |

## 相关文档

- [视频编导与稿件检查](video-direction.md)
- [截图动效模板、声音包装、审片规则与操作录屏](capture-template-and-sound.md)
- [工作区 Skill 安装与关联资产](skill-packages.md)
- [独立动效资产与分镜编排](motion-assets.md)
- [参考视频拆解与视觉资产提取](reference-video-extraction.md)
