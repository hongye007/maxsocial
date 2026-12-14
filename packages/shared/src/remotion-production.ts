import { z } from 'zod';
import { engineeringEditorialTemplate } from './remotion-engineering-editorial.js';
import { githubResearchTarget, type ProjectVideoResearchRequest } from './project-research.js';
import { publicWebsiteTarget } from './website-research.js';
import { importedRemotionTemplates, previousEngineeringTemplates } from './remotion-template-imports.js';
import { motionSelectionSchema } from './motion-assets.js';
import { motionEnabledTemplates, previousMotionEnabledTemplates } from './remotion-motion-templates.js';
import { semanticMotionRelease } from './motion-release.js';
import { soundDesignOptionSchema } from './sound-design.js';
import { presentationModeSchema } from './video-direction.js';

export const remotionProductionCapability = 'remotion_project_video_v1';
export const remotionMaterialCapability = 'remotion_shot_materials_v1';
const shotFocusSchema = z.object({
  left: z.number().min(0).max(1), top: z.number().min(0).max(1),
  width: z.number().min(.1).max(1), height: z.number().min(.1).max(1)
}).strict().refine(box => box.left + box.width <= 1 && box.top + box.height <= 1);
export type RemotionShotFocus = z.infer<typeof shotFocusSchema>;

const officialShotChoice = z.object({
  first: z.number().int().min(0), last: z.number().int().min(0),
  title: z.string().trim().min(1).max(36), reason: z.string().trim().min(1).max(220),
  effect: z.enum(['focus', 'state-change', 'process']),
  cues: z.array(z.object({
    caption: z.number().int().min(0), phrase: z.string().min(1).max(23).optional(),
    sourceTime: z.number().min(0), label: z.string().trim().min(1).max(22),
    detail: z.string().trim().min(1).max(54), target: shotFocusSchema.optional(), motion: motionSelectionSchema.optional()
  }).strict()).min(1).max(4)
}).strict();
export const remotionOfficialShotChoices = z.object({ shots: z.array(officialShotChoice).max(4) }).strict();
export type RemotionOfficialShotChoice = z.infer<typeof officialShotChoice>;

const shotId = z.string().max(100).regex(/^scene-\d+(?:-evidence)?(?:-cut-\d+)*$/u);
const shotIcon = z.enum(['workflow', 'approval', 'trace', 'retry', 'team', 'terminal', 'delivery']);
export const remotionShotRevisionSchema = z.object({
  source: z.string().regex(/^https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu),
  shots: z.array(z.object({
    id: shotId,
    through: shotId.optional(),
    cuts: z.array(z.object({
      at: z.number().min(0).max(900),
      from: z.number().min(0).max(900),
      title: z.string().trim().min(1).max(32),
      note: z.string().trim().min(1).max(64),
      icon: shotIcon,
      archivedImage: z.string().max(120).regex(/^assets\/[a-z0-9][a-z0-9.-]*$/iu).optional(),
      matrix: z.literal(true).optional(),
      story: z.enum(['guided', 'diagram']).optional(),
      rate: z.number().min(.6).max(1.2).optional(),
      focus: shotFocusSchema.optional(),
      cues: z.array(z.object({
        at: z.number().min(0).max(900), label: z.string().trim().min(1).max(24), detail: z.string().trim().min(1).max(54).optional(),
        icon: shotIcon.optional(), target: shotFocusSchema.optional()
      }).strict()).min(1).max(4).refine(cues => cues.every((cue, index) => !index || cue.at > cues[index - 1]!.at)).optional()
    }).strict().refine(cut => {
      if (cut.story && (cut.matrix || !cut.cues?.length || cut.cues[0]?.at !== 0)) return false;
      if (cut.story === 'diagram') return !cut.archivedImage && !cut.focus && !cut.rate && !cut.cues?.some(cue => cue.target);
      if (cut.matrix) return !cut.archivedImage && !cut.focus && !cut.rate && cut.cues?.length === 4;
      return !cut.archivedImage || (!cut.focus && !cut.rate);
    })).min(1).max(5).refine(cuts => cuts.every((cut, index) => index ? cut.at > cuts[index - 1].at : cut.at === 0))
  }).strict()).max(24).refine(shots => new Set(shots.map(shot => shot.id)).size === shots.length)
}).strict();
export type RemotionShotRevision = z.infer<typeof remotionShotRevisionSchema>;
export const remotionIllustrationRequestSchema = z.object({
  runId: z.string().min(1).max(100),
  section: z.number().int().min(0).max(11)
}).strict();
export const remotionRecipeId = 'remotion-project-video';
const previousEngineeringEditorialTemplate = {
  id: 'trending-blue-grid-remotion', name: '浅蓝工程榜单 · Remotion', nameEn: 'Blue Engineering Grid · Remotion',
  version: '1.0.3', archive: 'trending-blue-grid-remotion-1.0.3.zip', sample: 'trending-blue-grid-remotion-1.0.3',
  archiveSha256: 'a195ae7d78abeb78f4ed24169614883fc150023527831d62c12adc3dced00942',
  engineVersion: '4.0.539', composition: 'TemplateVideo', width: 1440, height: 1920, fps: 30
} as const;
// 0.1.0 had no motion pack; kept so pinned productions can be reproduced.
const capturePromoFirstRelease = {
  id: 'product-capture-promo', name: '截图动效', nameEn: 'Capture Motion', sample: 'product-capture-promo-0.1.0',
  version: '0.1.0', archive: 'product-capture-promo-0.1.0.zip',
  archiveSha256: '5c5dc3a2419264f0d08de3d5a142aacd8739711e4c0d4d951f170e6ce2808f8a',
  engineVersion: '4.0.539', composition: 'TemplateVideo', width: 1080, height: 1920, fps: 30
} as const;
export const remotionTemplates = {
  ...importedRemotionTemplates,
  'trending-blue-grid-remotion': motionEnabledTemplates[0],
  'comic-product-comparison': motionEnabledTemplates[1],
  // Local MaxSocial template packed by scripts/pack-product-capture-template.mjs.
  'product-capture-promo': {
    id: 'product-capture-promo', name: '截图动效', nameEn: 'Capture Motion', sample: 'product-capture-promo-0.2.0',
    version: '0.2.0', archive: 'product-capture-promo-0.2.0.zip',
    archiveSha256: '148ccf4f009597a9a4f0f1ed32c7438c05d50189968c78280129262538f92fe2',
    engineVersion: '4.0.539', composition: 'TemplateVideo', width: 1080, height: 1920, fps: 30,
    motionPack: semanticMotionRelease
  }
} as const;
export type RemotionTemplate = { id: keyof typeof remotionTemplates; name: string; nameEn: string; sample: string;
  version: string; archive: string; archiveSha256: string; engineVersion: string; composition: string;
  width: number; height: number; fps: number; sourceCommit?: string;
  motionPack?: {version:string;sourceSha256:string;archiveSha256:string;archive:string;appearanceSha256?:string;appearance?:{id:string;version:string}} };

const editorialFit: Record<RemotionTemplate['id'], [string, string]> = {
  'comic-product-comparison': ['从痛点或使用故事切入的产品讲解', '漫画分格、卡片揭示'],
  'trending-blue-grid-remotion': ['工程工具、工作流、运行状态和真实界面讲解，单项目也可用', '操作区域聚焦、同一镜头里的状态变化和逐步流程'],
  'product-capture-promo': ['竖屏产品宣传：真实界面截图配镜头推近和区域高亮，适合网站或应用推广', '镜头推近焦点、高亮框随口播出现、关键词卡依次上浮']
};

export const remotionDraftTemplateCandidates = Object.values(remotionTemplates).map(template => ({
  id: template.id, name: template.name, version: template.version, fit: editorialFit[template.id][0], motion: editorialFit[template.id][1]
}));

export function readRemotionDraftTemplate(request: ProjectVideoResearchRequest | undefined, choice?: RemotionTemplateChoice) {
  if (request?.template) return readRemotionTemplate(request.template.id, request.template.version);
  if (choice && request?.templates?.some(template => template.id === choice.id && template.version === choice.version)) {
    return readRemotionTemplate(choice.id, choice.version);
  }
}

export function readRemotionTemplate(id: string | undefined, version?: string): RemotionTemplate | undefined {
  if (id === capturePromoFirstRelease.id && version === capturePromoFirstRelease.version) return capturePromoFirstRelease;
  const previousMotion=previousMotionEnabledTemplates.find(template=>template.id===id&&template.version===version);
  if(previousMotion)return previousMotion;
  if(id===engineeringEditorialTemplate.id&&version===engineeringEditorialTemplate.version)return engineeringEditorialTemplate;
  const previousImported=Object.values(importedRemotionTemplates).find(template=>template.id===id&&template.version===version);
  if(previousImported)return previousImported;
  const previousEngineering = previousEngineeringTemplates.find(template => template.id === id && template.version === version);
  if (previousEngineering) return previousEngineering;
  if (id === previousEngineeringEditorialTemplate.id && version === previousEngineeringEditorialTemplate.version) {
    return previousEngineeringEditorialTemplate;
  }
  const baseEngineering = importedRemotionTemplates['trending-blue-grid-remotion'];
  if (id === baseEngineering.id && version === baseEngineering.version) return baseEngineering;
  const template = id && Object.hasOwn(remotionTemplates, id) ? remotionTemplates[id as keyof typeof remotionTemplates] : undefined;
  return template && (!version || template.version === version) ? template : undefined;
}

export const remotionTemplateChoiceSchema = z.object({ id: z.string().min(1).max(100), version: z.string().min(1).max(40) }).strict();
/** The user's explicit production-style choice at approval time; omitted means "use the draft's recommendation". */
export const remotionStyleChoiceSchema = z.object({
  route: z.enum(['template', 'skill']),
  mode: z.enum(['constrained', 'open']).optional(),
  themeId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/u).optional()
}).strict().refine(value => value.route === 'skill' || (!value.mode && !value.themeId), { message: 'Theme and mode apply to the built-in Skill only.' });
export type RemotionStyleChoice = z.infer<typeof remotionStyleChoiceSchema>;
export type RemotionTemplateChoice = z.infer<typeof remotionTemplateChoiceSchema>;

export function remotionProjectSelection(template: RemotionTemplate) {
  return { recipeId: remotionRecipeId, recipeVersion: '1.0.0', templateId: template.id, templateVersion: template.version,
    templateDigest: template.archiveSha256, ...(template.sourceCommit ? { templateCommit: template.sourceCommit } : {}) };
}

export function readRemotionProjectSelection(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const selected = value as Record<string, unknown>;
  if (selected.recipeId !== remotionRecipeId || typeof selected.templateId !== 'string' || typeof selected.templateVersion !== 'string') return;
  const template = readRemotionTemplate(selected.templateId, selected.templateVersion);
  if (template?.archiveSha256 === selected.templateDigest) return template;
}

export const remotionInputSchema = z.object({
  template: z.object({
    id: z.string(), version: z.string(), archiveSha256: z.string().regex(/^[a-f0-9]{64}$/u)
  }).strict(),
  title: z.string().trim().min(1).max(200),
  narration: z.array(z.string().trim().min(1).max(500)).min(2).max(12),
  visual: z.array(z.string().trim().min(1).max(300)).min(2).max(12),
  sources: z.array(z.string().max(1000).refine(url => Boolean(githubResearchTarget(url) || publicWebsiteTarget(url)))).min(0).max(6),
  ranking: z.array(z.object({
    label: z.string().trim().min(1).max(120),
    rank: z.number().int().positive(),
    url: z.string().max(350).refine(url => Boolean(githubResearchTarget(url)))
  }).strict()).min(2).max(3).refine(entries => new Set(entries.map(entry => entry.rank)).size === entries.length &&
    new Set(entries.map(entry => githubResearchTarget(entry.url)?.repository.toLowerCase())).size === entries.length).optional(),
  language: z.enum(['zh', 'en']),
  // Absent means narrated, so plans approved before this field keep their digests.
  voice: z.literal('none').optional(),
  // Silent films only: the draft's editable target, used to pace on-screen text.
  targetSeconds: z.number().int().min(5).max(180).optional(),
  soundDesign: soundDesignOptionSchema.optional(),
  aspect: z.enum(['9:16', '4:5', '16:9']).optional(),
  presentationMode: presentationModeSchema.optional(),
  autoFetchBroll: z.boolean().optional()
}).strict();
export type RemotionInput = z.infer<typeof remotionInputSchema>;
export type RemotionAspect = NonNullable<RemotionInput['aspect']>;

export function resolveRemotionOutputDimensions(template: { width: number; height: number }, aspect?: RemotionAspect) {
  if (aspect === '4:5') return { width: 1080, height: 1350 };
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  if (aspect === '9:16') return { width: 1080, height: 1920 };
  return { width: template.width, height: template.height };
}

export function readRemotionRanking(snapshots: readonly unknown[], sources: readonly string[]): NonNullable<RemotionInput['ranking']> | undefined {
  const repositories = new Set(sources.map(url => githubResearchTarget(url)?.repository.toLowerCase()));
  const entries = snapshots.flatMap(snapshot => {
    if (!snapshot || typeof snapshot !== 'object') return [];
    const { url, title, githubRank } = snapshot as Record<string, unknown>;
    const repo = typeof url === 'string' ? githubResearchTarget(url) : undefined;
    if (!repo || !repositories.has(repo.repository.toLowerCase()) ||
        typeof githubRank !== 'number' || !Number.isSafeInteger(githubRank) || githubRank < 1) return [];
    const label = (typeof title === 'string' ? title.trim() : '').slice(0, 120) || repo.repository.split('/').at(-1)!;
    return [{ label, rank: githubRank, url: repo.repository }];
  });
  const result = remotionInputSchema.shape.ranking.safeParse(entries);
  return result.success ? result.data?.sort((a, b) => a.rank - b.rank) : undefined;
}

export function remotionNarration(sections: readonly string[]) {
  return sections.join('\n\n');
}

export const remotionOutputRoles = ['preview', 'final_video', 'script', 'sources', 'qa_report', 'subtitles', 'caption_timing', 'narration_audio', 'timeline'] as const;
export const remotionEditorialPolicy = 'remotion_editorial_review_v1';
const editorialFinding = z.object({
  category: z.enum(['material_gap', 'motion_gap', 'static_hold']),
  severity: z.enum(['revise', 'note']),
  start: z.number().nonnegative(), end: z.number().positive(),
  observation: z.string().trim().min(1).max(180),
  remedy: z.string().trim().min(1).max(180),
  source: z.enum(['visual', 'rules']).optional()
}).strict();
export const remotionEditorialFinding = editorialFinding.refine(issue => issue.end > issue.start);
export const remotionEditorialAssessment = z.object({
  findings: z.array(remotionEditorialFinding).max(12)
}).strict();
const editorialFindingWithCaptions = editorialFinding.extend({ subtitle: z.string().max(260) }).refine(issue => issue.end > issue.start);
export const remotionDeliveryGate = z.object({
  id: z.enum(['static_ratio', 'opening_frame', 'loudness', 'safe_zone', 'motion_pacing']),
  label: z.string().trim().min(1).max(48),
  status: z.enum(['pass', 'fail', 'unmeasured']),
  measured: z.string().trim().min(1).max(80),
  threshold: z.string().trim().min(1).max(80)
}).strict();
export type RemotionDeliveryGate = z.infer<typeof remotionDeliveryGate>;
export const remotionEditorialReview = z.object({
  policy: z.literal(remotionEditorialPolicy),
  verdict: z.enum(['passed', 'revision_required', 'review_unavailable']),
  reviewer: z.string().min(1).max(80).optional(),
  candidateSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  findings: z.array(editorialFindingWithCaptions).max(60),
  deliveryGates: z.array(remotionDeliveryGate).max(12).optional(),
  summary: z.string().min(1).max(240)
}).strict().refine(review =>
  review.verdict === 'review_unavailable' ? review.findings.every(issue => issue.source === 'rules')
    : Boolean(review.reviewer) && (review.verdict === 'revision_required') === review.findings.some(issue => issue.severity === 'revise'));
export type RemotionEditorialReview = z.infer<typeof remotionEditorialReview>;
const remotionRepairIcon = z.enum(['workflow', 'approval', 'trace', 'retry', 'team', 'terminal', 'delivery']);
export const remotionEditorialRepairs = z.object({
  edits: z.array(z.object({
    first: z.number().int().nonnegative(), last: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(36),
    reason: z.string().trim().min(1).max(240),
    mode: z.enum(['diagram', 'guided', 'footage']),
    asset: z.string().regex(/^assets\/[a-z0-9][a-z0-9.-]*$/iu).optional(),
    comparisonAsset: z.string().regex(/^assets\/[a-z0-9][a-z0-9.-]*$/iu).optional(),
    from: z.number().nonnegative().optional(),
    cues: z.array(z.object({
      caption: z.number().int().nonnegative(), phrase: z.string().trim().min(1).max(23).optional(),
      label: z.string().trim().min(1).max(24), detail: z.string().trim().min(1).max(54),
      icon: remotionRepairIcon,
      target: shotFocusSchema.optional(), motion: motionSelectionSchema.optional()
    }).strict()).min(1).max(4)
  }).strict().refine(edit => edit.first <= edit.last && (edit.mode === 'diagram' || Boolean(edit.asset)) &&
    (edit.mode !== 'footage' || edit.from !== undefined))).min(1).max(24)
}).strict();
export type RemotionEditorialRepair = z.infer<typeof remotionEditorialRepairs>['edits'][number];
