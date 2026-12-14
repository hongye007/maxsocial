# 截图动效模板与声音包装

本文记录两项制作层能力：`product-capture-promo`（截图动效）Remotion 模板，以及 Runtime 在渲染后统一执行的声音包装。

> **引擎迁移说明（2026-12）**：旧 Remotion 模板与引擎已于 `8920d5e` 移除，当前视频制作已统一至 `maxsocial-html` v2（`html-player`）引擎；本页中的声音包装、确定性审片规则与操作录屏能力仍持续生效，对应 Runtime 文件已重命名为 `video-timeline.ts`、`video-sound-design.ts`、`video-editorial-rules.ts`。

## 截图动效模板 `product-capture-promo`（历史 Remotion 模板，已由 `maxsocial-html` v2 承接）

| 项 | 内容 |
| --- | --- |
| 用途 | 竖屏产品宣传：真实界面截图配镜头推近、区域高亮和关键词卡，承接编导草稿里的 `capture-motion` 路线 |
| 源码 | `templates/remotion/product-capture-promo/`（`src/design.tsx` 为版式，`src/kit.tsx` 沿用模板运行时） |
| 清单 | `apps/web/public/template-samples/product-capture-promo.json`（色板取自产品浅色主题 token） |
| 画布 | 1080 × 1920，30 fps，Remotion 4.0.539 |
| 版式 | `cards`（开场图集或关键词卡）、`single`（截图镜头推近 + 高亮）、`split`（上下对照）、`steps`（同 single） |
| 动效 | 0.2.0 起接入语义动效包 `semantic-motion` 2.0.0（与漫画式、浅蓝工程榜单相同的源码和哈希）。章节带 `motions` / `motionDiagram` / `motionGraphic` / `motionRelay` 时，整张截图完整显示（不做镜头推近，保证动效坐标准确），由动效组件按口播时间绘制；没有动效时仍走镜头推近 + 高亮。0.1.0 保留用于复现旧制作。 |
| 发布 | `node scripts/pack-product-capture-template.mjs [--sample]` 生成确定性 zip 并打印 SHA-256；`--sample` 同时渲染样片和封面 |
| 登记 | `packages/shared/src/remotion-production.ts` 中的 `remotionTemplates['product-capture-promo']`（版本与哈希锁定） |

章节编排沿用 `video-timeline.ts`（原 `remotion-timeline.ts`）的通用路径，不需要模板专用逻辑。`single` 版式读取章节 `highlights[].target`（归一化坐标）作为镜头焦点和高亮框；没有目标时推向画面上部中央。字幕放在距底部 330px 处，避开竖屏平台底部操作区。

修改模板后：更新清单 `version` → 运行打包脚本 → 把新文件名和哈希写入 shared 登记 → 保留旧版本条目以便历史项目复现。

## 声音包装

渲染完成后，Runtime 对成片做一次混音（`apps/runtime-cli/src/video-sound-design.ts`），所有模板通用。

| 层 | 做法 |
| --- | --- |
| 背景音 | ffmpeg 合成的四和弦铺底（每 4 秒一个和弦，和弦边界音量为零，循环无爆音），以配音为侧链做闪避，说话时约低于人声 23 dB |
| 音效 | 合成的 `whoosh / tick / pop / pen / chime`，按结构事件挂载：切镜（提前 0.12 秒）、动效节拍（`motionSoundCues` 映射）、高亮出现、关键词卡出现 |
| 密度 | 相邻音效至少间隔 0.4 秒，冲突时按 动效 > 高亮 > 切镜 > 卡片 保留；总数不超过 时长 / 1.1 |
| 响度 | `loudnorm` 统一到 −16 LUFS，真峰值 ≤ −1 dBTP；实测超出 ±1.5 LU 或峰值超限时放弃混音，保留纯人声版 |

所有声音均为程序合成，不依赖外部素材库，没有授权风险。

- 关闭：制作输入 `soundDesign: { bgm: false, sfx: false }`，或在 Runtime 设置 `MAXSOCIAL_SOUND_DESIGN=off`
- 产物：混音后替换 `成片待审.mp4`，纯人声版保留为 `sound/voice-only.mp4`；制作报告记录 `soundDesign`（事件数、各音效次数、实测响度），检查项增加 `sound_design_loudness`
- 失败：混音出错或响度不合格不会让制作失败，进度里会说明保留了纯人声版本

## 验证

- `apps/runtime-cli/src/video-sound-design.test.ts`：事件编排、间隔与优先级、表达式转义、响度解析，以及对合成片段的真实混音（时长、采样率、响度）
- `apps/runtime-cli/src/project-copilot.test.ts`：截图动效模板的章节版式全部落在已登记版式内
- 本地试听：`pnpm --filter @maxsocial/runtime-cli exec tsx scripts/sound-design-demo.ts`（需 macOS `say`），输出到 `tmp/sound-demo/`

## 审片升级（规则检查 + 事件取帧）

`apps/runtime-cli/src/video-editorial-rules.ts` 在多模态审片之前先跑确定性规则，结果标记 `source: "rules"`：

| 规则 | 严重度 |
| --- | --- |
| `motion_overrun`：动效结束时间超出所在镜头 | 需改 |
| `long_static_shot`：无动效、无视频的静态画面超过 7 秒（超过 10 秒为需改） | 提示 / 需改 |
| `tiny_target`：动效目标面积小于画面 0.4% | 提示 |
| `repeated_material`：连续 3 个以上镜头使用同一素材 | 提示 |
| `monotone_pacing`：6 个以上镜头且时长标准差 < 0.35 秒 | 提示 |

取帧在原有等间隔拼图和动效时刻拼图之外，增加一张"切镜前后各 2 帧 + 最长字幕"拼图，提示审片模型检查切到空白帧、半加载画面和字幕遮挡主体。视觉审片不可用时，规则发现仍会随 `review_unavailable` 返回给用户（此前该状态下发现列表必须为空）。界面上规则发现带"规则检查"标记。

## 真实操作录屏

网站调研 Agent 新增两个工具：`browser_record_start(label)` 和 `browser_record_stop`。期间执行的 1–4 次点击或滚动会被记录：

- 浏览器会话全程录像（Playwright），只保留开头 1.2 秒和每次操作前 0.7 秒、后 1.8 秒，去掉 Agent 思考的空闲时间，转码为 1440 宽 H.264 片段
- 每次点击记录被点元素在视口中的归一化位置，时间映射到剪辑后的片段时间轴
- 证据清单新增 `method: "browser_recording"`、`duration`、`events`；`.mp4` 只允许用于录屏
- 每个调研任务最多保留 3 段；原始会话录像在任务结束时删除
- 只读限制不变：表单、登录、支付、生成、发布类控件仍然拒绝点击

制作时，录屏与截图一起参与镜头匹配（录屏略优先）；单画面镜头使用录屏时，点击位置自动成为高亮框，时间对齐点击前 0.25 秒。
