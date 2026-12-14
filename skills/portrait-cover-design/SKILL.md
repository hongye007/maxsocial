---
name: portrait-cover-design
description: Design and produce high-converting, editorial-grade portrait covers across 4 visual genres and 16 recipes (Pure Optical Photography, High-Fashion Magazine Masthead, Visual Slice & 3D Typography, and Trendy Zine Collage). Use whenever designing or generating portrait covers for Xiaohongshu (3:4), Douyin/TikTok (9:16), YouTube (16:9), or fashion/lifestyle lookbooks—combining clean text-free AI photography with zero-garble programmatic HTML/CSS/SVG typography and graphic compositing.
---

# Portrait Cover Design Skill (4 Genres × 16 Recipes)

Design and produce magazine-grade and high-CTR social portrait covers by strictly separating **photography/optical storytelling** from **precision vector typography & graphic compositing**.

## Core Design Principles (The 6 Laws)

1. **Three-Layer Depth Interplay**: Never paste flat text onto a flat photo. Use head-over-masthead occlusion, foreground paper/window frames (`Frame-in-Frame`), or person-interlaced giant typography.
2. **Restrained Palette**: Max **2 base tones + 1 high-saturation accent** (e.g., B&W + neon yellow; warm olive grey + black + lemon yellow; crimson + black/white; cool slate + silver glow).
3. **One Unmistakable Visual Hook**: Every cover needs a hook beyond a clean headshot — wind-blown sculptural hair, precision snoot spotlight, crowd motion blur, slow-shutter light trails, dramatic prop, or optical color-slice window.
4. **Planned Negative Space (Typography Breathing Room)**: Reserve top 18–22% for mastheads and clean dark/light lower or side zones for headlines. Never cover eyes, lips, or focal hand gestures.
5. **Max 3 Typography Levels**:
   - **L1 Masthead / Series**: 1 display word (Didot / Bodoni / Playfair / Ultra-Condensed Sans)
   - **L2 Theme Hook**: 2–4 punchy words in high contrast
   - **L3 Micro Meta**: Issue/date/credit (`VOL. 01`, `ISSUE 03`, `2026.12`)
6. **Zero-Garble Golden Rule (Text-Free AI + Code Typography)**:
   - Always prompt image generators for **100% text-free** editorial photography (`no text, no letters, no watermark, no magazine logo, no typography`).
   - Render all mastheads, headlines, issue tags, barcodes, halftone overlays, torn-paper masks, and color-pop slices programmatically in **HTML/CSS/SVG** via headless Chromium.

---

## The 4 Genres × 16 Recipes

See [references/recipes.md](references/recipes.md) for full prompt formulas, color palettes, typography specs, and CSS/SVG layout rules for all 16 recipes:

### Genre A — Pure Photography & Optical Hooks (极简纯摄影 + 光学钩子)
1. `A1_wind_blown_minimal` — Wind-blown sculptural hair on clean warm-white studio cyclorama + tiny bilingual bottom-right signature (Harper's BAZAAR China vibe)
2. `A2_snoot_spotlight` — Dark studio chiaroscuro with a tight circular snoot spotlight isolating the eyes & cheek + bold bottom-center wordmark
3. `A3_crowd_motion_blur` — Slow-shutter blurred urban crowd rushing past a razor-sharp still protagonist in black coat looking straight into the lens
4. `A4_afterglow_light_trails` — Cool-toned side-profile portrait with horizontal long-exposure motion trails & subtle warm/cyan light streaks + airy serif footer (`AFTERGLOW` / `ETHEREAL GLOW`)

### Genre B — High-Fashion Magazine Masthead (高定杂志刊头风)
5. `B1_vogue_duo_contrast` — Warm olive-grey studio backdrop, black sculptural blazer, vivid lemon-yellow serif masthead + matching bold lower-center sans headline (`ART AND STYLE`)
6. `B2_bw_neon_editorial` — High-contrast B&W urban fashion shot with neon-yellow masthead & ultra-tracked center headline (`LET'S WORK`)
7. `B3_frame_in_frame_paper` — Close-up beauty/hand-gesture portrait peeking through a curved matte grey paper cutout + crisp white serif masthead (`VOGUE KOREA` vibe)
8. `B4_crimson_studio_glam` — Monochromatic deep crimson studio + patent burgundy leather + checkerboard floor + tall condensed display year/title (`GRAZIA` / `L'OFFICIEL` vibe)
9. `B5_sunlit_sculpture` — Golden-hour outdoor/balcony sunlight with pleated white architectural fan or balcony rail foreground bokeh + deep navy/black serif masthead (`VOGUE BRASIL` / `Tatler` vibe)

### Genre C — Visual Slice & 3D Typography (视觉切片与立体文字)
10. `C1_focus_eye_strip` — High-contrast B&W close-up face framed by hands, with a sharp white-bordered rectangular **full-color window across the eyes** + outlined `FOCUS` header
11. `C2_sharp_slice_blur` — Heavy Gaussian-blurred monochrome full portrait sliced vertically down the center by a **razor-sharp full-color strip** + left-aligned editorial bio (`LUNA VEXX` vibe)
12. `C3_torn_paper_eye_reveal` — Top and bottom matte dark-grey torn-paper layers ripping open a horizontal strip that reveals only the sharp, expressive eyes + partially occluded `BEAUTY` masthead + barcode
13. `C4_split_outline_type` — 50/50 split canvas (warm paper texture left, sunlit portrait right) bridged by giant vertical hollow white-outlined letters down the center axis + tilted polaroid mini-frames (`SARA` vibe)

### Genre D — Trendy Zine & Idol Collage (潮流 Zine 拼贴风)
14. `D1_pop_halftone` — 0.5x wide-angle playful close-up with retro halftone dot texture, warm tangerine geometric blocks, pop-out mini burst cutout & playful cursor sticker (`CORTIS` vibe)
15. `D2_grunge_torn_red` — High-contrast B&W rock/street portrait over giant ultra-condensed crimson background typography, masking tape label, torn paper edges & red flame accent (`JEON` vibe)
16. `D3_y2k_silver_zine` — Cool silver-ice-blue noisy zine background, sunglasses/streetwear portrait, multi-frame B&W inset snapshots, star/arrow badges, script + pixel font mix (`MARTIN` / `97` vibe)

---

## Standard Production Workflow

1. **Confirm Inputs**:
   - Character reference image (identity lock)
   - Target aspect ratio: `3:4` (Xiaohongshu / lookbook, default `1080×1440`), `9:16` (Douyin / TikTok, `1080×1920`, keep bottom 22% & right 14% clear of UI chrome), or `16:9` (YouTube, `1920×1080`)
   - Selected recipe(s) + short title / subtitle / issue tag (English or Chinese)
2. **Generate Clean Text-Free Base Portrait(s)**:
   - Use the recipe's photography prompt from [references/recipes.md](references/recipes.md), explicitly preserving the subject's exact facial identity, hair, and skin texture, and ending with:
     `Clean editorial photograph only. Strictly NO text, NO letters, NO logos, NO watermarks, NO magazine mastheads anywhere in the image. Leave clean negative space at the top 20% and bottom 15% for layout.`
3. **Composite Precision Typography & Graphic Effects**:
   - Render the final cover using HTML/CSS/SVG + headless Chromium (e.g., `scripts/render_covers.mjs` or custom template) at 2x DPI (`1080×1440` or `1080×1920`).
   - Apply genre-specific CSS/SVG effects (color-pop `clip-path`, blur slices, SVG torn-paper masks, halftone dot overlays, polaroid insets, crisp serif/condensed/outline typography).
4. **Quality Inspection Checklist**:
   - Identity fidelity matches reference subject
   - Zero garbled AI characters anywhere in the image
   - Text never covers eyes, mouth, or key jewelry/hand gestures
   - Contrast ratio between text and backdrop is effortless to read at thumbnail size
   - Platform UI safe zones respected (for `9:16` feeds)
