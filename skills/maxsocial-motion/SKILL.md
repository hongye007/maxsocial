---
name: maxsocial-motion
description: MaxSocial's built-in HTML5/Canvas2D/WebGL production Skill. Authors 16:9 and 9:16 high-taste editorial films, kinetic typography, tactile documentary worlds, and Three.js PBR 3D scenes driven by verified media, timed captions, and maxsocial-kit runtime.
---

# MaxSocial Motion (`maxsocial-html`)

编导 Skill（`$video-direction`）已经决定了"说什么"：体裁、承诺、口播或画面文字、每段的镜头意图。本 Skill 只决定"怎么呈现"：用 **纯 MIT 零依赖 HTML5 + Canvas2D + Three.js WebGL PBR 引擎（`maxsocial-html`）** 编排每个镜头、视觉载体、动效与节奏。

## 输入（都是锁定的，不能改）

`production-input.json`：

- `narration` / `captions` / `timing`：已确认的口播（或画面文字）及逐字时间。镜头必须按这里的时间切。
- `visual`：每段对应的镜头意图，写的是"观众看到什么在发生"。
- `media`：已核验的真实素材，路径都在 `assets/`，附 SHA-256 与说明。
- `style`：用户已确认的样式说明。
- `theme.json`（工程根目录）：已确认的主题。
- `voice`：`narrated` 或 `none`。`none` 时字幕就是观众要读的文字，不得被遮挡。
- `mode`：`open`（默认，自由创作定制场景与 3D/Canvas 动效）或 `constrained`。

## 必须遵守

1. **只用 `maxsocial-html` 引擎产出**：入口为 `index.html`，加载 `./lib/maxsocial-kit.css` 与 `./lib/maxsocial-kit.js`，通过 `MaxSocial.createFilm({...})` 注册并暴露确定性时间跳转 `window.MAXSOCIAL_PLAYER.seek(t)`。
2. **严格遵守反土味红线**：严禁深蓝底 + 大红胶囊标签 + 亮黄大字 + 白色阴影卡片 + Bootstrap 进度条的“网页后台 / 地方台新闻 PPT”模板。详阅 `guides/high-taste-craft-guide.md`。
3. **禁止无意义静态图慢放大**：不要用整图 Ken Burns 伪装动效；每个镜头必须有真实视频播放、局部焦点特写、物理级 Canvas2D/SVG 动效、连续空间运镜或 Three.js WebGL PBR 3D 演绎。
4. **只用项目内素材**：`assets/` 里的文件（含工作区自动生成的原画插图、纪实素材或用户素材）。不下载、不引用远程 URL。
5. **时间对齐与首帧清晰**：每个镜头的 `start/end` 来自 `captions` 边界，覆盖全片音频；`seek(0)` 首帧必须立即清晰可读，不能黑屏或空白。
6. **不自己渲染最终 MP4**：写完 `index.html`、`shots.json`、`design.md` 即可，Runtime 负责无头浏览器逐帧拍摄、FFmpeg 压制、人声母带与连续配乐混音，并将质检反馈返回修改。

## 产出

- `index.html`：支持 1080×1920（竖屏 9:16）或 1920×1080（横屏 16:9），30 fps，通过 `window.MAXSOCIAL_PLAYER.seek(t)` 逐帧确定性渲染。
- `shots.json`：`{shots:[{id,start,end,description,assets:["assets/x.jpg"],motion}]}`，连续覆盖全片。
- `design.md`：每个镜头的视觉范式、素材裁切、3D/Canvas 动效机制与口播挂点理由。

## 怎么做（按需路由阅读）

| 指南 | 触发条件 / 解决的问题 |
| --- | --- |
| `guides/html-runtime-guide.md` | **必读**：纯 MIT 6 层舞台引擎（`./lib/maxsocial-kit.css` + `./lib/maxsocial-kit.js` + `MaxSocial.createFilm`）、零假放大与连续语义动效规范、3 模式出镜层、`?clean_plate=1` 干净底片与步骤 HUD |
| `guides/high-taste-craft-guide.md` | **必读**：反土味红线与 4 套经审片验证的高级视觉范式（A24 电影视觉诗 / 瑞士极简动态排版 / 暗房一镜到底纪实桌 / Three.js PBR 3D） |
| `guides/cinematic-miniature-guide.md` | **电影级微缩 3D / 奇观镜头必读**：`full_film`（整片微缩电影）与 `broll_insert`（6–15s 无字 3D 底片 B-roll 嵌入 `maxsocial-html`）双模式规范、远景藏拙与物理空间光纪律 |
| `guides/kinetic-editorial-guide.md` | **高级画廊视觉与动效必读**：4 角色字符级 3–5 秒节拍架构、暖画廊去霓虹配色、12+ 种 3D/Canvas2D 动效原语与满画幅人像呼吸切镜 |
| `guides/interactive-ui-primitives.md` | **软件/产品/交互演示必读**：高仿真键盘、终端、语音波形、UI 演示动画原语 |
| `guides/layout.md` | **必读**：9:16 竖屏与 16:9 横屏安全区、裁切、信息密度 |
| `guides/motion.md` | **按需**：推近、高亮、语义动效各自适用场景与持续时长 |
| `guides/tracks/*.md` | **按题材只读 1 份**：`product-tour.md`、`data-story.md`、`opinion-poster.md`、`brand-editorial.md` |
| `guides/typography.md` | **按需**：中文衬线/无衬线字号层级与防孤字断行 |
| `guides/pacing.md` | **按需**：按时间戳编排与呼吸停顿 |
| `guides/failures.md` | **返工必读**：验收常见失败与修法 |
