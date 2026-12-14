# 观点类口播短视频（三模式架构与素材剪辑）

本文档记录 MaxSocial 观点类口播短视频的统一设计、三种呈现模式、真实 B-roll 检索混剪能力与验收基线。

## 1. 核心原则：观点层与呈现层解耦

所有观点类短视频共用同一条 `ContentProject` 主线与上游编导质检，仅在下游执行层按 `presentationMode` 分叉：

- **共用上游**：`genre: 'opinion'`、`throughline: 'thesis'`（必须有单一明确主张）、`beats[].visualSlot`（`speaker_primary` / `visual_insert`），经 `reviewVideoDraft` 确定性硬规则拦截（钩子长度、单句可读性、专有名词密度、结尾套话等）。
- **三种呈现模式**（定义于 `packages/shared/src/video-direction.ts` 与 `packages/shared/src/creation-templates.ts`）：
  1. **`faceless-tts`（无人出镜 + TTS）**：默认采用 `kinetic-bold` 先锋海报基调，支持自动检索商用真实视频/摄影 B-roll（80% 动态实拍剪辑 + 20% 巨型数字/对比重音卡）。
  2. **`avatar-tts`（数字人出镜 + TTS）**：默认采用 `night-keynote` 深空剧场基调，整轨连续配音，按 `visualSlot` 交替全屏出镜（`presenter_full`）与 42/58 全宽上下分屏（`presenter_pip`）/ 指标卡，避免站桩疲劳。
  3. **`human-on-camera`（真人出镜 + 气口精剪）**：默认采用 `warm-editorial` 画报特刊基调，先输出带重音/停顿标注的提词拍摄清单（`buildTeleprompterCueSheet`），实拍回传后接入 `talking-head-rough-cut.ts` 自动剔除口癖、重录废条与长静音，再做跳切景别微推近（`1.00 ↔ 1.07`）与字幕/对比卡包装。

## 2. 视觉与布局规范（`html-scene-kit.ts`）

- 禁止在 9:16 竖屏中堆砌“圆角白卡片 / 软阴影网页弹窗 / 开发感调试 HUD”。
- **全幅出血排版**：`chapter_card`、`kinetic_quote`、`metric_punch` 直接在舞台全幅排布大号粗体、粗细线编号条目与删除线对比结构。
- **人像全屏（`presenter_full`）**：顶部安全区采用无框电影眉标大字，底部采用居中无框高对比电影字幕（关键词高亮），不遮挡人脸与肩部。
- **全宽上下分屏（`presenter_pip`）**：42% 上半屏全宽人像 + 主题色分界线 + 58% 下半屏杂志对比排版，消除小窗悬浮割裂感。
- **真实素材快剪（`broll_montage`）**：支持单拍内多段真实 MP4 视频 / 摄影图自动快切（每 ~2.3 秒一镜）、4 向 Ken Burns 运镜、统一电影调色滤镜与上下暗角。

## 3. 真实 B-roll 检索与版权溯源（`broll-media-search.ts`）

- 检索优先级：`Pexels`（配置 `PEXELS_API_KEY` 时）→ `Mixkit`（免 Key 免费商用高清实拍 MP4）→ `Openverse`（免 Key 商用 CC0/CC-BY 现代摄影）→ `Wikimedia Commons`。
- 自动过滤旧报纸/图标/截图等非实拍图、同片去重、落盘校验字节与 SHA-256，并输出完整 `broll-manifest.json` 保留来源、作者与授权协议。

## 4. Runtime 执行入口

- 管线实现：`apps/runtime-cli/src/opinion-video-pipeline.ts`（`produceOpinionVideo`）
- 任务执行器：`apps/runtime-cli/src/html-player-executor.ts`（`executeOpinionProductionTask`），由 `apps/runtime-cli/src/runtime-executor.ts` 在 `task.kind === 'render' && task.input.opinionProduction` 时路由执行。
- 声音包装：全部模式统一经由 `video-sound-design.ts` 完成广播级人声母带、侧链闪避 BGM、结构事件音效与 `-16 LUFS` 响度标准化。
