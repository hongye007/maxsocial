import { z } from 'zod';
import { narrationDensitySchema, narrationToneSchema, presentationModeSchema } from './video-direction.js';

export const creationTemplateSourceSchema = z.object({
  kind: z.enum(['none', 'url', 'github_trending']).default('none'),
  url: z.string().trim().max(500).optional(),
  period: z.enum(['daily', 'weekly']).optional(),
  pickTop: z.number().int().min(1).max(10).optional(),
}).strict();

export const creationTemplateDirectionSchema = z.object({
  genre: z.string().trim().min(1).max(60),
  narrationCombination: z.string().trim().max(80).optional(),
  narrationDensity: narrationDensitySchema.default('full'),
  narrationTone: narrationToneSchema.default('conversational'),
  targetSeconds: z.number().int().min(10).max(300).optional(),
  audience: z.string().trim().min(1).max(200),
  angle: z.string().trim().max(300).default(''),
  instructions: z.string().trim().max(2000).default(''),
}).strict();

export const creationTemplateProductionSchema = z.object({
  styleId: z.string().trim().max(80).optional(),
  presentationMode: presentationModeSchema.optional(),
  renderEngine: z.enum(['html-player', 'remotion']).default('html-player'),
  aspect: z.enum(['9:16', '16:9', '4:5']).default('9:16'),
  shapes: z.array(z.enum(['9:16', '16:9', '4:5'])).min(1).max(2).optional(),
  mode: z.enum(['constrained', 'open']).default('open'),
  bgmId: z.string().trim().max(80).optional(),
  platforms: z.array(z.enum(['youtube', 'tiktok'])).min(1).max(2).default(['youtube', 'tiktok']),
}).strict();

export const creationTemplateInputSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, '模板标识仅支持小写字母、数字和连字符'),
  name: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(240),
  format: z.enum(['video', 'image', 'carousel']).default('video'),
  source: creationTemplateSourceSchema,
  direction: creationTemplateDirectionSchema,
  production: creationTemplateProductionSchema,
}).strict();

export type CreationTemplateInput = z.infer<typeof creationTemplateInputSchema>;

export type CreationTemplateRecord = CreationTemplateInput & {
  origin: 'starter' | 'workspace';
  customized?: boolean;
  updatedAt?: string;
};

export const starterCreationTemplates: readonly CreationTemplateInput[] = [
  {
    slug: 'github-trending-weekly',
    name: 'GitHub 热榜周报',
    summary: '自动拉取本周 GitHub Trending Top 5 开源项目，按多项目盘点结构快速出片。',
    format: 'video',
    source: {
      kind: 'github_trending',
      url: 'https://github.com/trending?since=weekly',
      period: 'weekly',
      pickTop: 5,
    },
    direction: {
      genre: '资讯 / 榜单',
      narrationCombination: '多项目盘点',
      narrationDensity: 'full',
      narrationTone: 'conversational',
      audience: '开发者与技术创作者',
      angle: '直接抓本周最炸痛点与热度数字，用真实项目页面讲清每个工具解决什么痛点、为什么值得现在就 Star。',
      instructions: '第一轮先用 Markdown 表格列出本次入选的 5 个活跃 GitHub 仓库（排名、仓库名、一句话定位、核心亮点、总星标与本周新增星标），确认后再进入成片方案。写口播时：1) 前 3 秒直接甩本周最炸的 1–2 个痛点反差或趋势钩子（<=28 字），严禁编造虚假打工人小剧场、严禁第 2 拍报目录；2) 每个项目控制在 45–60 字：一句痛点/反差切入 + 大白话定位 + 最硬的 1 个数字、星标或付费平替对比；3) 避免连续相同「第X名…」报菜名句式，节奏紧致、全片约 60–80 秒；4) 仅在至少两项有效且名次不重复时展示榜单名次，画面按词级 CUES 逐个弹簧入场并使用 5–10 字短字幕，结尾一句利落互动收口（<=25 字）。',
    },
    production: {
      styleId: 'paper-studio',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'upbeat-product',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'product-launch-promo',
    name: '产品发布 30 秒宣传片',
    summary: '高能五幕节奏：3 秒痛点爆破 → 核心交互演示 → 真实界面核验 → 反转金句收尾。',
    format: 'video',
    source: {
      kind: 'url',
      url: '',
    },
    direction: {
      genre: '宣传 / 种草',
      narrationCombination: '产品发布 / 30 秒高能宣传片',
      narrationDensity: 'sparse',
      narrationTone: 'minimal',
      targetSeconds: 30,
      audience: '效率工具用户与产品决策者',
      angle: '先用真实痛点引起共鸣，再提纯 2–3 个最惊艳的操作瞬间，最后补真实界面证伪。',
      instructions: '口播保持极简短句，避免官网导览腔；有官网 URL 时必须自动录制真实网页动态画面，元素按词级 CUES 弹簧逐个出场、旧焦点退暗；结尾落到一句反转金句与明确的零门槛入口。',
    },
    production: {
      styleId: 'saas-showcase',
      renderEngine: 'html-player',
      aspect: '16:9',
      mode: 'open',
      bgmId: 'upbeat-product',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'financial-brief-60s',
    name: '财经事件 60 秒复盘',
    summary: '头版快报质感，用数据曲线与关键节点讲清一个商业或宏观事件的因果变化。',
    format: 'video',
    source: {
      kind: 'none',
    },
    direction: {
      genre: '深度解读',
      narrationCombination: '带变化讲清一件事',
      narrationDensity: 'full',
      narrationTone: 'editorial',
      targetSeconds: 60,
      audience: '关注商业趋势与投资逻辑的职场人',
      angle: '结论先行，用 2–3 组可核验的数据变化拆解事件前后的关键转折。',
      instructions: '所有数字必须标明统计口径与时间点，禁止主观臆测和情绪化标题党。',
    },
    production: {
      styleId: 'financial-brief',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'warm-editorial',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'single-project-deep-dive',
    name: '单个工具深度拆解',
    summary: '围绕一个具体软件或开源项目，抓取真实界面与操作过程，讲清值不值得用。',
    format: 'video',
    source: {
      kind: 'url',
      url: '',
    },
    direction: {
      genre: '测评 / 教程',
      narrationCombination: '单项目深挖',
      narrationDensity: 'full',
      narrationTone: 'conversational',
      targetSeconds: 45,
      audience: '寻找提效工具的开发者与创作者',
      angle: '先给最终效果和一句话结论，再展示 2 个真实操作步骤，最后客观说明适用边界。',
      instructions: '优先使用真实界面截图与录屏，限制条件与依赖门槛如实写入备注或测评优缺点。',
    },
    production: {
      styleId: 'night-keynote',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'cinematic-tech',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'opinion-faceless-tts',
    name: '观点快评 · 无人出镜 + TTS',
    summary: '无需出镜，用 3 秒反常识钩子、高频动态大字卡、数据对比与 TTS 配音快速输出观点短片。',
    format: 'video',
    source: {
      kind: 'none',
    },
    direction: {
      genre: '观点快评',
      narrationCombination: '反常识观点 / 3 段式论证',
      narrationDensity: 'full',
      narrationTone: 'sharp',
      targetSeconds: 45,
      audience: '关注效率、商业与技术趋势的短视频观众',
      angle: '单一鲜明主张：前 3 秒抛出反差结论，中段用 2 个具体对比案例证伪常识，结尾给一句可传播金句。',
      instructions: '1) 只讲透 1 个观点，throughline 必须为 thesis；2) 单句控制在 15–28 字，每 4–6 秒必须切换视觉焦点（大字金句卡 / 数据指标 / 前后对比卡）；3) 禁止说教和“总之、点赞关注”等结尾套话。',
    },
    production: {
      styleId: 'kinetic-bold',
      presentationMode: 'faceless-tts',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'upbeat-product',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'opinion-avatar-tts',
    name: '观点口播 · 数字人出镜 + TTS',
    summary: '整轨连续 TTS 驱动数字人分段出镜，与全屏观点字卡/数据插卡交替混排，避免站桩疲劳。',
    format: 'video',
    source: {
      kind: 'none',
    },
    direction: {
      genre: '观点快评',
      narrationCombination: '数字人分段出镜 + 信息插卡',
      narrationDensity: 'full',
      narrationTone: 'conversational',
      targetSeconds: 45,
      audience: '职场人与创业者',
      angle: 'Hook、核心转折与金句由数字人直视镜头输出，案例与数据段切全屏卡片或画中画，强化信任感与完播率。',
      instructions: '每拍标注 visualSlot（speaker_primary 或 visual_insert），数字人出镜占比保持在 50%–65%，所有悬浮关键词与字幕严格避开人脸安全区。',
    },
    production: {
      styleId: 'night-keynote',
      presentationMode: 'avatar-tts',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'cinematic-tech',
      platforms: ['youtube', 'tiktok'],
    },
  },
  {
    slug: 'opinion-human-talking-head',
    name: '观点口播 · 真人出镜 + 气口精剪',
    summary: '先给提词与重音清单，回传实拍素材后自动去口癖、删废条、缩气口并叠加字幕与观点弹卡。',
    format: 'video',
    source: {
      kind: 'none',
    },
    direction: {
      genre: '观点快评',
      narrationCombination: '真人实拍口播 + 文字粗剪包装',
      narrationDensity: 'full',
      narrationTone: 'conversational',
      targetSeconds: 45,
      audience: '个人 IP 粉丝与同行业关注者',
      angle: '自然朋友聊天口吻，保留真人口语温度；自动剔除卡壳重录与长停顿，在转折处做轻微推镜并弹出观点卡。',
      instructions: '口播短句口语化，便于脱稿或提词器表达；实拍入库后先跑 talking-head 气口精剪，再进入 HTML Player 包装字幕、关键词卡与统一混音。',
    },
    production: {
      styleId: 'warm-editorial',
      presentationMode: 'human-on-camera',
      renderEngine: 'html-player',
      aspect: '9:16',
      mode: 'open',
      bgmId: 'warm-editorial',
      platforms: ['youtube', 'tiktok'],
    },
  },
];
