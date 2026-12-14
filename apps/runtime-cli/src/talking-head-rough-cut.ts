import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runControlledProcess } from './controlled-process.js';

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export type RoughCutDropReason = 'filler_or_stumble' | 'repeated_take' | 'long_silence';

export interface RoughCutDecision {
  index: number;
  start: number;
  end: number;
  text: string;
  action: 'keep' | 'drop';
  reason?: RoughCutDropReason;
}

export interface RoughCutPlan {
  sourceDuration: number;
  keptDuration: number;
  droppedDuration: number;
  decisions: RoughCutDecision[];
  keptRanges: Array<{ start: number; end: number }>;
}

const fillerPattern = /^(?:[呃嗯啊哦额哎诶那个就是然后呢嘛吧，。、,.!?\s—-]+|(?:um+|uh+|er+|ah+|like|you know)[,.!?\s]*)+$/iu;
const stumbleTailPattern = /(?:呃+|嗯+|额+|—{2,}|\.\.\.)$/u;

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、,.!?;:：；"'“”‘’—\-()（）[\]【】]+/gu, '');
}

function prefixOverlapRatio(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na.length < 4 || nb.length < 4) return 0;
  const minLen = Math.min(na.length, nb.length);
  let shared = 0;
  while (shared < minLen && na[shared] === nb[shared]) shared += 1;
  return shared / minLen;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Analyzes raw talking-head transcript segments and produces a human-confirmable rough-cut plan:
 * - Drops pure filler / stumbled aborted takes
 * - Keeps only the LAST take when consecutive segments repeat the same opening phrase
 * - Compresses dead-air gaps longer than maxGapSeconds
 */
export function buildTalkingHeadRoughCutPlan(
  segments: readonly TranscriptSegment[],
  sourceDuration: number,
  options?: { maxGapSeconds?: number; padSeconds?: number }
): RoughCutPlan {
  const pad = options?.padSeconds ?? 0.06;
  const cleaned = segments
    .filter(seg => seg.end > seg.start)
    .map((seg, index) => ({
      index,
      start: Math.max(0, round(seg.start)),
      end: Math.min(sourceDuration, round(seg.end)),
      text: seg.text.trim()
    }));

  const decisions: RoughCutDecision[] = cleaned.map(seg => ({
    ...seg,
    action: 'keep'
  }));

  // 1. Flag pure fillers or aborted stumble tails
  for (const decision of decisions) {
    if (!decision.text || fillerPattern.test(decision.text) || stumbleTailPattern.test(decision.text)) {
      decision.action = 'drop';
      decision.reason = 'filler_or_stumble';
    }
  }

  // 2. For consecutive kept segments with high opening overlap, drop the earlier take(s) and keep the final take
  const keptIndices = decisions.map((d, i) => (d.action === 'keep' ? i : -1)).filter(i => i >= 0);
  for (let k = 0; k < keptIndices.length - 1; k += 1) {
    const curr = decisions[keptIndices[k]!]!;
    const next = decisions[keptIndices[k + 1]!]!;
    if (prefixOverlapRatio(curr.text, next.text) >= 0.45) {
      curr.action = 'drop';
      curr.reason = 'repeated_take';
    }
  }

  // 3. Merge adjacent kept ranges (adding slight breathing pad so speech isn't clipped)
  const rawKept = decisions
    .filter(d => d.action === 'keep')
    .map(d => ({
      start: Math.max(0, round(d.start - pad)),
      end: Math.min(sourceDuration, round(d.end + pad))
    }));

  const maxGap = options?.maxGapSeconds ?? 0.4;
  const keptRanges: Array<{ start: number; end: number }> = [];
  for (const range of rawKept) {
    const last = keptRanges.at(-1);
    if (last && range.start - last.end <= maxGap) {
      last.end = Math.max(last.end, range.end);
    } else {
      keptRanges.push({ ...range });
    }
  }

  const keptDuration = round(keptRanges.reduce((sum, r) => sum + (r.end - r.start), 0));
  const droppedDuration = round(Math.max(0, sourceDuration - keptDuration));

  return {
    sourceDuration: round(sourceDuration),
    keptDuration,
    droppedDuration,
    decisions,
    keptRanges
  };
}

/**
 * Executes a confirmed RoughCutPlan via FFmpeg stream-copy segment cuts + concat demuxer
 * (fast, lossless when cuts align on keyframes, or re-encoded when exact frame accuracy is requested).
 */
export async function executeTalkingHeadRoughCut(input: {
  sourcePath: string;
  outputPath: string;
  workdir: string;
  keptRanges: ReadonlyArray<{ start: number; end: number }>;
  frameAccurate?: boolean;
  signal?: AbortSignal;
}): Promise<{ outputPath: string; segmentCount: number }> {
  if (!input.keptRanges.length) {
    throw new Error('Cannot execute rough cut with zero kept ranges.');
  }
  await mkdir(input.workdir, { recursive: true });
  const segmentPaths: string[] = [];

  for (let i = 0; i < input.keptRanges.length; i += 1) {
    const range = input.keptRanges[i]!;
    const segPath = join(input.workdir, `seg_${String(i).padStart(3, '0')}.mp4`);
    const args = input.frameAccurate
      ? [
        '-nostdin', '-v', 'error', '-y',
        '-ss', range.start.toFixed(3), '-to', range.end.toFixed(3),
        '-i', input.sourcePath,
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        '-c:a', 'aac', '-b:a', '192k',
        segPath
      ]
      : [
        '-nostdin', '-v', 'error', '-y',
        '-ss', range.start.toFixed(3), '-to', range.end.toFixed(3),
        '-i', input.sourcePath,
        '-c', 'copy', '-avoid_negative_ts', 'make_zero',
        segPath
      ];
    await runControlledProcess('ffmpeg', args, { signal: input.signal, timeout: 120000 });
    segmentPaths.push(segPath);
  }

  const listPath = join(input.workdir, 'concat.txt');
  await writeFile(listPath, segmentPaths.map(p => `file '${p.replace(/'/gu, "'\\''")}'`).join('\n'));
  await runControlledProcess(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', input.outputPath],
    { signal: input.signal, timeout: 120000 }
  );

  return { outputPath: input.outputPath, segmentCount: segmentPaths.length };
}
