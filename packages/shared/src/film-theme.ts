import { z } from 'zod';

// Film themes for the built-in maxsocial-motion production Skill. A theme is data, never code: every value is
// bounded so AI-proposed themes can be validated before they are pinned into an approved production.

export const filmFontWhitelist = ['PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', 'Avenir Next', 'Helvetica Neue',
  'Songti SC', 'Noto Serif CJK SC', 'Georgia', 'system-ui', 'sans-serif', 'serif'] as const;

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/u, 'Use #RRGGBB.');
const fontStack = z.string().min(1).max(160).refine(stack => stack.split(',').map(part => part.trim().replace(/^["']|["']$/gu, ''))
  .every(name => (filmFontWhitelist as readonly string[]).includes(name)), 'Fonts must come from the whitelist.');
// Box shadows only: lengths, #RRGGBB(AA) colors, commas. No functions such as url() or var().
const shadow = z.string().max(200).regex(/^(?:none|(?:-?\d{1,3}(?:\.\d+)?(?:px)?\s+){2,4}#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?(?:\s*,\s*(?:-?\d{1,3}(?:\.\d+)?(?:px)?\s+){2,4}#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?)*)$/u);

export const filmBackdropIds = ['grid', 'spotlight', 'grain', 'editorial-lines', 'dots', 'botanical'] as const;
export type FilmBackdropId = typeof filmBackdropIds[number];
export const filmMotionPresets = ['crisp', 'cinematic', 'editorial', 'punchy', 'gentle'] as const;
export type FilmMotionPreset = typeof filmMotionPresets[number];

/** Measured spring physics per motion preset (replaces mechanical linear easing). */
export const filmMotionSprings: Record<FilmMotionPreset, { damping: number; stiffness: number; mass: number }> = {
  crisp: { damping: 16, stiffness: 150, mass: 1 },
  cinematic: { damping: 18, stiffness: 120, mass: 1.1 },
  editorial: { damping: 19, stiffness: 115, mass: 1 },
  punchy: { damping: 13, stiffness: 185, mass: 0.95 },
  gentle: { damping: 22, stiffness: 105, mass: 1.1 }
};

export function resolveFilmMotionSpring(motion?: FilmMotionPreset) {
  return filmMotionSprings[motion ?? 'crisp'];
}
export const filmSurfaceStyles = ['elevated', 'glass-edge', 'editorial-paper', 'bordered', 'poster'] as const;
export type FilmSurfaceStyle = typeof filmSurfaceStyles[number];
/** Layout grammar: the composition skeleton a style is built around, independent of colour. */
export const filmLayoutIds = ['manual', 'keynote', 'feature', 'broadsheet', 'poster', 'scroll', 'zine', 'showcase'] as const;
export type FilmLayoutId = typeof filmLayoutIds[number];

export const filmThemeSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/u),
  version: z.string().regex(/^\d+\.\d+\.\d+$/u),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(240),
  category: z.string().trim().min(1).max(40).optional(),
  backdrop: z.enum(filmBackdropIds).optional(),
  motion: z.enum(filmMotionPresets).optional(),
  surface: z.enum(filmSurfaceStyles).optional(),
  layout: z.enum(filmLayoutIds).optional(),
  artDirection: z.string().trim().min(1).max(360).optional(),
  color: z.object({ ground: hex, paper: hex, ink: hex, muted: hex, line: hex, accent: hex, accentSoft: hex,
    onAccent: hex, caption: hex, captionInk: hex }).strict(),
  font: z.object({ display: fontStack, body: fontStack }).strict(),
  radius: z.object({ card: z.number().min(0).max(40), small: z.number().min(0).max(28) }).strict(),
  shadow: z.object({ card: shadow, floating: shadow, caption: shadow }).strict(),
  pace: z.object({ enterSeconds: z.number().min(.1).max(1), holdSeconds: z.number().min(.5).max(4) }).strict()
}).strict();
export type FilmTheme = z.infer<typeof filmThemeSchema>;

function luminance(color: string) {
  const channel = (offset: number) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  };
  return .2126 * channel(1) + .7152 * channel(3) + .0722 * channel(5);
}
export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + .05) / (dark + .05);
}

/** Body text needs 4.5:1 (WCAG AA). Accent is used for large titles, rings and labels, so 3:1. */
export const filmThemeContrastRules = [
  { pair: ['ink', 'paper'], minimum: 4.5 }, { pair: ['ink', 'ground'], minimum: 4.5 },
  { pair: ['captionInk', 'caption'], minimum: 4.5 }, { pair: ['muted', 'paper'], minimum: 3 },
  { pair: ['accent', 'ground'], minimum: 3 }, { pair: ['onAccent', 'accent'], minimum: 3 }
] as const;

export function filmThemeContrastIssues(theme: FilmTheme) {
  return filmThemeContrastRules.flatMap(({ pair: [text, surface], minimum }) => {
    const ratio = contrastRatio(theme.color[text], theme.color[surface]);
    return ratio < minimum ? [{ pair: `${text}/${surface}`, ratio: Math.round(ratio * 100) / 100, minimum }] : [];
  });
}

/** Parses and checks contrast; returns the theme or the reasons it was rejected. */
export function validateFilmTheme(value: unknown): { ok: true; theme: FilmTheme } | { ok: false; reasons: string[] } {
  const parsed = filmThemeSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reasons: parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`) };
  const issues = filmThemeContrastIssues(parsed.data);
  return issues.length ? { ok: false, reasons: issues.map(issue => `${issue.pair} contrast ${issue.ratio} < ${issue.minimum}`) }
    : { ok: true, theme: parsed.data };
}

const sans = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif';
const grotesk = '"Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const serif = '"Songti SC", "Noto Serif CJK SC", serif';
const bookSerif = '"Georgia", "Songti SC", "Noto Serif CJK SC", serif';
export const builtinFilmThemes = [
  { id: 'paper-studio', version: '4.0.0', name: '产品手册', category: '工具与教程',
    description: '说明书式版面：真实界面主图配编号引线标注，暖白纸面与信号橙，步骤清楚、可信，适合软件、工具与操作教程。',
    backdrop: 'grid', motion: 'crisp', surface: 'bordered', layout: 'manual',
    artDirection: 'Product manual photography: one object on warm off-white seamless paper, soft even studio light, precise geometry, a single small orange detail, calm and exact, no text',
    color: { ground: '#F4F3EF', paper: '#FFFFFF', ink: '#151515', muted: '#66645E', line: '#DAD7CF', accent: '#DD4A12', accentSoft: '#FBE3D8',
      onAccent: '#FFFFFF', caption: '#FFFFFF', captionInk: '#151515' },
    font: { display: grotesk, body: sans }, radius: { card: 6, small: 4 },
    shadow: { card: 'none', floating: '0 18px 40px #15151514', caption: '0 10px 24px #15151512' },
    pace: { enterSeconds: .26, holdSeconds: 1.1 } },
  { id: 'night-keynote', version: '4.0.0', name: '深空剧场', category: '科技与硬核',
    description: '发布会暗场：主体产品图占据上半屏并渐隐入黑，下方只留一个巨型参数，细字重与冰蓝微光，适合芯片、AI 与硬件解读。',
    backdrop: 'spotlight', motion: 'cinematic', surface: 'glass-edge', layout: 'keynote',
    artDirection: 'Keynote product photography: a single dark precision object floating in a pure black void, thin icy pale-blue rim light, faint floor reflection, large empty black space, museum lighting, no text',
    color: { ground: '#050608', paper: '#0F1115', ink: '#F5F5F7', muted: '#8B919C', line: '#22252C', accent: '#9CCBFF', accentSoft: '#13243A',
      onAccent: '#050608', caption: '#050608', captionInk: '#F5F5F7' },
    font: { display: grotesk, body: sans }, radius: { card: 14, small: 8 },
    shadow: { card: 'none', floating: '0 24px 60px #00000080', caption: 'none' },
    pace: { enterSeconds: .36, holdSeconds: 1.2 } },
  { id: 'warm-editorial', version: '4.0.0', name: '画报特刊', category: '人物与文化',
    description: '杂志特稿版面：满版胶片照片、压图宋体大标题、首字下沉正文与页脚页码，暖纸与赭石，适合人物、品牌、文化与美食故事。',
    backdrop: 'grain', motion: 'editorial', surface: 'editorial-paper', layout: 'feature',
    artDirection: 'Documentary magazine photograph on 35mm film: quiet human moment, warm late-afternoon window light, terracotta, espresso and cream tones, shallow depth of field, natural grain, no text',
    color: { ground: '#EFE8DC', paper: '#F8F3EA', ink: '#1F1915', muted: '#6B5E52', line: '#D8CCBA', accent: '#94401E', accentSoft: '#EEDCCC',
      onAccent: '#F8F3EA', caption: '#F8F3EA', captionInk: '#1F1915' },
    font: { display: serif, body: sans }, radius: { card: 0, small: 0 },
    shadow: { card: 'none', floating: '0 12px 30px #1F19150F', caption: 'none' },
    pace: { enterSeconds: .42, holdSeconds: 1.35 } },
  { id: 'financial-brief', version: '4.0.0', name: '财经头版', category: '商业与数据',
    description: '现代研报与财经头版：冷象牙白纸配清朗浅绿数据线与浅灰细线，栏头导语、齐平数字指标带与双栏研判，适合财报、商业复盘与趋势分析。',
    backdrop: 'editorial-lines', motion: 'crisp', surface: 'editorial-paper', layout: 'broadsheet',
    artDirection: 'Modern financial editorial engraving illustration: fine crosshatched ink on crisp off-white paper, fresh jade-green data accents and light gray hairlines, clean and authoritative, no text',
    color: { ground: '#F7F8F7', paper: '#EFF1EF', ink: '#141917', muted: '#59635E', line: '#D4D9D6', accent: '#179A60', accentSoft: '#DCF3E8',
      onAccent: '#FFFFFF', caption: '#EEF1EF', captionInk: '#141917' },
    font: { display: serif, body: sans }, radius: { card: 0, small: 0 },
    shadow: { card: 'none', floating: '0 10px 24px #1419170E', caption: 'none' },
    pace: { enterSeconds: .3, holdSeconds: 1.2 } },
  { id: 'kinetic-bold', version: '4.0.0', name: '先锋海报', category: '观点与快评',
    description: '字即是图：超大数字出血裁切、三行强对比粗体、黑底信号黄，节奏短促有力，适合观点表达、热点快评与反常识科普。',
    backdrop: 'dots', motion: 'punchy', surface: 'poster', layout: 'poster',
    artDirection: 'Graphic poster still life: one bold sculptural object under hard studio light on matte black, a single signal-yellow surface, strong shadow, no text',
    color: { ground: '#0E0E0E', paper: '#1A1A1A', ink: '#F3F0E8', muted: '#9C988F', line: '#2E2E2E', accent: '#FFD20A', accentSoft: '#3A3006',
      onAccent: '#0E0E0E', caption: '#0E0E0E', captionInk: '#F3F0E8' },
    font: { display: '"Avenir Next", "PingFang SC", sans-serif', body: sans }, radius: { card: 0, small: 0 },
    shadow: { card: 'none', floating: 'none', caption: 'none' },
    pace: { enterSeconds: .2, holdSeconds: .85 } },
  { id: 'botanical-note', version: '4.0.0', name: '东方留白', category: '生活与成长',
    description: '纸笺版面：竖排宋体标题、大面积留白、极简静物与朱印落款，和纸淡墨配苔绿，安静有余韵，适合生活方式、成长与书评。',
    backdrop: 'botanical', motion: 'gentle', surface: 'editorial-paper', layout: 'scroll',
    artDirection: 'Minimal Japanese still life photograph: a single branch in a small ceramic vase against pale handmade paper, soft morning side light, long delicate shadow, vast negative space, celadon and ink-grey tones, no text',
    color: { ground: '#F3F0E8', paper: '#F9F7F2', ink: '#2A2A26', muted: '#6E6D66', line: '#DAD6CB', accent: '#4E6A4A', accentSoft: '#E1E8DD',
      onAccent: '#F9F7F2', caption: '#F3F0E8', captionInk: '#2A2A26' },
    font: { display: serif, body: sans }, radius: { card: 0, small: 0 },
    shadow: { card: 'none', floating: 'none', caption: 'none' },
    pace: { enterSeconds: .44, holdSeconds: 1.4 } },
  { id: 'light-zine', version: '4.0.0', name: '轻漫手账', category: '科普与安利',
    description: '手账轻漫版面：浅薄荷方格底纸配双色情绪标题、日系暖系扁平插画与柔和胶囊对照，小喇叭气泡字幕，适合 AI 工具盘点、开源替代与轻松科普。',
    backdrop: 'grid', motion: 'crisp', surface: 'elevated', layout: 'zine',
    artDirection: 'Modern Japanese editorial flat illustration: friendly simplified character and cozy everyday scene on warm cream paper, no harsh black outlines, warm mustard yellow, petrol charcoal and soft mint tones, subtle paper texture, no text',
    color: { ground: '#EEF5F6', paper: '#FAF8F3', ink: '#1D333B', muted: '#5B727A', line: '#D4E2E5', accent: '#A87B28', accentSoft: '#F5E9CE',
      onAccent: '#FFFFFF', caption: '#F4FAF8', captionInk: '#1D333B' },
    font: { display: grotesk, body: sans }, radius: { card: 20, small: 12 },
    shadow: { card: '0 10px 28px #1D333B0E', floating: '0 16px 36px #1D333B14', caption: '0 8px 24px #1D333B10' },
    pace: { enterSeconds: .28, holdSeconds: 1.1 } },
  { id: 'saas-showcase', version: '4.0.0', name: '清透展台', category: '产品与开源',
    description: '现代产品展台：极淡雾蓝白网格配 macOS 柔和演示窗、底部轻能力与数据卡片，浅冰蓝声波字幕条，适合软件种草、开源项目推荐与产品发布演示。',
    backdrop: 'grid', motion: 'crisp', surface: 'elevated', layout: 'showcase',
    artDirection: 'Clean modern SaaS product showcase photography: minimalist studio desk or sleek software interface presentation on pale mist-blue seamless background, soft diffused daylight, crisp periwinkle and warm amber accents, airy and refined, no text',
    color: { ground: '#F4F7FC', paper: '#FFFFFF', ink: '#1A2233', muted: '#5F6C84', line: '#DDE5F2', accent: '#5060C8', accentSoft: '#E8EEFC',
      onAccent: '#FFFFFF', caption: '#EBF2FA', captionInk: '#1A2233' },
    font: { display: grotesk, body: sans }, radius: { card: 18, small: 12 },
    shadow: { card: '0 12px 32px #1A22330D', floating: '0 20px 44px #1A223314', caption: '0 8px 24px #1A22330D' },
    pace: { enterSeconds: .26, holdSeconds: 1.1 } },
  { id: 'editorial-ui-studio', version: '4.0.0', name: '极简拟真展台', category: '交互与效率',
    description: '暖米白极简纸感底配墨黑主字、朱红重点与深墨色圆角短字幕胶囊；支持按需组合拟真硬件、手机真机框、终端窗口与步骤顶栏，适合 AI 效率演示、软件工作流与产品实测。',
    backdrop: 'grain', motion: 'crisp', surface: 'elevated', layout: 'showcase',
    artDirection: 'Minimalist tactile industrial design photography on warm off-white paper (#F6F5F0), clean matte hardware object, crisp deep charcoal shadows, a single vermilion accent detail, calm studio lighting, vast negative space, no text',
    color: { ground: '#F6F5F0', paper: '#FFFFFF', ink: '#141413', muted: '#686660', line: '#E2E0D8', accent: '#D94826', accentSoft: '#FCEBE6',
      onAccent: '#FFFFFF', caption: '#1C1C1A', captionInk: '#F6F5F0' },
    font: { display: grotesk, body: sans }, radius: { card: 16, small: 10 },
    shadow: { card: '0 10px 30px #1414130D', floating: '0 22px 48px #14141316', caption: '0 10px 24px #1414131E' },
    pace: { enterSeconds: .24, holdSeconds: 1.0 } },
  { id: 'editorial-25d', version: '4.0.0', name: '2.5D 编辑部证据流', category: '深度拆解与科技',
    description: '对标顶级科技纪录片编辑风：暖纸纹理底配 2.5D 透视倾斜证据卡、动态荧光笔划重点、钴蓝中文批注与黑白金句插卡，无框克制字幕，适合深度拆解、AI 工具评测与行业分析。',
    backdrop: 'grain', motion: 'editorial', surface: 'editorial-paper', layout: 'feature',
    artDirection: 'Editorial documentary desk on warm textured paper (#F4EFE6), tilted printed articles and subtle archival grain, crisp cobalt-blue accent ink and warm daylight shadows, authoritative magazine feel, no text',
    color: { ground: '#F4EFE6', paper: '#FFFDF8', ink: '#161614', muted: '#5F5B53', line: '#DCD5C8', accent: '#1D5BD6', accentSoft: '#E3ECFF',
      onAccent: '#FFFFFF', caption: '#F4EFE6', captionInk: '#161614' },
    font: { display: grotesk, body: sans }, radius: { card: 14, small: 8 },
    shadow: { card: '0 18px 44px #16161414', floating: '0 26px 64px #16161420', caption: 'none' },
    pace: { enterSeconds: .28, holdSeconds: 1.0 } },
  { id: 'vibe-noir', version: '4.0.0', name: '暗黑代码剧场', category: '硬核科普与思维',
    description: '对标 3Blue1Brown 与头部 Vibe 知识风：纯黑星空无框画布无缝融入抖音暗色播放器，暖金衬线大字、发光数轴、增长曲线与无框极简字幕，零卡片框堆砌，适合原理科普、数据推演与深度观点。',
    backdrop: 'spotlight', motion: 'cinematic', surface: 'glass-edge', layout: 'keynote',
    artDirection: 'Deep pitch-black void with subtle cosmic dust and warm golden light beam, minimalist mathematical geometry floating in space, calm atmospheric glow, zero clutter, no text',
    color: { ground: '#050608', paper: '#0E1015', ink: '#F4F1EA', muted: '#9599A6', line: '#232734', accent: '#F2C14E', accentSoft: '#2A220D',
      onAccent: '#050608', caption: '#050608', captionInk: '#F4F1EA' },
    font: { display: bookSerif, body: sans }, radius: { card: 12, small: 8 },
    shadow: { card: 'none', floating: '0 24px 60px #00000099', caption: 'none' },
    pace: { enterSeconds: .34, holdSeconds: 1.1 } },
  { id: 'news-spotlight', version: '4.0.0', name: '竖屏快讯放大镜', category: '热点与实测',
    description: '对标头部 AI 快讯与实测号：9:16 原生竖屏暗色编辑底、顶部斜贴徽标与双行斜体大标题常驻、居中产品实录窗叠加弹出放大白卡，无框干净字幕，适合新品速报与功能实测。',
    backdrop: 'dots', motion: 'punchy', surface: 'elevated', layout: 'poster',
    artDirection: 'Sleek dark newsroom studio backdrop (#101218) with subtle halftone texture, crisp emerald-cyan spotlight accent, modern tech broadcast aesthetic, high contrast, no text',
    color: { ground: '#101218', paper: '#191D26', ink: '#F6F7FA', muted: '#9AA1B2', line: '#2C3242', accent: '#34D399', accentSoft: '#123329',
      onAccent: '#071712', caption: '#101218', captionInk: '#F6F7FA' },
    font: { display: grotesk, body: sans }, radius: { card: 16, small: 10 },
    shadow: { card: '0 16px 40px #00000044', floating: '0 24px 60px #00000066', caption: 'none' },
    pace: { enterSeconds: .22, holdSeconds: .9 } }
] as const satisfies readonly FilmTheme[];
export const filmBookSerif = bookSerif;
export type BuiltinFilmThemeId = typeof builtinFilmThemes[number]['id'];
export function readBuiltinFilmTheme(id: string | undefined) {
  return builtinFilmThemes.find(theme => theme.id === id);
}
