import twitterText from 'twitter-text';
import { z } from 'zod';
import { externalPublishUploadMaxBytes, type ExternalPublishPlatform } from './external-publishing.js';

export const externalPublishVideoSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration: z.number().finite().positive()
});
export type ExternalPublishVideo = z.infer<typeof externalPublishVideoSchema>;

type Scope = 'workspace' | 'platform' | 'compatibility';
type State = 'ok' | 'warning' | 'blocked' | 'pending';
type Unit = 'seconds' | 'bytes' | 'characters' | 'weighted' | 'utf16' | 'ratio';
type Rule = { min?: number; max?: number; unit: Unit; scope: Scope };
export type ExternalPublishDiagnostic = Rule & {
  field: 'duration' | 'ratio' | 'size' | 'title' | 'body';
  state: State;
  actual?: number | string;
  ratioHint?: 'x' | 'vertical' | 'verticalOrPortrait' | 'any';
};

const policies = {
  youtube: { duration: { max: 900 }, ratio: 'any', title: { max: 100, unit: 'characters' }, body: { max: 5000, unit: 'bytes' } },
  x: { duration: { min: 0.5, max: 1200 }, ratio: 'x', body: { max: 280, unit: 'weighted' } },
  tiktok: { duration: { max: 180 }, ratio: 'vertical', body: { max: 2200, unit: 'utf16' } },
  douyin: { duration: { max: 900 }, ratio: 'vertical', body: { max: 1000, unit: 'characters' } },
  xiaohongshu: { duration: { max: 300 }, ratio: 'verticalOrPortrait', title: { max: 20, unit: 'characters' }, body: { max: 1000, unit: 'characters' } }
} as const satisfies Record<Exclude<ExternalPublishPlatform, 'facebook_page'>, {
  duration: { min?: number; max: number };
  ratio: NonNullable<ExternalPublishDiagnostic['ratioHint']>;
  title?: { max: number; unit: Unit };
  body: { max: number; unit: Unit };
}>;

function count(value: string, unit: Unit) {
  if (unit === 'weighted') return twitterText.parseTweet(value).weightedLength;
  if (unit === 'bytes') return new TextEncoder().encode(value).byteLength;
  if (unit === 'utf16') return value.length;
  return Array.from(value).length;
}

function compare(field: ExternalPublishDiagnostic['field'], actual: number | undefined, rule: Rule): ExternalPublishDiagnostic {
  const outside = actual !== undefined && (actual < (rule.min ?? 0) || actual > (rule.max ?? Infinity));
  return { field, ...rule, actual, state: actual === undefined ? 'pending' : !outside ? 'ok' : rule.scope === 'compatibility' ? 'warning' : 'blocked' };
}

function ratioDiagnostic(video: ExternalPublishVideo | undefined, hint: NonNullable<ExternalPublishDiagnostic['ratioHint']>): ExternalPublishDiagnostic {
  const base = { field: 'ratio', unit: 'ratio', scope: 'compatibility', ratioHint: hint } as const;
  if (!video) return { ...base, state: 'pending' };
  const { width, height } = video;
  let a = width;
  let b = height;
  while (b) [a, b] = [b, a % b];
  const ratio = width / height;
  const vertical = Math.abs(ratio - 9 / 16) < 0.01;
  const compatible = hint === 'any' || (hint === 'x' && ratio >= 1 / 3 && ratio <= 3)
    || (hint === 'vertical' && vertical) || (hint === 'verticalOrPortrait' && (vertical || Math.abs(ratio - 3 / 4) < 0.01));
  return { ...base, actual: `${width / a}:${height / a} · ${width} × ${height}`, state: compatible ? 'ok' : 'warning' };
}

export function diagnoseExternalPublish(platform: ExternalPublishPlatform, input: {
  title: string; body: string; video?: { bytes: number; metadata?: ExternalPublishVideo };
}): ExternalPublishDiagnostic[] {
  if (platform === 'facebook_page') return [];
  const policy = policies[platform];
  const diagnostics: ExternalPublishDiagnostic[] = [];
  if (input.video) {
    const { bytes, metadata } = input.video;
    const duration = metadata?.duration;
    diagnostics.push(
      duration !== undefined && duration > 3600
        ? compare('duration', duration, { max: 3600, unit: 'seconds', scope: 'workspace' })
        : compare('duration', duration, { ...policy.duration, unit: 'seconds', scope: 'compatibility' }),
      ratioDiagnostic(metadata, policy.ratio),
      compare('size', bytes, { max: externalPublishUploadMaxBytes, unit: 'bytes', scope: 'workspace' })
    );
  }
  const scope = platform === 'youtube' ? 'platform' : 'compatibility';
  if ('title' in policy) diagnostics.push(compare('title', count(input.title.trim(), policy.title.unit), { ...policy.title, scope }));
  diagnostics.push(compare('body', count(input.body, policy.body.unit), { ...policy.body, scope }));
  return diagnostics;
}
