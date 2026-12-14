# MaxSocial HTML Runtime v2 (`maxsocial-kit.js`) 创作指南

`maxsocial-html` 是 MaxSocial 的默认纯 MIT 视频引擎（零 `npm install`、0.3 秒出静帧、原生硬件编码）。

## 1. 标准 6 层舞台 + 4 层混合视觉原则（禁止手写播放器/字幕/缓动）
项目目录已自动注入 `./lib/maxsocial-kit.css`、`./lib/maxsocial-kit.js` 与 `theme.json`。
核心分工：**AI 负责画代码画不出来的鲜活表演与无字手绘剧情，代码负责零乱码中文排版 + 物理弹簧 + 逐字精准卡点**。

`index.html` 直接引入它们并调用 `MaxSocial.createFilm({...})`：
- **MediaLayer**：满屏无字 AI 插图或真实 `<video data-ms-video src="assets/...">`（`maxsocial-kit.js` 会在 `seek(t)` 时自动确定性同步每一帧，零黑帧）；**严禁对静态底图做无目的整图缓慢缩放（假动态）**。
- **CameraLayer**：2.5D 透视运镜 + `slide` / `zoom` 空间转场，告别生硬硬切。
- **VisualLayer**：每镜必须有真实状态演进，优先组合 `MaxSocial.helpers` 内置高级原语，禁止前 0.4 秒入场后冻结 2.6 秒：
  - `helpers.sketchUnderline(p, { width, color, strokeWidth })`：手绘波浪下划线
  - `helpers.sketchCross(p, { size, color })`：两笔手绘红叉（排除法/否定拍）
  - `helpers.sketchCircle(p, { width, height, color })`：手绘椭圆圈选高亮
  - `helpers.sketchArrow(p, { width, height, color })`：手绘弯箭头（对比/超车/路径转折）
  - `helpers.highlighterSweep(text, p, { bgColor })`：荧光笔横扫高亮（不遮挡文字）
  - `helpers.stampBadge(text, local, { delay, color, rotate })` + `helpers.cameraShake(local, delay, intensity)`：物理弹簧盖章 + 镜头微震
  - `helpers.sparkleBurst(local, delay, { size })`：情绪峰值矢量粒子爆裂
  - `helpers.voiceEqualizer(t, voiceEnvelope, { barCount, color, height })`：由 `production-input.json` 的真实 30fps `voiceEnvelope` 驱动的实时人声均衡器
  - `helpers.wordTime(timing, script, keyword)`：从逐字时间戳精确定位关键词出现秒数，实现字到画到、音画零误差卡点
- **StepHudLayer**：通过 `stepTabs: [{ code: '01', label: '价格锚点' }, ...]` 自动渲染顶部进度条与零延迟步骤胶囊。
- **PresenterLayer**：支持 `presenter: { mode: 'none' | 'cartoon-ip' | 'video-loop' | 'digital-human', clips?: { idle, wave, shrug, ... }, videoSrc?, name?, position? }`，在 `video-loop` 模式下按 `scene.presenterEmotion` 切换循环动态人像片段并确定性逐帧同步。
- **CaptionLayer**：内置去句尾弱标点 + `text-wrap: balance` 抗孤字断行 + 安全区硬锁。

## 2. 逐字精准 SFX 绑定（`shots.json`）
在 `shots.json` 的每个镜头中，可以按 `wordTime` 找到的关键词秒数写入可选字段：
`sfx: [{ at: 2.55, cue: "boom" }, { at: 4.10, cue: "pen" }]`（支持 `pen | pop | boom | chime | tick | whoosh | riser`），Runtime 混音阶段会以最高优先级精准对齐到该帧，并配合人声母带与侧链自动避让 BGM 统一校准响度。

## 3. 视觉洁癖与自检红线
- 严禁在画面上打印「主题插图」「概念插图」「流程示意」「无项目素材」等内部标签；
- SVG 手绘线条、红叉、箭头不得横穿遮挡正文文字框；
- `seek(0)` 首帧必须立即清晰可读，不得出现空屏或过低不透明度；
- 写完 `index.html`、`shots.json`、`design.md` 后交由 Runtime 逐帧渲染、提取 Contact Sheet 并执行独立审片与返工闭环。
