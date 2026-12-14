import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { renderDualAspectFilm, type DualAspectFilmInput } from './dual-aspect-renderer.js';
import type { MotionAspectRatio } from './html-scene-kit.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import { produceOpinionVideo, type OpinionProductionInput } from './opinion-video-pipeline.js';
import type { AgentTask } from './runtime-client.js';

export interface HtmlPlayerProductionInput {
  spec: DualAspectFilmInput;
  shapes?: MotionAspectRatio[];
  language?: 'zh' | 'en';
  audioPath?: string;
  renderMp4?: boolean;
  outDir?: string;
}

/**
 * Executes a pure-MIT html-player render task (single or dual aspect ratio 16:9 + 9:16),
 * producing deterministic offline HTML previews (?debug=1), optional MP4 exports,
 * and per-shape anti-PPT / mobile safe-zone delivery gates.
 */
export async function executeHtmlPlayerTask(
  task: AgentTask,
  options: RuntimeExecutionOptions = {}
): Promise<RuntimeExecutionResult> {
  const raw = task.input.htmlPlayerProduction as HtmlPlayerProductionInput | undefined;
  if (!raw?.spec || !Array.isArray(raw.spec.shots) || raw.spec.shots.length === 0) {
    throw new Error('htmlPlayerProduction requires a valid spec with at least one shot.');
  }

  const outDir = raw.outDir ?? options.cwd ?? await mkdtemp(join(tmpdir(), `maxsocial-html-task-${task.id.slice(0, 8)}-`));
  const shapes: MotionAspectRatio[] = raw.shapes?.length ? raw.shapes : ['16:9', '9:16'];
  const language = raw.language ?? 'zh';
  const renderMp4 = raw.renderMp4 ?? true;

  await options.onEvent?.({
    level: 'info',
    message: language === 'zh'
      ? `正在使用内置 MIT HTML Player 渲染 ${shapes.join(' + ')} 画面并执行硬门禁自查。`
      : `Rendering ${shapes.join(' + ')} via built-in MIT HTML Player with delivery gates.`
  });

  const report = await renderDualAspectFilm({
    spec: raw.spec,
    outDir,
    shapes,
    language,
    audioPath: raw.audioPath,
    renderMp4,
    signal: options.signal
  });

  const primaryShape = shapes[0]!;
  const primary = report.shapes[primaryShape]!;
  const failedGates = Object.values(report.shapes).reduce(
    (sum, item) => sum + (item?.deliveryGates.filter(g => g.status === 'fail').length ?? 0),
    0
  );

  const primaryFilePath = primary.mp4Path ?? primary.htmlPath;
  const isVideo = Boolean(primary.mp4Path);

  return {
    eventMessage: language === 'zh'
      ? `HTML Player 已完成 ${shapes.join(' / ')} 生成（硬门禁未通过项：${failedGates}）。`
      : `HTML Player completed ${shapes.join(' / ')} (${failedGates} failed delivery gates).`,
    artifact: {
      kind: isVideo ? 'video' : 'document',
      filename: basename(primaryFilePath),
      contentType: isVideo ? 'video/mp4' : 'text/html',
      byteSize: primary.byteSize ?? 1024,
      localFilePath: primaryFilePath,
      metadata: {
        provider: 'html-player',
        adapter: 'html-player',
        license: 'MIT',
        shapes,
        failedGates,
        plaintextCredentialIncluded: false
      }
    },
    result: {
      summary: language === 'zh'
        ? `内置 MIT HTML Player 渲染完成（${shapes.join(' + ')}）。`
        : `Built-in MIT HTML Player render complete (${shapes.join(' + ')}).`,
      report: {
        taskId: task.id,
        provider: 'html-player',
        license: 'MIT',
        failedGates,
        ...report,
        completedAt: new Date().toISOString()
      }
    }
  };
}

export type OpinionTaskProductionInput = Omit<OpinionProductionInput, 'outDir' | 'signal'> & {
  outDir?: string;
};

/**
 * Executes a three-mode opinion short-video task (faceless-tts / avatar-tts / human-on-camera),
 * chaining deterministic script review, optional talking-head rough cut, optional B-roll search,
 * MIT HTML Player rendering, and broadcast-grade sound design.
 */
export async function executeOpinionProductionTask(
  task: AgentTask,
  options: RuntimeExecutionOptions = {}
): Promise<RuntimeExecutionResult> {
  const raw = task.input.opinionProduction as OpinionTaskProductionInput | undefined;
  if (!raw || !Array.isArray(raw.beats) || raw.beats.length === 0) {
    throw new Error('opinionProduction requires a valid payload with at least one beat.');
  }

  const outDir = raw.outDir ?? options.cwd ?? await mkdtemp(join(tmpdir(), `maxsocial-opinion-task-${task.id.slice(0, 8)}-`));
  const shapes: MotionAspectRatio[] = raw.aspectRatios?.length ? raw.aspectRatios : ['9:16'];

  await options.onEvent?.({
    level: 'info',
    message: `正在执行观点短片生产（模式：${raw.presentationMode}，画幅：${shapes.join(' + ')}）。`
  });

  const produced = await produceOpinionVideo({
    ...raw,
    aspectRatios: shapes,
    outDir,
    signal: options.signal
  });

  const primaryShape = shapes[0]!;
  const primary = produced.renderReport.shapes[primaryShape]!;
  const failedGates = Object.values(produced.renderReport.shapes).reduce(
    (sum, item) => sum + (item?.deliveryGates.filter(g => g.status === 'fail').length ?? 0),
    0
  );
  const primaryFilePath = primary.mp4Path ?? primary.htmlPath;
  const isVideo = Boolean(primary.mp4Path);

  return {
    eventMessage: `观点短片生产完成（模式：${produced.presentationMode}，硬门禁未通过项：${failedGates}）。`,
    artifact: {
      kind: isVideo ? 'video' : 'document',
      filename: basename(primaryFilePath),
      contentType: isVideo ? 'video/mp4' : 'text/html',
      byteSize: primary.byteSize ?? 1024,
      localFilePath: primaryFilePath,
      metadata: {
        provider: 'html-player',
        adapter: 'opinion-video-pipeline',
        presentationMode: produced.presentationMode,
        brollCount: produced.brollAssets?.length ?? 0,
        roughCutApplied: Boolean(produced.roughCutPlan),
        shapes,
        failedGates,
        plaintextCredentialIncluded: false
      }
    },
    result: {
      summary: `观点短片生产完成（${produced.presentationMode} / ${shapes.join(' + ')}）。`,
      report: {
        taskId: task.id,
        provider: 'html-player',
        adapter: 'opinion-video-pipeline',
        failedGates,
        ...produced,
        completedAt: new Date().toISOString()
      }
    }
  };
}
