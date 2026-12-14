# 动画引擎系统升级方案（Motion Engine v2 → `maxsocial-html` v2）

> **当前状态（2026-12 更新）**：原基于 Remotion 的 `template/src/lib/*.tsx`、`@remotion/lottie` 与旧引擎已于提交 `8920d5e` 移除。当前主力引擎已升级为纯 MIT 零依赖的 **`maxsocial-html` v2**（`html-player-adapter.ts` / `html-scene-kit.ts` / `maxsocial-kit.js`，6 层舞台 + 3 模式 `PresenterLayer` + `StepProgressHud` + Canvas2D / Three.js WebGL PBR 3D + Playwright 2s 巡检门禁），详见 `skills/maxsocial-motion/SKILL.md`。下文保留 v2 确定性原语、对齐四道防线与生态吸收矩阵的设计原则。

状态：v2 核心原语、默认组件下沉与题材路由已完成并锁定（2026-11-28），并于 2026-12 完成去 Remotion 化切换至 `maxsocial-html` v2。本文档沉淀 MaxSocial 吸收开源动效生态精华的长期架构、对齐保障机制与分期演进路线。

## 1. 升级目标

让 MaxSocial 制作 Skill（`maxsocial-motion`）从“静态卡片 + 单向推镜”升级为具备**连续运镜、布局变形、矢量形变、2.5D 景深与主题联动微动效**的商业级动态设计系统，同时严格守住三条工程护栏：

1. **全帧确定性**：所有动效必须由 `frame / fps` 纯函数求值，严禁依赖 `requestAnimationFrame` 等实时时钟。
2. **样式与动效正交**：新增原语全部读取 `theme.json`（配色、圆角、阴影、字体、阻尼），一套实现自动覆盖全部 8 套主题。
3. **零冗余依赖与高成功率**：通过黑盒原语 + 默认组件下沉 + Skill 题材路由，在不增加制作 Agent 复杂度与编译失败率的前提下提升画面质感。

## 2. 开源生态吸收矩阵

| 层级 | 借鉴来源 | 吸收机制 | 系统落点 |
| --- | --- | --- | --- |
| 确定性缓动 | `jeremyckahn/shifty` | 无状态按秒求值缓动库（`EASE`、`tweenAt`） | `template/src/lib/choreography.tsx` |
| 时间轴与错峰 | `motion-canvas`、`juliangarnier/anime` | 四段式节奏（`createTimeline`/`useTimeline`）与中心/两端错峰（`staggerDelay`） | `choreography.tsx` + `KeywordCards`/`Split` |
| 连续多点运镜 | `franciscop/ola` + Catmull-Rom | 速度连续多航点轨迹 + `target` 矩形自动居中、安全缩放与边缘防露白 | `SmoothCameraRig` + `CameraShot` 自动升级 |
| 布局共享过渡 | `motiondivision/motion` | 帧驱动 FLIP 边界框平滑变形（`LayoutMorph`）与场景遮罩转场（`SceneTransition`） | `choreography.tsx` |
| 矢量形变与描边 | `ManimCommunity/manim`、`anime` | 概念演化（`MorphTransform`）、多边形/路径点重采样形变（`ShapeMorph`）、SVG 变速描边（`StrokeDraw`） | `choreography.tsx` |
| 2.5D 空间舞台 | `lume/lume` | 声明式 CSS3D 透视舞台（`SpatialStage`）与多景深视差层（`ParallaxLayer`） | `choreography.tsx` |
| 微动效资产思想 | `airbnb/lottie-web` | 主题联动矢量微动效（`VectorAccent` 8 种内置资产；二期可按需引入 `@remotion/lottie`） | `choreography.tsx` |
| Skill 路由架构 | `remotion-dev/skills` | 总入口路由表 + 4 份题材专项子指南（`guides/tracks/*.md`），按需加载上下文 | `skills/maxsocial-motion/SKILL.md` |

明确不引入：`blender`、`godot`、`Babylon.js`（重环境/高渲染成本）、`two.js`/`konva`（Canvas 退化丧失中文排版与主题体系）、`CreateJS/TweenJS`（设计过时）。

## 3. 多点运镜对齐保障（四道防线）

1. **矩形框自动反算**：`SmoothCameraRig` 直接接受归一化 `target: { left, top, width, height }`，自动计算中心点 `(left + width/2, top + height/2)` 与安全缩放比 `zoom = clamp(min(0.76 / width, 0.72 / height), 1.0, maxZoom)`，防止放大过头裁切目标。
2. **精确居中与防露白钳制**：使用 `rawTx = (0.5 - x) * width * zoom`，并严格钳制在 `[-(zoom - 1) * width / 2, +(zoom - 1) * width / 2]`，确保缩放画布四边永不拉入视口内部露白。
3. **同源坐标系绑定**：所有高亮框、`VectorAccent` 和 `StrokeDraw` 均渲染在被缩放的内容层内部并使用归一化百分比坐标，与真实界面元素像素级锁死。
4. **生产坐标与抽帧验收**：坐标来自录屏 DOM 采集或规划器视觉定位（不靠制作 Agent 盲猜），并在每个 `waypoint.at` 停稳时刻抽帧核验无裁切、无字幕遮挡。

## 4. 分期路线

- **Phase 1（已完成）**：`choreography.tsx` v2（含 `target` 自动对齐、`ShapeMorph`、`SceneTransition`、`ParallaxLayer`、`KineticMaskReveal`、8 种 `VectorAccent`）、默认组件（`CameraShot` / `KeywordCards` / `Split`）自动升级、Skill 题材子指南路由化、哈希重锁与测试通过。
- **Phase 2（已完成）**：已接入 `@remotion/lottie` + `lottie-web`（[lottie-accents.tsx](file:///Users/admin/Documents/SourceHub/CommonHub/MaxSocial/skills/maxsocial-motion/template/src/lib/lottie-accents.tsx) 内置 8 种主题可换色 Bodymovin 矢量微动效，运行时自动映射 `theme.json`）与 `gifenc` 轻量化 GIF 预览管线（[render-gif-preview.mjs](file:///Users/admin/Documents/SourceHub/CommonHub/MaxSocial/scripts/render-gif-preview.mjs)）。
- **Phase 3（按需）**：受控 `@remotion/three` 2–3 个黑盒 3D 展示组件（仅 `keynote`/`showcase` 高端场景启用）。
- **Phase 4（持续飞轮）**：通过 `scripts/motion-skill-trial.mjs` 回归验收，定期把开放模式高分镜头沉淀回受限组件库。
