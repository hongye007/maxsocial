import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { runControlledProcess } from './controlled-process.js';
import type { RenderAdapter, RenderAdapterRequest, RenderAdapterResult } from './render-adapter.js';

export type HtmlHardwareEncoder = 'h264_videotoolbox' | 'h264_nvenc' | 'libx264';

export interface HtmlPlayerMeta {
  width: number;
  height: number;
  fps: number;
  duration: number;
}

export interface HtmlSnapshotResult {
  timeSec: number;
  path: string;
}

let cachedHardwareEncoder: Promise<HtmlHardwareEncoder> | null = null;

/**
 * Probes local FFmpeg encoders once to pick hardware H.264 acceleration when available:
 * - macOS (Apple Silicon / Intel): VideoToolbox (`h264_videotoolbox`)
 * - Linux/Windows with NVIDIA GPU: NVENC (`h264_nvenc`)
 * - Universal fallback: multi-threaded software `libx264`
 */
export async function detectHardwareVideoEncoder(forceRefresh = false): Promise<HtmlHardwareEncoder> {
  const override = process.env.MAXSOCIAL_FFMPEG_ENCODER?.trim().toLowerCase();
  if (override === 'h264_videotoolbox' || override === 'h264_nvenc' || override === 'libx264') {
    return override;
  }
  if (!forceRefresh && cachedHardwareEncoder) return cachedHardwareEncoder;
  cachedHardwareEncoder = (async (): Promise<HtmlHardwareEncoder> => {
    try {
      const { stdout } = await runControlledProcess('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 8000 });
      if (process.platform === 'darwin' && /\bh264_videotoolbox\b/.test(stdout)) {
        return 'h264_videotoolbox';
      }
      if (process.platform !== 'darwin' && /\bh264_nvenc\b/.test(stdout)) {
        return 'h264_nvenc';
      }
    } catch {
      // Fallback safely to software x264
    }
    return 'libx264';
  })();
  return cachedHardwareEncoder;
}

export function buildChromiumLaunchArgs(useGpu = process.env.MAXSOCIAL_HTML_GPU?.trim().toLowerCase() !== 'off'): string[] {
  const base = ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'];
  if (!useGpu) return [...base, '--disable-gpu'];
  if (process.platform === 'darwin') {
    return [...base, '--use-gl=angle', '--use-angle=metal', '--enable-gpu-rasterization', '--enable-zero-copy'];
  }
  return [...base, '--use-gl=angle', '--enable-gpu-rasterization'];
}

export function buildFfmpegVideoEncodeArgs(encoder: HtmlHardwareEncoder, safeMode = false): string[] {
  if (!safeMode && encoder === 'h264_videotoolbox') {
    return ['-c:v', 'h264_videotoolbox', '-q:v', '68', '-allow_sw', '1', '-pix_fmt', 'yuv420p'];
  }
  if (!safeMode && encoder === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-pix_fmt', 'yuv420p'];
  }
  return ['-c:v', 'libx264', '-preset', safeMode ? 'medium' : 'fast', '-crf', '18', '-threads', safeMode ? '1' : '0', '-pix_fmt', 'yuv420p'];
}

const chromeCandidates = [
  process.env.MAXSOCIAL_CHROME_PATH?.trim(),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter((candidate): candidate is string => Boolean(candidate));

export function resolveHtmlPlayerChromePath(): string | undefined {
  return chromeCandidates.find(path => existsSync(path));
}

function toCleanUrl(entryPath: string, cwd?: string, cleanPlate = false): string {
  if (/^https?:\/\//iu.test(entryPath)) {
    const u = new URL(entryPath);
    u.searchParams.set('clean', '1');
    if (cleanPlate) u.searchParams.set('clean_plate', '1');
    return u.toString();
  }
  const abs = resolve(cwd ?? process.cwd(), entryPath);
  const url = pathToFileURL(abs);
  url.searchParams.set('clean', '1');
  if (cleanPlate) url.searchParams.set('clean_plate', '1');
  return url.toString();
}

async function launchHtmlBrowser(executablePath?: string, useGpu = true): Promise<Browser> {
  if (!useGpu) {
    return chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: buildChromiumLaunchArgs(false)
    });
  }
  try {
    return await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: buildChromiumLaunchArgs(true)
    });
  } catch {
    return chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: buildChromiumLaunchArgs(false)
    });
  }
}

async function prepareHtmlPage(browser: Browser, url: string): Promise<{ page: Page; meta: HtmlPlayerMeta }> {
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(
    'Boolean((window.MAXSOCIAL_PLAYER && window.MAXSOCIAL_PLAYER.ready) || (window.OPENER && window.OPENER.ready) || typeof window.renderAt === "function")',
    { timeout: 30000 }
  );
  const meta = await page.evaluate((): HtmlPlayerMeta => {
    const w = window as unknown as {
      MAXSOCIAL_PLAYER?: Partial<HtmlPlayerMeta>;
      OPENER?: { W?: number; H?: number; DURATION?: number; fps?: number };
    };
    const p = w.MAXSOCIAL_PLAYER;
    const o = w.OPENER;
    return {
      width: Number(p?.width ?? o?.W ?? 1920),
      height: Number(p?.height ?? o?.H ?? 1080),
      fps: Number(p?.fps ?? o?.fps ?? 30),
      duration: Number(p?.duration ?? o?.DURATION ?? 5)
    };
  });
  await page.setViewportSize({ width: meta.width, height: meta.height });
  await page.evaluate(async () => {
    await (document.fonts?.ready ?? Promise.resolve());
  });
  return { page, meta };
}

async function openHtmlPlayerPage(url: string, executablePath?: string, useGpu = true) {
  const browser = await launchHtmlBrowser(executablePath, useGpu);
  try {
    const { page, meta } = await prepareHtmlPage(browser, url);
    return { browser, page, meta };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function seekPage(
  page: Awaited<ReturnType<typeof openHtmlPlayerPage>>['page'],
  timeSec: number,
  doubleRaf = false
) {
  await page.evaluate(async ({ t, double }) => {
    const w = window as unknown as {
      MAXSOCIAL_PLAYER?: { seek: (time: number) => void | Promise<void> };
      OPENER?: { seek?: (time: number) => void; seekFrame?: (time: number) => Promise<void> };
      renderAt?: (time: number) => void | Promise<void>;
    };
    if (w.MAXSOCIAL_PLAYER?.seek) await w.MAXSOCIAL_PLAYER.seek(t);
    else if (w.OPENER?.seekFrame) { await w.OPENER.seekFrame(t); w.OPENER.seek?.(t); }
    else if (w.OPENER?.seek) w.OPENER.seek(t);
    else if (w.renderAt) await w.renderAt(t);
    if (double) {
      await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    } else {
      await new Promise<void>(r => requestAnimationFrame(() => r()));
    }
  }, { t: timeSec, double: doubleRaf });
}

/**
 * Fast key-frame visual verification capture (inspired by bang-motion snap.mjs).
 * Freezes the deterministic timeline at specific seconds and writes PNGs without full MP4 export.
 */
export async function captureHtmlSnapshots(input: {
  entry: string;
  timesSec: readonly number[];
  outDir: string;
  cwd?: string;
  chromePath?: string;
}): Promise<{ meta: HtmlPlayerMeta; snapshots: HtmlSnapshotResult[] }> {
  await mkdir(input.outDir, { recursive: true });
  const executablePath = input.chromePath ?? resolveHtmlPlayerChromePath();
  const { browser, page, meta } = await openHtmlPlayerPage(toCleanUrl(input.entry, input.cwd), executablePath);
  const snapshots: HtmlSnapshotResult[] = [];
  try {
    for (const rawTime of input.timesSec) {
      const timeSec = Math.max(0, Math.min(meta.duration, Number(rawTime)));
      await seekPage(page, timeSec);
      const outPath = join(input.outDir, `t_${timeSec.toFixed(2).replace('.', '_')}.png`);
      await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: meta.width, height: meta.height } });
      snapshots.push({ timeSec, path: outPath });
    }
  } finally {
    await browser.close();
  }
  return { meta, snapshots };
}

/**
 * Pure-MIT deterministic HTML-to-MP4 RenderAdapter (Playwright Chromium + FFmpeg).
 * Zero Remotion / commercial-license dependency.
 */
export function createHtmlPlayerRenderAdapter(options?: { chromePath?: string }): RenderAdapter {
  return {
    id: 'html-player',
    describe: () => 'Pure-MIT deterministic HTML/CSS/SVG frame-seek renderer via Playwright Chromium + FFmpeg.',
    async probe() {
      const chrome = options?.chromePath ?? resolveHtmlPlayerChromePath();
      if (!chrome) {
        return { ok: false, why: 'No local Chrome/Chromium executable found for html-player adapter.' };
      }
      try {
        await runControlledProcess('ffmpeg', ['-version'], { timeout: 10000 });
      } catch {
        return { ok: false, why: 'ffmpeg binary is not available in PATH.' };
      }
      return { ok: true, why: 'Local Chrome/Chromium and ffmpeg are ready for deterministic HTML rendering.', binary: chrome };
    },
    buildCommand(request: RenderAdapterRequest) {
      const args = ['--entry', request.entry, '--output', request.outputPath, ...(request.extraArgs ?? [])];
      return { binary: 'html-player', args, preview: ['html-player', ...args] };
    },
    async render(request: RenderAdapterRequest): Promise<RenderAdapterResult> {
      const started = Date.now();
      const executablePath = options?.chromePath ?? resolveHtmlPlayerChromePath();
      const absOut = resolve(request.cwd ?? process.cwd(), request.outputPath);
      const frameDir = await mkdtemp(join(tmpdir(), 'maxsocial-html-frames-'));
      const url = toCleanUrl(request.entry, request.cwd, Boolean(request.cleanPlate));
      const { browser, page, meta } = await openHtmlPlayerPage(url, executablePath, !request.safeMode);
      const startSec = Math.max(0, Math.min(meta.duration, Number(request.startSec ?? 0) || 0));
      const endSec = request.endSec !== undefined
        ? Math.max(startSec + 1 / meta.fps, Math.min(meta.duration, Number(request.endSec) || meta.duration))
        : meta.duration;
      const totalFrames = Math.max(1, Math.ceil((endSec - startSec) * meta.fps));
      const envConcurrency = Number(process.env.MAXSOCIAL_HTML_CONCURRENCY);
      const defaultWorkers = Math.min(8, Math.max(2, Math.floor(cpus().length * 0.75)));
      const workerCount = request.safeMode
        ? 1
        : Math.max(1, Math.min(totalFrames < 12 ? 1 : (Number.isInteger(envConcurrency) && envConcurrency >= 1 ? envConcurrency : defaultWorkers), totalFrames));
      const useJpeg = !request.safeMode && process.env.MAXSOCIAL_HTML_FRAME_FORMAT?.trim().toLowerCase() !== 'png';
      const frameExt = useJpeg ? 'jpg' : 'png';
      try {
        const pages: Page[] = [page];
        for (let i = 1; i < workerCount; i += 1) {
          const extra = await prepareHtmlPage(browser, url);
          pages.push(extra.page);
        }
        let nextFrame = 0;
        let completedFrames = 0;
        const clip = { x: 0, y: 0, width: meta.width, height: meta.height };
        await Promise.all(pages.map(async (workerPage) => {
          while (true) {
            const frame = nextFrame;
            nextFrame += 1;
            if (frame >= totalFrames) break;
            request.signal?.throwIfAborted();
            await seekPage(workerPage, startSec + frame / meta.fps, Boolean(request.safeMode));
            const framePath = join(frameDir, `f${String(frame).padStart(5, '0')}.${frameExt}`);
            if (useJpeg) {
              await workerPage.screenshot({ path: framePath, type: 'jpeg', quality: 92, clip });
            } else {
              await workerPage.screenshot({ path: framePath, type: 'png', clip });
            }
            completedFrames += 1;
            request.onProgress?.(completedFrames, totalFrames);
          }
        }));
      } finally {
        await browser.close();
      }

      const audioArgIndex = (request.extraArgs ?? []).indexOf('--audio');
      const audioPath = audioArgIndex >= 0 ? request.extraArgs?.[audioArgIndex + 1] : undefined;
      const encoder: HtmlHardwareEncoder = request.safeMode ? 'libx264' : await detectHardwareVideoEncoder();
      const buildEncodeArgs = (enc: HtmlHardwareEncoder) => [
        '-nostdin', '-v', 'error', '-y',
        '-framerate', String(meta.fps),
        '-i', join(frameDir, `f%05d.${frameExt}`),
        ...(audioPath ? ['-i', resolve(request.cwd ?? process.cwd(), audioPath)] : []),
        ...buildFfmpegVideoEncodeArgs(enc, Boolean(request.safeMode)),
        ...(audioPath ? ['-c:a', 'aac', '-b:a', '192k', '-shortest'] : []),
        '-movflags', '+faststart',
        absOut
      ];
      let ffmpegArgs = buildEncodeArgs(encoder);
      try {
        let encoded;
        try {
          encoded = await runControlledProcess('ffmpeg', ffmpegArgs, {
            signal: request.signal,
            timeout: request.timeoutMs ?? 10 * 60 * 1000
          });
        } catch (hwErr) {
          if (encoder === 'libx264') throw hwErr;
          ffmpegArgs = buildEncodeArgs('libx264');
          encoded = await runControlledProcess('ffmpeg', ffmpegArgs, {
            signal: request.signal,
            timeout: request.timeoutMs ?? 10 * 60 * 1000
          });
        }
        const info = await stat(absOut).catch(() => null);
        if (!info?.isFile() || info.size <= 0) {
          throw new Error(`html-player adapter did not produce output file at ${absOut}.`);
        }
        return {
          adapter: 'html-player',
          outputPath: absOut,
          byteSize: info.size,
          durationMs: Date.now() - started,
          commandPreview: ['ffmpeg', ...ffmpegArgs],
          stdout: encoded.stdout.slice(0, 4000),
          stderr: encoded.stderr.slice(0, 4000)
        };
      } finally {
        await rm(frameDir, { recursive: true, force: true });
      }
    }
  };
}
