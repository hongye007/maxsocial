# Cinematic Miniature Realism（电影级写实微缩 3D 奇观镜头指南）

本指南沉淀 MaxSocial 的第二条旗舰视觉赛道：**「电影级写实微缩 3D」**。全部剪辑、排版、信息卡、字幕与音频母带统一由 MaxSocial 自研 **`maxsocial-html`（`maxsocial-kit.js`）** 承接，不依赖 Remotion 或 HyperFrames。

---

## 1. 两种原生使用模式（按选题选择）

| 模式 | 适用场景 | 编排方式 |
| --- | --- | --- |
| **`full_film`（整片微缩电影）** | 深度认知、科技人文、时代隐喻、品牌视觉诗 | 全片由连续的 3D 微缩世界长镜头串联（每镜 7–24 秒，保持耐心运镜与空间因果），`maxsocial-html` 仅叠加克制的底部字幕、极简章节标识与音频母带，并支持 `?clean_plate=1` 一键输出无字幕干净底片。 |
| **`broll_insert`（高光底片 B-roll 嵌入）** | 热点科普、观点快评、产品/趋势深度拆解 | 仅为全片 1–3 个情绪最高点或抽象隐喻拍（如“价值贬值 / 人类成为旁观者 / 机会分岔”）生成 6–15 秒**全关键帧（`ffmpeg -g 1`）无字 3D 电影片段**（`assets/cinema-*.mp4`），作为底层 `<video data-ms-video>` B-roll 铺进 `maxsocial-html`，前景叠加半透明玻璃信息卡、观点红卡、关键词金色高亮与手绘原语。 |

---

## 2. 六条物理级审美铁律（告别廉价 CG / 网页塑料味）

1. **有方向的空间光（透亮感来源）**：禁止全屏均匀平光。必须有明确主光源方向（如斜射晨光穿透玻璃穹顶、雨夜灯束穿过薄雾），让观众看见光线从哪来、穿过什么、落在哪。
2. **大面积克制 + 极小面积集中高光**：85%+ 画面保持冷青、深蓝灰、石板灰或暖雾白克制基调，只把暖金、焊花橙、朱红留给唯一核心视觉焦点（占比 `< 8%`），敢于让暗部沉下去。
3. **人物主动藏拙（5%–15% 尺度纪律）**：程序化 3D 绝不拍正脸、眼睛、手指特写。人物一律采用**远景小比例（5%–15%）、背影、逆光剪影或隔着玻璃幕墙**，用宏大精密的建筑/机械环境建立压倒性的真实感与孤独感。
4. **持续运转的活世界**：禁止“静态底图 + 前景孤立动效”的割裂感。画面中必须存在相互关联的连续运动——机械臂焊光实时照亮地面反光、列车驶过湖面带起动态倒影、近景钢柱随摄影机推进自然掠过产生视差。
5. **混合远景管线**：远景山脉/海港/城市天际线用 Atomflow 生成无字电影级环境贴图，前中景建筑、玻璃、机械、轨道、水面由程序化 3D（macOS Apple Silicon 优先原生 **C++20 + Metal** 4K 超采样缩 1080p，跨平台回退 **Three.js WebGL PBR**）实时计算。
6. **单镜头先试渲、再拼整片**：高光奇观镜头先通过 `startSec / endSec` 局部渲染或 6–12 帧 Contact Sheet 检查穿帮、人物比例、倒影闪烁与字幕避让，达标后再合入全片。

---

## 3. 在 `maxsocial-html` 中的标准接入方式

```html
<!-- broll_insert 模式：将全关键帧 3D 电影片段作为底层 B-roll，前景叠加克制玻璃信息卡 -->
<div style="position:relative;width:100%;height:100%;overflow:hidden;">
  <video data-ms-video src="assets/cinema-observer.mp4" muted playsinline
         style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;"></video>
  <!-- 极轻暗角保护边缘信息可读，绝不糊掉画面透亮感 -->
  <div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 45%, transparent 48%, rgba(6,10,16,0.42) 100%);"></div>
  <!-- 前景信息卡（高潮情绪瞬间可主动撤掉，留出呼吸空间） -->
</div>
```

- 同一份 `index.html` 在正常渲染时输出带字幕/信息层的 `成片待审.mp4`，附加 `?clean_plate=1` 时自动隐藏进度条、HUD 与字幕，同步输出 `无字幕干净底片.mp4`。
