---
name: motion-replicate
description: End-to-end character-consistent MiniMax H3 + TARA v1.0 video motion replication pipeline with cool-ivory fair porcelain skin & decoupled-scene 9:16 reference image generation, 360p anti-OOM motion preprocessing, 736p/576p 8-step TARA inference with hot model residency, and native-24fps 1080p delivery packaging.
---

# 动作复刻（Motion Replicate · 换人换新背景）

内置自 `minimax-h3-character-replicate` 实测生产方案：将参考短视频的动作、表情节奏与原声稳定复刻到固定虚拟人身上，同时彻底更换新服装、新发型与解耦的新场景背景。

## 核心 4 阶段规范
1. **Stage 0 · 360p 防 OOM 预处理**：动作参考视频自动降采样至 `360p @ 24fps`，并按 H3 帧网格 `17n + 5` 对齐（上限 `294` 帧 / `12.25s`）。
2. **Stage 1 · 冷白淡妆 + 新背景参考图生成（带目视确认）**：默认注入黄金肤色与打光基线（冷调瓷白肌底 + 真实毛孔 + 加强正面柔和补光 + 精致自然淡妆 + 背景解耦 + 服装重设计），由用户目视确认后再进 GPU 推理。
3. **Stage 2 · TARA v1.0 + 8-step Turbo 推理**：`BFSMiniMaxH3NativeTemporal`（`structure_guidance >= 1.0`，默认 `taraStrength = 2.0`），默认 `736×1280`（自动 `576×1024` 兜底），中远景支持接入特写图锁脸，任务间热驻留 `Qwen3-VL-32B` 不卸载。
4. **Stage 3 · 原生 24fps 1080p 交付封装**：`Lanczos` 放大裁剪至 `1080×1920` + 轻度锐化 `unsharp=3:3:0.30:3:3:0.0` + 有机微粒 `noise=alls=2:allf=t+u` + `-fps_mode passthrough` + `H.264 High@L4.1 BT.709 CRF 16` + `AAC 192k 44.1kHz` + 清理元数据。

## 升级方式
修改本目录 `config.json` 中的 `prompts` 与 `defaults`，MaxSocial API 自动热读取生效。
