# MiniMax H3 ComfyUI 工作流模板（动作迁移 & 人物替换）

本目录沉淀了在优云智算 RTX 5090 实例（`cpod-1y8ok2f4w8mi`）上验证过的两套 MiniMax H3 ComfyUI 生产工作流，已脱敏测试素材文件名，可直接导入 ComfyUI 使用或作为 GPU Worker 自动化编排参考。

机器可读的节点映射与模型依赖见 [manifest.json](./manifest.json)。

## 一、两套工作流总览与选型

| 工作流文件 | 原始名称 | 核心任务 | 技术路线 | 分段与时长 | 背景策略 | API 自动化友好度 |
|---|---|---|---|---|---|---|
| [motion-transfer-tara-native.workflow.json](./motion-transfer-tara-native.workflow.json) | `使用参考图人物和背景_复刻视频动作_TARA_Native.json` | **动作迁移**（换人 + 换新背景） | TARA Native（原生视频参考潜空间 + 时间对齐补丁） | 整段单次生成（8~12s 单镜头） | **完全替换为参考图背景**（主动压低动作视频至 `320×576` 抑制旧背景泄漏） | **高**（仅需改 4 个标准节点） |
| [character-swap-relay-v2.workflow.json](./character-swap-relay-v2.workflow.json) | `人物替换H3-Character-Swap-Relay-V2.json` | **人物替换**（仅换人，保留原场景） | SAM 3.1 动态遮罩 + H3 Relay 滑窗接力 + 双级超分 | 滑窗重叠接力（124 帧窗 + 18 帧历史，≤15s） | **100% 锁定原视频背景与其他人物** | 中（标准节点清晰，需注意无人帧与放大耗时） |

**选型建议：**
- **保留原视频场景，只替换其中人物** → `character-swap-relay-v2.workflow.json`（快速测试时建议先关闭 `#48` 重绘放大或把短边降到 `480`）。
- **把参考视频的动作完整迁移到“参考图人物 + 参考图新背景”（8~12s 单镜头）** → `motion-transfer-tara-native.workflow.json`（最稳、最轻量、最易 API 化）。

---

## 二、输入 / 输出与关键约束

### 1. `motion-transfer-tara-native.workflow.json`
- **输入（4 处）**：
  1. `#10 LoadImage`：参考图 `<Picture 1>`（人物 + 目标背景），经 `#11` 缩放到 `768×1344` 并以 `ref_image_size = max` 注入。
  2. `#12 VHS_LoadVideo`：动作参考视频 `<Video 1>`（保持 `force_rate = 24`，按时长调 `frame_load_cap`），经 `#13` 裁剪降采样至 `320×576`。
  3. `#14 MiniMaxH3ReferenceToVideo`：修改 6 段式英文 `motion_transfer:` 提示词与 `length`（**必须满足 H3 帧网格 `17n + 5`** 且 `≤ frame_load_cap`，常用：`124`=5s、`192`=8s、`243`=10s、`277`=11.5s、`294`=12.25s）；默认输出 `480×832`。
  4. `#22 VHS_VideoCombine`：自定义输出 `filename_prefix`。
- **输出**：`#22 VHS_VideoCombine` 输出 H.264 MP4（`24fps`、`yuv420p`、`crf=16`），**直接透传原视频音轨**。

### 2. `character-swap-relay-v2.workflow.json`
- **输入（`输入` 分组）**：
  - `#source LoadVideo` + `#99 Video Slice`：原视频（建议 ≤15s、≤720P；**避免长时间无人物画面**，否则 SAM 3.1 追踪可能失败）。
  - `#prepare H3RelayPrepareSource`：基础推理短边（`480` 或 `768`，默认 `768`）。
  - `#reference LoadImage`：目标人物参考图 `<Picture 1>`（建议传**三视图 + 特写**，无需背景）。
  - `#103 easy positive`：SAM 3.1 抠图提示词（默认 `"person"`，自动选面积最大目标）。
  - `#92 easy positive`：换人提示词。
  - `#48 GroupBypassBoolean`：是否开启 `H3VideoUpsampler` 1.5× 重绘放大（默认 `true`）。
  - `#81 PrimitiveInt`：`RelayVSR` 分批 2× 超分的单批时长（默认 `3` 秒）。
- **输出**：`#86 SaveVideo` 保存 H.264 MP4（`video/result`，透传原音轨）；`#107 PreviewAny` 输出 SAM 遮罩恢复报告。

---

## 三、模型与自定义节点依赖

- **共用基础模型**：
  - `diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors`
  - `vae/minimax_h3_video_vae_fp16.safetensors`
  - `vae/minimax_h3_audio_vae_fp32.safetensors`
- **差异模型**：
  - **TARA Native**：`minimax_h3_dmd_ref2va_8step_turbo_pruned` + `minimax_h3_motion_transfer_tara_v1.0_ref2va` + `qwen3vl_32b_minimax_h3_int8_convrot`
  - **Character Swap Relay V2**：`minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16` + `h3_character_swap_v1.5` + `qwen3vl_32b_minimax_h3_nvfp4_awq` + `sam3.1_multiplex_fp16`；放大链另需 `minimax_h3_fl2va_pruned_int8_convrot`、`minimax_h3_video_vae_int8_convrot`、`minimax_h3_latent_upscaler_3d_conv_v1_bf16`、`open_h3_regenerate_2k_r256pp_bf16`、`relayvsr_x2_lightx2v_int8_convrot`、`relayvsr_flash_vae_x2_fp32`
- **关键节点包**：`ComfyUI-BFSNodes (>=1.115.33)`、`ComfyUI-VideoHelperSuite`、`ComfyUI-KJNodes`、`h3-relay`、`ComfyUI-H3-Video-Upsampler`、`ComfyUI-Easy-Use`、`comfy-kitchen`。
