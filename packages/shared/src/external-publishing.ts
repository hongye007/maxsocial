import { z } from 'zod';

export const externalPublishPlatformSchema = z.enum(['youtube', 'facebook_page', 'x', 'tiktok', 'douyin', 'xiaohongshu']);
export type ExternalPublishPlatform = z.infer<typeof externalPublishPlatformSchema>;

type ExternalMediaKind = 'text' | 'video' | 'images';

export const externalPublishRequirements = {
  youtube: { media: ['video'], title: true, body: false, delivery: 'api' },
  facebook_page: { media: ['video'], title: false, body: false, delivery: 'api' },
  x: { media: ['text', 'video', 'images'], title: false, body: false, delivery: 'browser' },
  tiktok: { media: ['video'], title: false, body: false, delivery: 'browser' },
  douyin: { media: ['video'], title: false, body: false, delivery: 'browser' },
  xiaohongshu: { media: ['video', 'images'], title: true, body: true, delivery: 'browser' }
} as const satisfies Record<ExternalPublishPlatform, {
  media: readonly ExternalMediaKind[];
  title: boolean;
  body: boolean;
  delivery: 'api' | 'browser';
}>;

export function externalPublishHashtags(value: string) {
  return [...new Set(value.split(/[\s,，]+/u).map((tag) => tag.replace(/^#+/u, '')).filter(Boolean))];
}

export function formatExternalPublishBody(body: string, hashtags: string[]) {
  return [body.trim(), hashtags.map((tag) => `#${tag}`).join(' ')].filter(Boolean).join('\n\n');
}

export function checkExternalPublishContent(platform: ExternalPublishPlatform, content: {
  kind: ExternalMediaKind;
  title: string;
  body: string;
  hashtags: string[];
}) {
  const requirements = externalPublishRequirements[platform];
  const allowedMedia: readonly ExternalMediaKind[] = requirements.media;
  const issues: ('media' | 'title' | 'body')[] = [];
  if (!allowedMedia.includes(content.kind)) issues.push('media');
  if (requirements.title && !content.title.trim()) issues.push('title');
  if ((requirements.body || (platform === 'x' && content.kind === 'text'))
    && !content.body.trim() && (platform !== 'x' || content.hashtags.length === 0)) issues.push('body');
  return issues;
}

export const externalPublishDraftSchema = z.object({
  title: z.string().max(500),
  body: z.string().max(20_000),
  hashtags: z.string().max(2_000),
  assetIds: z.array(z.uuid()).max(10).default([]),
  coverAssetId: z.uuid().optional(),
  targets: z.partialRecord(externalPublishPlatformSchema, z.object({
    channelId: z.string().max(128),
    body: z.string().max(20_000).optional(),
    visibility: z.enum(['private', 'unlisted', 'public']),
    madeForKids: z.enum(['', 'yes', 'no'])
  }).strict())
}).strict();

export const saveExternalPublishDraftSchema = z.object({
  revision: z.number().int().min(0).max(2_147_483_646),
  draft: externalPublishDraftSchema
}).strict();

export type ExternalPublishDraft = z.infer<typeof externalPublishDraftSchema>;
export type SaveExternalPublishDraft = z.infer<typeof saveExternalPublishDraftSchema>;

export const externalPublishUploadMaxBytes = 64 * 1024 * 1024;

export const confirmExternalPublishDraftSchema = z.object({
  revision: z.number().int().positive(),
  confirmation: z.literal('CONFIRM_EXTERNAL_PUBLISH')
}).strict();
