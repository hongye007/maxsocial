# 常见失败与修法（`maxsocial-html` v2）

验收（`material_gap` / `motion_gap` / `static_hold`）和渲染报错里反复出现的问题。每次试跑发现新问题都追加到这里。

| 现象 | 原因 | 修法 |
| --- | --- | --- |
| 截图里的字看不清 | 整页缩小放进窗口 | 在场景里裁切推近到具体区域；或换一张更近的截图 |
| 验收报 `material_gap`：口播说"点开/生成"，画面只是静态截图 | 截图只能证明界面存在 | 有录屏或 AI 视频片段就用 `<video data-ms-video>`；没有就改成"位置说明"（局部聚焦 + `MaxSocial.helpers.sketchCircle` / `sketchArrow`），不演虚假操作 |
| 验收报 `material_gap`：示意卡复述口播 | 用空流程卡代替真实画面 | 换成真实截图或无字插图/视频；严禁在画面上打"主题插图/流程示意/无项目素材"角标 |
| 验收报 `static_hold` | 一个镜头 > 3s 没有变化 | 用 `MaxSocial.helpers.sketchUnderline` / `highlighterSweep` / `stampBadge` / `voiceEqualizer` 绑定逐字时间戳触发中段变化，或拆镜头 |
| 渲染报错：时长不一致 | `MaxSocial.createFilm({ duration })` 或 `shots.json` 末尾时间与音频不一致 | 严格读取 `production-input.json` 的 `duration`，确保 `shots.at(-1).end === duration` |
| 渲染报错：找不到素材 | 路径不在 `assets/` 或拼错 | 只用 `production-input.json` 的 `media[].path` |
| 入口检查失败 | 没生成 `index.html` 或未暴露 `window.MAXSOCIAL_PLAYER` | 只改 `index.html`，加载 `./lib/maxsocial-kit.css` 与 `./lib/maxsocial-kit.js` 并调用 `MaxSocial.createFilm({...})` |
| 画面中部失衡、字幕上方大片留白（>240px） | 卡片/文字组件在主窗口里靠顶堆放或高度过小 | 让主体在主舞台安全区内垂直居中，补足卡片尺寸或配视觉证据图，使视觉重心自然衔接字幕区 |

## 常见视觉与对齐缺陷

| 现象 | 原因 | 修法 |
| --- | --- | --- |
| 首帧或切镜后画面泛白、主体尚未出现 | `seek(0)` 或切镜首帧 opacity 过低 | 入场动效（`springAt`）在切镜首帧保持主体 ≥80% 可见，避免空屏或黑屏 |
| 高亮框/手绘圈落在空白区域或压住文字 | 坐标写死未对齐元素 | SVG 路径动画严禁横穿文字框，用相对布局锚定在关键词下方或外侧 |
| 连续 5 个镜头复用同一张静态图 | 素材分配不均 | 同一素材最多连续两个镜头，交替穿插动效排版、手绘矢量、模拟 UI 或动态视频 |
| 字幕出现 1–2 字孤字换行或末尾句号 | 未清理弱标点或未做平衡断行 | 交给 `maxsocial-kit.js` 内置字幕层渲染，严禁再手写第二层字幕卡片叠底 |
