# 连续编排与动效原语（`choreography.tsx` v2）

所有原语均从 `./lib/components`（或 `./lib/choreography`）导出，**纯帧确定性计算（零 `requestAnimationFrame`、零外部依赖）**，配色与缓动自动跟随 `theme.json`。

## 1. 原语速查

| 原语 | 借鉴来源 | 解决什么问题 | 典型用法 |
| --- | --- | --- | --- |
| `useTimeline()` / `createTimeline()` / `staggerDelay()` | Motion Canvas + Anime.js | 消除手写 `frame - startFrame`，统一四段式节奏与错峰入场 | `const tl = useTimeline(); tl.stagger(i, n, 0.2, 0.08, 0.36, 'center')` |
| `EASE` / `tweenAt()` | Shifty | 无状态按秒求值的确定性缓动曲线 | `tweenAt(tl.seconds, 1.0, 1.5, 0, 1, 'expoOut')` |
| `SmoothCameraRig` / `waypointFromTarget()` | Ola + Catmull-Rom | 同一画布 A → B → C 速度连续运镜；传 `target` 矩形框自动居中、算安全缩放与防露白 | `waypoints={[{ at: 0, zoom: 1 }, { at: 1.0, target }]}` |
| `SpatialStage` / `ParallaxLayer` | Lume（CSS3D） | 声明式 2.5D 空间透视与多景深视差层（零 WebGL 开销） | `keynote` / `showcase` / `feature` 的演示窗与主视觉 |
| `LayoutMorph` / `SceneTransition` / `KineticMaskReveal` | Motion（FLIP） | 跨位置/尺寸/圆角平滑变形、遮罩转场（`wipe-up`/`curtain`/`iris`）与标题揭幕 | 概览卡片展开聚焦、章节顺滑衔接 |
| `MorphTransform` / `ShapeMorph` | Manim | 旧概念平滑演化为新状态 + 真点对点 SVG 几何形变（`circle`/`hexagon`/`star`/`arrow-right`） | 新旧方案对比、架构演进、概念跃迁 |
| `StrokeDraw` / `VectorAccent` | Anime.js + Lottie 思想 | SVG `stroke-dashoffset` 变速描边与 8 种主题联动矢量微动效（`check`/`pulse`/`arrow`/`circle`/`sparkle`/`underline`/`brackets`/`wave`） | 手绘圈注、动态箭头、角标框、勾选落印、声波脉冲 |
| `LottieAccent` / `recolorLottie()` | `@remotion/lottie` + `lottie-web` | 8 种帧同步 Bodymovin 矢量微动效（`check-seal`/`burst`/`beacon`/`sparkle-cluster`/`ring-progress`/`orbit`/`arrow-flow`/`equalizer`），运行时自动映射到 `theme.json` 配色 | 庆祝放射、双波雷达、进度环、双轨旋转、声波均衡器 |

## 2. 硬性编排与对齐原则

1. **多点运镜必须传 `target` 框**：禁止盲猜 `x / y / zoom`，用 `target: { left, top, width, height }` 让相机自动计算居中与安全缩放并防露白；高亮框与 `VectorAccent` 必须放在缩放内容层内部、用百分比坐标锁死。
2. **首帧即清晰**：`tl.phase(0)`、`SpatialStage(at={0})`、`KineticMaskReveal(at={0})` 已内置首帧保底可见度，严禁把镜头开场做成全黑/全透明淡入。
3. **一个镜头只用 1 个主手法**：不要把 `SpatialStage` + `LayoutMorph` + `MorphTransform` 全部叠在同一帧里造成视觉噪音。
4. **矢量微动效跟随主题**：`StrokeDraw`、`ShapeMorph`、`VectorAccent` 默认读取 `theme.color.accent`，不要传字面量色值。
