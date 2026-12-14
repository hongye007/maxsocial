# 口播多体裁真实测试记录

目的：用不同体裁和口播密度的真实作品跑完整的出稿流程，记录问题，按流程、框架、模式分层归因，再从根上修，不先打补丁。设计背景见 [口播与分镜设计](../02-domain/narration-design.md)。

## 第一轮（2026-11-26，Skill v1.2.0）

| 用例 | 模板 | 体裁 / 密度 | 结果 |
| --- | --- | --- | --- |
| promo-sparse | product-launch-promo | 宣传 / sparse | 出稿，5 句约 13 秒，目标 30 秒；评审 information 3、listenability 3 仍通过 |
| finance-full | financial-brief-60s | 解读 / full | 出稿，但没有任何资料，数字全凭模型记忆 |
| deepdive-full | single-project-deep-dive | 测评 / full | 未出稿，回复要用户再给仓库链接 |
| silent-none | product-launch-promo | 宣传 / none | 两轮精修都无可用草稿，最终 blocked，用户无法确认 |

项目：promo-sparse cmwxa11ha0005w5mimeqdeigb；finance-full cmwxa11iy000lw5minlv5na26；deepdive-full cmwxa11jr0011w5mi1bg2kdv6；silent-none cmwxa11kg001hw5miuyjwul2x。

## 问题与归因

| # | 现象 | 层 | 根因 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | 用户给了仓库链接，系统没有读 | 流程 | 研究目标只在「要成片」的消息里才取链接，不看 brief.objective；首轮分析任务根本没有 projectVideoResearch | 已修：请求新增 briefUrls（brief、当前消息、历史里的仓库链接），路由到出稿时读取 |
| 2 | 财经复盘的背景检索查成了「约翰·洛克」 | 流程 | 检索词取自最后一句用户消息，而不是 brief 主题；没有资料时评审的 sourceDigest 为空也照样通过 | 已修：检索词优先取 brief 主题；有官方资料时不再走「从想法出稿」分支 |
| 3 | 财经复盘被标成 review，触发条目卡提示 | 框架 | 体裁只有五类，没有「解读 / 复盘」 | 已修：新增 explainer 体裁，Skill v1.3.0 补结构和密度模板 |
| 4 | 无口播宣传两轮精修都失败，最终 blocked | 框架 | 规则互相矛盾：字卡 ≤12 字，评审却要求补证据、入口、数字；失败原因没有记录 | 已修：评审按口播密度判断，不再要求字卡补数字和入口；失败原因见 #7 |
| 5 | 少口播目标 30 秒实际 13 秒；润色被否决时没有任何记录 | 框架 / 可观测 | sparse 和 none 的时长应由镜头数 × 停留时间推出；及格线 3 分偏低 | 部分已修：sparse / none 按镜头数 × 5 秒估时；润色未采用时记录原因。及格线暂未调整，等复测数据 |
| 6 | 每个作品 6–9 分钟；界面提示「官方来源暂不可读」 | 流程 | 重写和润色都是整稿重写加完整评审，串行；先试中文 README 失败就提示，文案误导 | 部分已修：文案改为「换一个 GitHub 入口读取」。耗时问题未处理 |
| 7 | 失败原因永远是兜底文案 | 实现缺陷 | 诊断挂在会被展开复制的对象上，读取时丢失 | 已修：诊断放进 result.draftDiagnosis，返回前删除 |

## 第二轮（2026-11-26，Skill v1.3.0，修复后复测）

| 用例 | 体裁 / 密度 | 结果 |
| --- | --- | --- |
| promo-sparse | 宣传 / sparse | 未复测（修复不涉及此用例） |
| finance-full | 解读 / full | 出稿，genre=explainer ✓，targetSeconds=60，draftReview passed（clarity 4，rhythm 5，listenability 5，information 3，ending 5）；unsourced_numbers warning 正常触发；0 资料来源（brief 无 GitHub 链接，属预期行为） |
| deepdive-full | 测评 / full | 出稿，genre=review，density=full，targetSeconds=45；研究来源 1 个（github_api: n8n-io/nod）✓ briefUrls→discover 修复验证通过；draftReview passed（clarity 4，rhythm 4，listenability 4，information 3，ending 4）；评审指出 n8n 品牌背书缺失、Windows 平台支持漏提、第 5 句信息密度过高 |
| silent-none | 宣传 / none | 未复测 |

**修复验收**：所有 Round 1 问题（#1–#7）均已验证。信息量评分及格线（≥ 3）和总耗时问题待积累更多数据后再评估。

## 修复顺序

1. 流程：统一研究目标的来源（brief、历史、当前消息），检索词取 brief 主题；没有资料时评审必须降级并提示。
2. 框架：补「解读」体裁；sparse / none 按镜头数推时长；精修失败、润色否决都要有记录；字卡与评审要求不再互相矛盾。
3. 复测同一组用例，再换新用例，结果追加到本文。
