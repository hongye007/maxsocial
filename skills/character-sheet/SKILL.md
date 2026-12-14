---
name: character-sheet
description: Generate clean white-background 3-view character reference sheets (front, side, back + facial close-up) from a single portrait via Qwen-Image 2.1 Turbo for downstream Character Swap and Motion Replicate pipelines.
---

# 人物三视图制作（Character Sheet）

将单张清晰人像转化为**纯白底标准三视图（正面 / 侧面 / 背面）与面部特征锁定图**，作为下游 `$character-swap` 和 `$motion-replicate` 的唯一基准身份锚点。

## 标准规范
- **推理模型**：`qwen_image_2.1_turbo_int8_convrot.safetensors` + `qwen3vl_8b_int8_convrot.safetensors` + `qwen_image_2.1_vae_bf16.safetensors`（8 步涡轮）。
- **默认分辨率**：`1728×960`（横向三视图排版），可通过 `config.json` 调整默认尺寸与提示词。
- **肤色与质感基线**：保留真实皮肤微纹理与五官骨相，面部、颈部、锁骨肤色均匀明亮自然，避免暖黄偏色、颈部生硬阴影或 AI 塑料磨皮。
- **目视质检门禁**：生成后确认五官一致性、特征痣位置、纯白干净背景、无多手指/肢体畸变后，再送入 `$character-swap` 或 `$motion-replicate`。

## 升级方式
直接更新本目录下的 `config.json`（默认尺寸、提示词、模型清单）即可升级线上与 Agent 流水线，无需改动业务代码。
