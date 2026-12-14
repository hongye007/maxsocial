# 口播与分镜资产库：清单、管理与扩充

口播质量主要取决于内容资产，代码只负责流程和拦截。本文列出需要长期扩充的库、它们放在哪里、怎么版本化，以及新增或修改一条资产的流程。设计背景见 [口播与分镜设计](narration-design.md)。

## 1. 资产清单

| 库 | 位置 | 内容 | 版本方式 | 状态 |
| --- | --- | --- | --- | --- |
| 编导 Skill（写作规则） | `skills/video-direction/SKILL.md` | 口播 Brief、主线规则、体裁 × 密度结构模板、盘点条目写法、中段节奏、收尾写法、自检 | `skill-releases.ts` 中的 `version` + SHA-256 | 已有，v1.1.0 |
| 口播模式库（钩子 / 展开 / 收尾 / 组合） | `packages/shared/src/narration-patterns.ts` | 每条含 `id`、中英标题、方法、例句；Web「口播结构参考」直接展示 | `narrationPatternLibraryVersion` | 已有，待扩充 |
| 稿件硬规则 | `packages/shared/src/video-direction.ts` 的 `reviewVideoDraft` | 字数、单句长度、专有名词、问句、句式重复、钩子兑现、转述腔等 | 随 shared 包发布；每条规则有稳定 `code` | 已有 |
| 词表（规则用） | 同上：`disclaimerPhrases`、`reportedSpeech`、`fillerPhrases`、`closingFillerPhrases`、`commonLatin` | 禁用短语、常见缩写白名单 | 同上 | 已有，待扩充 |
| 评审标准 | `apps/runtime-cli/src/project-copilot.ts` 的 `scriptQaContract` + `readScriptCritic` | 复述、钩子兑现、4 项评分；及格线 `scriptCriticPassScore` | 随 Runtime 发布 | 已有，缺分档示例 |
| 评测样本 | `packages/shared/tests/fixtures/narration/<id>/` | `draft.json`、`label.json`、可选 `rewrite.json` | Git 历史 | 1 个反面样本 |
| 画面表现资产（字卡模板、盘点条目卡、降级画面） | 制作 Skill / 模板仓库 | 少口播与无口播字卡、带真实截图位的条目卡 | 制作 Skill 的版本与哈希 | **未建** |
| 素材采集方法 | `skills/website-research/` 等调研 Skill | 仓库页、README 关键段、命令演示的截图与推近方式 | Skill 版本与哈希 | 部分已有 |
| 工作区审阅偏好 | 数据库：`creative-feedback.ts` 统计 `draftReview.issues` | 反复出现的问题回灌到写稿 `workspaceFeedbackFocus` | 运行时数据 | 已有 |

## 2. 分层原则

- **写作知识放 Skill**（模型读的长文本）：结构、写法、正反例。改动不影响代码接口。
- **可检索的条目放模式库**（结构化数据）：钩子、收尾等可被界面浏览、被模板引用的单条资产。
- **能用代码判断的放硬规则**：可计数、可匹配的问题。判断不了的交给评审。
- **每发现一类新问题，至少落到一个地方**：能计数的加规则，不能计数的加 Skill 写法或评审条目，并补一个评测样本。

## 3. 新增或修改一条资产

### 3.1 Skill 文本

1. 编辑 `skills/video-direction/SKILL.md`。
2. 计算哈希：`shasum -a 256 skills/video-direction/SKILL.md`，写入 `packages/shared/src/skill-releases.ts`，并提升 `version`（加写法用次版本号，改规则含义用主版本号）。
3. 跑 `pnpm smoke:video-direction`；桌面端随 `apps/desktop/scripts/build-runtime.mjs` 打包时自动复制 `skills/`。

### 3.2 模式库条目

1. 在 `narration-patterns.ts` 对应分组追加条目，`id` 用 kebab-case，**发布后不改 `id`**（模板和组合按 `id` 引用）。
2. 必须同时给中英文标题、方法和一个真实例句；例句只用可核实的事实。
3. 提升 `narrationPatternLibraryVersion`。
4. 需要成套使用的，追加到 `narrationCombinations`。

### 3.3 硬规则

1. 新规则使用新的 `code`，不复用旧 `code`（审阅偏好按 `code` 统计）。
2. 先以 `warning` 上线，在评测集与近期真实草稿上看误报，再改为 `error`。
3. 同时在 `tests/fixtures/narration/` 补一个会触发它的样本，并确认现有好样本不受影响。
4. 同步更新 [视频编导与稿件检查](video-direction.md) 的规则表。

### 3.4 评测样本

每个样本一个目录，目录名为 `<体裁>-<主题>-<序号>`：

| 文件 | 必须 | 内容 |
| --- | --- | --- |
| `draft.json` | 是 | 原始草稿：`direction`、`beats`、`narration`、`visual`、`notes` |
| `label.json` | 是 | `verdict`（good / bad）、`problems[].tag`、`expectErrors`、`expectWarnings` |
| `rewrite.json` | 否 | 同一批事实的改写，必须零错误通过 |

来源：审片退回的作品、用户说"不行"的口播、以及人工挑选的好稿。**不放成片、音频和私有素材**，只保留公开信息。`pnpm --filter @maxsocial/shared test` 会自动遍历全部样本。

## 4. 定期维护

| 频率 | 做什么 |
| --- | --- |
| 每次审片退回 | 判断问题属于规则、Skill 写法还是素材；按 §2 落地并补样本 |
| 每两周 | 查看 `creative-feedback` 统计的高频 `code`，决定是否升为 `error` 或补写法 |
| 每月 | 检查模式库例句是否过时；清理从不被选用的条目（先标记，再删除） |
| 改评审提示词前后 | 在评测集上对比判定结果，好样本不能被判失败 |

## 5. 下一步要建的库

1. **评审分档示例**：清晰、节奏、听感、收尾各给 1 / 3 / 5 分示例，写入评审提示词，减少打分漂移。
2. **画面表现资产**：少口播字卡模板、无口播字卡、带真实截图位的盘点条目卡、缺素材降级画面。归属制作 Skill，按其版本流程发布。
3. **专有名词读法表**：常见开源项目与产品名的中文身份和 TTS 读法。
4. **评测集扩充到 10–20 个**，覆盖 5 种体裁 × 3 种密度中的常用组合。
