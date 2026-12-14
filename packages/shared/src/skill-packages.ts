import { z } from 'zod';
import { filmThemeSchema } from './film-theme.js';

export const skillPackageCapability = 'skill_packages_v1';
const safePath = z.string().min(1).max(300).refine(path => !path.startsWith('/') && !path.includes('\\') && path.split('/').every(part => part && part !== '..' && part !== '.'));
export const skillPackageSourceSchema = z.object({
  repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/), commit: z.string().regex(/^[a-f0-9]{40}$/),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/), entry: safePath.optional(),
}).strict();
export const skillPackageAnalysisSchema = z.object({
  name: z.string().trim().min(1).max(100), description: z.string().trim().min(1).max(1000),
  capabilities: z.array(z.object({ id: z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/), description: z.string().max(500),
    inputs: z.array(z.string().max(100)).max(12), outputs: z.array(z.string().max(100)).max(12) }).strict()).min(1).max(20),
  requirements: z.array(z.string().max(300)).max(20),
}).strict();
export const skillPackageAssetSchema = z.object({
  id: z.string().max(150), name: z.string().max(150), kind: z.enum(['template', 'motion', 'style']),
  sourcePath: safePath, description: z.string().max(1000), previewUrl: z.url().refine(value => new URL(value).protocol === 'https:').optional(),
}).strict();
export const skillPackageManifestSchema = z.object({
  schemaVersion: z.literal('maxsocial.skill-package.v1'), source: skillPackageSourceSchema,
  entry: safePath, entrySha256: z.string().regex(/^[a-f0-9]{64}$/), analysis: skillPackageAnalysisSchema,
  adapter: z.enum(['shotcraft', 'lemo', 'instructions', 'maxsocial-remotion', 'maxsocial-html']), assets: z.array(skillPackageAssetSchema).max(500),
  dependencies: z.array(z.object({ name: z.string().max(100), scope: z.literal('package'), available: z.boolean() }).strict()).max(30),
}).strict();
export type SkillPackageSource = z.infer<typeof skillPackageSourceSchema>;
export type SkillPackageManifest = z.infer<typeof skillPackageManifestSchema>;
export function skillPackageRepository(value: string) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash) return;
    const match = /^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.pathname);
    if (!match || [match[1],match[2]].some(part => part === '.' || part === '..')) return;
    const repository = match[1] + '/' + match[2];
    const id = repository.toLowerCase() === 'vincentwei1021/video-shotcraft' ? 'video-shotcraft' : repository.toLowerCase() === 'lemomo-ai/lemo-opuscar' ? 'lemo-opuscar'
      : repository.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,100).replace(/-+$/, '');
    return { repository, id };
  } catch { return; }
}
export const creativeSkillChoiceSchema = z.object({
  skillVersionId: z.string().min(1).max(120), id: z.string().max(100), commit: z.string().regex(/^[a-f0-9]{40}$/),
  entrySha256: z.string().regex(/^[a-f0-9]{64}$/), reason: z.string().trim().min(1).max(500),
  style: z.object({ name: z.string().min(1).max(100), description: z.string().min(1).max(1200),
    referenceAssetId: z.string().max(150).optional() }).strict(),
  // Built-in maxsocial-motion only: a built-in theme id or a proposed theme (validated before approval) and the authoring mode.
  themeId: z.string().max(48).optional(),
  theme: filmThemeSchema.optional(),
  mode: z.enum(['constrained', 'open']).optional(),
}).strict();
export type CreativeSkillChoice = z.infer<typeof creativeSkillChoiceSchema>;

/** References are upstream samples, not a claim of a completed project render. */
export function skillPackageAssetPreview(source:SkillPackageSource,asset:z.infer<typeof skillPackageAssetSchema>) {
  return asset.previewUrl ?? (source.repository.toLowerCase()==='lemomo-ai/lemo-opuscar' && asset.kind==='style' && /^[a-z0-9-]+$/.test(asset.id)
    ? `https://lemomo-ai.github.io/lemo-opuscar-films/${asset.id}.mp4` : undefined);
}

/** MaxSocial's current Lemo selection; upstream version manifests stay immutable. */
export const lemoCommonStyleIds = ['dark-keynote','living-screencast','swiss-motion','iso-infographic','dataviz','news-package'] as const;
const lemoCommonStyleLabels:Record<typeof lemoCommonStyleIds[number],{name:string;description:string}>={
  'dark-keynote':{name:'暗色科技发布',description:'软件产品发布：暗色舞台、单一品牌强调色、界面精准移动与关键数字展示。'},
  'living-screencast':{name:'像素小人录屏',description:'功能演示与新手引导：重绘界面搭配像素角色，把软件的动作演出来；原版并非真实录屏。'},
  'swiss-motion':{name:'瑞士动态排版',description:'品牌与功能概览：模块网格、清晰字体层级和单一强调色，图文按节拍精确排列。'},
  'iso-infographic':{name:'等距信息图',description:'流程和系统原理：等距模型、对象流转、数量图示与局部剖解。'},
  'dataviz':{name:'数据叙事',description:'指标、趋势与效果对比：真实数据驱动图表逐步建立，每个变化对应一个信息点。'},
  'news-package':{name:'电视新闻包装',description:'资讯与项目盘点：统一栏目结构、标题条、规格卡、数据图形和结尾回顾。'},
};
export function usableSkillPackageAssets(manifest:SkillPackageManifest) {
  const assets=manifest.assets.filter(asset=>!asset.id.startsWith('_'));
  if(manifest.source.repository.toLowerCase()!=='lemomo-ai/lemo-opuscar')return assets;
  return lemoCommonStyleIds.flatMap(id=>assets.filter(asset=>asset.kind==='style'&&asset.id===id).map(asset=>({...asset,...lemoCommonStyleLabels[id]})));
}
