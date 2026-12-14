import { execFile } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import type { InspirationIntent, InspirationThumbnailCandidate } from '@maxsocial/shared';

const execFileAsync = promisify(execFile);

/**
 * Computes well-spaced candidate frame timestamps (in seconds) that avoid
 * black fade-ins at the start and outro callouts at the end, weighted by intent.
 */
export function computeCandidateTimestamps(
  durationSec: number,
  intent: InspirationIntent,
  count = 6
): number[] {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 12;
  if (safeDur < 1.5) {
    return [Math.max(0, safeDur * 0.4)];
  }

  // Replicate-subject videos need crisp mid-body subject frames;
  // Deconstruct-style videos benefit from capturing early hook / title frames too.
  const anchors =
    intent === 'replicate_subject'
      ? [0.16, 0.28, 0.42, 0.56, 0.7, 0.82]
      : intent === 'deconstruct_style'
        ? [0.09, 0.19, 0.33, 0.48, 0.64, 0.78]
        : [0.12, 0.24, 0.38, 0.52, 0.68, 0.82];

  return anchors.slice(0, count).map((ratio) => {
    const raw = safeDur * ratio;
    const clamped = Math.min(Math.max(0.25, raw), Math.max(0.25, safeDur - 0.25));
    return Number(clamped.toFixed(2));
  });
}

/**
 * Scores a candidate JPEG frame using compressed visual complexity (size correlates
 * strongly with sharpness & rich subject/layout detail vs. black/blurry frames)
 * combined with an intent-aware position bias.
 */
export function scoreCandidateFrame(
  byteLength: number,
  index: number,
  total: number,
  intent: InspirationIntent
): number {
  if (byteLength <= 1500) return 0; // Near-blank / solid black frame
  // Normalize sharpness/detail complexity from JPEG size (typical 480px JPEG is 10KB - 55KB)
  const detailScore = Math.min(100, (byteLength / 38000) * 80);

  const pos = total <= 1 ? 0.5 : index / (total - 1);
  let positionBias = 0;
  if (intent === 'replicate_subject') {
    // Prefer clear subject framing around the middle (pos ~ 0.35 - 0.65)
    positionBias = (1 - Math.abs(pos - 0.45) * 1.4) * 14;
  } else if (intent === 'deconstruct_style') {
    // Prefer strong opening hook or key explanation layout (pos ~ 0.15 - 0.45)
    positionBias = (1 - Math.abs(pos - 0.28) * 1.3) * 14;
  } else {
    positionBias = (1 - Math.abs(pos - 0.35) * 1.2) * 10;
  }

  return Number((detailScore + Math.max(0, positionBias)).toFixed(2));
}

export async function probeVideoInfo(
  videoPath: string
): Promise<{ durationSec: number; width?: number; height?: number }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'format=duration:stream=width,height',
        '-of', 'json',
        videoPath
      ],
      { timeout: 10_000 }
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ width?: number; height?: number }>;
    };
    const durationSec = Number.parseFloat(parsed.format?.duration ?? '0');
    const stream = parsed.streams?.[0];
    return {
      durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 12,
      width: typeof stream?.width === 'number' ? stream.width : undefined,
      height: typeof stream?.height === 'number' ? stream.height : undefined
    };
  } catch {
    return { durationSec: 12 };
  }
}

export async function extractKeyframesFromVideo(params: {
  videoPath: string;
  candidatePaths: string[];
  intent: InspirationIntent;
}): Promise<{
  selectedIndex: number;
  selectedTimestampMs: number;
  candidates: InspirationThumbnailCandidate[];
}> {
  const { videoPath, candidatePaths, intent } = params;
  const info = await probeVideoInfo(videoPath);
  const timestamps = computeCandidateTimestamps(info.durationSec, intent, candidatePaths.length);

  const candidates: InspirationThumbnailCandidate[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const tsSec = timestamps[i]!;
    const outPath = candidatePaths[i]!;
    await mkdir(dirname(outPath), { recursive: true });
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-ss', String(tsSec),
          '-i', videoPath,
          '-frames:v', '1',
          '-vf', 'scale=480:-2',
          '-q:v', '4',
          outPath
        ],
        { timeout: 12_000 }
      );
      const fileStat = await stat(outPath).catch(() => null);
      const bytes = fileStat?.size ?? 0;
      if (bytes > 0) {
        const score = scoreCandidateFrame(bytes, i, timestamps.length, intent);
        candidates.push({
          index: i,
          timestampMs: Math.round(tsSec * 1000),
          score,
          width: info.width,
          height: info.height
        });
      }
    } catch {
      // Skip failed individual frame and continue
    }
  }

  if (candidates.length === 0) {
    throw new Error('未能从视频中抽取到有效的关键帧。');
  }

  // Pick highest scoring frame
  let best = candidates[0]!;
  for (const cand of candidates) {
    if (cand.score > best.score) {
      best = cand;
    }
  }

  // Verify best file is readable
  await readFile(candidatePaths[best.index]!);

  return {
    selectedIndex: best.index,
    selectedTimestampMs: best.timestampMs,
    candidates
  };
}
