# 视频编导（Video Direction）

视频草稿由"编导 Skill + 草稿结构 v2 + 确定性稿件检查"共同约束，目的是让口播按体裁写成宣传、教程、测评或盘点，而不是转述调研资料。

## 组成

| 部分 | 位置 | 作用 |
| --- | --- | --- |
| 编导 Skill | `skills/video-direction/SKILL.md` | 流程知识：定体裁 → 提炼卖点 → 按时长写口播 → 免责声明进备注 → 每句配镜头；含降级路线 |
| 版本固定 | `packages/shared/src/video-direction.ts` 中的 `videoDirectionSkill` | API 目录与 Runtime 都校验 SHA-256，改动 Skill 文本必须同步更新哈希 |
| 草稿结构 v2 | `projectVideoDraftSchema` 新增可选字段 | `direction`、`beats`、`notes`、`productionRoute`；旧草稿照常解析 |
| 稿件检查 | `reviewVideoDraft()` | 字数预算、转述腔、免责句、空泛句式、导航腔、钩子长度、并列堆砌、口播画面配对 |
| 写稿接入 | `apps/runtime-cli/src/project-copilot.ts` | 加载 Skill，传入 `genreHint` 与口播模式参考，检查不通过时按意见重写一次 |
| 界面 | `apps/web/src/features/creator-projects/video-draft-direction.tsx` | 显示可修改假设、逐段口播与画面、制作路线、审核备注和检查结果 |

## 草稿字段

- `direction`：`genre`（promo / tutorial / review / roundup / story）、`audience`、`promise`、`basis`，以及 Brief 字段 `takeaway`、`throughline`、`hookPayoff`。`targetSeconds` 只在用户或模板指定时填写；否则时长由条目数和每条深度推出，界面显示按每秒约 4.2 字估算的时长。
- `items`：盘点 / 测评的条目卡（谁用、什么时候、用了怎样、凭什么信、来源），写句子之前先填，口播把卡说出来。
- `beats`：2–8 个节拍，每个节拍一条口播配一个画面。`narration` 和 `visual` 由 `beats` 派生，配音和下游视频制作链（`maxsocial-html` / `html-player`）不需要改动。
- `notes`：`unverified`（调研缺口）、`claimsToConfirm`（需审核确认的官方说法）、`materialGaps`（缺的画面）。未核实内容不进口播。
- `productionRoute`：`skill`、`template`、`capture-motion`、`text-motion`、`carousel`、`shooting-list`。模型未给出时，Runtime 按已选 Skill/模板或已有截图补齐，并在 `missing` 中说明缺口。

## 检查规则

| 规则 | 严重度 |
| --- | --- |
| 口播超过 `targetSeconds × 4.2 × 1.25` | 需改 |
| 转述腔（官网称、页面提供……） | 需改 |
| 免责句（需要说明的是、尚未实测……），测评体裁除外 | 需改 |
| 空泛句式（这意味着、无论你是……） | 宣传需改，其他提示 |
| 页面导航腔（进入 X 页……） | 教程提示，其他需改 |
| 宣传片钩子超过 30 字 | 需改 |
| 缺少 `direction` / `beats`、钩子没有"你"、一句四项以上并列、口播过短 | 提示 |
| 盘点 / 测评条目缺 `proof`，或一条口播不到 35 字 | 需改 |
| 盘点 / 测评没有条目卡 | 提示 |
| 一句里超过 1 个专有名词（拉丁词组，常见缩写除外） | 需改 |
| 单句超过 35 字（标准口播）；无口播字卡超过 12 字 | 需改 |
| 盘点里超过 2 段问句 | 需改 |
| 连续 3 段以相同两个字开头 | 需改 |
| `hookPayoff` 指向不存在的段 | 需改 |
| 全片专有名词超过每 10 秒 1 个；缺少 `takeaway` / `hookPayoff` | 提示 |

带 `direction` 的草稿还会交给独立评审（同时拿到每份官方资料的摘要）：先用一句话复述全片观点，再判断钩子是否兑现，最后给信息量、清晰、节奏、听感、收尾打 1–5 分（任一项低于 3 或复述不出即失败）。硬规则错误或评审失败时最多重写 2 轮，保留得分最好的一版。已通过但评审仍提出意见且有一项低于 5 分时，再按意见润色一轮，只在润色版无硬错误、评审仍通过且总分不降时采用（`draftReview.polished = true`）。仍不通过时 `draftReview.blocked = true`，界面显示原因，API 拒绝确认制作。评审调用失败记为「未评审」，不算通过但不阻止。

## 从想法直接出稿

用户只给想法、没有网站或公开项目时，Copilot 返回 `videoIntent: {action: "draft"}`，按 Skill 起草，`research.sources` 为空，`notes.materialGaps` 列出需要用户提供的素材。没有官方来源的草稿不能直接进入视频制作确认。

## 验证

- `packages/shared/tests/video-direction.test.mjs`：哈希、字数、导览稿失败、宣传稿通过、体裁差异、旧草稿兼容
- `apps/runtime-cli/src/video-direction.test.ts`、`project-copilot.test.ts`：Skill 加载、从想法出稿、检查后重写、默认制作路线
- `pnpm smoke:video-direction`：上述测试 + API Skill 目录发布校验（已加入 `scripts/run-smoke-suite.mjs`）

## 相关能力

- `capture-motion` 路线由「截图动效」模板 `product-capture-promo` 执行，声音包装在渲染后统一进行，见 [截图动效模板与声音包装](capture-template-and-sound.md)。
- 审片规则、操作录屏见同一文档；工作区审阅偏好如何反哺写稿见 [审美库扩充与反馈飞轮](aesthetic-library-and-feedback.md)。
- 口播与分镜设计见 [口播与分镜设计](narration-design.md)（第一阶段已实现）；内容资产的管理与扩充见 [口播与分镜资产库](narration-libraries.md)。
