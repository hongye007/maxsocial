'use client';

export type CoverAspectRatio = '4:5' | '9:16' | '16:9';

export type CoverGenreId = 'pure_optical' | 'high_fashion' | 'visual_slice' | 'trendy_zine';

export type CoverPromptPresetId =
  | 'A1_wind_blown_minimal'
  | 'A2_snoot_spotlight'
  | 'A3_crowd_motion_blur'
  | 'A4_afterglow_light_trails'
  | 'B1_vogue_duo_contrast'
  | 'B2_bw_neon_editorial'
  | 'B3_frame_in_frame_paper'
  | 'B4_crimson_studio_glam'
  | 'B5_sunlit_sculpture'
  | 'C1_focus_eye_strip'
  | 'C2_sharp_slice_blur'
  | 'C3_torn_paper_eye_reveal'
  | 'C4_split_outline_type'
  | 'D1_pop_halftone'
  | 'D2_grunge_torn_red'
  | 'D3_y2k_silver_zine';

export type CoverPromptPreset = {
  id: CoverPromptPresetId;
  genre: CoverGenreId;
  label: string;
  shortDesc: string;
  defaultMasthead: string;
  defaultHeadline: string;
  defaultSubline: string;
  defaultIssue: string;
};

export const COVER_GENRES: Array<{ id: CoverGenreId; label: string; hint: string }> = [
  { id: 'pure_optical', label: 'A · 极简纯摄影', hint: '鼓风机飞发 / 聚光灯 / 慢门 / 流光' },
  { id: 'high_fashion', label: 'B · 高定杂志刊头', hint: '撞色刊头 / 纸框画中画 / 酒红影棚 / 自然光' },
  { id: 'visual_slice', label: 'C · 视觉切片', hint: '眼部彩框 / 模糊彩切 / 撕纸露眼 / 中轴描边字' },
  { id: 'trendy_zine', label: 'D · 潮流 Zine', hint: '橙黄波普网点 / 黑白猩红 / Y2K 银灰拼贴' }
];

export const COVER_RATIOS: Array<{
  ratio: CoverAspectRatio;
  label: string;
  hint: string;
  width: number;
  height: number;
}> = [
  { ratio: '4:5', label: '4:5 竖图', hint: '小红书 / Instagram / 画报', width: 1080, height: 1350 },
  { ratio: '9:16', label: '9:16 竖屏', hint: 'TikTok / 抖音 / 视频号', width: 1080, height: 1920 },
  { ratio: '16:9', label: '16:9 横屏', hint: 'YouTube / B站', width: 1920, height: 1080 }
];

export const COVER_PROMPT_PRESETS: CoverPromptPreset[] = [
  // Genre A: Pure Photography & Optical Hooks
  {
    id: 'A1_wind_blown_minimal',
    genre: 'pure_optical',
    label: 'A1 鼓风机飞发极简',
    shortDesc: '纯白灰影棚 + 雕塑感飞发 + 右下角极简中英双语落款（芭莎风）',
    defaultMasthead: 'ATELIER',
    defaultHeadline: '时尚画报',
    defaultSubline: 'SPECIAL EDITION',
    defaultIssue: 'NO.99'
  },
  {
    id: 'A2_snoot_spotlight',
    genre: 'pure_optical',
    label: 'A2 聚光灯半脸暗调',
    shortDesc: '暗调影棚 + 精准聚光灯只照亮眼神与红唇 + 底部极简大字',
    defaultMasthead: 'NOCTURNE',
    defaultHeadline: 'NOCTURNE',
    defaultSubline: 'STUDIO EDITION',
    defaultIssue: 'NO.99'
  },
  {
    id: 'A3_crowd_motion_blur',
    genre: 'pure_optical',
    label: 'A3 慢门人群静止主角',
    shortDesc: '城市快节奏动态模糊人群中唯一静止锐利主角，电影级情绪张力',
    defaultMasthead: 'STILL POINT',
    defaultHeadline: 'STILL POINT',
    defaultSubline: 'IN THE RUSH OF THE CITY',
    defaultIssue: '2026 / 99'
  },
  {
    id: 'A4_afterglow_light_trails',
    genre: 'pure_optical',
    label: 'A4 横向光丝残影',
    shortDesc: '冷调侧脸 + 慢门残影拖影与微光光丝 + 底部极简衬线大字',
    defaultMasthead: 'AFTERGLOW',
    defaultHeadline: 'AFTERGLOW',
    defaultSubline: 'LIGHT & SHADOW NARRATION',
    defaultIssue: 'VOL. 01 · ISSUE 99'
  },

  // Genre B: High-Fashion Magazine Masthead
  {
    id: 'B1_vogue_duo_contrast',
    genre: 'high_fashion',
    label: 'B1 暖灰撞柠檬黄',
    shortDesc: '高级暖灰底 + 全黑雕塑感西装 + 柠檬黄衬线刊头与主标题',
    defaultMasthead: 'AURA',
    defaultHeadline: 'ART AND STYLE',
    defaultSubline: '重新定义极简摩登美学',
    defaultIssue: 'DEC 2026 · NO.99'
  },
  {
    id: 'B2_bw_neon_editorial',
    genre: 'high_fashion',
    label: 'B2 黑白撞荧光黄',
    shortDesc: '高反差黑白城市时尚大片 + 荧光黄大刊头与超宽字距标题',
    defaultMasthead: 'PULSE',
    defaultHeadline: "LET'S WORK",
    defaultSubline: 'THE COMING BACK ISSUE',
    defaultIssue: 'NO.99'
  },
  {
    id: 'B3_frame_in_frame_paper',
    genre: 'high_fashion',
    label: 'B3 曲面灰纸画中画',
    shortDesc: '透过弯曲哑光灰纸镂空框凝视镜头 + 手部戒指特写 + 纯白刊头',
    defaultMasthead: 'MUSE',
    defaultHeadline: 'HEADLINERS',
    defaultSubline: 'The NEW starring',
    defaultIssue: 'EDITION'
  },
  {
    id: 'B4_crimson_studio_glam',
    genre: 'high_fashion',
    label: 'B4 酒红影棚大片',
    shortDesc: '高饱和正红/酒红影棚 + 漆皮风衣 + 黑白棋盘格 + 超高窄体大字',
    defaultMasthead: 'VELVET',
    defaultHeadline: 'TRENDS 2026',
    defaultSubline: 'CRIMSON LEATHER & MODERN GLAM',
    defaultIssue: 'NO.99 · DEC 2026'
  },
  {
    id: 'B5_sunlit_sculpture',
    genre: 'high_fashion',
    label: 'B5 自然光折扇光影',
    shortDesc: '海边黄金日光 + 白色建筑感折扇投影 + 深海蓝衬线刊头',
    defaultMasthead: 'SOLAR',
    defaultHeadline: 'CRISTA DA ONDA',
    defaultSubline: 'Golden hour light & ocean breeze',
    defaultIssue: 'ATELIER 99'
  },

  // Genre C: Visual Slice & 3D Typography
  {
    id: 'C1_focus_eye_strip',
    genre: 'visual_slice',
    label: 'C1 黑白眼部全彩框',
    shortDesc: '全图黑白 + 眼部细白框矩形保留全彩 + 顶部镂空描边 FOCUS',
    defaultMasthead: 'FOCUS',
    defaultHeadline: "it's in the eyes",
    defaultSubline: 'Pretty eyes. Pretty heart. Pretty soul.',
    defaultIssue: '99'
  },
  {
    id: 'C2_sharp_slice_blur',
    genre: 'visual_slice',
    label: 'C2 模糊黑白竖条彩切',
    shortDesc: '重度模糊黑白底 + 中右竖条锐利全彩切片 + 左侧极简人物引言',
    defaultMasthead: 'STUDIO 99',
    defaultHeadline: 'NEW MUSE',
    defaultSubline: 'Blending moody silhouettes with sharp crimson energy.',
    defaultIssue: '2026'
  },
  {
    id: 'C3_torn_paper_eye_reveal',
    genre: 'visual_slice',
    label: 'C3 磨砂撕纸露眼',
    shortDesc: '上下深灰磨砂撕纸撕开一道横缝只露锐利双眼 + 刊头与条形码',
    defaultMasthead: 'BEAUTY',
    defaultHeadline: 'Minimalist Craft',
    defaultSubline: 'Editorial Gaze & Skin Craft · Issue 99',
    defaultIssue: 'DEC 2026'
  },
  {
    id: 'C4_split_outline_type',
    genre: 'visual_slice',
    label: 'C4 左右分屏描边字',
    shortDesc: '左米白纸感 + 右日光人像 + 中轴超大白色描边竖排字母 + 拍立得',
    defaultMasthead: 'MUSE',
    defaultHeadline: 'Fashion MODEL',
    defaultSubline: 'Effortless presence both on and off camera.',
    defaultIssue: 'NO.99'
  },

  // Genre D: Trendy Zine & Idol Collage
  {
    id: 'D1_pop_halftone',
    genre: 'trendy_zine',
    label: 'D1 橙黄波普网点',
    shortDesc: '0.5x 超广角趣味俯拍 + 复古半调网点 + 暖橙色块与磨砂胶囊条',
    defaultMasthead: 'POP99',
    defaultHeadline: 'COLOR OUTSIDE THE LINES',
    defaultSubline: 'N I N E T Y · N I N E',
    defaultIssue: '@MAXSOCIAL'
  },
  {
    id: 'D2_grunge_torn_red',
    genre: 'trendy_zine',
    label: 'D2 黑白撕纸猩红字',
    shortDesc: '高反差黑白潮酷人像 + 超大猩红窄体压底 + 胶带贴纸与火焰线条',
    defaultMasthead: 'MUSE99',
    defaultHeadline: 'NEW ICON',
    defaultSubline: "LET'S MEET AGAIN, IN CASE IT WASN'T ENOUGH...",
    defaultIssue: 'EDITED BY MAXSOCIAL'
  },
  {
    id: 'D3_y2k_silver_zine',
    genre: 'trendy_zine',
    label: 'D3 银灰冰蓝 Y2K',
    shortDesc: '银灰冰蓝噪点底 + 墨镜潮酷人像 + 右侧多图黑白小窗与星标贴纸',
    defaultMasthead: 'Meeting',
    defaultHeadline: 'IN THE UNIVERSE',
    defaultSubline: 'No. 99 ✨',
    defaultIssue: '2026'
  }
];

export function getPresetConfig(id: CoverPromptPresetId): CoverPromptPreset {
  return COVER_PROMPT_PRESETS.find((item) => item.id === id) ?? COVER_PROMPT_PRESETS[0]!;
}

export function isPortraitPreset(_id: CoverPromptPresetId): boolean {
  return true;
}

export function presetLabel(id: CoverPromptPresetId): string {
  return getPresetConfig(id).label;
}

export function defaultCoverRatioForPlatform(platform?: string): CoverAspectRatio {
  if (platform === 'xiaohongshu' || platform === 'instagram') return '4:5';
  if (platform === 'youtube' || platform === 'bilibili') return '16:9';
  return '9:16';
}

function ratioCompositionHint(ratio: CoverAspectRatio): string {
  if (ratio === '4:5') return '4:5 vertical editorial portrait photograph';
  if (ratio === '16:9') return '16:9 widescreen cinematic editorial portrait photograph';
  return '9:16 vertical full-bleed editorial portrait photograph';
}

const NO_TEXT_GUARD =
  'Clean editorial photograph ONLY. Strictly NO text, NO letters, NO logos, NO watermarks, NO magazine mastheads, NO typography anywhere in the image.';

export function buildCoverPrompt(options: {
  preset: CoverPromptPresetId;
  ratio: CoverAspectRatio;
  title?: string;
  body?: string;
  contentType?: 'video' | 'image' | 'text';
  platformLabel?: string;
  hasReferenceImage?: boolean;
}): string {
  const { preset, ratio, platformLabel, hasReferenceImage = false } = options;
  const framing = ratioCompositionHint(ratio);
  const platformNote = platformLabel ? `Composed for ${platformLabel}.` : '';
  const identityDirective = hasReferenceImage
    ? 'STRICT IDENTITY LOCK: preserve 100% exact facial identity, eyes, eyebrows, nose, lips, and natural proportions of the exact person in the reference image. Authentic skin texture with fine natural pores, zero AI plastic smoothing.'
    : 'Photorealistic young East Asian woman with authentic skin texture and fine natural pores, zero AI plastic smoothing.';

  const sceneByPreset: Record<CoverPromptPresetId, string> = {
    A1_wind_blown_minimal:
      'High-fashion studio portrait on a pure seamless warm off-white cyclorama background. Dramatic wind-blown dark hair sweeping dynamically across one cheek while her sharp gaze locks onto the camera. Wearing a structured deep oxblood burgundy matte leather high-neck top with subtle metallic gold chain belt accents, expressive hands posed near waist, crisp strobe lighting, Hasselblad optical clarity.',
    A2_snoot_spotlight:
      'Moody low-key dark charcoal-brown studio portrait. A narrow circular snoot spotlight beam illuminates only her eyes, nose bridge, and parted satin red lips while wavy dark hair, layered pearl necklaces, and cream draped top fall into velvety shadow. Leave clean dark negative space in the bottom 18%.',
    A3_crowd_motion_blur:
      'Editorial metropolitan street-fashion shot: she stands dead-center and razor-sharp in an oversized structured matte-black wool coat with sleek wet-look hair gazing calmly straight into the lens, while foreground and background commuters rush past in dramatic horizontal slow-shutter motion blur. Cool desaturated glass-building palette, 50mm lens, subtle film grain.',
    A4_afterglow_light_trails:
      'Ethereal three-quarter side-profile portrait positioned slightly right of center looking thoughtfully downward, wearing a tailored cool-grey blazer over a crisp white shirt and dark silk tie. Artistic horizontal slow-shutter motion blur trails and soft silver-blue and warm-amber light streaks drifting off her silhouette to the left against a misty silver-grey studio backdrop. Leave clean lower 22% negative space.',
    B1_vogue_duo_contrast:
      'High-fashion magazine portrait seated gracefully on a minimalist light-wood cube wearing a sculpted black puff-sleeve blazer, sheer black tights, and delicate gold layered jewelry with confident direct gaze. Smooth neutral warm olive-grey seamless studio backdrop, balanced editorial lighting, clean uncluttered top 22% headroom above her head.',
    B2_bw_neon_editorial:
      'Avant-garde black-and-white high-angle urban plaza fashion shot: she reclines effortlessly on geometric city paving stones in a voluminous sculptural white tulle dress paired with chunky sneakers, modern steel-and-glass towers and a distant cyclist in the background. High-contrast monochrome Leica film grain, clean top 22% space.',
    B3_frame_in_frame_paper:
      'Intimate high-fashion beauty close-up peering directly at the camera through an organic curved matte medium-grey paper cutout foreground frame, raising one graceful hand with silver gemstone rings and slate-grey nails near her cheek. Luminous porcelain skin, soft directional beauty dish light, clean matte grey paper at top 20% and lower-right.',
    B4_crimson_studio_glam:
      'High-glamour studio portrait seated with effortless poise in a deep oxblood red armchair against a rich crimson-red paneled wall and black-and-white checkerboard floor. Wearing a glossy burgundy patent leather trench coat and dark slingback heels, cool chin-up gaze, rich cinematic lighting, clean crimson top 22%.',
    B5_sunlit_sculpture:
      'Sun-drenched golden-hour oceanside editorial portrait framed by a large sculptural white pleated paper fan casting crisp architectural shadows behind her. Wearing a flowing ivory silk draped blouse and bold gold sculptural earrings, one hand softly shielding sunlight beside her eye, clean pale sky and fan area at top 22%.',
    C1_focus_eye_strip:
      'Ultra-close-up symmetrical beauty portrait with both hands gently framing the sides of her face, one eye softly winking and the other looking intensely into the lens, wispy dark bangs across forehead, natural rosy blush and satin lips. Clean neutral light-grey studio backdrop, razor-sharp eye focus, clean top 18%.',
    C2_sharp_slice_blur:
      'Dramatic high-fashion half-body portrait wearing a vivid crimson-red structured leather jacket, head tilted slightly back with one hand touching her jawline in an expressive alt-pop pose against a clean dark charcoal studio backdrop. Crisp rim lighting, rich crimson saturation, centered framing.',
    C3_torn_paper_eye_reveal:
      'Extreme macro beauty close-up focusing tightly across both eyes and upper nose bridge, preserving her exact eye shape, delicate lashes, and refined natural makeup. Clean bright ivory studio lighting, razor-sharp iris catchlights, eyes aligned horizontally right across the vertical center band of the frame.',
    C4_split_outline_type:
      'Sunlit golden-hour beauty portrait positioned slightly right of center. Warm dappled leaf shadows dancing across her cheek, nose, and collarbone, wearing a delicate cream floral sundress and fine gold chain, soft natural wind-swept hair against a warm beige sunlit wall.',
    D1_pop_halftone:
      'Playful 0.5x ultra-wide-angle high-angle close-up portrait wearing trendy thick black-rimmed glasses and a mustard-yellow corduroy overshirt over a white tee, leaning toward the lens with a bright cheeky smile against a clean off-white studio backdrop, vivid pop-art editorial lighting.',
    D2_grunge_torn_red:
      'Edgy street-editorial portrait wearing an oversized matte-black streetwear tee and dark trousers with cool tousled dark hair and an aloof chin-tilted gaze against a clean neutral grey studio backdrop. High-contrast monochrome-ready sculptural lighting.',
    D3_y2k_silver_zine:
      'Cool Y2K cyber-street editorial three-quarter portrait wearing sleek black wraparound sporty sunglasses and a textured snow-white faux-fur zip jacket over a crisp white tee against a clean light silver-grey studio backdrop with crisp editorial flash lighting.'
  };

  return [`Create a ${framing}.`, identityDirective, sceneByPreset[preset], platformNote, NO_TEXT_GUARD]
    .filter(Boolean)
    .join(' ');
}
