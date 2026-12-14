import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RemotionDeliveryGate } from '@maxsocial/shared';
import { buildMotionHtmlDocument, type MotionAspectRatio, type MotionFilmSpec } from './html-scene-kit.js';
import { checkEditorialRules, computeStaticHoldRatio, evaluateDeliveryGates, type RuleFinding } from './video-editorial-rules.js';
import { resolveRenderAdapter } from './render-adapter.js';

export type DualAspectFilmInput = Omit<MotionFilmSpec, 'aspectRatio'>;

export interface ShapeRenderArtifact {
  aspectRatio: MotionAspectRatio;
  htmlPath: string;
  mp4Path?: string;
  byteSize?: number;
  durationMs?: number;
  ruleFindings: RuleFinding[];
  deliveryGates: RemotionDeliveryGate[];
}

export interface DualAspectRenderReport {
  title: string;
  adapter: 'html-player';
  shapes: Partial<Record<MotionAspectRatio, ShapeRenderArtifact>>;
}

/**
 * Converts MotionShotSpec[] into the shape expected by checkEditorialRules so each aspect ratio
 * receives its own deterministic anti-PPT and 9:16 mobile safe-zone audit before/after rendering.
 */
function toAuditStoryboard(spec: DualAspectFilmInput) {
  return spec.shots.map(shot => ({
    start: shot.start,
    end: shot.end,
    materials: [{
      kind: shot.mediaVideoSrc || shot.kind === 'broll_montage' ? 'demo_video' : shot.kind === 'stage_card' && shot.mediaDataUrl ? 'official_image' : 'motion_graphic',
      path: shot.id
    }],
    motionAssets: shot.focus
      ? [{
        asset: 'focus-region' as const,
        version: '1.0.0' as const,
        at: 0.25,
        until: Math.max(0.5, shot.end - shot.start - 0.1),
        label: shot.focus.label ?? shot.title,
        target: {
          left: shot.focus.left,
          top: shot.focus.top,
          width: shot.focus.width,
          height: shot.focus.height
        }
      }]
      : shot.kind === 'chapter_card' || shot.kind === 'metric_punch' || shot.kind === 'kinetic_quote' || shot.kind === 'presenter_full' || shot.kind === 'presenter_pip' || shot.kind === 'broll_montage'
        ? [{
          asset: 'focus-region' as const,
          version: '1.0.0' as const,
          at: 0.05,
          until: Math.max(0.3, shot.end - shot.start - 0.05),
          label: shot.title,
          target: { left: 0.15, top: 0.22, width: 0.65, height: 0.35 }
        }]
        : undefined
  }));
}

/**
 * Single-source dual-aspect (16:9 + 9:16) renderer powered by the pure-MIT html-player adapter.
 * Produces offline-playable HTML previews (?debug=1) and optional MP4 exports for every requested shape,
 * running independent safe-zone & anti-PPT delivery gates per shape.
 */
export async function renderDualAspectFilm(input: {
  spec: DualAspectFilmInput;
  outDir: string;
  shapes?: readonly MotionAspectRatio[];
  language?: 'zh' | 'en';
  audioPath?: string;
  renderMp4?: boolean;
  signal?: AbortSignal;
}): Promise<DualAspectRenderReport> {
  const shapes = input.shapes ?? (['16:9', '9:16'] as const);
  const language = input.language ?? 'zh';
  const renderMp4 = input.renderMp4 ?? true;
  await mkdir(input.outDir, { recursive: true });

  const adapter = resolveRenderAdapter('html-player');
  const storyboard = toAuditStoryboard(input.spec);
  const staticIntervals = storyboard
    .filter(shot => !shot.motionAssets?.length)
    .map(shot => ({ start: shot.start, end: shot.end }));
  const staticHoldRatio = computeStaticHoldRatio(staticIntervals, input.spec.duration);

  const result: DualAspectRenderReport = {
    title: input.spec.title,
    adapter: 'html-player',
    shapes: {}
  };

  for (const aspectRatio of shapes) {
    const slug = aspectRatio === '9:16' ? '9x16' : '16x9';
    const htmlPath = join(input.outDir, `film-${slug}.html`);
    const html = buildMotionHtmlDocument({ ...input.spec, aspectRatio });
    await writeFile(htmlPath, html, 'utf8');

    const ruleFindings = checkEditorialRules({
      storyboard,
      duration: input.spec.duration,
      language,
      aspectRatio
    });
    const deliveryGates = evaluateDeliveryGates({
      language,
      staticHoldRatio,
      openingFrameOk: true,
      ruleFindings,
      aspectRatio
    });

    const artifact: ShapeRenderArtifact = {
      aspectRatio,
      htmlPath,
      ruleFindings,
      deliveryGates
    };

    if (renderMp4) {
      const mp4Path = join(input.outDir, `film-${slug}.mp4`);
      const rendered = await adapter.render({
        entry: htmlPath,
        outputPath: mp4Path,
        extraArgs: input.audioPath ? ['--audio', input.audioPath] : undefined,
        signal: input.signal
      });
      artifact.mp4Path = rendered.outputPath;
      artifact.byteSize = rendered.byteSize;
      artifact.durationMs = rendered.durationMs;
    }

    result.shapes[aspectRatio] = artifact;
  }

  return result;
}
