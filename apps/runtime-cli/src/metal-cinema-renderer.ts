import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { buildChromiumLaunchArgs, resolveHtmlPlayerChromePath } from './html-player-adapter.js';

const execFileAsync = promisify(execFile);

export type CinemaScenePreset =
  | 'glass-factory-observer'
  | 'window-city-awakening'
  | 'prism-devaluation';

export interface MetalCinemaCapability {
  available: boolean;
  backend: 'metal-cpp' | 'webgl-headless' | 'none';
  platform: NodeJS.Platform;
  arch: string;
  hasClang: boolean;
  hasFfmpeg: boolean;
}

export interface CinemaBrollRenderRequest {
  preset: CinemaScenePreset;
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  /** Optional local path to a distant backdrop plate (e.g. Atomflow misty lake/mountains) composited behind glass walls. */
  backdropImagePath?: string;
  /** Optional accent color hex (default warm amber '#ff9b42'). */
  accentHex?: string;
  /** Optional work directory for temporary HTML/build artifacts. */
  workDir?: string;
  signal?: AbortSignal;
  onProgress?: (frame: number, totalFrames: number) => void;
}

export interface CinemaBrollRenderResult {
  outputPath: string;
  preset: CinemaScenePreset;
  backend: 'webgl-headless' | 'metal-cpp';
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  frames: number;
  intraframeOnly: boolean;
  elapsedMs: number;
}

export interface MetalCppSourceRenderRequest {
  cppSource: string;
  metalShaderSource?: string;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  workDir: string;
  signal?: AbortSignal;
}

async function hasBinary(cmd: string, args: string[] = ['--version']): Promise<boolean> {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function probeMetalCinemaCapability(): Promise<MetalCinemaCapability> {
  const [hasFfmpeg, hasClang] = await Promise.all([
    hasBinary('ffmpeg', ['-version']),
    process.platform === 'darwin' ? hasBinary('clang++', ['--version']) : Promise.resolve(false)
  ]);

  if (!hasFfmpeg) {
    return {
      available: false,
      backend: 'none',
      platform: process.platform,
      arch: process.arch,
      hasClang,
      hasFfmpeg: false
    };
  }

  return {
    available: true,
    backend: process.platform === 'darwin' && hasClang ? 'metal-cpp' : 'webgl-headless',
    platform: process.platform,
    arch: process.arch,
    hasClang,
    hasFfmpeg: true
  };
}

/**
 * Compiles a custom C++20/Metal generator on macOS Apple Silicon that writes raw RGBA8 frames to stdout
 * (`argv[1]=width argv[2]=height argv[3]=fps argv[4]=frames`) and encodes them into an all-intraframe (-g 1) MP4.
 */
export async function compileAndRunMetalSource(req: MetalCppSourceRenderRequest): Promise<CinemaBrollRenderResult> {
  if (process.platform !== 'darwin') {
    throw new Error('Native Metal C++20 compilation requires macOS.');
  }
  const t0 = Date.now();
  await mkdir(req.workDir, { recursive: true });
  await mkdir(dirname(req.outputPath), { recursive: true });

  const cppPath = join(req.workDir, 'scene.mm');
  const binPath = join(req.workDir, 'scene_metal_bin');
  await writeFile(cppPath, req.cppSource, 'utf8');
  if (req.metalShaderSource) {
    await writeFile(join(req.workDir, 'scene.metal'), req.metalShaderSource, 'utf8');
  }

  await execFileAsync(
    'clang++',
    [
      '-std=c++20',
      '-O3',
      '-fobjc-arc',
      cppPath,
      '-framework',
      'Metal',
      '-framework',
      'Foundation',
      '-framework',
      'CoreGraphics',
      '-o',
      binPath
    ],
    { cwd: req.workDir, timeout: 120000 }
  );

  const totalFrames = Math.max(1, Math.round(req.durationSec * req.fps));
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const gen = spawn(binPath, [String(req.width), String(req.height), String(req.fps), String(totalFrames)], {
      cwd: req.workDir,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const ff = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pixel_format',
        'rgba',
        '-video_size',
        `${req.width}x${req.height}`,
        '-framerate',
        String(req.fps),
        '-i',
        'pipe:0',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '1',
        '-keyint_min',
        '1',
        '-crf',
        '17',
        '-preset',
        'fast',
        '-movflags',
        '+faststart',
        req.outputPath
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );

    let stderr = '';
    gen.stderr.on('data', d => { stderr += String(d); });
    ff.stderr.on('data', d => { stderr += String(d); });
    gen.stdout.pipe(ff.stdin);

    const onAbort = () => {
      gen.kill('SIGTERM');
      ff.kill('SIGTERM');
      rejectPromise(new Error('Metal cinema render aborted.'));
    };
    req.signal?.addEventListener('abort', onAbort, { once: true });

    ff.on('close', code => {
      req.signal?.removeEventListener('abort', onAbort);
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`Metal cinema ffmpeg exited ${code}: ${stderr.slice(-800)}`));
    });
    gen.on('error', rejectPromise);
    ff.on('error', rejectPromise);
  });

  return {
    outputPath: req.outputPath,
    preset: 'glass-factory-observer',
    backend: 'metal-cpp',
    width: req.width,
    height: req.height,
    fps: req.fps,
    durationSec: req.durationSec,
    frames: totalFrames,
    intraframeOnly: true,
    elapsedMs: Date.now() - t0
  };
}

/**
 * Generates self-contained procedural 3D cinema HTML following the 6 physical aesthetic laws:
 * 1) Volumetric light shafts with direction & medium;
 * 2) Restrained cold blue-slate field + concentrated warm amber focal points;
 * 3) True dynamic floor/water/glass reflections;
 * 4) Real continuous internal motion (robotic kinematics, sparks, moving pods, drifting dust);
 * 5) Layered foreground-midground-background atmospheric depth;
 * 6) Small-scale (5–15%) silhouette observer behind glass partition.
 */
export function buildCinemaSceneHtml(options: {
  preset: CinemaScenePreset;
  width: number;
  height: number;
  durationSec: number;
  backdropDataUrl?: string;
  accentHex?: string;
}): string {
  const { preset, width, height, durationSec, backdropDataUrl = '', accentHex = '#ff9b42' } = options;
  const configJson = JSON.stringify({
    preset,
    width,
    height,
    durationSec,
    backdropDataUrl,
    accentHex
  });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: #071019; }
  canvas { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>
<canvas id="c" width="${width}" height="${height}"></canvas>
<script>
(() => {
  const CFG = ${configJson};
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d', { alpha: false });
  const W = CFG.width;
  const H = CFG.height;
  const DUR = Math.max(0.5, CFG.durationSec);

  let backdropImg = null;
  let backdropReady = !CFG.backdropDataUrl;
  if (CFG.backdropDataUrl) {
    backdropImg = new Image();
    backdropImg.onload = () => { backdropReady = true; };
    backdropImg.onerror = () => { backdropReady = true; };
    backdropImg.src = CFG.backdropDataUrl;
  }

  // Deterministic PRNG
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }
  function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // Simple 3D perspective camera projector
  function createCam(pos, target, fovDeg) {
    const fwd = norm3(sub3(target, pos));
    const worldUp = [0, 1, 0];
    const right = norm3(cross3(fwd, worldUp));
    const up = cross3(right, fwd);
    const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
    const aspect = W / H;
    return {
      pos, fwd, right, up, f, aspect,
      project(p) {
        const d = sub3(p, pos);
        const cz = dot3(d, fwd);
        if (cz <= 0.15) return null;
        const cx = dot3(d, right);
        const cy = dot3(d, up);
        const ndcX = (cx * f) / (cz * aspect);
        const ndcY = (cy * f) / cz;
        return {
          x: (ndcX * 0.5 + 0.5) * W,
          y: (0.5 - ndcY * 0.5) * H,
          z: cz,
          scale: (f * H * 0.5) / cz
        };
      }
    };
  }
  function sub3(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
  function dot3(a, b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
  function cross3(a, b) { return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
  function norm3(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; }

  function drawLine3D(cam, a, b, color, widthPx, alpha = 1) {
    const pa = cam.project(a), pb = cam.project(b);
    if (!pa || !pb) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.75, widthPx);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawPoly3D(cam, pts, fill, stroke, strokeWidth = 1, alpha = 1) {
    const proj = pts.map(p => cam.project(p));
    if (proj.some(p => !p)) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(proj[0].x, proj[0].y);
    for (let i = 1; i < proj.length; i++) ctx.lineTo(proj[i].x, proj[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.stroke(); }
    ctx.restore();
  }

  // Draw a 3D box (center x, baseY, z, dimensions w, h, d)
  function drawBox3D(cam, cx, by, cz, w, h, d, colors, mirrorY = false) {
    const hw = w * 0.5, hd = d * 0.5;
    const y0 = mirrorY ? -by : by;
    const y1 = mirrorY ? -(by + h) : (by + h);
    const v = [
      [cx-hw, y0, cz-hd], [cx+hw, y0, cz-hd], [cx+hw, y0, cz+hd], [cx-hw, y0, cz+hd],
      [cx-hw, y1, cz-hd], [cx+hw, y1, cz-hd], [cx+hw, y1, cz+hd], [cx-hw, y1, cz+hd]
    ];
    const alpha = mirrorY ? 0.24 : 1;
    // Back/front/sides/top (painter's order approx for camera at +z looking -z)
    drawPoly3D(cam, [v[0],v[1],v[5],v[4]], colors.front, colors.edge, 0.8, alpha);
    drawPoly3D(cam, [v[1],v[2],v[6],v[5]], colors.side, colors.edge, 0.8, alpha);
    drawPoly3D(cam, [v[0],v[3],v[7],v[4]], colors.sideDark, colors.edge, 0.8, alpha);
    drawPoly3D(cam, [v[4],v[5],v[6],v[7]], colors.top, colors.edge, 0.8, alpha);
  }

  // Draw articulated robotic arm with live welding tip & optional floor reflection
  function drawRobotArm(cam, baseX, baseZ, t, seed, mirrorY = false) {
    const s = mirrorY ? -1 : 1;
    const alpha = mirrorY ? 0.28 : 1;
    const phase = t * (0.9 + hash(seed) * 0.5) + seed * 1.9;
    const yaw = Math.sin(phase * 0.7) * 0.45 + (baseX < 0 ? 0.35 : -0.35);
    const shAng = 0.55 + Math.sin(phase) * 0.28;
    const elAng = -1.05 + Math.cos(phase * 1.2) * 0.34;

    const p0 = [baseX, 0.0, baseZ];
    const p1 = [baseX, s * 1.15, baseZ];
    const L1 = 2.9, L2 = 2.55;
    const r1 = Math.sin(shAng) * L1;
    const y1 = 1.15 + Math.cos(shAng) * L1;
    const p2 = [baseX + Math.sin(yaw) * r1, s * y1, baseZ + Math.cos(yaw) * r1];
    const totalAng = shAng + elAng;
    const r2 = r1 + Math.sin(totalAng) * L2;
    const y2 = Math.max(0.65, y1 + Math.cos(totalAng) * L2);
    const p3 = [baseX + Math.sin(yaw) * r2, s * y2, baseZ + Math.cos(yaw) * r2];

    const pr0 = cam.project(p0), pr1 = cam.project(p1), pr2 = cam.project(p2), pr3 = cam.project(p3);
    if (!pr0 || !pr1 || !pr2 || !pr3) return null;

    // Pedestal
    drawBox3D(cam, baseX, 0, baseZ, 1.1, 1.0, 1.1, {
      front: '#1e2c3a', side: '#15202b', sideDark: '#0f1720', top: '#2b3e50', edge: 'rgba(130,175,215,0.22)'
    }, mirrorY);

    // Lower arm segment (thick steel)
    drawLine3D(cam, p1, p2, '#2a3d50', Math.max(3, pr1.scale * 0.24), alpha);
    drawLine3D(cam, p1, p2, 'rgba(155,205,245,0.45)', Math.max(1, pr1.scale * 0.05), alpha);
    // Upper arm segment
    drawLine3D(cam, p2, p3, '#384f66', Math.max(2.2, pr2.scale * 0.16), alpha);
    drawLine3D(cam, p2, p3, 'rgba(180,225,255,0.5)', Math.max(0.8, pr2.scale * 0.04), alpha);

    // Glowing amber servo joints
    for (const jp of [pr1, pr2]) {
      ctx.save();
      ctx.globalAlpha = alpha;
      const jr = Math.max(2.5, jp.scale * 0.16);
      ctx.fillStyle = '#121b24';
      ctx.beginPath(); ctx.arc(jp.x, jp.y, jr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = CFG.accentHex;
      ctx.lineWidth = Math.max(1, jr * 0.26);
      ctx.beginPath(); ctx.arc(jp.x, jp.y, jr * 0.65, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // Periodic welding arc & sparks at tip
    const weldPulse = Math.pow(Math.max(0, Math.sin(t * 4.2 + seed * 3.1)), 6);
    if (weldPulse > 0.12) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const glowR = Math.max(14, pr3.scale * (0.95 + weldPulse * 0.85));
      const g = ctx.createRadialGradient(pr3.x, pr3.y, 0, pr3.x, pr3.y, glowR);
      g.addColorStop(0, \`rgba(255, 250, 230, \${(0.95 * weldPulse * alpha).toFixed(3)})\`);
      g.addColorStop(0.25, \`rgba(255, 165, 65, \${(0.65 * weldPulse * alpha).toFixed(3)})\`);
      g.addColorStop(1, 'rgba(255, 110, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(pr3.x, pr3.y, glowR, 0, Math.PI * 2); ctx.fill();

      // Flying physical sparks with gravity
      for (let k = 0; k < 14; k++) {
        const life = ((t * 2.4 + hash(seed * 31 + k)) % 1);
        const ang = (hash(seed * 17 + k) - 0.5) * Math.PI * 1.4;
        const spd = 1.4 + hash(seed * 53 + k) * 2.6;
        const sx = p3[0] + Math.cos(ang) * spd * life;
        const sz = p3[2] + Math.sin(ang) * spd * 0.6 * life;
        const sy = Math.max(0.03, Math.abs(p3[1]) + (0.8 - 2.6 * life) * life);
        const sp = cam.project([sx, s * sy, sz]);
        const spPrev = cam.project([
          p3[0] + Math.cos(ang) * spd * Math.max(0, life - 0.08),
          s * Math.max(0.03, Math.abs(p3[1]) + (0.8 - 2.6 * Math.max(0, life - 0.08)) * Math.max(0, life - 0.08)),
          p3[2] + Math.sin(ang) * spd * 0.6 * Math.max(0, life - 0.08)
        ]);
        if (sp && spPrev) {
          ctx.strokeStyle = \`rgba(255, 205, 115, \${((1 - life) * weldPulse * alpha).toFixed(3)})\`;
          ctx.lineWidth = Math.max(1, sp.scale * 0.025);
          ctx.beginPath(); ctx.moveTo(spPrev.x, spPrev.y); ctx.lineTo(sp.x, sp.y); ctx.stroke();
        }
      }
      ctx.restore();
    }
    return { tip: pr3, weldPulse };
  }

  function renderGlassFactoryObserver(t) {
    const p = Math.min(1, Math.max(0, t / DUR));
    // Smooth crane pullback: starts inside the bustling robotic hall, pulls back behind the glass partition
    const pullback = smoothstep(0.08, 0.92, p);
    const camZ = lerp(9.5, 22.8, pullback);
    const camY = lerp(3.4, 4.15, pullback) + Math.sin(t * 0.45) * 0.06;
    const camX = lerp(-0.6, 1.35, pullback);
    const target = [lerp(0.0, -0.35, pullback), lerp(2.2, 2.35, pullback), -10.0];
    const cam = createCam([camX, camY, camZ], target, lerp(44, 48, pullback));

    // 1. Far background: misty mountain-lake dawn sky (Atomflow plate if provided, else procedural atmospheric dawn)
    const skyG = ctx.createLinearGradient(0, 0, 0, H);
    skyG.addColorStop(0, '#0a1926');
    skyG.addColorStop(0.38, '#17344a');
    skyG.addColorStop(0.56, '#396178');
    skyG.addColorStop(0.66, '#0d1b27');
    skyG.addColorStop(1, '#050b11');
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, W, H);

    if (backdropImg && backdropImg.complete && backdropImg.naturalWidth > 0) {
      ctx.save();
      const horizonY = H * 0.59;
      ctx.beginPath();
      ctx.rect(0, 0, W, horizonY + 8);
      ctx.clip();
      const imgAspect = backdropImg.naturalWidth / backdropImg.naturalHeight;
      const drawW = W * 1.08;
      const drawH = drawW / imgAspect;
      const parallaxX = -camX * 8;
      ctx.globalAlpha = 0.72;
      ctx.drawImage(backdropImg, (W - drawW) * 0.5 + parallaxX, horizonY - drawH * 0.76, drawW, drawH);
      // Cold aerial-perspective mist blend
      const mistG = ctx.createLinearGradient(0, 0, 0, horizonY);
      mistG.addColorStop(0, 'rgba(12, 28, 42, 0.55)');
      mistG.addColorStop(0.65, 'rgba(34, 66, 88, 0.22)');
      mistG.addColorStop(1, 'rgba(130, 175, 198, 0.42)');
      ctx.fillStyle = mistG;
      ctx.fillRect(0, 0, W, horizonY + 8);
      ctx.restore();
    } else {
      // Procedural layered distant mountain ridges & mist
      for (let layer = 0; layer < 3; layer++) {
        ctx.save();
        const baseH = H * (0.44 + layer * 0.05);
        ctx.fillStyle = ['#1a3548', '#142b3c', '#0e202e'][layer];
        ctx.beginPath();
        ctx.moveTo(0, H * 0.62);
        for (let x = 0; x <= W; x += 40) {
          const n = Math.sin(x * 0.004 + layer * 2.1) * 34 + Math.cos(x * 0.011 - layer) * 16;
          ctx.lineTo(x, baseH + n);
        }
        ctx.lineTo(W, H * 0.62);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 2. Dark polished slate-glass factory floor plane
    const horizonPt = cam.project([0, 0, -45]);
    const horizonY = horizonPt ? horizonPt.y : H * 0.57;
    const floorG = ctx.createLinearGradient(0, horizonY, 0, H);
    floorG.addColorStop(0, '#0f202d');
    floorG.addColorStop(0.3, '#0a1620');
    floorG.addColorStop(1, '#04090e');
    ctx.fillStyle = floorG;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // Subtle floor grid seams & AGV rails
    for (let z = -34; z <= 14; z += 4) {
      drawLine3D(cam, [-16, 0, z], [16, 0, z], 'rgba(125, 178, 212, 0.09)', 1);
    }
    for (let x = -12; x <= 12; x += 4) {
      drawLine3D(cam, [x, 0, -34], [x, 0, 14], 'rgba(125, 178, 212, 0.11)', 1);
    }
    // Glowing AGV guide strips
    drawLine3D(cam, [-1.45, 0.01, -34], [-1.45, 0.01, 13], 'rgba(72, 202, 228, 0.32)', 2.2);
    drawLine3D(cam, [1.45, 0.01, -34], [1.45, 0.01, 13], 'rgba(72, 202, 228, 0.32)', 2.2);

    // 3. Vaulted steel & glass atrium ribs (creates sweeping architectural depth)
    for (let z = -32; z <= 12; z += 5.5) {
      const col = z < -18 ? 'rgba(20, 38, 52, 0.65)' : '#101d29';
      drawLine3D(cam, [-13, 0, z], [-13, 9.5, z], col, 4.5);
      drawLine3D(cam, [13, 0, z], [13, 9.5, z], col, 4.5);
      drawLine3D(cam, [-13, 9.5, z], [13, 9.5, z], col, 3.8);
      // Skylight warm/cold edge glow
      drawLine3D(cam, [-7, 9.45, z], [7, 9.45, z], 'rgba(175, 220, 245, 0.25)', 1.5);
    }
    // Far glass curtain wall mullions
    for (let x = -12; x <= 12; x += 3) {
      drawLine3D(cam, [x, 0, -34], [x, 9.5, -34], 'rgba(12, 24, 34, 0.72)', 2.5);
    }

    // 4. MIRROR REFLECTION PASS (rendered below floor before real objects)
    const robotSpecs = [
      { x: -5.4, z: -22, seed: 1 }, { x: 5.4, z: -22, seed: 2 },
      { x: -5.2, z: -13, seed: 3 }, { x: 5.2, z: -13, seed: 4 },
      { x: -4.9, z: -4,  seed: 5 }, { x: 4.9, z: -4,  seed: 6 },
      { x: -4.8, z: 4.5, seed: 7 }, { x: 4.8, z: 4.5, seed: 8 }
    ];
    for (const r of robotSpecs) {
      drawRobotArm(cam, r.x, r.z, t, r.seed, true);
    }

    // Moving automated architectural pods (reflection pass)
    for (let i = 0; i < 6; i++) {
      const podZ = -30 + ((t * 2.1 + i * 7.2) % 42);
      const podH = 1.1 + (i % 3) * 0.45;
      drawBox3D(cam, 0, 0.15, podZ, 2.2, podH, 2.6, {
        front: '#1e3547', side: '#152736', sideDark: '#0f1c27', top: '#2b4a62', edge: 'rgba(120,210,240,0.22)'
      }, true);
    }

    // Subtle floor sheen veil over reflections
    const veilG = ctx.createLinearGradient(0, horizonY, 0, H);
    veilG.addColorStop(0, 'rgba(14, 28, 40, 0.58)');
    veilG.addColorStop(0.5, 'rgba(8, 17, 25, 0.42)');
    veilG.addColorStop(1, 'rgba(4, 10, 15, 0.25)');
    ctx.fillStyle = veilG;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // 5. REAL 3D OBJECTS PASS (back-to-front)
    // Automated pods carrying glowing future-city modules along central conveyor
    for (let i = 0; i < 6; i++) {
      const podZ = -30 + ((t * 2.1 + i * 7.2) % 42);
      const podH = 1.1 + (i % 3) * 0.45;
      // Chassis
      drawBox3D(cam, 0, 0.05, podZ, 2.5, 0.35, 3.0, {
        front: '#192633', side: '#111b24', sideDark: '#0c141c', top: '#25384a', edge: 'rgba(90,140,180,0.25)'
      });
      // Architectural glass-tower module being assembled
      drawBox3D(cam, 0, 0.42, podZ, 1.85, podH, 2.1, {
        front: '#203b4f', side: '#162b3b', sideDark: '#10202d', top: '#2f536e', edge: 'rgba(140,220,255,0.42)'
      });
      // Concentrated warm amber core windows inside each module
      const winPt = cam.project([0, 0.42 + podH * 0.55, podZ + 1.08]);
      if (winPt) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const wr = Math.max(4, winPt.scale * 0.55);
        const wg = ctx.createRadialGradient(winPt.x, winPt.y, 0, winPt.x, winPt.y, wr);
        wg.addColorStop(0, 'rgba(255, 220, 145, 0.92)');
        wg.addColorStop(0.45, 'rgba(255, 145, 55, 0.42)');
        wg.addColorStop(1, 'rgba(255, 120, 35, 0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(winPt.x, winPt.y, wr, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    // Articulated robotic arms
    for (const r of robotSpecs) {
      drawRobotArm(cam, r.x, r.z, t, r.seed, false);
    }

    // 6. Volumetric diagonal morning light shafts pouring from roof skylight
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let sIdx = 0; sIdx < 4; sIdx++) {
      const zBeam = -20 + sIdx * 8.5;
      const topL = cam.project([-5.5, 9.5, zBeam]);
      const topR = cam.project([-1.5, 9.5, zBeam]);
      const botR = cam.project([4.8, 0, zBeam + 1.8]);
      const botL = cam.project([-0.8, 0, zBeam + 1.8]);
      if (topL && topR && botR && botL) {
        const bg = ctx.createLinearGradient(topL.x, topL.y, botR.x, botR.y);
        bg.addColorStop(0, 'rgba(185, 228, 250, 0.14)');
        bg.addColorStop(0.55, 'rgba(145, 205, 235, 0.065)');
        bg.addColorStop(1, 'rgba(110, 175, 210, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(topL.x, topL.y);
        ctx.lineTo(topR.x, topR.y);
        ctx.lineTo(botR.x, botR.y);
        ctx.lineTo(botL.x, botL.y);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Floating sunlit dust motes in volumetric air
    for (let d = 0; d < 55; d++) {
      const dx = (hash(d * 7) - 0.5) * 16;
      const dy = 0.6 + ((hash(d * 13) * 8 + t * 0.12) % 8.2);
      const dz = -22 + hash(d * 19) * 34;
      const dp = cam.project([dx, dy, dz]);
      if (dp) {
        const alpha = 0.12 + 0.25 * Math.sin(t * 1.5 + d);
        ctx.fillStyle = \`rgba(220, 240, 255, \${Math.max(0, alpha).toFixed(3)})\`;
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, Math.max(0.8, dp.scale * 0.025), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 7. GLASS PARTITION & OBSERVER SKYBRIDGE (at z = 14.2, revealed as camera pulls back to z = 22.8)
    const glassZ = 14.2;
    if (camZ > glassZ + 0.6) {
      const reveal = smoothstep(glassZ + 0.6, glassZ + 4.5, camZ);
      // Translucent architectural glass sheet tint + diagonal Fresnel reflection sheen
      ctx.save();
      const glassG = ctx.createLinearGradient(0, 0, W, H);
      glassG.addColorStop(0, \`rgba(165, 215, 245, \${(0.06 * reveal).toFixed(3)})\`);
      glassG.addColorStop(0.45, \`rgba(20, 42, 58, \${(0.04 * reveal).toFixed(3)})\`);
      glassG.addColorStop(0.52, \`rgba(205, 235, 255, \${(0.11 * reveal).toFixed(3)})\`);
      glassG.addColorStop(0.58, \`rgba(12, 26, 38, \${(0.05 * reveal).toFixed(3)})\`);
      glassG.addColorStop(1, \`rgba(8, 16, 24, \${(0.16 * reveal).toFixed(3)})\`);
      ctx.fillStyle = glassG;
      ctx.fillRect(0, 0, W, H);

      // Steel curtain-wall mullions of the viewing gallery
      for (let gx = -9; gx <= 9; gx += 4.5) {
        drawLine3D(cam, [gx, 0, glassZ], [gx, 9.5, glassZ], \`rgba(9, 16, 22, \${(0.92 * reveal).toFixed(3)})\`, 7 * reveal);
        drawLine3D(cam, [gx + 0.08, 0, glassZ], [gx + 0.08, 9.5, glassZ], \`rgba(145, 200, 235, \${(0.22 * reveal).toFixed(3)})\`, 1.4 * reveal);
      }
      // Viewing gallery floor & dark handrail at z = 15.6
      const railY = 1.15;
      drawPoly3D(cam, [[-12, 0, 14.2], [12, 0, 14.2], [12, 0, 24], [-12, 0, 24]], \`rgba(6, 11, 16, \${(0.94 * reveal).toFixed(3)})\`, null, 0, 1);
      drawLine3D(cam, [-12, railY, 15.2], [12, railY, 15.2], \`rgba(24, 38, 50, \${(0.95 * reveal).toFixed(3)})\`, 5 * reveal);
      drawLine3D(cam, [-12, railY + 0.03, 15.2], [12, railY + 0.03, 15.2], \`rgba(175, 215, 240, \${(0.32 * reveal).toFixed(3)})\`, 1.2 * reveal);

      // TINY HUMAN OBSERVER SILHOUETTE (~8% of frame height, warm terracotta-amber coat rim-lit by factory light)
      const obsX = 1.65;
      const obsZ = 15.85;
      const obsFoot = cam.project([obsX, 0.02, obsZ]);
      const obsHead = cam.project([obsX, 1.72, obsZ]);
      if (obsFoot && obsHead) {
        const hPx = Math.max(24, obsFoot.y - obsHead.y);
        const cx = obsFoot.x;
        const fy = obsFoot.y;
        const breathe = Math.sin(t * 1.4) * hPx * 0.008;

        ctx.save();
        ctx.globalAlpha = reveal;
        // Soft ground shadow behind observer
        ctx.fillStyle = 'rgba(2, 5, 8, 0.72)';
        ctx.beginPath();
        ctx.ellipse(cx, fy + hPx * 0.02, hPx * 0.24, hPx * 0.055, 0, 0, Math.PI * 2);
        ctx.fill();

        // Legs (dark trousers)
        ctx.strokeStyle = '#0c131a';
        ctx.lineWidth = Math.max(2.2, hPx * 0.068);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - hPx * 0.05, fy - hPx * 0.36); ctx.lineTo(cx - hPx * 0.065, fy);
        ctx.moveTo(cx + hPx * 0.05, fy - hPx * 0.36); ctx.lineTo(cx + hPx * 0.06, fy);
        ctx.stroke();

        // Long warm terracotta/amber coat (the lone human warm focal dot in the cold blue world)
        const coatG = ctx.createLinearGradient(cx - hPx * 0.14, fy - hPx * 0.82, cx + hPx * 0.14, fy - hPx * 0.28);
        coatG.addColorStop(0, '#c85a2b');
        coatG.addColorStop(0.5, '#8c3518');
        coatG.addColorStop(1, '#3b170d');
        ctx.fillStyle = coatG;
        ctx.beginPath();
        ctx.moveTo(cx - hPx * 0.125, fy - hPx * 0.78 + breathe);
        ctx.quadraticCurveTo(cx, fy - hPx * 0.83 + breathe, cx + hPx * 0.125, fy - hPx * 0.78 + breathe);
        ctx.lineTo(cx + hPx * 0.155, fy - hPx * 0.26);
        ctx.lineTo(cx - hPx * 0.155, fy - hPx * 0.26);
        ctx.closePath();
        ctx.fill();

        // Crisp cold-blue rim light along shoulders from the bright factory ahead
        ctx.strokeStyle = 'rgba(185, 228, 255, 0.65)';
        ctx.lineWidth = Math.max(1.2, hPx * 0.018);
        ctx.beginPath();
        ctx.moveTo(cx - hPx * 0.12, fy - hPx * 0.77 + breathe);
        ctx.quadraticCurveTo(cx, fy - hPx * 0.83 + breathe, cx + hPx * 0.12, fy - hPx * 0.77 + breathe);
        ctx.stroke();

        // Head silhouette (back view looking into the factory)
        ctx.fillStyle = '#0d141c';
        ctx.beginPath();
        ctx.arc(cx, fy - hPx * 0.90 + breathe, hPx * 0.072, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(195, 232, 255, 0.55)';
        ctx.lineWidth = Math.max(1, hPx * 0.014);
        ctx.beginPath();
        ctx.arc(cx, fy - hPx * 0.90 + breathe, hPx * 0.072, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 8. Cinema vignette & subtle filmic grade
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.28, W * 0.5, H * 0.5, W * 0.74);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2, 6, 11, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  function renderWindowCityAwakening(t) {
    const p = Math.min(1, Math.max(0, t / DUR));
    const cam = createCam([lerp(-3, 2.5, p), lerp(5.5, 4.2, p), lerp(24, 15, p)], [0, 2.5, -18], 46);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#07111c');
    sky.addColorStop(0.55, '#132a3d');
    sky.addColorStop(0.62, '#0a1824');
    sky.addColorStop(1, '#040a10');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Harbor water plane
    const horizon = H * 0.61;
    ctx.fillStyle = '#07131e';
    ctx.fillRect(0, horizon, W, H - horizon);

    // Procedural skyline towers with cascading lit windows + water reflections
    for (let i = 0; i < 18; i++) {
      const bx = -22 + i * 2.6 + (hash(i * 5) - 0.5) * 0.9;
      const bz = -10 - hash(i * 11) * 18;
      const bh = 4.5 + hash(i * 17) * 9.5;
      const bw = 1.6 + hash(i * 23) * 1.1;
      drawBox3D(cam, bx, 0, bz, bw, bh, bw, {
        front: '#0e1d2b', side: '#09141f', sideDark: '#060d14', top: '#162b3d', edge: 'rgba(120,170,210,0.14)'
      }, false);
      // Lit windows turning on in an algorithmic wave
      const rows = Math.floor(bh * 3);
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < 3; c++) {
          const threshold = hash(i * 101 + r * 17 + c * 7) * 0.85;
          const lit = smoothstep(threshold, threshold + 0.12, p);
          if (lit < 0.05) continue;
          const wx = bx - bw * 0.3 + c * (bw * 0.3);
          const wy = r * 0.32;
          const wp = cam.project([wx, wy, bz + bw * 0.51]);
          const wRef = cam.project([wx, -wy * 0.85, bz + bw * 0.51]);
          if (wp) {
            ctx.fillStyle = \`rgba(255, 198, 118, \${(lit * 0.85).toFixed(3)})\`;
            ctx.fillRect(wp.x - 2, wp.y - 1.5, Math.max(2, wp.scale * 0.12), Math.max(1.5, wp.scale * 0.08));
          }
          if (wRef) {
            const ripple = Math.sin(t * 4.2 + r * 1.7 + i) * 3.5;
            ctx.fillStyle = \`rgba(255, 175, 85, \${(lit * 0.24).toFixed(3)})\`;
            ctx.fillRect(wRef.x - 3 + ripple, wRef.y - 1, Math.max(4, wRef.scale * 0.22), Math.max(1.5, wRef.scale * 0.06));
          }
        }
      }
    }
  }

  function renderPrismDevaluation(t) {
    const p = Math.min(1, Math.max(0, t / DUR));
    const cam = createCam([0, 2.2, lerp(6.5, 15.5, smoothstep(0.15, 0.9, p))], [0, 1.4, 0], 45);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#09141f');
    bg.addColorStop(0.65, '#0e1f2d');
    bg.addColorStop(1, '#050b11');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Central hero craft artifact
    drawBox3D(cam, 0, 0.2, 0, 1.4, 2.1, 1.4, {
      front: '#d97a38', side: '#9e4c1a', sideDark: '#692f0d', top: '#ffb566', edge: 'rgba(255,235,195,0.65)'
    });
    // Cascading wave of identical mass-produced cold replicas flooding the space
    const wave = smoothstep(0.22, 0.92, p);
    const count = Math.floor(wave * 48);
    for (let i = 1; i <= count; i++) {
      const ring = Math.ceil(i / 8);
      const ang = (i % 8) * (Math.PI / 4) + ring * 0.35;
      const rad = ring * 2.25;
      const drop = Math.max(0, 1 - smoothstep(0, 0.25, wave - i * 0.012)) * 9;
      drawBox3D(cam, Math.cos(ang) * rad, 0.2 + drop, Math.sin(ang) * rad, 1.25, 1.85, 1.25, {
        front: '#203b4f', side: '#152a3a', sideDark: '#0e1d29', top: '#315873', edge: 'rgba(135,210,245,0.35)'
      });
    }
  }

  window.renderFrame = function(timeSec) {
    if (CFG.preset === 'window-city-awakening') {
      renderWindowCityAwakening(timeSec);
    } else if (CFG.preset === 'prism-devaluation') {
      renderPrismDevaluation(timeSec);
    } else {
      renderGlassFactoryObserver(timeSec);
    }
  };
  window.isBackdropReady = () => backdropReady;
  window.renderFrame(0);
})();
</script>
</body>
</html>`;
}

/**
 * Renders a deterministic procedural 3D cinema B-roll clip and encodes it as an
 * all-intraframe (-g 1) H.264 MP4 suitable for instant frame-accurate seeking in `<video data-ms-video>`.
 */
export async function renderCinemaBrollClip(req: CinemaBrollRenderRequest): Promise<CinemaBrollRenderResult> {
  const t0 = Date.now();
  const width = req.width ?? 1920;
  const height = req.height ?? 1080;
  const fps = req.fps ?? 24;
  const durationSec = Math.max(1, req.durationSec ?? 8);
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const outputPath = resolve(req.outputPath);
  const workDir = req.workDir ? resolve(req.workDir) : join(dirname(outputPath), `.cinema-tmp-${Date.now()}`);

  await mkdir(dirname(outputPath), { recursive: true });
  await mkdir(workDir, { recursive: true });

  let backdropDataUrl = '';
  if (req.backdropImagePath && existsSync(req.backdropImagePath)) {
    const buf = await readFile(req.backdropImagePath);
    const ext = req.backdropImagePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    backdropDataUrl = `data:${ext};base64,${buf.toString('base64')}`;
  }

  const htmlPath = join(workDir, 'cinema-scene.html');
  await writeFile(
    htmlPath,
    buildCinemaSceneHtml({
      preset: req.preset,
      width,
      height,
      durationSec,
      backdropDataUrl,
      accentHex: req.accentHex
    }),
    'utf8'
  );

  const executablePath = resolveHtmlPlayerChromePath();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: buildChromiumLaunchArgs()
  });
  try {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(`file://${htmlPath}`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => Boolean((window as unknown as { isBackdropReady?: () => boolean }).isBackdropReady?.()), {
      timeout: 15000
    });

    const ff = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-framerate',
        String(fps),
        '-i',
        'pipe:0',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '1',
        '-keyint_min',
        '1',
        '-crf',
        '17',
        '-preset',
        'fast',
        '-movflags',
        '+faststart',
        outputPath
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );

    let ffStderr = '';
    ff.stderr.on('data', chunk => { ffStderr += String(chunk); });
    const ffDone = new Promise<void>((res, rej) => {
      ff.on('error', rej);
      ff.on('close', code => {
        if (code === 0) res();
        else rej(new Error(`Cinema B-roll ffmpeg exited ${code}: ${ffStderr.slice(-600)}`));
      });
    });

    for (let i = 0; i < totalFrames; i++) {
      req.signal?.throwIfAborted();
      const timeSec = i / fps;
      await page.evaluate((t: number) => {
        (window as unknown as { renderFrame: (sec: number) => void }).renderFrame(t);
      }, timeSec);
      const jpeg = await page.screenshot({ type: 'jpeg', quality: 95 });
      if (!ff.stdin.write(jpeg)) {
        await new Promise<void>(r => ff.stdin.once('drain', r));
      }
      if (req.onProgress && (i === totalFrames - 1 || i % Math.max(1, Math.floor(totalFrames / 10)) === 0)) {
        req.onProgress(i + 1, totalFrames);
      }
    }

    ff.stdin.end();
    await ffDone;

    return {
      outputPath,
      preset: req.preset,
      backend: 'webgl-headless',
      width,
      height,
      fps,
      durationSec,
      frames: totalFrames,
      intraframeOnly: true,
      elapsedMs: Date.now() - t0
    };
  } finally {
    await browser.close().catch(() => undefined);
    if (!req.workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
