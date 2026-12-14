# 内置制作 Skill 试跑报告

数据目录：`docs/04-quality/motion-skill-trial/2026-11-21/round2`。生成时间：2026-11-21T11:25:48.119Z。指标定义见 `docs/02-domain/maxsocial-motion-skill.md` 第 9 节。

## 汇总

| 指标 | 标准模板 | 内置 Skill（受限模式） | 门槛 |
| --- | --- | --- | --- |
| 尝试次数 | 0 | 6 |  |
| 渲染成功 | 0（—） | 6（100%） | ≥ 95% |
| 首次渲染成功（无需修复） | 0（—） | 3（50%） | ≥ 60% |
| 独立验收通过 | 0（—） | 6（100%） | ≥ 80% |
| 平均验收轮次 | 0 | 1.5 | ≤ 2 |
| 平均验收意见数 | 0 | 0 |  |
| 平均耗时（秒，含写稿与渲染） | 0 | 1086.5 |  |
| 耗时比（Skill / 模板） | — |  | ≤ 4 |

## 门槛判断

| 指标 | 结果 | 判断 |
| --- | --- | --- |
| 首次渲染成功率（无需修复） | 50 | 未达标（< 60%） |
| 渲染成功率 | 100 | 达标（≥ 95%） |
| 独立验收通过率 | 100 | 达标（≥ 80%） |
| 平均验收轮次 | 1.5 | 达标（≤ 2） |
| 平均制作耗时 / 模板路线 | 0 | 达标（≤ 4） |

## 逐样本

| 样本 | 标准模板 | 内置 Skill |
| --- | --- | --- |
| 网站宣传 · 有口播 | — | rendered · skill:maxsocial-motion · passed |
| 网站宣传 · 无口播 | — | rendered · skill:maxsocial-motion · passed |
| 单项功能 · 无口播 | — | rendered · skill:maxsocial-motion · passed |
| 品牌短片 · 无口播 | — | rendered · skill:maxsocial-motion · passed |
| 网站概览 · 有口播 | — | rendered · skill:maxsocial-motion · passed |
| 流程讲解 · 无口播 | — | rendered · skill:maxsocial-motion · passed |

## 人工盲评

待人工填写：把同一份 brief 的两版成片打乱顺序交给评审，记录"更贴合内容"的一版。

## 结论

- 未达门槛的指标对应的失败样本应整理进 `skills/maxsocial-motion/guides/failures.md`，迭代后再跑一轮。
- 本报告的数值只覆盖本次样本；样本量增加后需重新计算。
