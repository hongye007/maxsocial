---
name: character-swap
description: Replace the subject in a source video with a target virtual character while 100% preserving the original scene background and audio, using ffmpeg shot-cut detection, frame-0 Qwen-Image 2.1 Turbo anchor generation, MiniMax H3 Relay V3 sliding windows, and HyperSwap-256 face lock.
---

# 人物替换（Character Swap · 保留原场景）

在 **100% 锁定原视频场景、光线与音轨** 的前提下，将原视频中的人物替换为目标虚拟人。

## 核心流水线
1. **前置切镜检测 + 严格第 0 帧抽帧**：`ffmpeg` 检测单镜头/多镜头切点并精确抽取 `0.0s` 帧。
2. **首帧锚点图生成**：优先走 ComfyUI `Qwen_Image_2_1_Turbo`（零安全拦截、免费、参考图自动压成 1280px JPEG 防超时），不可用时自动回退云端生图渠道。
3. **全局参考防漂移**：生成的第 0 帧锚点图同步传入 `first_frame_guide` 和全局 `<Picture 2>` 参考，稳住 5 秒之后的后续滑窗。
4. **MiniMax H3 Relay V3 + HyperSwap-256**：SAM 3.1 动态人物追踪 + H3 8-step 滑窗接力（默认 `loraStrength=1.0`）+ HyperSwap-256 锁脸（默认 `faceLockBlend=0.6`）+ 可选 RelayVSR 2K 超分。

## 升级方式
修改本目录 `config.json` 中的 `prompts.qwenAnchorFaceOnly`、`prompts.qwenAnchorFullCharacter` 及默认参数，MaxSocial 后端启动/运行时会自动读取生效。
