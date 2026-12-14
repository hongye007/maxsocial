import { z } from 'zod';
import { creativeSkillChoiceSchema, type SkillPackageSource } from './skill-packages.js';
import { reusableVisualSelectionSchema } from './reference-extraction.js';
import { publicGitHubRepository } from './github-page.js';
import { publicWebsiteTarget, websiteResearchEvidenceSchema, type websiteResearchSkill } from './website-research.js';
import { productionRouteSchema, videoBeatSchema, videoDirectionSchema, videoItemCardSchema, videoDraftNotesSchema, type videoDirectionSkill } from './video-direction.js';

export function githubResearchTarget(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.origin !== 'https://github.com' || url.username || url.password || url.search) return;
    const match = /^\/([\w.-]+\/[\w.-]+)(?:\/blob\/([\w.-]+)\/(README(?:[.\w-]+)?))?\/?$/iu.exec(url.pathname);
    if (!match) return;
    const [, path, ref, file] = match;
    const repository = publicGitHubRepository('https://github.com/' + path);
    if (!repository || (ref && ['.', '..'].includes(ref))) return;
    return {
      repository,
      url: ref && file ? `${repository}/blob/${ref}/${file}` : repository,
      ...(ref && file ? { ref, file } : {})
    };
  } catch {
    return undefined;
  }
}
type GithubResearchTarget = NonNullable<ReturnType<typeof githubResearchTarget>>;

/** A roundup names up to this many repositories; every one needs its own official source. */
export const maxResearchTargets = 8;

export function githubResearchTargets(messages: readonly string[]) {
  const targets = new Map<string, GithubResearchTarget>();
  for (const message of messages) {
    for (const url of message.match(/https:\/\/github\.com\/[^\s，。；、！？<>()[\]"`]+/giu) ?? []) {
      const target = githubResearchTarget(url.replace(/[.,;]+$/u, ''));
      if (!target) continue;
      const key = target.repository.toLowerCase();
      const previous = targets.get(key);
      if (!previous || (!previous.file && target.file)) targets.set(key, target);
    }
    if (targets.size >= maxResearchTargets) break;
  }
  return [...targets.values()].slice(0, maxResearchTargets);
}

export function requestsProjectVideoReview(text: string) {
  return /成片待审|成片.*(?:供审核|供审阅)|(?:make|produce|render)\s+.*(?:video|cut)\s+for review/iu.test(text)
    && !/先(?:只|做)?\s*(?:分析|规划|出方案)|(?:不要|别|暂不)\s*(?:制作|渲染|做成片)|\b(?:analysis only|plan only|do not render)\b/iu.test(text);
}

export function projectRepositoryName(subject: string) {
  return subject.match(/[a-z\d][a-z\d._-]{1,62}/giu)?.at(-1)?.replace(/\.+$/u, '');
}

export function repositoryMatchesProjectName(subject: string, url: string) {
  const name = projectRepositoryName(subject)?.toLowerCase().replace(/[-_.]/gu, '');
  const repository = githubResearchTarget(url)?.repository.split('/').at(-1)?.toLowerCase().replace(/[-_.]/gu, '');
  return Boolean(name && name === repository);
}

export type ProjectVideoResearchRequest = {
  visualAssets?: Array<{id:string;kind:string;name:string;versionId:string;version:string;digest:string;configuration:unknown}>;
  creativeSkills?: Array<{id:string;skillVersionId:string;commit:string;entrySha256:string;name:string;description:string;adapter:string;capabilities:unknown;styles:unknown;source:SkillPackageSource}>;
  urls: string[];
  /** Repository links the user gave in the brief or earlier messages; read when the routed action needs facts. */
  briefUrls?: string[];
  websiteUrls?: string[];
  websiteSkill?: Pick<typeof websiteResearchSkill, 'id' | 'version' | 'sha256'>;
  directionSkill?: Pick<typeof videoDirectionSkill, 'id' | 'version' | 'sha256'>;
  feedbackFocus?: Array<{ id: string; label: string; guidance: string; count: number }>;
  inferIntent?: boolean;
  chinese?: boolean;
  actorUserId?: string;
  template?: { id: string; name: string; version?: string; executable?: boolean };
  templates?: ReadonlyArray<{ id: string; name: string; version: string; fit: string; motion: string }>;
};

export const projectVideoIntentSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('website'), url: z.string().max(1000).refine(value => Boolean(publicWebsiteTarget(value))), purpose: z.enum(['research', 'video']).optional() }).strict(),
  z.object({ action: z.literal('discover'), subject: z.string().trim().min(2).max(80)
    .regex(/^[A-Za-z0-9][\w. -]+$/u).refine(subject => Boolean(projectRepositoryName(subject))) }).strict(),
  z.object({ action: z.literal('revise'), scope:z.enum(['style','narration','both']).optional() }).strict(),
  z.object({ action: z.literal('revise_visual') }).strict(),
  z.object({
    action: z.literal('revoice_video'),
    voiceId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    voiceName: z.string().trim().max(160).optional()
  }).strict(),
  z.object({ action: z.literal('draft') }).strict()
]);

const referenceTemplates = [
  { id: 'comic-product-comparison', name: '漫画式', alias: 'Comic Style' },
  { id: 'trending-blue-grid-remotion', name: '浅蓝工程榜单 · Remotion', alias: 'Blue Engineering Grid' },
  { id: 'product-capture-promo', name: '截图动效', alias: 'Capture Motion' }
] as const;

export function requestedReferenceTemplate(text: string) {
  return referenceTemplates.find(({ name, alias }) => {
    const match = new RegExp(`(?:${name}|${alias})`, 'iu').exec(text);
    return match && !/(?:不要|不使用|不用|不选|别用)\s*[「『“"]?$/u.test(text.slice(0, match.index));
  });
}

const githubEvidenceSource = z.object({
  requestedUrl: z.string().max(350).refine(url => Boolean(githubResearchTarget(url))),
  url: z.string().max(350).refine(url => Boolean(githubResearchTarget(url))),
  content: z.string().trim().min(40).max(5000),
  capturedAt: z.iso.datetime(),
  method: z.enum(['raw', 'github_api'])
}).strict();

export const projectResearchResultSchema = z.object({
  sources: z.array(z.union([githubEvidenceSource, z.object({
    requestedUrl: z.string().max(1000).refine(value => Boolean(publicWebsiteTarget(value))),
    url: z.string().max(1000).refine(value => Boolean(publicWebsiteTarget(value))),
    title: z.string().min(1).max(200), content: z.string().min(40).max(12000),
    capturedAt: z.iso.datetime(), method: z.enum(['web_read', 'browser'])
  }).strict()])).max(6),
  missing: z.array(z.string().max(1000).refine(url => Boolean(githubResearchTarget(url) || publicWebsiteTarget(url)))).max(6),
  subject: z.string().max(80).optional(),
  website: websiteResearchEvidenceSchema.optional()
}).strict();
export type ProjectResearchResult = z.infer<typeof projectResearchResultSchema>;

/** narrated: spoken voiceover drives timing. none: narration lines are on-screen text paced by reading time, no voiceover. */
export const videoVoiceModeSchema = z.enum(['narrated', 'none']);
export type VideoVoiceMode = z.infer<typeof videoVoiceModeSchema>;

export const projectVideoDraftSchema = z.object({
  voiceMode: videoVoiceModeSchema.optional(),
  reusableVisualAssets: reusableVisualSelectionSchema.optional(),
  creativeSkill: creativeSkillChoiceSchema.optional(),
  title: z.string().trim().min(1).max(200),
  narration: z.array(z.string().trim().min(1).max(500)).min(2).max(12),
  visual: z.array(z.string().trim().min(1).max(300)).min(2).max(12),
  template: z.object({ id: z.string().max(100), version: z.string().max(40), reason: z.string().trim().min(1).max(240) }).strict().optional(),
  direction: videoDirectionSchema.optional(),
  beats: z.array(videoBeatSchema).min(2).max(12).optional(),
  items: z.array(videoItemCardSchema).max(10).optional(),
  notes: videoDraftNotesSchema.optional(),
  productionRoute: productionRouteSchema.optional()
}).strict();
