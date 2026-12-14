import { z } from 'zod';
import { builtinSkillReleases } from './skill-releases.js';

export const websiteResearchCapability = 'website_research_v1';
const research = builtinSkillReleases['website-research'];
export const websiteResearchSkill = {
  id: 'website-research', name: research.nameEn, nameZh: research.nameZh, version: research.version, sha256: research.sha256
} as const;

export function publicWebsiteTarget(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.href.length > 1000 ||
      !/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}$/iu.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|invalid|test)$/iu.test(url.hostname)) return;
    url.hash = '';
    return url.href;
  } catch { return; }
}

export function websiteResearchTargets(messages: readonly string[]) {
  const found = new Set<string>();
  // Stop URL matches at whitespace, brackets/quotes, or non-ASCII characters (e.g. Chinese text directly after a URL).
  for (const text of messages) for (const raw of text.match(/https:\/\/[\x21-\x7e]+?(?=[\s<>()[\]"`']|[^\x21-\x7e]|$)|(?<![\w@:/.-])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}(?![a-z\d_:-]|\.[a-z\d-])(?:[/?#][\x21-\x7e]+?(?=[\s<>()[\]"`']|[^\x21-\x7e]|$))?/giu) ?? []) {
    const explicit = raw.toLowerCase().startsWith('https://');
    if (!explicit && /\.(?:md|json|png|jpe?g|webp|gif|svg|mp4|mp3|pdf|tsx?|jsx?|css|zip)$/iu.test(raw)) continue;
    const url = publicWebsiteTarget((explicit ? raw : 'https://' + raw).replace(/[.,;!?]+$/u, ''));
    if (url && new URL(url).hostname !== 'github.com') found.add(url);
  }
  return [...found].slice(0, 6);
}

const normalizedBoxSchema = z.object({ left: z.number().min(0).max(1), top: z.number().min(0).max(1),
  width: z.number().min(0).max(1), height: z.number().min(0).max(1) }).strict()
  .refine(box => box.left + box.width <= 1.001 && box.top + box.height <= 1.001);
/** A real browser action inside a recording, timed on the trimmed clip and positioned in viewport fractions. */
export const websiteRecordingEventSchema = z.object({
  at: z.number().min(0).max(120), action: z.enum(['click', 'scroll']), label: z.string().max(100), target: normalizedBoxSchema.optional()
}).strict();
export type WebsiteRecordingEvent = z.infer<typeof websiteRecordingEventSchema>;

export const websiteEvidenceAssetSchema = z.object({
  path: z.string().regex(/^research\/assets\/[a-z\d][a-z\d._-]*\.(?:png|jpg|webp|mp4)$/u),
  url: z.string().max(1000).refine(value => Boolean(publicWebsiteTarget(value))),
  document: z.string().max(1000).refine(value => Boolean(publicWebsiteTarget(value))),
  title: z.string().min(1).max(80), description: z.string().min(1).max(400),
  sha256: z.string().regex(/^[a-f\d]{64}$/u), capturedAt: z.iso.datetime(),
  method: z.enum(['browser_capture', 'linked_image', 'browser_recording']),
  duration: z.number().positive().max(120).optional(),
  events: z.array(websiteRecordingEventSchema).max(12).optional()
}).strict().refine(asset => (asset.method === 'browser_recording') === asset.path.endsWith('.mp4')
  && (asset.method === 'browser_recording') === (asset.duration !== undefined));

export const websiteResearchEvidenceSchema = z.object({
  workspaceId: z.string().min(1).max(100), taskId: z.string().min(1).max(100),
  skill: z.object({ id: z.literal('website-research'), version: z.literal('1.0.0'), sha256: z.literal(websiteResearchSkill.sha256) }).strict(),
  summary: z.string().max(3000),
  facts: z.array(z.object({ claim: z.string().min(1).max(500), source: z.string().max(1000), quote: z.string().min(4).max(700) }).strict()).max(20),
  assets: z.array(websiteEvidenceAssetSchema).max(24), gaps: z.array(z.string().max(500)).max(12)
}).strict();
export type WebsiteResearchEvidence = z.infer<typeof websiteResearchEvidenceSchema>;
export type WebsiteEvidenceAsset = z.infer<typeof websiteEvidenceAssetSchema>;
