---
name: image-post
description: "Image posts for social platforms: a single lead image with copy, or a 4–6 slide carousel. Keeps one fact pack, checks sources and readability, and does not publish."
---

# 图文创作

制作单图配文和多页轮播。视频脚本由 `$video-direction` 负责，成片制作由 `$maxsocial-motion` 负责。图片生成使用运行环境提供的出图能力，本 Skill 不实现模型调用。

## Mode routing

| 用户目标 | 路由 | 读取 |
|---|---|---|
| 一张主图 + 中文配文 | `single-image` | [single-image.md](references/modes/single-image.md) |
| 4–6 页轮播、项目更新、流程或对比 | `carousel` | [carousel.md](references/modes/carousel.md) |

默认选择：一张图能承载判断时用 `single-image`；需要流程、对比、多条证据或素材展示时用 `carousel`。

## Shared fact and evidence rules

- 先建立 `facts.json`、`sources.md` 和查询日期；动态数据不得跨日期或统计口径混用。
- 产品 UI、官网和运行结果必须是真实截图；AI 生成图只能作为主视觉、概念视觉或明确标注的生成结果。
- 代码 License 与图片/自建素材使用条款分开核验；涉及 API、模型费用或部署门槛时必须说明。
- 状态使用 `draft`、`素材完成`、`待发布`、`已发布`；成图不等于已发布。

## Shared output

按模式保留编号图片或单图、预览图、`post.md`/`发布文案.md`、`facts.json`、`sources.md`、`image-source.json`、可编辑源和 `QA.md`（适用时）。默认只生成草稿和素材包，不上传、不发布。

## Permission boundary

创建帖子、上传文件、登录账号或公开发布需要用户对具体平台和内容的明确授权。发布由 MaxSocial 的发布流程处理，本 Skill 不执行。
