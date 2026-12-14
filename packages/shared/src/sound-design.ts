import { z } from 'zod';
import type { motionAssetIds } from './motion-assets.js';

/** Procedurally synthesized, licence-free sound cues used by the Runtime mixer. */
export const soundCueIds = ['whoosh', 'tick', 'pop', 'pen', 'chime', 'boom', 'riser'] as const;
export type SoundCueId = typeof soundCueIds[number];

/** Built-in curated licence-free BGM bed moods shipped with the Runtime sound pack. */
export const soundMoodIds = ['cinematic-tech', 'warm-editorial', 'upbeat-product'] as const;
export type SoundMoodId = typeof soundMoodIds[number];

export const soundMoodLabels: Record<SoundMoodId, { zh: string; en: string }> = {
  'cinematic-tech': { zh: '暗色科技氛围', en: 'Cinematic Tech' },
  'warm-editorial': { zh: '暖色叙事钢琴', en: 'Warm Editorial' },
  'upbeat-product': { zh: '现代产品律动', en: 'Upbeat Product' }
};

export type SoundCueCategory = 'transition' | 'focus' | 'ui' | 'emphasis';

export type SoundCueMeta = {
  id: SoundCueId;
  category: SoundCueCategory;
  name: readonly [string, string];
  description: readonly [string, string];
  sample: string;
};

export type SoundMoodMeta = {
  id: SoundMoodId;
  name: readonly [string, string];
  description: readonly [string, string];
  matchedStyles: readonly [string, string];
  sample: string;
};

export const soundMoodCatalog: readonly SoundMoodMeta[] = [
  {
    id: 'cinematic-tech',
    name: ['暗色科技氛围', 'Cinematic Tech'],
    description: ['低频脉冲与深空氛围铺底，沉稳克制、不抢口播人声。', 'Deep atmospheric synth bed with restrained pulse; sits cleanly under voiceover.'],
    matchedStyles: ['深空剧场', 'Night Keynote'],
    sample: '/sound-previews/bed-cinematic-tech.m4a'
  },
  {
    id: 'warm-editorial',
    name: ['暖色叙事钢琴', 'Warm Editorial'],
    description: ['温润原声钢琴与轻弦乐织体，适合慢节奏叙事、人物与深度解读。', 'Warm acoustic piano and subtle strings for storytelling, essays and financial briefs.'],
    matchedStyles: ['画报特刊 · 财经头版 · 东方留白 · 轻漫手账', 'Editorial · Broadsheet · Scroll · Light Zine'],
    sample: '/sound-previews/bed-warm-editorial.m4a'
  },
  {
    id: 'upbeat-product',
    name: ['现代产品律动', 'Upbeat Product'],
    description: ['明快利落的现代电子律动，适合产品发布、工具演示与快评盘点。', 'Crisp modern rhythmic groove for product demos, SaaS showcases and fast takes.'],
    matchedStyles: ['产品手册 · 先锋海报 · 清透展台', 'Manual · Poster · SaaS Showcase'],
    sample: '/sound-previews/bed-upbeat-product.m4a'
  }
];

export const soundCueCatalog: readonly SoundCueMeta[] = [
  {
    id: 'whoosh',
    category: 'transition',
    name: ['气流感扫掠', 'Airy whoosh'],
    description: ['柔顺低噪气流扫掠声，用于拉幕对照、画中画切入、镜头交接与章节转场。', 'Smooth filtered air sweep for wipes, PiP docks, camera handoffs and chapter turns.'],
    sample: '/sound-previews/whoosh.wav'
  },
  {
    id: 'tick',
    category: 'focus',
    name: ['精密轻咔', 'Precision tick'],
    description: ['极短促克制的机械轻咔声，用于局部聚焦、引线落点、数字锁定与列表磁吸。', 'Restrained mechanical tick for focus locks, callout pins, number locks and row snaps.'],
    sample: '/sound-previews/tick.wav'
  },
  {
    id: 'pop',
    category: 'ui',
    name: ['柔和气泡弹点', 'Soft UI pop'],
    description: ['圆润轻盈的界面弹点声，用于步骤接力、分支点亮、状态变更与对比卡片。', 'Clean rounded pop for step relays, branch highlights, state changes and cards.'],
    sample: '/sound-previews/pop.wav'
  },
  {
    id: 'pen',
    category: 'focus',
    name: ['纸面落笔', 'Paper pen stroke'],
    description: ['细腻的纸面走笔质感，用于手绘圈注、手绘划线、荧光笔划读与折线延展。', 'Delicate ink-on-paper stroke for drawn circles, underlines, highlight sweeps and charts.'],
    sample: '/sound-previews/pen.wav'
  },
  {
    id: 'chime',
    category: 'emphasis',
    name: ['通透确认铃', 'Clear chime'],
    description: ['清澈柔和的和声提示音，用于交付结果出现与品牌 3D 翻转换标定格。', 'Warm harmonic chime for delivered results and logo reveal lock-ins.'],
    sample: '/sound-previews/chime.wav'
  },
  {
    id: 'boom',
    category: 'emphasis',
    name: ['低频重锤', 'Sub boom'],
    description: ['沉稳有分量的低频落点，用于开场大标题重音与核心反转定调。', 'Controlled low-end impact for opening title strikes and major thesis pivots.'],
    sample: '/sound-previews/boom.wav'
  },
  {
    id: 'riser',
    category: 'transition',
    name: ['情绪推升', 'Tension riser'],
    description: ['平缓递进的音高/滤波推升，用于揭晓高潮结论或大转折前的蓄势。', 'Smooth upward swell building anticipation right before a major reveal or chapter turn.'],
    sample: '/sound-previews/riser.wav'
  }
];

export const customBgmContentTypes = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/flac'
] as const;

export const customBgmPinSchema = z.object({
  versionId: z.string().min(1).max(120),
  filename: z.string().min(1).max(240),
  contentType: z.enum(customBgmContentTypes),
  byteSize: z.number().int().positive().max(32 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();
export type CustomBgmPin = z.infer<typeof customBgmPinSchema>;

/** Maps a visual theme, style name, topic hint, or explicit mood preference to a built-in BGM mood. */
export function resolveSoundMood(hint?: {
  mood?: SoundMoodId | 'auto' | null;
  themeId?: string | null;
  styleName?: string | null;
  topicHint?: string | null;
}): SoundMoodId {
  if (hint?.mood && hint.mood !== 'auto' && (soundMoodIds as readonly string[]).includes(hint.mood)) {
    return hint.mood;
  }
  const probe = `${hint?.themeId ?? ''} ${hint?.styleName ?? ''}`.toLowerCase();
  const topic = (hint?.topicHint ?? '').toLowerCase();
  if (/night|keynote|vibe-noir|noir|dark|cinematic|tech|ai|cyber|暗色|暗黑|科技|发布会|大片|硬核|纪录/.test(probe)) {
    return 'cinematic-tech';
  }
  if (/kinetic|bold|news-spotlight|spotlight|product|launch|promo|bright|grid|trend|upbeat|快讯|情报|高能|产品|快闪|榜单/.test(probe)) {
    return 'upbeat-product';
  }
  // Genre-aware override: fast-paced AI/CLI/tech product launches shouldn't get sleepy 90 BPM piano just because the canvas is light paper.
  if (topic && /(?:\b(?:cli|api|ai|agent|codex|claude|github|sdk|mcp|saas)\b|开源|命令行|新工具|追热|效率|软件工作流|产品实测)/u.test(topic)) {
    return 'upbeat-product';
  }
  if (/paper|warm|editorial|magazine|story|essay|financial|brief|botanical|note|暖色|杂志|叙事|人文|书卷|温润|财经|商业|手账|生活|工作台/.test(probe)) {
    return 'warm-editorial';
  }
  return 'cinematic-tech';
}

export type VoiceProfileHint = 'cinematic-authoritative' | 'warm-storyteller' | 'crisp-presenter';

/** Maps a film mood/theme to a recommended narration voice archetype. */
export function recommendVoiceProfile(hint?: {
  mood?: SoundMoodId | 'auto' | null;
  themeId?: string | null;
  styleName?: string | null;
}): VoiceProfileHint {
  const mood = resolveSoundMood(hint);
  if (mood === 'cinematic-tech') return 'cinematic-authoritative';
  if (mood === 'warm-editorial') return 'warm-storyteller';
  return 'crisp-presenter';
}

/** Default restrained cue per motion asset. Styles may override or silence a cue. */
export const motionSoundCues: Record<typeof motionAssetIds[number], SoundCueId | null> = {
  'focus-region': 'tick', 'guide-to-target': 'tick', 'state-change': 'pop', 'reveal-result': 'chime',
  'before-after': 'whoosh', 'paired-compare': 'pop', 'step-relay': 'pop', 'object-relay': 'whoosh',
  'camera-handoff': 'whoosh', 'branch-return': 'pop', 'category-map': 'pop', 'line-chart': 'pen',
  'number-lock': 'tick', 'handdraw-circle': 'pen', 'handdraw-underline': 'pen',
  'loupe-magnify': 'tick', 'callout-pin': 'tick',
  'text-highlight-sweep': 'pen', 'kinetic-title-stack': 'pop', 'quote-unveil': null, 'keyword-stamp': 'pop', 'typewriter-cursor': 'tick',
  'bar-race-compare': 'pop', 'metric-ring': 'tick', 'milestone-timeline': 'tick',
  'checklist-tick': 'tick', 'pros-cons-split': 'pop', 'deck-fan-overview': 'whoosh', 'card-strip-sweep': 'pop',
  'depth-push': null, 'pip-dock': 'whoosh', 'wipe-transition': 'whoosh',
  'row-embed': 'tick', 'diagonal-sweep': 'whoosh', 'logo-flip-reveal': 'chime',
  'voice-prompt-send': 'pop', 'blinds-slice-transition': 'whoosh',
  'pain-stack-chaos': 'boom', 'orbit-ring-bloom': 'chime', 'drag-drop-handoff': 'pop', 'strikethrough-pivot': 'boom',
  'multi-waypoint-camera': 'whoosh', 'flip-layout-morph': 'pop', 'shape-morph-evolution': 'whoosh',
  'spatial-25d-stage': null, 'lottie-theme-accent': 'chime'
};

/** Optional per-production switch; BGM, SFX, and broadcast vocal mastering default to on. */
export const soundDesignOptionSchema = z.object({
  bgm: z.boolean(),
  sfx: z.boolean(),
  mood: z.enum(['auto', ...soundMoodIds]).optional(),
  voiceMaster: z.boolean().optional(),
  customBgmVersionId: z.string().min(1).max(120).optional()
}).strict();
export type SoundDesignOption = z.infer<typeof soundDesignOptionSchema>;

/** Delivery loudness for social feeds. */
export const soundDesignLoudness = { integratedLufs: -16, tolerance: 1.5, maxTruePeakDb: -1 } as const;
