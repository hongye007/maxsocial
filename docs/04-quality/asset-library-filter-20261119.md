# 资产库筛选与 Lemo 六项目录验证 — 2026-11-19

本轮在 Fresh Web（55677）验证，API 使用原有 55676；未新增服务端口、未生成作品或发布。

## 调整

- 模板、风格、动效、口播逻辑、图片、视频、音频使用共用 AssetFilterBar；模板用途与口播阶段使用同一分段控件。
- 来源、动效用途/分组、所属项目、排序使用 FilterSelect：输入搜索、滚动、选中标记、方向键/Enter、Escape、点击外部关闭。弹层通过 portal 避免被结果区裁切。
- 筛选统一位于结果之前。空状态不再先于工具栏，也不重复显示参考来源的空状态。去掉与当前分类无关、没有关联资产的 Skill 来源。
- 内置动效用途/分组筛选同步限定内置来源，不把未具备分类映射的外部配方当作匹配项。
- Skill 资产查询采用合适超时与可读重试提示，不把浏览器原始 AbortError 展示给用户。
- Lemo 仅保留 dark-keynote、living-screencast、swiss-motion、iso-infographic、dataviz、news-package；补齐中文名称和用途。Web 与 AI 候选共用规则，原始安装清单与历史固定版本不变。

## 实际验证

- 模板页选择 Lemo，再搜 dark，结果缩到一项；重置恢复来源、用途和关键词。
- 来源弹层搜索 lemo，选择 Lemo，模板页与风格页均显示六项；DOM 中的六个名称与批准目录一致。
- 选择“工作区自建”只显示一处空状态，无 signal is aborted without reason 提示。
- 动效选择“定位操作”后来源变为 MaxSocial 内置，再搜“局部”，仅显示“局部聚焦”；原有两组独立筛选控件已合并。
- 口播搜索不存在的词，显示 0 项和可操作的空状态；重置正常。
- 图片、视频、音频均采用项目/排序/搜索工具栏。通过方向键与 Enter 将排序从最近入库改为文件名称，切换媒体分类后状态仍正确。
- 来源输入 Escape 后弹层关闭，焦点回到触发按钮。媒体栏正常宽度下三类控件对齐；窄一些的模板内容区按组换行。
- Lemo 卡片使用上游真实封面图，未播放时避免纯黑预览。

## 工程检查

- shared / API / Web 构建与类型检查通过。
- 相关 Web 文件 ESLint 通过；git diff --check 通过。
- API Skill package tests 包含六项候选、其他 Skill 不受影响、原始清单摘要不变等断言，通过。
- Web asset-filter 组合筛选测试通过。

截图：tmp/asset-library-proof/lemo-six-20261119.jpg、source-dropdown-20261119.jpg、media-toolbar-20261119.jpg。
