import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { interactiveShowcase, mixedSourceMaterialPolicy } from '@maxsocial/shared';

export type Capture = {
  url: string;
  viewport: { width: number; height: number };
  target: { x: number; y: number; width: number; height: number };
  resultTarget?: { x: number; y: number; width: number; height: number };
  clickOffset: number;
  elapsed: number;
  before: string;
  after: string;
};

type Kind = 'interactive_capture' | 'official_still' | 'official_animation';
export const evidenceLabels: Record<Kind, string> = {
  interactive_capture: '官方网页实录',
  official_still: '官方示意图 · 静帧',
  official_animation: '官方演示动画'
};

export type Evidence = {
  file: string;
  original: string;
  duration: number;
  sourceDuration: number;
  normalizedStart?: number;
  kind: Kind;
  origin: string;
  acquiredAt: string;
  sha256: string;
  normalizedSha256: string;
  rights: 'unverified';
  useScope: 'internal_review_only';
  edits: string;
};

export type EvidenceSlot = {
  sourceIndex: number;
  start: number;
  end: number;
  sourceIn: number;
  sourceOut: number;
  heldSeconds: number;
  label: string;
  narration: string[];
};

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export async function recordEvidence(directory: string,
  evidence: Omit<Evidence, 'acquiredAt' | 'sha256' | 'normalizedSha256' | 'rights' | 'useScope'>): Promise<Evidence> {
  return { ...evidence, acquiredAt: new Date().toISOString(),
    sha256: hash(await readFile(join(directory, evidence.original))),
    normalizedSha256: hash(await readFile(join(directory, evidence.file))), rights: 'unverified', useScope: 'internal_review_only' };
}

export function checkOfficialImage(bytes: Buffer, still: boolean) {
  const signature = bytes.subarray(0, 8);
  if (still ? !signature.equals(Buffer.from('89504e470d0a1a0a', 'hex')) : !/^GIF8[79]a/.test(signature.toString('ascii'))) {
    throw new Error('Official asset content does not match its declared evidence type.');
  }
}

export function checkCapture(capture: Capture, mediaDuration: number) {
  const { target, viewport, clickOffset, elapsed } = capture;
  if (capture.url !== 'https://april-zhu.com/tinycharts/draw/refunds.html'
    || !capture.before.includes('form sent') || capture.before.includes('label emailed')
    || !capture.after.includes('label emailed') || !target || !viewport
    || ![target.x, target.y, target.width, target.height, viewport.width, viewport.height, clickOffset, elapsed, mediaDuration].every(Number.isFinite)
    || target.x < 0 || target.y < 0 || target.width <= 0 || target.height <= 0
    || target.x + target.width > viewport.width || target.y + target.height > viewport.height
    || clickOffset <= 0 || clickOffset >= Math.min(elapsed, mediaDuration) - .5) {
    throw new Error('Tinycharts evidence did not verify the official before/after interaction.');
  }
}

export async function checkEvidence(directory: string, media: Evidence[], capture: Capture, slots?: EvidenceSlot[]) {
  if (media.length !== interactiveShowcase.length) throw new Error('Missing required source evidence.');
  for (const [index, source] of interactiveShowcase.entries()) {
    const item = media[index];
    if ('media' in source) {
      const still = source.media.endsWith('.png');
      if (item.origin !== source.media || item.kind !== (still ? 'official_still' : 'official_animation')) {
        throw new Error('Source identity or evidence type changed: ' + source.name);
      }
      checkOfficialImage(await readFile(join(directory, item.original)), still);
    } else {
      if (item.kind !== 'interactive_capture' || item.origin !== capture.url) throw new Error('Official recording is missing.');
      checkCapture(capture, item.duration);
    }
    const expectedDuration = item.kind === 'official_still' ? item.duration === 0 : Number.isFinite(item.duration) && item.duration > 0;
    if (!expectedDuration || !Number.isFinite(Date.parse(item.acquiredAt))
      || item.rights !== 'unverified' || item.useScope !== 'internal_review_only'
      || item.sha256 !== hash(await readFile(join(directory, item.original)))
      || item.normalizedSha256 !== hash(await readFile(join(directory, item.file)))) {
      throw new Error('Evidence record or media integrity failed: ' + source.name);
    }
  }
  if (!slots) return;
  const chapters = slots.slice(1);
  if (slots.length !== media.length + 1 || slots[0].sourceIndex !== 0 || slots[0].start !== 0
    || chapters.some((slot, index) => slot.sourceIndex !== index)
    || slots.some((slot, index) => {
      const item = media[slot.sourceIndex];
      return !item || slot.label !== evidenceLabels[item.kind] || !slot.narration.length
        || ![slot.start, slot.end, slot.sourceOut, slot.heldSeconds].every(Number.isFinite)
        || slot.end <= slot.start || (index > 0 && Math.abs(slot.start - slots[index - 1].end) > .001)
        || slot.sourceIn !== 0 || slot.sourceOut < 0 || slot.sourceOut > item.duration + .001
        || Math.abs(slot.sourceOut + slot.heldSeconds - (slot.end - slot.start)) > .001
        || (item.kind === 'interactive_capture' && slot.sourceOut <= capture.clickOffset + .5);
    })) {
    throw new Error('The rendered evidence timeline does not match the approved sources.');
  }
  return { policy: mixedSourceMaterialPolicy.id, status: 'passed', checks: [...mixedSourceMaterialPolicy.checks],
    sourceCount: media.length, evidenceSha256: media.map(item => item.sha256), publicationRights: 'unverified' } as const;
}
