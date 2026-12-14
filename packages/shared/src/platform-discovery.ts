import { z } from 'zod';

export const platformTrendingPlatformSchema = z.enum(['douyin', 'youtube', 'tiktok', 'xiaohongshu']);
export type PlatformTrendingPlatform = z.infer<typeof platformTrendingPlatformSchema>;

export const platformTrendingQuerySchema = z.object({
  platform: platformTrendingPlatformSchema,
  region: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30)
});
export type PlatformTrendingQuery = z.infer<typeof platformTrendingQuerySchema>;

export const importPlatformTrendItemInputSchema = z.object({
  workspaceId: z.string().min(1),
  platform: platformTrendingPlatformSchema,
  externalId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  summary: z.string().trim().max(4000).optional(),
  sourceUrl: z.string().trim().url().max(2000),
  authorName: z.string().trim().max(120).nullable().optional(),
  heatValue: z.number().nonnegative().nullable().optional(),
  heatLabel: z.string().trim().max(40).nullable().optional(),
  hashtags: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  coverUrl: z.string().trim().url().max(2000).nullable().optional(),
  inspirationTitle: z.string().trim().min(1).max(200).optional(),
  metrics: z.record(z.string(), z.unknown()).optional()
});
export type ImportPlatformTrendItemInput = z.infer<typeof importPlatformTrendItemInputSchema>;

export const externalMediaPlatformSchema = z.enum([
  'douyin',
  'tiktok',
  'youtube',
  'xiaohongshu',
  'wechat_channels',
  'kuaishou'
]);
export type ExternalMediaPlatform = z.infer<typeof externalMediaPlatformSchema>;

export const parseExternalMediaInputSchema = z.object({
  rawInput: z.string().trim().min(1).max(4000)
}).strict();
export type ParseExternalMediaInput = z.infer<typeof parseExternalMediaInputSchema>;

export const inspirationIntentSchema = z.enum([
  'replicate_subject',
  'deconstruct_style',
  'topic_source',
  'raw_broll'
]);
export type InspirationIntent = z.infer<typeof inspirationIntentSchema>;

export const inspirationThumbnailCandidateSchema = z.object({
  index: z.number().int().min(0).max(11),
  timestampMs: z.number().int().nonnegative(),
  score: z.number(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional()
});
export type InspirationThumbnailCandidate = z.infer<typeof inspirationThumbnailCandidateSchema>;

export const inspirationSmartThumbnailSchema = z.object({
  status: z.enum(['ready', 'cover_fallback']),
  selectedIndex: z.number().int().min(0).max(11),
  selectedTimestampMs: z.number().int().nonnegative().nullable(),
  source: z.enum(['auto_smart', 'auto_cover', 'manual']),
  updatedAt: z.string(),
  candidates: z.array(inspirationThumbnailCandidateSchema)
});
export type InspirationSmartThumbnail = z.infer<typeof inspirationSmartThumbnailSchema>;

const REPLICATE_SUBJECT_KEYWORDS = [
  '模特', '美女', '性感', '辣妹', '纯欲', '御姐', '写真', '穿搭', 'ootd', '热舞', '舞蹈',
  '街拍', '身材', '泳装', '变装', '颜值', '人像', '走秀', '旗袍', '黑丝', '吊带', '比基尼',
  'model', 'lookbook', 'outfit', 'dance', 'portrait', 'fashion', 'bikini', 'glamour', 'sexy'
];

const DECONSTRUCT_STYLE_KEYWORDS = [
  '科普', '知识', '原理', '拆解', '复盘', '教程', '干货', '深度', '商业', '思维', '方法论',
  '分析', '评测', '解读', '盘点', '榜单', '动效', '剪辑', '运镜', '排版', '设计', '产品',
  'ai', 'saas', 'github', '开源', '编程', '架构', '财报', '历史', '经济', '心理学',
  'tutorial', 'breakdown', 'explainer', 'motion', 'design', 'review', 'analysis', 'case study'
];

export function inferInspirationIntent(input: {
  title?: string | null;
  content?: string | null;
  tags?: string[] | null;
  category?: string | null;
  platform?: string | null;
  explicitIntent?: unknown;
}): InspirationIntent {
  const parsed = inspirationIntentSchema.safeParse(input.explicitIntent);
  if (parsed.success) return parsed.data;

  const haystack = [
    input.title ?? '',
    input.content ?? '',
    input.category ?? '',
    ...(input.tags ?? [])
  ]
    .join(' ')
    .toLowerCase();

  let replicateScore = 0;
  let deconstructScore = 0;
  for (const kw of REPLICATE_SUBJECT_KEYWORDS) {
    if (haystack.includes(kw)) replicateScore += 1;
  }
  for (const kw of DECONSTRUCT_STYLE_KEYWORDS) {
    if (haystack.includes(kw)) deconstructScore += 1;
  }

  if (replicateScore > 0 && replicateScore >= deconstructScore) {
    return 'replicate_subject';
  }
  if (deconstructScore > 0) {
    return 'deconstruct_style';
  }
  return 'topic_source';
}

const AUTO_TAG_RULES: Array<{ tag: string; keywords: string[] }> = [
  { tag: '性感模特', keywords: ['模特', '美女', '性感', '辣妹', '纯欲', '御姐', '泳装', '比基尼', '黑丝', '吊带', 'model', 'sexy', 'bikini', 'glamour'] },
  { tag: '穿搭OOTD', keywords: ['穿搭', 'ootd', '街拍', '旗袍', '变装', 'outfit', 'lookbook', 'fashion'] },
  { tag: '舞蹈热舞', keywords: ['热舞', '舞蹈', '跳舞', '卡点舞', 'dance'] },
  { tag: '人像写真', keywords: ['写真', '颜值', '人像', '氛围感', 'portrait'] },
  { tag: '硬核科普', keywords: ['科普', '原理', '知识', '历史', '心理学', '科学', 'explainer'] },
  { tag: '商业拆解', keywords: ['商业', '复盘', '拆解', '财报', '经济', '案例', '逻辑', 'analysis', 'breakdown', 'case study'] },
  { tag: 'AI科技', keywords: ['ai', '大模型', 'agent', 'gpt', 'claude', 'gemini', '开源', 'github', 'saas', '编程', '架构'] },
  { tag: '产品动效', keywords: ['动效', '产品', '设计', '排版', '剪辑', '运镜', 'remotion', 'motion', 'design'] },
  { tag: '教程干货', keywords: ['教程', '干货', '方法论', '评测', '盘点', '榜单', 'tutorial', 'review'] }
];

const INTENT_DEFAULT_TAG: Record<InspirationIntent, string> = {
  replicate_subject: '人物复刻',
  deconstruct_style: '爆款复盘',
  topic_source: '选题素材',
  raw_broll: '画面参考'
};

export function inferInspirationAutoTags(input: {
  title?: string | null;
  content?: string | null;
  tags?: string[] | null;
  category?: string | null;
  platform?: string | null;
  sourceUrl?: string | null;
  intent: InspirationIntent;
}): string[] {
  const existing = (input.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const haystack = [
    input.title ?? '',
    input.content ?? '',
    input.category ?? '',
    ...existing
  ]
    .join(' ')
    .toLowerCase();

  const generated: string[] = [INTENT_DEFAULT_TAG[input.intent]];
  for (const rule of AUTO_TAG_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      generated.push(rule.tag);
    }
  }

  const url = (input.sourceUrl ?? '').toLowerCase();
  const isVideo =
    ['douyin', 'tiktok', 'youtube', 'xiaohongshu', 'wechat_channels', 'kuaishou'].includes(
      String(input.platform ?? '').toLowerCase()
    ) ||
    /(douyin\.com|tiktok\.com|youtu\.be|youtube\.com|xiaohongshu\.com|xhslink|kuaishou\.com|channels\.weixin\.qq\.com)/i.test(
      url
    );
  if (isVideo) {
    generated.push('参考视频');
  }

  return Array.from(new Set([...existing, ...generated])).slice(0, 12);
}

export const updateInspirationIntentInputSchema = z.object({
  intent: inspirationIntentSchema
}).strict();
export type UpdateInspirationIntentInput = z.infer<typeof updateInspirationIntentInputSchema>;

export const selectInspirationThumbnailInputSchema = z.object({
  candidateIndex: z.number().int().min(0).max(11)
}).strict();
export type SelectInspirationThumbnailInput = z.infer<typeof selectInspirationThumbnailInputSchema>;

export const saveExternalMediaInputSchema = z.object({
  workspaceId: z.string().min(1),
  platform: externalMediaPlatformSchema,
  externalId: z.string().trim().max(200).nullable().optional(),
  sourceUrl: z.string().trim().url().max(2000),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(5000).default(''),
  hashtags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  authorName: z.string().trim().max(120).nullable().optional(),
  coverUrl: z.string().trim().url().max(2000).nullable().optional(),
  videoUrl: z.string().trim().url().max(2000).nullable().optional(),
  durationSeconds: z.number().nonnegative().nullable().optional(),
  metrics: z.record(z.string(), z.unknown()).optional(),
  inspirationTitle: z.string().trim().min(1).max(200).optional(),
  intent: inspirationIntentSchema.optional()
});
export type SaveExternalMediaInput = z.infer<typeof saveExternalMediaInputSchema>;
