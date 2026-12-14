import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runControlledProcess } from './controlled-process.js';
import { createHtmlPlayerRenderAdapter } from './html-player-adapter.js';
import { buildRemotionRenderArgs, type RenderPerformanceConfig } from './video-render-qa.js';

export type RenderAdapterId = 'remotion' | 'html-player';

export interface RenderAdapterProbe {
  ok: boolean;
  why: string;
  binary?: string;
}

export interface RenderAdapterRequest {
  entry: string;
  composition?: string;
  outputPath: string;
  cwd?: string;
  cliPath?: string;
  safeMode?: boolean;
  /** Hide CaptionLayer & StepHudLayer for subtitle-free clean plate export (`?clean_plate=1`). */
  cleanPlate?: boolean;
  /** Optional partial shot-range render window in seconds for fast single-shot preview/iteration. */
  startSec?: number;
  endSec?: number;
  performance?: RenderPerformanceConfig;
  extraArgs?: string[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (renderedFrames: number, totalFrames: number) => void;
}

export interface RenderAdapterResult {
  adapter: RenderAdapterId;
  outputPath: string;
  byteSize: number;
  durationMs: number;
  commandPreview: string[];
  stdout: string;
  stderr: string;
}

export interface FrameHashSample {
  timeSec: number;
  sha256: string;
  bytes: number;
}

export interface DeterminismReport {
  ok: boolean;
  adapter: RenderAdapterId;
  checkedFrames: number;
  mismatches: Array<{ timeSec: number; firstSha256: string; secondSha256: string }>;
}

export interface RenderAdapter {
  readonly id: RenderAdapterId;
  describe(): string;
  probe(options?: { cliPath?: string; cwd?: string }): Promise<RenderAdapterProbe>;
  buildCommand(request: RenderAdapterRequest): { binary: string; args: string[]; preview: string[] };
  render(request: RenderAdapterRequest): Promise<RenderAdapterResult>;
}

type RunBinary = (
  binary: string,
  args: string[],
  options?: { cwd?: string; signal?: AbortSignal; timeout?: number; maxBuffer?: number }
) => Promise<{ stdout: string; stderr: string }>;

const defaultRun: RunBinary = (binary, args, options) =>
  runControlledProcess(binary, args, {
    cwd: options?.cwd,
    signal: options?.signal,
    timeout: options?.timeout ?? 10 * 60 * 1000,
    maxBuffer: options?.maxBuffer ?? 8 * 1024 * 1024
  });

function truncate(value: string, max = 4000): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

/** Extracts deterministic SHA-256 frame hashes at exact timestamps via FFmpeg's native raw-frame hash muxer. */
export async function hashVideoFrames(
  videoPath: string,
  sampleTimesSec: readonly number[],
  run: RunBinary = defaultRun
): Promise<FrameHashSample[]> {
  const results: FrameHashSample[] = [];
  for (const rawTime of sampleTimesSec) {
    const timeSec = Math.max(0, Math.round(rawTime * 1000) / 1000);
    const output = await run(
      'ffmpeg',
      ['-nostdin', '-v', 'error', '-ss', timeSec.toFixed(3), '-i', videoPath, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'hash', '-hash', 'sha256', '-'],
      { timeout: 30000, maxBuffer: 1024 * 1024 }
    );
    const match = /SHA256=([a-f0-9]{64})/iu.exec(output.stdout);
    const sha256 = match ? match[1]!.toLowerCase() : createHash('sha256').update(output.stdout).digest('hex');
    results.push({
      timeSec,
      sha256,
      bytes: output.stdout.length
    });
  }
  return results;
}

/** Compares two sets of sampled frame hashes (e.g. cold vs warm or repeat render determinism gate). */
export function compareFrameHashes(
  adapter: RenderAdapterId,
  first: readonly FrameHashSample[],
  second: readonly FrameHashSample[]
): DeterminismReport {
  const byTime = new Map(second.map(sample => [sample.timeSec, sample.sha256]));
  const mismatches: DeterminismReport['mismatches'] = [];
  for (const sample of first) {
    const other = byTime.get(sample.timeSec);
    if (!other || other !== sample.sha256) {
      mismatches.push({ timeSec: sample.timeSec, firstSha256: sample.sha256, secondSha256: other ?? 'missing' });
    }
  }
  return {
    ok: first.length > 0 && mismatches.length === 0,
    adapter,
    checkedFrames: first.length,
    mismatches
  };
}

export function createRemotionRenderAdapter(run: RunBinary = defaultRun): RenderAdapter {
  return {
    id: 'remotion',
    describe: () => 'Cold per-frame React/Chromium composition renderer via Remotion CLI.',
    async probe(options) {
      const cli = options?.cliPath;
      if (cli && existsSync(cli)) {
        return { ok: true, why: 'Remotion CLI binary resolved locally.', binary: cli };
      }
      try {
        await run('npx', ['remotion', '--version'], { cwd: options?.cwd, timeout: 15000 });
        return { ok: true, why: 'Remotion CLI available via npx.', binary: 'npx' };
      } catch (error) {
        return { ok: false, why: `Remotion CLI unavailable: ${error instanceof Error ? error.message.slice(0, 120) : String(error)}` };
      }
    },
    buildCommand(request) {
      const { args } = buildRemotionRenderArgs({
        cliPath: request.cliPath ?? 'remotion',
        entry: request.entry,
        composition: request.composition ?? 'Main',
        outputPath: request.outputPath,
        safeMode: request.safeMode,
        performance: request.performance,
        extraArgs: request.extraArgs
      });
      const binary = request.cliPath ? process.execPath : 'npx';
      return { binary, args, preview: [binary, ...args] };
    },
    async render(request) {
      const started = Date.now();
      const cmd = this.buildCommand(request);
      const output = await run(cmd.binary, cmd.args, {
        cwd: request.cwd,
        signal: request.signal,
        timeout: request.timeoutMs ?? 20 * 60 * 1000
      });
      const absOut = resolve(request.cwd ?? process.cwd(), request.outputPath);
      const info = await stat(absOut).catch(() => null);
      if (!info?.isFile() || info.size <= 0) {
        throw new Error(`Remotion adapter did not produce output file at ${absOut}.`);
      }
      return {
        adapter: 'remotion',
        outputPath: absOut,
        byteSize: info.size,
        durationMs: Date.now() - started,
        commandPreview: cmd.preview,
        stdout: truncate(output.stdout),
        stderr: truncate(output.stderr)
      };
    }
  };
}

const registry: Record<RenderAdapterId, (run?: RunBinary) => RenderAdapter> = {
  remotion: createRemotionRenderAdapter,
  'html-player': () => createHtmlPlayerRenderAdapter()
};

export function resolveRenderAdapter(id: RenderAdapterId, run?: RunBinary): RenderAdapter {
  return registry[id](run);
}
