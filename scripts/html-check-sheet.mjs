#!/usr/bin/env node
/**
 * MaxSocial 2-Second Still-Frame Pre-Check Gate (AlexMotion-style check.png)
 *
 * Opens a local maxsocial-html index.html?clean=1 in headless Chromium,
 * calls window.MAXSOCIAL_PLAYER.seek(t) across 12 evenly distributed timestamps,
 * and stitches a 4x3 contact sheet (check_sheet.jpg) in ~2-3 seconds —
 * letting agents & directors catch layout collisions, blank frame 0, or bad crops
 * BEFORE spending time on full MP4 frame rendering.
 *
 * Usage:
 *   node scripts/html-check-sheet.mjs <path/to/index.html> [output/check_sheet.jpg] [--count=12]
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function loadPlaywrightCore() {
  const candidates = [
    resolve(repoRoot, 'apps/runtime-cli/package.json'),
    resolve(repoRoot, 'package.json')
  ];
  for (const pkgPath of candidates) {
    if (!existsSync(pkgPath)) continue;
    try {
      const req = createRequire(pkgPath);
      return req('playwright-core');
    } catch {
      // try next
    }
  }
  throw new Error('Could not resolve playwright-core. Run pnpm install first.');
}

function resolveChromePath() {
  const candidates = [
    process.env.MAXSOCIAL_CHROME_PATH?.trim(),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find(p => existsSync(p));
}

async function main() {
  const args = process.argv.slice(2);
  const positional = args.filter(a => !a.startsWith('--'));
  const countArg = args.find(a => a.startsWith('--count='));
  const count = Math.max(4, Math.min(16, Number(countArg?.split('=')[1] ?? 12)));

  if (!positional[0]) {
    console.error('Usage: node scripts/html-check-sheet.mjs <path/to/index.html> [output/check_sheet.jpg] [--count=12]');
    process.exit(1);
  }

  const entryPath = resolve(process.cwd(), positional[0]);
  if (!existsSync(entryPath)) {
    console.error(`Entry HTML not found: ${entryPath}`);
    process.exit(1);
  }
  const outPath = resolve(process.cwd(), positional[1] ?? join(dirname(entryPath), 'check_sheet.jpg'));
  await mkdir(dirname(outPath), { recursive: true });

  const t0 = Date.now();
  const { chromium } = loadPlaywrightCore();
  const executablePath = resolveChromePath();

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required']
  });

  const tmpDir = await mkdtemp(join(tmpdir(), 'maxsocial-check-'));
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    const url = pathToFileURL(entryPath);
    url.searchParams.set('clean', '1');
    await page.goto(url.toString(), { waitUntil: 'load', timeout: 20000 });
    await page.waitForFunction(() => Boolean(window.MAXSOCIAL_PLAYER && window.MAXSOCIAL_PLAYER.ready), { timeout: 10000 });

    const meta = await page.evaluate(() => {
      const p = window.MAXSOCIAL_PLAYER;
      return {
        width: Number(p.width) || 1080,
        height: Number(p.height) || 1920,
        fps: Number(p.fps) || 30,
        duration: Number(p.duration) || 10
      };
    });

    await page.setViewportSize({ width: meta.width, height: meta.height });

    const timestamps = [];
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0 : i / (count - 1);
      const t = i === 0 ? 0 : i === count - 1 ? Math.max(0, meta.duration - 0.08) : Number((ratio * meta.duration).toFixed(3));
      timestamps.push(t);
    }

    const framePaths = [];
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      await page.evaluate(sec => {
        window.MAXSOCIAL_PLAYER.seek(sec);
      }, t);
      const framePath = join(tmpDir, `frame_${String(i + 1).padStart(2, '0')}.png`);
      await page.screenshot({ path: framePath, type: 'png', animations: 'disabled' });
      framePaths.push(framePath);
    }

    const frame0Size = (await stat(framePaths[0])).size;
    const isPortrait = meta.height >= meta.width;
    const cols = 4;
    const rows = Math.ceil(count / cols);
    const tileW = isPortrait ? 270 : 480;
    const tileH = isPortrait ? 480 : 270;

    await execFileAsync('ffmpeg', [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-framerate', '1',
      '-i', join(tmpDir, 'frame_%02d.png'),
      '-vf', `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:black,tile=${cols}x${rows}`,
      '-frames:v', '1',
      '-q:v', '3',
      outPath
    ]);

    const elapsedMs = Date.now() - t0;
    console.log(JSON.stringify({
      ok: true,
      entryPath,
      checkSheetPath: outPath,
      meta,
      count,
      timestamps,
      frame0Bytes: frame0Size,
      elapsedMs
    }, null, 2));
  } finally {
    await browser.close().catch(() => {});
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
