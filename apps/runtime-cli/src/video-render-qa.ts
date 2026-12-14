import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface FrameLuminanceSample {
  frame: number;
  ptsSec: number;
  yAvg: number;
  yMin?: number;
  yMax?: number;
}

export interface TemporalFlickerEvent {
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  deltaY: number;
  kind: 'tile_or_luminance_pulse' | 'flash_frame' | 'blank_opening_frame';
}

export interface TemporalQaReport {
  ok: boolean;
  totalFrames: number;
  flickerEvents: TemporalFlickerEvent[];
  renderBackend: string;
  concurrency: number;
  retriedWithSafeMode?: boolean;
  summary: string;
}

export type RenderPerformanceConfig = {
  mode?: 'fast' | 'balanced' | 'safe';
  concurrency?: number | null;
};

export function resolveRemotionGlBackend(safeMode = false, performance?: RenderPerformanceConfig): string {
  const override = process.env.MAXSOCIAL_REMOTION_GL?.trim();
  if (override) return override;
  if (safeMode || performance?.mode === 'safe') return 'swangle';
  // Default to ANGLE (Metal GPU hardware acceleration on macOS) for 4-8x faster renders;
  // fall back to deterministic CPU swangle only when safeMode retry is triggered or user chooses safe preset.
  return 'angle';
}

export function resolveRemotionConcurrency(
  safeMode = false,
  _platform: NodeJS.Platform = process.platform,
  performance?: RenderPerformanceConfig
): number {
  if (safeMode) return 1;
  const override = Number(process.env.MAXSOCIAL_REMOTION_CONCURRENCY);
  if (Number.isInteger(override) && override >= 1 && override <= 8) return override;
  if (typeof performance?.concurrency === 'number' && Number.isInteger(performance.concurrency) && performance.concurrency >= 1 && performance.concurrency <= 8) {
    return performance.concurrency;
  }
  if (performance?.mode === 'safe') return 1;
  if (performance?.mode === 'balanced') return 2;
  return Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2)));
}

export function buildRemotionRenderArgs(options: {
  cliPath: string;
  entry: string;
  composition: string;
  outputPath: string;
  safeMode?: boolean;
  performance?: RenderPerformanceConfig;
  glBackend?: string;
  chromePath?: string;
  extraArgs?: string[];
}): { args: string[]; concurrency: number; glBackend: string } {
  const concurrency = resolveRemotionConcurrency(options.safeMode, process.platform, options.performance);
  const glBackend = options.glBackend ?? resolveRemotionGlBackend(options.safeMode, options.performance);
  const useHardwareEncode = !options.safeMode && options.performance?.mode !== 'safe';
  const chrome = options.chromePath ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const crf = Number(process.env.MAXSOCIAL_REMOTION_CRF) || 23;
  const args = [
    options.cliPath,
    'render',
    options.entry,
    options.composition,
    options.outputPath,
    '--codec=h264',
    `--crf=${crf}`,
    `--concurrency=${concurrency}`,
    ...(useHardwareEncode ? ['--hardware-acceleration=if-possible'] : []),
    ...(glBackend !== 'default' ? [`--gl=${glBackend}`] : []),
    ...(options.extraArgs ?? []),
    ...(chrome && existsSync(chrome) ? [`--browser-executable=${chrome}`] : [])
  ];
  return { args, concurrency, glBackend };
}

export function buildRemotionStillArgs(options: {
  cliPath: string;
  entry: string;
  composition: string;
  outputPath: string;
  frame?: number;
  safeMode?: boolean;
  performance?: RenderPerformanceConfig;
  chromePath?: string;
}): string[] {
  const glBackend = resolveRemotionGlBackend(options.safeMode, options.performance);
  const chrome = options.chromePath ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return [
    options.cliPath,
    'still',
    options.entry,
    options.composition,
    options.outputPath,
    `--frame=${options.frame ?? 0}`,
    ...(glBackend !== 'default' ? [`--gl=${glBackend}`] : []),
    ...(chrome && existsSync(chrome) ? [`--browser-executable=${chrome}`] : [])
  ];
}

/**
 * Detects a solid/blank opening frame (frame 0 has virtually no contrast while the film quickly reveals
 * high-contrast content within the first 1.5s), catching transparent fade-in delays locally before editorial review.
 */
export function detectOpeningBlankFrame(samples: FrameLuminanceSample[]): TemporalFlickerEvent | null {
  if (samples.length < 15) return null;
  const first = samples[0]!;
  if (typeof first.yMin !== 'number' || typeof first.yMax !== 'number') return null;
  const firstRange = first.yMax - first.yMin;
  if (firstRange > 14) return null;
  const revealed = samples.slice(1, Math.min(samples.length, 45)).some(
    (sample) => typeof sample.yMin === 'number' && typeof sample.yMax === 'number' && sample.yMax - sample.yMin >= 45
  );
  if (!revealed) return null;
  return {
    startFrame: first.frame,
    endFrame: first.frame,
    startSec: Number(first.ptsSec.toFixed(2)),
    endSec: Number(first.ptsSec.toFixed(2)),
    deltaY: Number(firstRange.toFixed(1)),
    kind: 'blank_opening_frame'
  };
}

/**
 * Detect short-pulse flicker (1-6 frame luminance jumps that immediately snap back,
 * characteristic of Chromium GPU tile corruption or transient flash frames)
 * without flagging legitimate scene cuts.
 */
export function detectFlickerPulses(samples: FrameLuminanceSample[]): TemporalFlickerEvent[] {
  const events: TemporalFlickerEvent[] = [];
  if (samples.length < 3) return events;

  let index = 1;
  while (index < samples.length - 1) {
    const baseline = samples[index - 1]!;
    const current = samples[index]!;
    const initialDelta = current.yAvg - baseline.yAvg;

    if (Math.abs(initialDelta) < 7) {
      index += 1;
      continue;
    }

    // Look ahead up to 6 frames for a snap-back toward the baseline luminance.
    let snapIndex = -1;
    for (let lookahead = index + 1; lookahead <= Math.min(samples.length - 1, index + 6); lookahead += 1) {
      const candidate = samples[lookahead]!;
      const returnDiff = candidate.yAvg - samples[lookahead - 1]!.yAvg;
      const closeToBaseline = Math.abs(candidate.yAvg - baseline.yAvg) <= 3.0;
      const oppositeJump = Math.sign(returnDiff) === -Math.sign(initialDelta) && Math.abs(returnDiff) >= 5;
      if (closeToBaseline && oppositeJump) {
        snapIndex = lookahead;
        break;
      }
    }

    if (snapIndex !== -1) {
      const endSample = samples[snapIndex - 1]!;
      const isExtremeFlash = (current.yAvg <= 6 || current.yAvg >= 250) && Math.abs(initialDelta) >= 40;
      events.push({
        startFrame: current.frame,
        endFrame: endSample.frame,
        startSec: Number(current.ptsSec.toFixed(2)),
        endSec: Number(endSample.ptsSec.toFixed(2)),
        deltaY: Number(initialDelta.toFixed(1)),
        kind: isExtremeFlash ? 'flash_frame' : 'tile_or_luminance_pulse'
      });
      index = snapIndex + 1;
      continue;
    }

    index += 1;
  }

  return events;
}

export function parseSignalstatsLuminance(output: string): FrameLuminanceSample[] {
  const samples: FrameLuminanceSample[] = [];
  let current: FrameLuminanceSample | null = null;
  const flush = () => {
    if (current && Number.isFinite(current.yAvg)) samples.push(current);
    current = null;
  };
  for (const line of output.split('\n')) {
    const frameMatch = line.match(/frame:(\d+)\s+pts:\S+\s+pts_time:([0-9.]+)/);
    if (frameMatch) {
      flush();
      current = { frame: Number(frameMatch[1]), ptsSec: Number(frameMatch[2]), yAvg: Number.NaN };
      continue;
    }
    if (!current) continue;
    const yAvg = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/);
    if (yAvg) { current.yAvg = Number(yAvg[1]); continue; }
    const yMin = line.match(/lavfi\.signalstats\.YMIN=([0-9.]+)/);
    if (yMin) { current.yMin = Number(yMin[1]); continue; }
    const yMax = line.match(/lavfi\.signalstats\.YMAX=([0-9.]+)/);
    if (yMax) { current.yMax = Number(yMax[1]); }
  }
  flush();
  return samples;
}

export async function inspectVideoTemporalIntegrity(
  mp4Path: string,
  options: { glBackend: string; concurrency: number; retriedWithSafeMode?: boolean }
): Promise<TemporalQaReport> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-i', mp4Path, '-an', '-vf', 'signalstats,metadata=mode=print:file=-', '-f', 'null', '-'],
    { maxBuffer: 32 * 1024 * 1024, timeout: 120000 }
  );
  const samples = parseSignalstatsLuminance(stdout);
  const blankOpening = detectOpeningBlankFrame(samples);
  const flickerEvents = [
    ...(blankOpening ? [blankOpening] : []),
    ...detectFlickerPulses(samples)
  ];
  const ok = flickerEvents.length === 0;
  const preview = flickerEvents
    .slice(0, 5)
    .map((event) => `${event.startSec}s(第${event.startFrame}帧)`)
    .join('、');
  const summary = ok
    ? `全帧时序质检通过（${samples.length} 帧，后端 ${options.glBackend}，并发 ${options.concurrency}，首帧清晰且未发现闪屏或帧纹理错位）。`
    : blankOpening && flickerEvents.length === 1
      ? '首帧（0s）为纯色空白或透明延迟，请移除开场入场延迟，让第 0 帧直接呈现主标题与核心视觉主体。'
      : `全帧时序质检发现 ${flickerEvents.length} 处瞬时画面闪烁/异常帧（${preview}${flickerEvents.length > 5 ? ' 等' : ''}）。`;

  return {
    ok,
    totalFrames: samples.length,
    flickerEvents,
    renderBackend: options.glBackend,
    concurrency: options.concurrency,
    ...(options.retriedWithSafeMode ? { retriedWithSafeMode: true } : {}),
    summary
  };
}
