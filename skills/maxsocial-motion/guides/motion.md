# 动效（6 大类 · 41 种 · 样式无关 · 横竖屏通用）

动效只负责**「怎么动与表达什么」**，样式（`theme.json`）负责**「长什么样」**。
所有动效运行时自动读取当前样式的配色、圆角、字体与阻尼性格（`theme.motion`），**严禁在动效里写死颜色、字体或固定皮肤**。

## 6 大功能分类

| 分类 | 代表动效 | 适用场景 |
| --- | --- | --- |
| 聚焦与引导（`focus`） | `focus-region`、`guide-to-target`、`handdraw-circle`、`handdraw-underline`、`loupe-magnify`、`callout-pin` | 定位控件、圈注数字、局部放大、说明书编号引线 |
| 文字与金句（`typography`） | `text-highlight-sweep`、`kinetic-title-stack`、`quote-unveil`、`keyword-stamp`、`typewriter-cursor` | 原文划读、开场大字钩子、金句揭幕、观点落印、命令键入 |
| 数据与图表（`data`） | `number-lock`、`line-chart`、`bar-race-compare`、`metric-ring`、`milestone-timeline` | 核验数字锁定、折线趋势、对比柱图、占比环、里程碑轴 |
| 流程与结构（`process`） | `step-relay`、`branch-return`、`object-relay`、`category-map`、`checklist-tick`、`deck-fan-overview`、`card-strip-sweep` | 多步交接、审批分支、对象流转、分类拓扑、清单勾选、盘点扇形发牌开场、三联编号进度卡 |
| 对比与状态（`compare`） | `before-after`、`paired-compare`、`state-change`、`reveal-result`、`pros-cons-split` | 同位拉幕、双栏同步、真实状态跃迁、交付结果、正反取舍 |
| 镜头与转场（`camera`） | `camera-handoff`、`depth-push`、`pip-dock`、`wipe-transition` | 镜头跟拍、电影级缓推、画中画佐证、顺滑遮罩转场 |

## 编排规则

- **样式与动效正交**：只输出语义 ID（`asset`）、口播锚点（`at`/`until`）与归一化目标框（`target`/`nextTarget`），颜色与弹性曲线自动跟随 `theme.json`。
- **四段式节奏**：起势 → 变速主运动 → 稳定留读 → 柔和退场；留读期绝不循环抖动或反复缩放。
- **挂在口播时间点上**：口播说到哪，动效出现在哪；同一镜头最多两个动效。
- **不造假**：`number-lock` / `line-chart` / `metric-ring` 只显示真实可核验数值；`state-change` / `before-after` 必须对应真实证据。
- **关系不混用**：并列选项用 `category-map` 或 `pros-cons-split`，不要强行画成先后流程 `step-relay`。
- **有动效的镜头整图显示、不推近**，保证动效坐标准确（`MotionShot` 已处理）。
- **连续编排与微动效原语**：需要多点连续运镜、FLIP 布局展开、同源演化、2.5D 空间景深或 SVG 路径描边时，优先复用 `./lib/choreography` 中的确定性原语（详见 `guides/choreography.md`），严禁手写 `requestAnimationFrame` 或生硬分段跳切。
