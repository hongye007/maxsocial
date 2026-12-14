---
name: video-upscale
description: Upscale and polish generated vertical videos to 1080p or 2K delivery specs using either GPU RelayVSR 2x (ComfyUI) or zero-GPU native-24fps Lanczos + subtle sharpen + organic sensor grain packaging.
---

# 视频超分与交付封装（Video Upscale & Delivery）

提供两种清晰分工的高清化与交付方案：

## 方案 A · GPU 2K 细节再生超分（RelayVSR 2x）
- **模型**：`relayvsr_x2_lightx2v_int8_convrot.safetensors` + `relayvsr_flash_vae_x2_fp32.safetensors`。
- **适用**：需要 AI 细节补全的 480p / 720p 视频或独立 2K 超分任务。

## 方案 B · 零 GPU 费用原生 24fps 1080p 交付封装（推荐默认）
- **滤镜链**：`scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,unsharp=3:3:0.30:3:3:0.0,noise=alls=2:allf=t+u,format=yuv420p`
- **编码规范**：`-fps_mode passthrough`（绝不插帧）、`H.264 High@L4.1 BT.709`、`CRF 16`、`AAC 192k 44.1kHz`、`-map_metadata -1`、`-movflags +faststart`。

## 升级方式
调整本目录 `config.json` 的滤镜与编码参数即可统一升级交付规格。
