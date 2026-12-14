# 题材子指南 · 产品与软件导览（`manual` / `showcase`）

适用：SaaS 产品演示、官网介绍、开源项目推荐、功能操作教程。

- **多点聚焦优先 `SmoothCameraRig`（传 `target` 矩形框）**：一张界面讲 2–3 个区域时，用 `waypointFromTarget` 或 `waypoints: [{ at, target }]`，禁止手猜 `x / y / zoom`，也禁止拆成 3 个生硬跳切。
- **高亮框必须放进内容层内部**：标注框、`VectorAccent kind="brackets" | "pulse" | "arrow"` 使用归一化百分比坐标挂在缩放层内部，确保与按钮/卡片像素级锁死。
- **窗口呈现**：真实界面优先配 `DeviceMockup` 或 `SpatialStage`（轻微 2.5D 景深，倾角 ≤ 6°），不要把整页缩成看不清的小图。
- **状态变化必须有前后证据**：讲“从 A 变成 B”时，用 `MorphTransform` 或真实前后截图配合 `state-change`，不伪造界面状态。
