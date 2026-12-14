# Portrait Cover Recipes Reference (4 Genres × 16 Recipes)

Every recipe below has two parts:
1. **Base Photography Prompt** (passed to image generation with the character reference image; strictly NO text in pixels).
2. **Graphic & Typography Spec** (applied programmatically via HTML/CSS/SVG).

---

## Genre A: Pure Photography & Optical Hooks

### A1. `A1_wind_blown_minimal` (Harper's BAZAAR China Minimalist)
- **Photo Prompt**: High-fashion studio portrait of the exact same woman from the reference image, preserving her facial features. Dramatic wind-blown dark hair sweeping dynamically across her face partially veiling one cheek while her sharp gaze locks onto the camera. Wearing a structured deep oxblood burgundy matte leather high-neck top with metallic gold chain belt accents, expressive manicured hands posed near waist. Pure seamless warm off-white studio cyclorama background, crisp editorial strobe lighting, medium-format Hasselblad sharpness, natural skin pores. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Zero top masthead. Tiny bilingual serif + Songti signature in bottom-right corner (`ATELIER / 时尚画报`).

### A2. `A2_snoot_spotlight` (Dark Studio Precision Snoot)
- **Photo Prompt**: Moody low-key dark studio portrait of the exact same woman from the reference image, preserving her facial features. Dramatic narrow circular snoot spotlight beam illuminating only her eyes, nose bridge, and parted red lips while the rest of her wavy dark hair, layered pearl necklaces, cream draped top, and deep charcoal-brown studio background fall into velvety shadow. Sultry editorial gaze, cinematic chiaroscuro, 85mm f/2.0 lens. Leave dark negative space at bottom 15%. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Clean bold white condensed sans-serif wordmark centered at bottom (`NOCTURNE`).

### A3. `A3_crowd_motion_blur` (Slow-Shutter Urban Still Protagonist)
- **Photo Prompt**: Editorial street-fashion photograph of the exact same woman from the reference image, preserving her facial features. She stands dead-center and razor-sharp in an oversized structured matte-black wool coat and sleek wet-look hair, gazing calmly straight into the camera, while foreground and background urban commuters rush past in dramatic horizontal slow-shutter motion blur. Cool desaturated metropolitan glass-building palette, 50mm lens, cinematic film grain. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Ultra-minimal micro white uppercase caption & date at bottom-left (`STILL POINT · 2026`).

### A4. `A4_afterglow_light_trails` (Long-Exposure Light Trails)
- **Photo Prompt**: Ethereal high-fashion portrait of the exact same woman from the reference image, preserving her facial features, captured in three-quarter side profile looking thoughtfully downward. Wearing a tailored cool-grey blazer over a crisp white shirt and dark silk tie. Artistic horizontal slow-shutter motion blur trails and soft silver-blue and warm-amber light streaks drifting off her silhouette to the left against a misty silver-grey studio backdrop. Leave clean lower 20% for typography. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Wide-tracked elegant white serif headline centered near bottom (`AFTERGLOW`), tiny tracked subtitle (`LIGHT & SHADOW NARRATION`), flanking micro labels (`VOL. 01` / `ISSUE 03`).

---

## Genre B: High-Fashion Magazine Masthead

### B1. `B1_vogue_duo_contrast` (Warm Grey + Lemon Yellow Masthead)
- **Photo Prompt**: High-fashion magazine cover portrait of the exact same woman from the reference image, preserving her facial features. Seated gracefully on a minimalist wooden cube in a sculpted black puff-sleeve blazer, delicate gold layered necklace and rings, confident direct gaze. Smooth neutral warm olive-grey seamless studio backdrop, crisp balanced beauty lighting, clean negative space across the top 22% above her head. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Giant vivid lemon-yellow Didot serif masthead (`VOGUE` / `AURA`) at top + matching bold condensed sans headline (`ART AND STYLE`) across lower-middle + crisp white subtitle.

### B2. `B2_bw_neon_editorial` (Monochrome Urban + Neon Yellow)
- **Photo Prompt**: Avant-garde black-and-white high-fashion editorial photograph of the exact same woman from the reference image, preserving her facial features. High-angle urban plaza composition: she reclines effortlessly on geometric city paving stones in a voluminous sculptural white tulle dress paired with chunky sneakers, architectural steel-and-glass towers and a lone cyclist in the background. High-contrast monochrome Leica film grain, clean top 22% for masthead. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Neon-yellow serif masthead at top + wide-tracked neon-yellow sans headline (`LET'S WORK`) and white subtitle (`THE COMING BACK ISSUE`) across center-lower zone.

### B3. `B3_frame_in_frame_paper` (Curved Paper Cutout Beauty)
- **Photo Prompt**: Intimate high-fashion beauty close-up of the exact same woman from the reference image, preserving her facial features. She peers directly at the camera through an organic curved matte medium-grey paper cutout foreground frame, raising one graceful hand adorned with silver gemstone rings and slate-grey nails near her cheek. Luminous porcelain skin, soft directional beauty dish lighting, clean matte grey paper surfaces at top 20% and lower-right for typography. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Crisp pure-white serif masthead at top + editorial serif/italic stack in lower-right (`The NEW HEADLINERS`).

### B4. `B4_crimson_studio_glam` (Monochrome Crimson Editorial)
- **Photo Prompt**: High-glamour fashion magazine portrait of the exact same woman from the reference image, preserving her facial features. Seated with effortless poise in a deep oxblood red armchair against a rich crimson-red paneled wall and black-and-white checkerboard tile floor. Wearing a glossy burgundy patent leather trench coat and sleek dark slingback heels, cool confident chin-up gaze. Rich cinematic lighting, clean crimson top 22% for masthead. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Blush-pink condensed serif masthead at top + tall white/blush condensed display block on lower-left (`THE TRENDS 2026`).

### B5. `B5_sunlit_sculpture` (Golden Hour Architectural Light)
- **Photo Prompt**: Sun-drenched luxury editorial portrait of the exact same woman from the reference image, preserving her facial features. Captured outdoors by a deep blue ocean under warm golden-hour sunlight, framed by a large sculptural white pleated paper fan casting crisp architectural shadows behind her. Wearing a flowing ivory silk draped blouse and bold gold sculptural earrings and ring, one hand softly shielding sunlight beside her eye. Clean pale sky/fan area at top 22%. Strictly NO text, NO logos, NO watermarks.
- **Typography**: Deep navy-blue Didot serif masthead at top + stacked navy condensed headline at lower-center (`CRISTA DA ONDA`).

---

## Genre C: Visual Slice & 3D Typography

### C1. `C1_focus_eye_strip` (B&W + Full-Color Eye Window)
- **Photo Prompt**: Ultra-close-up editorial beauty portrait of the exact same woman from the reference image, preserving her facial features. Centered symmetrical composition, both hands gently framing the sides of her face, one eye softly winking or intense direct gaze, wispy bangs falling across her forehead, natural rosy blush and satin lips. Clean neutral light-grey studio background, razor-sharp focus on eyes, top 18% clean space. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Base layer rendered in high-contrast B&W (`grayscale(100%) contrast(1.15)`), overlaid with a sharp white-bordered horizontal rectangular `clip-path` across the eyes in **100% vivid full color** + hollow white-outlined `FOCUS` masthead + vertical side micro-copy (`it's in the eyes. always in the eyes`).

### C2. `C2_sharp_slice_blur` (Blurred Monochrome + Vertical Color Slice)
- **Photo Prompt**: Dramatic high-fashion half-body portrait of the exact same woman from the reference image, preserving her facial features. Wearing a vivid crimson-red structured leather jacket, head tilted back slightly with one hand touching her jawline in an expressive alt-pop pose against a clean dark charcoal studio backdrop. Crisp rim lighting, rich red saturation. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Full canvas in heavily blurred monochrome (`grayscale(100%) blur(9px) brightness(0.75)`), pierced by a vertical white-bordered `clip-path` strip down the right-center in **razor-sharp full color** + bold white left-aligned title (`LUNA VEXX`) and crisp editorial blurb.

### C3. `C3_torn_paper_eye_reveal` (Torn Matte Paper Eye Strip)
- **Photo Prompt**: Extreme macro beauty close-up focusing tightly across the eyes and upper nose bridge of the exact same woman from the reference image, preserving her exact eye shape, lashes, and refined natural makeup. Clean bright ivory studio lighting, razor-sharp iris catchlights, symmetrical centered framing across the horizontal middle band of the image. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Upper and lower matte dark-grey textured SVG torn-paper overlays ripping open a jagged horizontal window across the eyes, classic serif `BEAUTY` masthead partially tucked under the top torn edge, editorial copy on lower-left + vector barcode on lower-right.

### C4. `C4_split_outline_type` (50/50 Paper Split + Giant Vertical Hollow Letters)
- **Photo Prompt**: Sunlit golden-hour beauty portrait of the exact same woman from the reference image, preserving her facial features, positioned slightly right-of-center. Warm dappled leaf shadows dancing across her cheek and collarbone, wearing a delicate cream floral sundress and fine gold chain, soft natural wind-swept hair against a warm beige wall. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Left 46% overlaid with warm crumpled cream paper texture + script/serif `FASHION MODEL` header + editorial intro + 3 tilted white-bordered polaroid mini-insets at lower-left; giant hollow white-outlined vertical letters (`M / U / S / E`) stacked down the center seam bridging paper and portrait.

---

## Genre D: Trendy Zine & Idol Collage

### D1. `D1_pop_halftone` (Tangerine Pop Halftone + 0.5x Wide-Angle)
- **Photo Prompt**: Playful editorial 0.5x ultra-wide-angle high-angle close-up portrait of the exact same woman from the reference image, preserving her facial features. Wearing trendy thick black-rimmed glasses and a mustard-yellow corduroy overshirt over a white tee, leaning toward the camera with a bright cheeky smile. Clean off-white studio backdrop, vivid pop-art editorial lighting, crisp focus. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Retro halftone dot overlay, bold warm tangerine geometric rounded blocks behind subject, oversized bold orange display letters at top, burst-framed mini inset cutout at lower-left, frosted glass pill caption (`COLOR OUTSIDE THE LINES`) + tiny vector cursor accent.

### D2. `D2_grunge_torn_red` (B&W Grunge + Giant Crimson Condensed Type)
- **Photo Prompt**: Edgy street-editorial portrait of the exact same woman from the reference image, preserving her facial features. Wearing an oversized matte-black streetwear tee and dark denim with cool tousled hair and an aloof chin-tilted gaze against a clean neutral studio backdrop. High-contrast monochrome-ready lighting, dramatic shadows. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: High-contrast B&W subject layered over giant ultra-condensed crimson-red background letters (`MUSE`), torn monochrome paper header strips + masking-tape name badge, inset secondary B&W frame at lower-left, sharp crimson flame vector graphic at lower-right.

### D3. `D3_y2k_silver_zine` (Cool Silver/Ice-Blue Y2K Zine Collage)
- **Photo Prompt**: Cool Y2K cyber-street editorial portrait of the exact same woman from the reference image, preserving her facial features. Wearing sleek black wraparound sporty sunglasses and a textured snow-white faux-fur zip jacket over a graphic white tee, poised three-quarter stance against a clean light silver-grey studio backdrop. Crisp flash editorial lighting. Strictly NO text, NO logos, NO watermarks.
- **Typography & CSS**: Noisy silver-grey & ice-blue zine canvas, vertical black date strip (`2026`) on left edge, script + pixel-dot mixed display headers (`Meeting IN THE UNIVERSE`), two stacked B&W inset portrait frames on right, star/arrow/dashed-box graphic stickers and `Mar.20` pill stamp.
