import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mixedSourceSupplements, type MixedSourceMaterialRevision } from '@maxsocial/shared';
import type { MixedSourceVoice } from './mixed-source-video.js';

export async function readVerifiedBaselineMedia(directory: string, taskId: string, file: string, sha256: string | undefined) {
  if (!/^[a-z0-9]{12,40}$/.test(taskId) || !/^(?:source|supplement)-[0-4]\.(?:gif|png|jpg)$/.test(file)
    || !sha256 || !/^[a-f0-9]{64}$/.test(sha256)) return undefined;
  const path = join(directory, '..', '..', taskId, 'workdir', file);
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > 20_000_000) return undefined;
    const bytes = await readFile(path);
    return createHash('sha256').update(bytes).digest('hex') === sha256 ? bytes : undefined;
  } catch { return undefined; }
}

export async function stageMixedSourceSupplements(directory: string, revision: MixedSourceMaterialRevision, signal?: AbortSignal, download?: (versionId: string) => Promise<Uint8Array>) {
  const previousSources = /^[a-z0-9]{12,40}$/.test(revision.baselineTaskId) ? await readFile(
    join(directory, '..', '..', revision.baselineTaskId, 'workdir', 'sources.json'), 'utf8'
  ).then(raw => {
    const bindings: unknown = JSON.parse(raw).supplementalBindings;
    return Array.isArray(bindings) ? bindings as { sourceIndex: number; url: string; sha256: string }[] : [];
  }).catch(() => []) : [];
  return Promise.all(revision.shots.map(async shot => {
    const source = mixedSourceSupplements[shot.sourceIndex];
    if (!source) throw new Error('Unsupported source binding.');
    const pin = revision.libraryPins.find(item => item.sourceIndex === shot.sourceIndex);
    let libraryBytes: Buffer | undefined;
    if (pin && download) {
      const fetched = await download(pin.versionId).catch(() => null);
      if (fetched?.length === pin.byteSize && createHash('sha256').update(fetched).digest('hex') === pin.sha256) libraryBytes = Buffer.from(fetched);
      signal?.throwIfAborted();
    }
    const file = 'supplement-' + shot.sourceIndex + (source.kind === 'official_animation' ? '.gif' : source.kind === 'capture_still' ? '.png' : '.jpg');
    const previous = source.kind !== 'capture_still' && previousSources.find(binding => binding.sourceIndex === shot.sourceIndex && binding.url === source.url);
    const cached = !libraryBytes && previous ? await readVerifiedBaselineMedia(directory, revision.baselineTaskId, file, previous.sha256) : undefined;
    const bytes = libraryBytes ?? cached ?? (source.kind === 'capture_still'
      ? await readFile(join(directory, 'capture-after.png')) : await downloadOfficial(source.url, signal));
    const valid = source.kind === 'official_animation' ? /^GIF8[79]a/.test(bytes.subarray(0, 6).toString('ascii'))
      : source.kind === 'capture_still' ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      : bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (!valid || revision.baselineHashes.includes(sha256)) throw new Error('Supplement is duplicated or has an invalid evidence type: ' + source.label);
    await writeFile(join(directory, file), bytes);
    return { ...shot, ...source, file, sha256, retrieval: libraryBytes ? 'workspace_library' : cached ? 'verified_project_source' : source.kind === 'capture_still' ? 'official_capture' : 'official_download', acquiredAt: new Date().toISOString(), publicationRights: 'unverified' };
  }));
}

export async function downloadOfficial(url: string, signal?: AbortSignal): Promise<Buffer> {
  const request = async () => {
    const response = await fetch(url, {
      signal: AbortSignal.any([AbortSignal.timeout(25000), ...(signal ? [signal] : [])]), redirect: 'error'
    });
    if (!response.ok || !response.body) throw new Error('Official supplement unavailable: HTTP ' + response.status);
    const chunks: Buffer[] = [];
    let length = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 20_000_000) throw new Error('Official supplement exceeds 20 MB.');
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks);
    } finally { await reader.cancel(); }
  };
  try { return await request(); } catch {
    signal?.throwIfAborted();
    return request();
  }
}

export async function readPreviousMixedSourceVoice(directory: string, sourceTaskId: string, narration: string) {
  if (!/^[a-z0-9]{12,40}$/.test(sourceTaskId)) return null;
  const previous = join(directory, '..', '..', sourceTaskId, 'workdir');
  try {
    const [script, audio, rawTiming, rawQa] = await Promise.all(['script.txt','narration.mp3','caption-timing.json','qa.json']
      .map(file => readFile(join(previous,file))));
    if (script.toString() !== narration) return null;
    const previousTiming = JSON.parse(rawTiming.toString()) as {
      method: string; cues: { text: string; start: number; glyphs: { text: string; end: number }[] }[]
    };
    if (previousTiming.method !== 'elevenlabs-character-timing' || previousTiming.cues.map(cue => cue.text).join(' ') !== narration) return null;
    const timing = previousTiming.cues.flatMap(cue => {
      if (cue.glyphs.map(glyph => glyph.text).join('') !== cue.text) throw new Error('Invalid narration timing.');
      const entries = cue.glyphs.map((glyph, index) => ({ start: index ? cue.glyphs[index - 1].end : cue.start, end: glyph.end }));
      return [...entries, { start: entries.at(-1)!.end, end: entries.at(-1)!.end }];
    });
    const voice: MixedSourceVoice = { audio: audio.toString('base64'), timing, provenance: JSON.parse(rawQa.toString()).voice };
    return voice;
  } catch {
    return null;
  }
}
