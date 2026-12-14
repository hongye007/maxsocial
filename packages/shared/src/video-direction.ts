import { z } from 'zod';
import { builtinSkillReleases } from './skill-releases.js';

// Knowledge-only Skill vendored at skills/video-direction/SKILL.md. The Runtime
// verifies this hash before using the text as writing guidance.
const direction = builtinSkillReleases['video-direction'];
export const videoDirectionSkill = {
  id: 'video-direction', name: direction.nameEn, nameZh: direction.nameZh, version: direction.version, sha256: direction.sha256
} as const;

export const videoGenres = ['promo', 'tutorial', 'review', 'roundup', 'explainer', 'story', 'opinion'] as const;
export const videoGenreSchema = z.enum(videoGenres);
export type VideoGenre = z.infer<typeof videoGenreSchema>;

export const presentationModes = ['faceless-tts', 'avatar-tts', 'human-on-camera'] as const;
export const presentationModeSchema = z.enum(presentationModes);
export type PresentationMode = z.infer<typeof presentationModeSchema>;
export const presentationModeLabels: Record<PresentationMode, { zh: string; en: string; descZh: string; descEn: string }> = {
  'faceless-tts': {
    zh: '无人出镜 + TTS',
    en: 'Faceless + TTS',
    descZh: '整轨配音驱动大字动效、数据卡与案例画面，低门槛高频更新',
    descEn: 'Full voiceover paired with kinetic typography, metric cards, and visual inserts'
  },
  'avatar-tts': {
    zh: '数字人出镜 + TTS',
    en: 'AI Avatar + TTS',
    descZh: '整轨配音 + 分段数字人出镜与观点插卡混排，兼顾人设与批量生产',
    descEn: 'Continuous voiceover alternating between avatar presenter shots and full-screen visual inserts'
  },
  'human-on-camera': {
    zh: '真人出镜 + 口播精剪',
    en: 'Human Talking-Head',
    descZh: '提词拍摄 + 自动去口癖/废条/气口精剪 + 字幕动效包装',
    descEn: 'Teleprompter script, automated rough-cut of fillers/retakes/silences, and motion graphic packaging'
  }
};

export const narrationDensities = ['full', 'sparse', 'none'] as const;
export const narrationDensitySchema = z.enum(narrationDensities);
export type NarrationDensity = z.infer<typeof narrationDensitySchema>;
export const narrationDensityLabels: Record<NarrationDensity, { zh: string; en: string; descZh: string; descEn: string }> = {
  full: { zh: '标准口播', en: 'Full narration', descZh: '3.8–4.2 字/秒，适合盘点、解读、教程与测评', descEn: '~4 chars/s for roundups, explainers, tutorials' },
  sparse: { zh: '少口播（短句留白）', en: 'Sparse narration', descZh: '全片 4–8 句短句，镜间留白让画面与动效演出来', descEn: '4–8 short punchy lines with visual breathing room' },
  none: { zh: '无口播（纯大字）', en: 'No voiceover', descZh: '无人声，全靠画面大字、真实演示与配乐推进', descEn: 'Music & on-screen typography only' },
};

export const narrationTones = ['conversational', 'editorial', 'sharp', 'minimal'] as const;
export const narrationToneSchema = z.enum(narrationTones);
export type NarrationTone = z.infer<typeof narrationToneSchema>;
export const narrationToneLabels: Record<NarrationTone, { zh: string; en: string }> = {
  conversational: { zh: '朋友聊干货（自然口语）', en: 'Conversational' },
  editorial: { zh: '克制客观（报道质感）', en: 'Editorial' },
  sharp: { zh: '犀利直给（反差短平快）', en: 'Sharp & direct' },
  minimal: { zh: '极简宣言（留白高级感）', en: 'Minimal manifesto' },
};

export const videoBeatRoles = ['hook', 'empathy', 'claim', 'turn', 'proof', 'payoff', 'cta', 'step', 'verdict', 'item', 'context'] as const;
export const beatVisualSlots = ['speaker_primary', 'visual_insert'] as const;
export const beatVisualSlotSchema = z.enum(beatVisualSlots);
export type BeatVisualSlot = z.infer<typeof beatVisualSlotSchema>;

export const videoDirectionSchema = z.object({
  genre: videoGenreSchema,
  audience: z.string().trim().min(1).max(120),
  promise: z.string().trim().min(1).max(60),
  /** Only when the user or template fixes a duration. Otherwise duration follows the content (see estimatedSeconds). */
  targetSeconds: z.number().int().min(6).max(600).optional(),
  basis: z.string().trim().min(1).max(160),
  narrationDensity: narrationDensitySchema.optional(),
  narrationTone: narrationToneSchema.optional(),
  presentationMode: presentationModeSchema.optional(),
  /** Narration brief: the one thing viewers remember, how items are tied together, and where the hook is paid off. */
  takeaway: z.string().trim().min(1).max(40).optional(),
  throughline: z.enum(['thesis', 'frame']).optional(),
  hookPayoff: z.array(z.number().int().min(1).max(20)).max(8).optional(),
}).strict();

/** One roundup/review item, filled from sources before any line is written. Narration speaks the card. */
export const videoItemCardSchema = z.object({
  name: z.string().trim().min(1).max(80),
  identity: z.string().trim().min(1).max(40),
  who: z.string().trim().min(1).max(80),
  moment: z.string().trim().min(1).max(120),
  outcome: z.string().trim().min(1).max(160),
  proof: z.string().trim().min(1).max(200).optional(),
  source: z.string().trim().min(1).max(300).optional(),
  beats: z.array(z.number().int().min(1).max(20)).min(1).max(4)
}).strict();
export type VideoItemCard = z.infer<typeof videoItemCardSchema>;

export const videoBeatSchema = z.object({
  role: z.enum(videoBeatRoles),
  narration: z.string().trim().min(1).max(500),
  visual: z.string().trim().min(1).max(300),
  evidence: z.string().trim().min(1).max(200).optional(),
  visualSlot: beatVisualSlotSchema.optional()
}).strict();

export const videoDraftNotesSchema = z.object({
  unverified: z.array(z.string().trim().min(1).max(300)).max(12).default([]),
  claimsToConfirm: z.array(z.string().trim().min(1).max(300)).max(12).default([]),
  materialGaps: z.array(z.string().trim().min(1).max(300)).max(12).default([])
}).strict();

export const productionRouteKinds = ['skill', 'template', 'capture-motion', 'text-motion', 'carousel', 'shooting-list'] as const;
export const productionRouteSchema = z.object({
  kind: z.enum(productionRouteKinds),
  reason: z.string().trim().min(1).max(240),
  missing: z.string().trim().min(1).max(240).optional()
}).strict();
export type ProductionRoute = z.infer<typeof productionRouteSchema>;

/** Average spoken rate used to turn a target duration into a character budget. */
export const chineseSpeechCharsPerSecond = 4.2;
/** Matches the Runtime's default reading pace for films without voiceover. */
export const silentReadingCharsPerSecond = 6.5;
/** Sparse and silent films are paced by shots, not by spoken length: each beat holds about this long on screen. */
export const shotDwellSeconds = 5;

/** Approximate spoken length in Chinese-character units. Latin words and numbers count as two units. */
export function spokenLength(text: string) {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words = text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?|\d+(?:[.,]\d+)?/g)?.length ?? 0;
  return han + words * 2;
}

/** Fill narration/visual from beats so downstream voice and render stages keep their contract. */
export function normalizeVideoDraftInput(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const draft = raw as Record<string, unknown>;
  if (!Array.isArray(draft.beats) || !draft.beats.length) return raw;
  const beats = draft.beats as Array<Record<string, unknown>>;
  if (!beats.every(beat => typeof beat?.narration === 'string' && typeof beat?.visual === 'string')) return raw;
  return { ...draft, narration: beats.map(beat => beat.narration), visual: beats.map(beat => beat.visual) };
}

/** Skill candidates the writer was offered; identity fields are copied from here, never trusted from the model. */
export type CreativeSkillIdentity = { skillVersionId: string; id: string; commit: string; entrySha256: string };

const draftKeys = ['voiceMode', 'reusableVisualAssets', 'creativeSkill', 'title', 'narration', 'visual', 'template', 'direction', 'beats', 'items', 'notes', 'productionRoute'] as const;
const directionKeys = ['genre', 'audience', 'promise', 'targetSeconds', 'basis', 'narrationDensity', 'narrationTone', 'presentationMode', 'takeaway', 'throughline', 'hookPayoff'] as const;
const itemKeys = ['name', 'identity', 'who', 'moment', 'outcome', 'proof', 'source', 'beats'] as const;
const beatKeys = ['role', 'narration', 'visual', 'evidence', 'visualSlot'] as const;
const styleKeys = ['name', 'description', 'referenceAssetId'] as const;

function pick(value: unknown, keys: readonly string[], path: string, dropped: string[]): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (keys.includes(key)) out[key] = item;
    else dropped.push(`${path}${key}`);
  }
  return out;
}

/**
 * Lossless clean-up before the strict draft schema. It only removes keys the schema does not declare,
 * treats a non-numeric targetSeconds (a copied placeholder) as unset and drops empty optional strings.
 * Skill identity fields (id, version, commit, entry hash) are restored from the offered candidate selected
 * by skillVersionId. Nothing is guessed: with no matching candidate the model's value is kept so validation fails visibly.
 * Every change is reported in `dropped`.
 */
export function sanitizeVideoDraftInput(raw: unknown, candidates: readonly CreativeSkillIdentity[] = []): { value: unknown; dropped: string[] } {
  const dropped: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { value: raw, dropped };
  const draft = pick(raw, draftKeys, '', dropped) as Record<string, unknown>;
  if (draft.direction) {
    const direction = pick(draft.direction, directionKeys, 'direction.', dropped) as Record<string, unknown>;
    if ('targetSeconds' in direction && (typeof direction.targetSeconds !== 'number' || !Number.isFinite(direction.targetSeconds))) {
      delete direction.targetSeconds; dropped.push('direction.targetSeconds(non-numeric)');
    }
    for (const key of ['takeaway', 'throughline', 'narrationDensity', 'narrationTone', 'presentationMode']) {
      if (key in direction && (direction[key] === '' || direction[key] === null)) { delete direction[key]; dropped.push(`direction.${key}(empty)`); }
    }
    draft.direction = direction;
  }
  if (Array.isArray(draft.items)) draft.items = draft.items.map((item, index) => pick(item, itemKeys, `items.${index}.`, dropped));
  if (Array.isArray(draft.beats)) draft.beats = draft.beats.map((beat, index) => pick(beat, beatKeys, `beats.${index}.`, dropped));
  const skill = draft.creativeSkill;
  if (skill && typeof skill === 'object' && !Array.isArray(skill)) {
    const choice = { ...(skill as Record<string, unknown>) };
    const match = candidates.find(candidate => candidate.skillVersionId === choice.skillVersionId);
    if (match) {
      for (const key of ['id', 'commit', 'entrySha256'] as const) {
        if (choice[key] !== match[key]) { choice[key] = match[key]; dropped.push(`creativeSkill.${key}(restored)`); }
      }
    }
    if (choice.style) choice.style = pick(choice.style, styleKeys, 'creativeSkill.style.', dropped);
    draft.creativeSkill = choice;
  }
  return { value: draft, dropped };
}

const genreSignals: Array<[VideoGenre, RegExp]> = [
  ['review', /测评|评测|实测|好不好用|值不值|对比|横评|review/iu],
  ['tutorial', /教程|怎么用|如何使用|上手|入门|步骤|手把手|how to|tutorial/iu],
  ['roundup', /盘点|榜单|合集|精选|本周|top\s?\d|roundup/iu],
  ['opinion', /观点|快评|反常识|洞察|吐槽|口播观点|别再|其实大多数|opinion|hot take/iu],
  ['explainer', /复盘|解读|讲清|为什么|原因|来龙去脉|影响|explain/iu],
  ['promo', /宣传|推广|种草|上新|发布会|品牌片|介绍一下|介绍|promo|launch/iu]
];

const presentationModeSignals: Array<[PresentationMode, RegExp]> = [
  ['human-on-camera', /真人出镜|自己拍|口播实拍|实拍口播|真人口播|talking.?head|on.?camera/iu],
  ['avatar-tts', /数字人|虚拟主播|虚拟人|AI\s*分身|avatar/iu],
  ['faceless-tts', /无人出镜|不出镜|不露脸|纯动效|字卡口播|faceless/iu]
];

export function inferPresentationMode(request: string): PresentationMode | undefined {
  return presentationModeSignals.find(([, pattern]) => pattern.test(request))?.[0];
}

const silentSignal = /不要(?:配音|口播|人声|旁白)|无(?:口播|配音|人声|旁白)|没有(?:口播|配音|人声)|纯音乐|只(?:要|用)?(?:音乐|画面文字|字幕)|no (?:voice ?over|narration|voice)|without (?:voice ?over|narration)|music only|text only/iu;

/** True when the user explicitly asks for a film without voiceover. Deterministic so it does not depend on the writer echoing a field. */
export function requestsSilentVideo(request: string) {
  return silentSignal.test(request);
}

const sparseSignal = /少(?:口播|说话|配音|字)|短句(?:留白)?|极简(?:口播|文案)|留白|sparse(?: narration)?|minimal copy|punchy lines/iu;
export function inferNarrationDensity(request: string, genre?: VideoGenre): NarrationDensity {
  if (requestsSilentVideo(request)) return 'none';
  if (sparseSignal.test(request)) return 'sparse';
  if (genre === 'promo' && /发布会|宣传片|高能|上新|launch|teaser|trailer/iu.test(request)) return 'sparse';
  return 'full';
}

/** A hint from the user's wording. The writer may override it and records the final choice. */
export function inferVideoGenre(request: string): VideoGenre | undefined {
  return genreSignals.find(([, pattern]) => pattern.test(request))?.[0];
}

export type DraftIssue = { code: string; severity: 'error' | 'warning'; message: string; beat?: number };
export const scriptCriticScoreKeys = ['information', 'clarity', 'rhythm', 'listenability', 'ending'] as const;
export type ScriptCritic = {
  status: 'passed' | 'failed' | 'unavailable';
  restatement?: string;
  hookPaid?: boolean;
  scores?: Partial<Record<typeof scriptCriticScoreKeys[number], number>>;
  issues: string[];
};
export type DraftReview = { issues: DraftIssue[]; spokenChars: number; estimatedSeconds: number; budget?: { min: number; max: number };
  critic?: ScriptCritic; rounds?: number; blocked?: boolean; polished?: boolean };

/** Minimum per-dimension score the independent critic must give before a draft can be approved. */
export const scriptCriticPassScore = 3;

/** Normalizes the critic model's JSON. A missing restatement, an unpaid hook or any score below the bar fails. */
export function readScriptCritic(raw: unknown): ScriptCritic {
  if (!raw || typeof raw !== 'object') return { status: 'unavailable', issues: [] };
  const value = raw as Record<string, unknown>;
  const issues = Array.isArray(value.issues) ? value.issues.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim().slice(0, 300)).slice(0, 6) : [];
  const restatement = typeof value.restatement === 'string' && value.restatement.trim() ? value.restatement.trim().slice(0, 120) : undefined;
  const hookPaid = typeof value.hookPaid === 'boolean' ? value.hookPaid : undefined;
  const rawScores = value.scores && typeof value.scores === 'object' ? value.scores as Record<string, unknown> : {};
  const scores: ScriptCritic['scores'] = {};
  for (const key of scriptCriticScoreKeys) {
    const score = rawScores[key];
    if (typeof score === 'number' && Number.isFinite(score)) scores[key] = Math.max(1, Math.min(5, Math.round(score)));
  }
  const scoredKeys = scriptCriticScoreKeys.filter(key => typeof scores[key] === 'number');
  if (scoredKeys.length < 3) return { status: 'unavailable', ...(restatement ? { restatement } : {}), ...(hookPaid === undefined ? {} : { hookPaid }), scores, issues };
  const lowScores = scoredKeys.filter(key => scores[key]! < scriptCriticPassScore);
  const failed = !restatement || hookPaid === false || lowScores.length > 0 || value.pass === false;
  if (failed && !issues.length) issues.push(!restatement ? '评审无法用一句话复述全片观点，先明确 takeaway 并围绕它删减。'
    : hookPaid === false ? '开头钩子的承诺在正文里没有兑现。' : `评分未达标：${lowScores.join('、')}。`);
  return { status: failed ? 'failed' : 'passed', ...(restatement ? { restatement } : {}), ...(hookPaid === undefined ? {} : { hookPaid }), scores, issues };
}

export const draftReviewSchema = z.object({
  issues: z.array(z.object({
    code: z.string().min(1).max(60), severity: z.enum(['error', 'warning']), message: z.string().min(1).max(300),
    beat: z.number().int().min(0).max(20).optional()
  }).strict()).max(40),
  spokenChars: z.number().int().min(0),
  estimatedSeconds: z.number().min(0),
  budget: z.object({ min: z.number().int().min(0), max: z.number().int().min(0) }).strict().optional(),
  critic: z.object({
    status: z.enum(['passed', 'failed', 'unavailable']),
    restatement: z.string().max(120).optional(),
    hookPaid: z.boolean().optional(),
    scores: z.object(Object.fromEntries(scriptCriticScoreKeys.map(key => [key, z.number().int().min(1).max(5).optional()]))).strict().optional(),
    issues: z.array(z.string().max(300)).max(6)
  }).strict().optional(),
  rounds: z.number().int().min(0).max(5).optional(),
  blocked: z.boolean().optional(),
  polished: z.boolean().optional()
}).strict();

const disclaimerPhrases = ['尚未实测', '未经实测', '暂未实测', '尚未验证', '有待验证', '尚未测试', '目前无法确认'];
const reportedSpeech = ['官网称', '官网显示', '官网展示', '官网提到', '官方称', '据官网', '据官方', '页面提供', '页面显示'];
const fillerPhrases = ['无论你是', '惊喜的地方', '值得一提的是', '不仅如此', '更重要的是', '换句话说', '与此同时', '轻松实现', '全方位', '综上', '总而言之', '总之'];
const closingFillerPhrases = ['以上就是', '下期见', '记得点赞', '点个关注', '一键三连', '点赞关注', '感谢观看', '我们下期'];
const tourPattern = /(?<!(?:不用|无需|不必|告别|不再|别再))(?:进入|打开|来到|切换到)[^，。！？]{0,8}(?:页|页面|栏目|标签|区域)|(?<!(?:不用|无需|不必|告别|不再|别再))在[^，。！？]{0,8}页面/u;

/** Latin-script names (brands, repos, products) that a listener has to parse; common acronyms, tech terms and units are ignored. */
const commonLatin = new Set([
  'AI', 'API', 'UI', 'UX', 'APP', 'APPS', 'PDF', 'SDK', 'CLI', 'URL', 'XSS', 'SQL', 'JS', 'TS', 'CSS', 'HTML',
  'GPU', 'CPU', 'RAM', 'PPT', 'TOP', 'VS', 'OK', 'K', 'GB', 'MB', 'KB', 'MS', 'S', 'STAR', 'STARS', 'GITHUB',
  'AGENT', 'MCP', 'SAAS', 'ROI', 'PYTHON', 'DOCKER', 'MAC', 'MACOS', 'IOS', 'IPHONE', 'LLM', 'VLM', 'TTS', 'ASR', 'BGM', 'MD'
]);
export function properNouns(text: string) {
  const found = text.match(/[A-Za-z][A-Za-z0-9.+#-]*(?:[ ][A-Z][A-Za-z0-9.+#-]*)*/g) ?? [];
  return [...new Set(found.map(word => word.trim()).filter(word => !commonLatin.has(word.toUpperCase())))];
}

type ReviewableDraft = {
  voiceMode?: 'narrated' | 'none';
  narration: readonly string[];
  visual: readonly string[];
  direction?: z.infer<typeof videoDirectionSchema>;
  beats?: ReadonlyArray<z.infer<typeof videoBeatSchema>>;
  items?: ReadonlyArray<VideoItemCard>;
};

/** Deterministic script checks. Errors justify one rewrite; warnings are shown to reviewers. */
export function reviewVideoDraft(draft: ReviewableDraft, context: { sourced?: boolean } = {}): DraftReview {
  const issues: DraftIssue[] = [];
  const lines = draft.beats?.map(beat => beat.narration) ?? draft.narration;
  const spokenChars = lines.reduce((sum, line) => sum + spokenLength(line), 0);
  const direction = draft.direction;
  const density: NarrationDensity = draft.voiceMode === 'none' || direction?.narrationDensity === 'none'
    ? 'none'
    : direction?.narrationDensity === 'sparse'
      ? 'sparse'
      : 'full';
  const silent = density === 'none';
  const sparse = density === 'sparse';
  // Silent drafts are read, not spoken; sparse drafts intentionally leave visual breathing gaps between punchy lines.
  const charsPerSecond = silent ? silentReadingCharsPerSecond : chineseSpeechCharsPerSecond;
  const label = silent ? '画面文字' : sparse ? '少口播短句' : '口播';
  // Full narration is timed by speech; sparse and silent films by the number of shots and their dwell time.
  const estimatedSeconds = sparse || silent
    ? Math.max(Math.round((spokenChars / charsPerSecond) * 10) / 10, lines.length * shotDwellSeconds)
    : Math.round((spokenChars / charsPerSecond) * 10) / 10;
  const genre = direction?.genre;
  let budget: DraftReview['budget'];

  if (!direction) {
    issues.push({ code: 'direction_missing', severity: 'warning', message: '草稿没有标明体裁、受众和承诺。' });
  } else {
    if (direction.targetSeconds) {
      const target = direction.targetSeconds * charsPerSecond;
      budget = sparse
        ? { min: Math.max(16, Math.round(direction.targetSeconds * 0.8)), max: Math.max(48, Math.round(direction.targetSeconds * 2.5)) }
        : { min: Math.round(target * (silent ? 0.4 : 0.6)), max: Math.round(target * 1.25) };
      if (spokenChars > budget.max) issues.push({ code: 'over_budget', severity: 'error',
        message: `${label}约 ${spokenChars} 字，目标 ${direction.targetSeconds} 秒建议不超过约 ${budget.max} 字，可适度精简。` });
      else if ((sparse || silent) && estimatedSeconds < direction.targetSeconds * 0.6) issues.push({ code: 'under_budget', severity: 'warning',
        message: `只有 ${lines.length} 个镜头，按每镜约 ${shotDwellSeconds} 秒撑不满 ${direction.targetSeconds} 秒，考虑增加演示镜头。` });
      else if (!sparse && !silent && spokenChars < budget.min) issues.push({ code: 'under_budget', severity: 'warning',
        message: `${label}约 ${spokenChars} 字，撑不满 ${direction.targetSeconds} 秒，确认画面是否留有足够演示时间。` });
    } else if (!silent && !sparse && estimatedSeconds > 180) issues.push({ code: 'too_long_for_short', severity: 'warning',
      message: `口播约 ${estimatedSeconds} 秒，超过 3 分钟，考虑减少条目或拆成系列。` });
  }
  if (!draft.beats?.length) {
    issues.push({ code: 'beats_missing', severity: 'warning', message: '口播和画面没有逐段对应。' });
  } else if (draft.beats.length !== draft.narration.length || draft.beats.length !== draft.visual.length) {
    issues.push({ code: 'beats_mismatch', severity: 'error', message: '口播、画面与节拍数量不一致。' });
  }

  lines.forEach((line, index) => {
    if (sparse && spokenLength(line) > 28) {
      issues.push({ code: 'sparse_beat_too_long', severity: 'warning', beat: index,
        message: `第 ${index + 1} 段在少口播模式下超过 28 字，建议压缩为更精炼的一句话，把展示交给画面。` });
    }
    for (const phrase of reportedSpeech) if (line.includes(phrase)) issues.push({ code: 'reported_speech', severity: 'error', beat: index,
      message: `第 ${index + 1} 段使用转述腔「${phrase}」，建议改为直接对观众说。` });
    if (genre !== 'review') for (const phrase of disclaimerPhrases) if (line.includes(phrase)) issues.push({ code: 'disclaimer_in_narration', severity: 'error', beat: index,
      message: `第 ${index + 1} 段含免责句「${phrase}」，未核实的内容建议移入 notes.unverified。` });
    for (const phrase of fillerPhrases) if (line.includes(phrase)) issues.push({ code: 'filler', severity: 'error', beat: index,
      message: `第 ${index + 1} 段含 AI 高频套话「${phrase}」，建议改得更像真人说话。` });
    if (index === lines.length - 1) {
      for (const phrase of closingFillerPhrases) if (line.includes(phrase)) issues.push({ code: 'closing_filler', severity: 'error', beat: index,
        message: `收尾段含常见套话「${phrase}」，可改为回调开头、反转金句或低门槛互动。` });
    }
    if (tourPattern.test(line)) issues.push({ code: 'tour_phrasing', severity: 'error', beat: index,
      message: `第 ${index + 1} 段偏页面导航描述，建议改成观众能立刻得到的结果。` });
    for (const sentence of line.split(/[。！？!?；;]/u)) {
      if ((sentence.match(/、/gu)?.length ?? 0) >= 3) {
        issues.push({ code: 'enumeration', severity: 'warning', beat: index, message: `第 ${index + 1} 段一句里并列了四项以上，拆开或删减。` });
        break;
      }
    }
  });

  // Detect 3+ consecutive mechanical rank-list openers ("第五名…第四名…第三名…") with identical comma rhythm.
  let rankStreak = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^第[一二三四五六七八九十\d]+[名个条]/u.test(lines[i]!.trim())) {
      rankStreak++;
      if (rankStreak >= 3) {
        issues.push({ code: 'robotic_parallelism', severity: 'warning', beat: i,
          message: '连续多段以相同「第X名…」句式开头，建议变换过渡语和句式节奏，避免报菜名感。' });
        break;
      }
    } else {
      rankStreak = 0;
    }
  }

  // Single-line overload: warn when a single sentence packs 4+ unfamiliar Latin brand/repo names,
  // allowing natural benchmark comparisons (e.g. "Cursor / Linear / Stripe" or "开源版 OpusClip").
  const isLongFormSpeech = genre === 'tutorial' || genre === 'explainer' || genre === 'story' || genre === 'opinion' || context.sourced === false;
  const lineLimit = silent ? 14 : genre === 'roundup' ? 36 : isLongFormSpeech ? 58 : 48;
  const maxProperNounsPerSentence = genre === 'roundup' ? 3 : 4;
  lines.forEach((line, index) => {
    for (const sentence of line.split(/[。！？!?；;]/u)) {
      const names = properNouns(sentence);
      if (names.length >= maxProperNounsPerSentence) {
        issues.push({ code: 'proper_noun_overload', severity: 'error', beat: index,
          message: `第 ${index + 1} 段一句里出现了 ${names.length} 个英文专有名词（${names.join('、')}），建议适度拆句方便口播。` });
        break;
      }
    }
    if (!sparse && !silent) for (const sentence of line.split(/[。！？!?；;]/u)) {
      const len = spokenLength(sentence);
      if (len > lineLimit) {
        issues.push({ code: 'sentence_too_long', severity: 'error', beat: index,
          message: `第 ${index + 1} 段有一句约 ${len} 字，建议拆成更顺口的长短句。` });
        break;
      }
    }
    if (silent && spokenLength(line) > lineLimit) issues.push({ code: 'card_too_long', severity: 'warning', beat: index,
      message: `第 ${index + 1} 张字卡超过 ${lineLimit} 字，建议压缩成一眼能读完的短句。` });
  });
  const totalNames = lines.reduce((sum, line) => sum + properNouns(line).length, 0);
  if (estimatedSeconds > 0 && totalNames > Math.max(4, Math.ceil(estimatedSeconds / 8))) issues.push({ code: 'proper_noun_density', severity: 'warning',
    message: `全片约 ${totalNames} 个英文专有名词，建议给生僻项目配一句大白话定位。` });

  // Questions: warn if mid-body items overuse rhetorical questions (excluding opening hook & closing CTA).
  const totalQuestions = lines.filter(line => /[？?]/u.test(line)).length;
  if (genre === 'roundup' && totalQuestions > 2) issues.push({ code: 'question_overload', severity: 'error',
    message: `盘点全片有 ${totalQuestions} 段用问句，建议减少重复反问、改用直击痛点或对比过渡。` });

  // Repeated sentence openers (first two characters) three times in a row.
  let openerStreak = 1;
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]!.trim().slice(0, 2), b = lines[i]!.trim().slice(0, 2);
    openerStreak = a && a === b ? openerStreak + 1 : 1;
    if (openerStreak >= 3) { issues.push({ code: 'repeated_opener', severity: 'warning', beat: i,
      message: `连续 ${openerStreak} 段都以「${b}」开头，如非刻意排比建议变换过渡语。` }); break; }
  }

  // Narration brief: takeaway and hook payoff must exist and point at real beats.
  if (direction && !silent) {
    if (!direction.takeaway) issues.push({ code: 'takeaway_missing', severity: 'warning', message: '没有写出观众看完记住的一件事（takeaway）。' });
    if (!direction.hookPayoff?.length) issues.push({ code: 'hook_payoff_missing', severity: 'warning',
      message: '没有标出正文哪一段兑现了开头钩子的承诺（hookPayoff）。' });
    else if (direction.hookPayoff.some(beat => beat < 2 || beat > lines.length)) issues.push({ code: 'hook_payoff_invalid', severity: 'error',
      message: 'hookPayoff 指向的段号不在正文范围内。' });
  }

  // Item cards: roundups and reviews must say who it is for, the moment, the outcome and why to believe it.
  const items = draft.items ?? [];
  if ((genre === 'roundup' || genre === 'review') && !silent) {
    if (!items.length) issues.push({ code: 'item_cards_missing', severity: 'warning', message: '盘点 / 测评没有条目卡（谁用、什么时候、用了怎样、凭什么信）。' });
    items.forEach(item => {
      if (!item.proof) issues.push({ code: 'item_proof_missing', severity: 'error', beat: item.beats[0]! - 1,
        message: `「${item.name}」缺少具体证据（来历、数据或对比），有资料时建议补一条硬事实。` });
      if (item.beats.some(beat => beat > lines.length)) issues.push({ code: 'item_beats_invalid', severity: 'error', message: `「${item.name}」指向的段号不存在。` });
      const spoken = item.beats.map(beat => lines[beat - 1] ?? '').join('');
      if (!sparse && spoken && spokenLength(spoken) < 28) issues.push({ code: 'item_too_thin', severity: 'error', beat: item.beats[0]! - 1,
        message: `「${item.name}」只说了约 ${spokenLength(spoken)} 字，建议补清核心痛点或亮点。` });
      const cleanedName = item.name.replace(/\s*(?:\([^)]*\)|（[^）]*）)\s*$/gu, '').trim() || item.name;
      const nameToken = cleanedName.split(/[ /]/u).filter(Boolean).at(-1)?.slice(0, 4) ?? '';
      if (spoken && nameToken && !spoken.toLowerCase().includes(nameToken.toLowerCase())) issues.push({ code: 'item_name_unspoken', severity: 'warning', beat: item.beats[0]! - 1,
        message: `「${item.name}」对应段落里没有念出它的名字。` });
    });
  }

  // Explainers and reviews argue from numbers; without official sources every figure is unverified model memory.
  if (context.sourced === false && (genre === 'explainer' || genre === 'review') && lines.some(line => /\d/u.test(line))) {
    issues.push({ code: 'unsourced_numbers', severity: 'warning',
      message: '口播里的数字没有任何资料来源，只能当作待核实说法；确认前请补数据来源，或在审核备注里逐条核对。' });
  }

  if (genre === 'opinion' && lines.length) {
    const hook = lines[0]!;
    if (spokenLength(hook) > 36) {
      issues.push({ code: 'opinion_hook_too_long', severity: 'warning', beat: 0, message: '观点视频开场钩子偏长，建议压成前 3 秒一口气说完的反差句或直接结论。' });
    }
    if (direction?.throughline === 'frame') {
      issues.push({ code: 'opinion_needs_thesis', severity: 'warning', message: '观点类视频建议明确单一主张（throughline: thesis），不要只用中性盘点框架。' });
    }
  }

  if (genre === 'promo' && lines.length) {
    const hook = lines[0]!;
    if (spokenLength(hook) > 36) issues.push({ code: 'hook_too_long', severity: 'error', beat: 0, message: '开场钩子偏长，建议压缩到前 3 秒一口气能说完。' });
    if (!/你|您/u.test(hook)) issues.push({ code: 'hook_not_personal', severity: 'warning', beat: 0, message: '开场没有对观众说话（缺少“你”）。' });
    if (draft.beats?.length && draft.beats[0]!.role !== 'hook') issues.push({ code: 'hook_role', severity: 'warning', beat: 0, message: '宣传片第一段应是钩子。' });
  }
  const fullText = lines.join(' ');
  const hasVagueCompetitor = (/老大.*老二|老二.*老三/u.test(fullText) && properNouns(fullText).length < 2)
    || /某大厂|某大模型|某头部工具|某软件/u.test(fullText);
  if (hasVagueCompetitor && !silent) {
    issues.push({ code: 'anonymous_placeholder', severity: 'warning',
      message: '口播使用了模糊代称（如老大/老二/某大厂）却未点名具体产品，建议直接说出真实产品名让观众立刻听懂。' });
  }

  return { issues, spokenChars, estimatedSeconds, ...(budget ? { budget } : {}) };
}

export function draftReviewErrors(review: DraftReview) {
  return review.issues.filter(issue => issue.severity === 'error');
}
