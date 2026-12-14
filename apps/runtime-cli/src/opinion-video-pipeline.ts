import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  draftReviewErrors,
  reviewVideoDraft,
  spokenLength,
  type BeatVisualSlot,
  type DraftReview,
  type PresentationMode,
  type SoundDesignOption
} from '@maxsocial/shared';
import { fetchBrollAssetsForQuery, type BrollAssetRecord } from './broll-media-search.js';
import { runControlledProcess } from './controlled-process.js';
import { renderDualAspectFilm, type DualAspectFilmInput, type DualAspectRenderReport } from './dual-aspect-renderer.js';
import type { MotionAspectRatio, MotionBrollClip, MotionCaptionCue, MotionShotSpec } from './html-scene-kit.js';
import { applySoundDesign, type SoundDesignReport } from './video-sound-design.js';
import {
  buildTalkingHeadRoughCutPlan,
  executeTalkingHeadRoughCut,
  type RoughCutPlan,
  type TranscriptSegment
} from './talking-head-rough-cut.js';

export interface OpinionBeatInput {
  role: 'hook' | 'empathy' | 'claim' | 'turn' | 'proof' | 'payoff' | 'cta';
  narration: string;
  visual: string;
  headline: string;
  subtitle?: string;
  badge?: string;
  highlight?: string;
  bullets?: string[];
  contrast?: { beforeLabel: string; beforeText: string; afterLabel: string; afterText: string };
  metric?: { value: string; label: string };
  /** Search queries to automatically fetch real licensed B-roll clips for this beat (supports 1-2 cuts per beat). */
  brollQueries?: string[];
  /** Pre-resolved real B-roll image/video clips for broll_montage rendering. */
  brollClips?: MotionBrollClip[];
  visualSlot?: BeatVisualSlot;
  /** Optional explicit start/end seconds (e.g. from TTS or ASR alignment). */
  start?: number;
  end?: number;
}

export interface TeleprompterCue {
  index: number;
  role: OpinionBeatInput['role'];
  visualSlot: BeatVisualSlot;
  estimatedSeconds: number;
  spokenText: string;
  emphasisKeyword?: string;
  deliveryNote: string;
}

export interface OpinionProductionInput {
  title: string;
  audience: string;
  promise: string;
  takeaway: string;
  presentationMode: PresentationMode;
  themeId?: string;
  aspectRatios?: MotionAspectRatio[];
  beats: OpinionBeatInput[];
  /** Total audio/video duration in seconds (derived from beat timings or spoken length if omitted). */
  duration?: number;
  /** Audio track path (for faceless-tts / avatar-tts, or extracted/rough-cut audio for human-on-camera). */
  audioPath?: string;
  /** Presenter video clip path (avatar video or rough-cut human video). */
  presenterVideoSrc?: string;
  /** Presenter portrait data URL fallback when no video clip is provided. */
  presenterImageDataUrl?: string;
  /** Optional raw talking-head source for human-on-camera mode to run automated rough-cut first. */
  rawTalkingHead?: {
    sourcePath: string;
    sourceDuration: number;
    transcript: TranscriptSegment[];
    maxGapSeconds?: number;
    frameAccurate?: boolean;
  };
  soundDesign?: SoundDesignOption;
  /** When true, automatically searches and downloads licensed stock B-roll for beats with brollQueries. */
  autoFetchBroll?: boolean;
  outDir: string;
  renderMp4?: boolean;
  signal?: AbortSignal;
}

export interface OpinionProductionResult {
  presentationMode: PresentationMode;
  draftReview: DraftReview;
  teleprompter?: TeleprompterCue[];
  roughCutPlan?: RoughCutPlan;
  roughCutVideoPath?: string;
  brollAssets?: BrollAssetRecord[];
  renderReport: DualAspectRenderReport;
  soundReports: Partial<Record<MotionAspectRatio, SoundDesignReport>>;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Generates a teleprompter cue sheet & shooting checklist for human-on-camera opinion shoots.
 */
export function buildTeleprompterCueSheet(beats: readonly OpinionBeatInput[]): TeleprompterCue[] {
  return beats.map((beat, index) => {
    const est = Math.max(2.2, round(spokenLength(beat.narration) / 4.2));
    const slot: BeatVisualSlot = beat.visualSlot ?? (beat.role === 'proof' ? 'visual_insert' : 'speaker_primary');
    const deliveryNote =
      beat.role === 'hook' ? '直视镜头、语速略快、重音砸在反差词上，前 3 秒不停顿'
        : beat.role === 'turn' ? '先停顿 0.3 秒再转折，身体微前倾拉近距离'
          : beat.role === 'proof' ? '可保持自然手势，后期此处切观点卡或画中画'
            : beat.role === 'cta' ? '语气收稳，抛完问题微笑停顿 0.5 秒'
              : '保持朋友聊天状态，短句之间留自然气口';
    return {
      index: index + 1,
      role: beat.role,
      visualSlot: slot,
      estimatedSeconds: est,
      spokenText: beat.narration,
      ...(beat.highlight ? { emphasisKeyword: beat.highlight } : {}),
      deliveryNote
    };
  });
}

function resolveTimedBeats(beats: readonly OpinionBeatInput[], totalDuration?: number) {
  const hasExplicit = beats.every(b => typeof b.start === 'number' && typeof b.end === 'number' && b.end > b.start);
  if (hasExplicit) {
    const resolved = beats.map(b => ({ ...b, start: round(b.start!), end: round(b.end!) }));
    const duration = round(totalDuration ?? Math.max(...resolved.map(b => b.end)));
    return { beats: resolved, duration };
  }
  const weights = beats.map(b => Math.max(8, spokenLength(b.narration)));
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  const duration = round(totalDuration ?? Math.max(12, totalWeight / 4.1));
  let cursor = 0;
  const resolved = beats.map((b, i) => {
    const start = round(cursor);
    const len = i === beats.length - 1 ? duration - start : (duration * weights[i]!) / totalWeight;
    cursor += len;
    return { ...b, start, end: round(i === beats.length - 1 ? duration : cursor) };
  });
  return { beats: resolved, duration };
}

/**
 * Splits a beat's spoken narration into concise mobile-friendly caption cues (~10-16 chars each)
 * distributed proportionally across the beat's [start, end] window.
 */
function buildCaptionsForBeats(
  beats: ReadonlyArray<OpinionBeatInput & { start: number; end: number }>
): MotionCaptionCue[] {
  const cues: MotionCaptionCue[] = [];
  for (const beat of beats) {
    const parts = beat.narration
      .split(/(?<=[，。！？、；：])/u)
      .map(s => s.trim())
      .filter(Boolean);
    const chunks: string[] = [];
    for (const part of parts) {
      const prev = chunks.at(-1);
      if (prev && (prev.length + part.length) <= 16) {
        chunks[chunks.length - 1] = `${prev}${part}`;
      } else {
        chunks.push(part);
      }
    }
    const items = chunks.length ? chunks : [beat.narration];
    const totalChars = items.reduce((s, c) => s + Math.max(1, c.length), 0);
    let cursor = beat.start;
    const span = beat.end - beat.start;
    items.forEach((text, i) => {
      const len = i === items.length - 1 ? beat.end - cursor : (span * Math.max(1, text.length)) / totalChars;
      const start = round(cursor);
      const end = round(i === items.length - 1 ? beat.end : cursor + len);
      cursor += len;
      cues.push({
        start,
        end,
        text: text.replace(/[，。；：]$/u, ''),
        ...(beat.highlight && text.includes(beat.highlight) ? { highlight: beat.highlight } : {})
      });
    });
  }
  return cues;
}

/**
 * Compiles an opinion draft into a DualAspectFilmInput according to presentationMode:
 * - faceless-tts: alternates kinetic_quote, metric_punch, chapter_card for high visual refresh
 * - avatar-tts: alternates presenter_full (speaker_primary) with presenter_pip / kinetic_quote (visual_insert)
 * - human-on-camera: presenter_full with jump-cut scale alternation + callout cards + optional visual_insert
 */
export function buildOpinionFilmSpec(input: {
  title: string;
  presentationMode: PresentationMode;
  themeId?: string;
  beats: readonly OpinionBeatInput[];
  duration?: number;
  presenterVideoSrc?: string;
  presenterImageDataUrl?: string;
}): DualAspectFilmInput {
  const { beats, duration } = resolveTimedBeats(input.beats, input.duration);
  const captions = buildCaptionsForBeats(beats);
  const hasPresenterMedia = Boolean(input.presenterVideoSrc || input.presenterImageDataUrl);

  const shots: MotionShotSpec[] = beats.map((beat, index) => {
    const id = `beat-${String(index + 1).padStart(2, '0')}`;
    const defaultSlot: BeatVisualSlot =
      input.presentationMode === 'faceless-tts'
        ? 'visual_insert'
        : input.presentationMode === 'human-on-camera'
          ? (beat.visualSlot ?? (beat.contrast || beat.metric ? 'visual_insert' : 'speaker_primary'))
          : (beat.visualSlot ?? (beat.role === 'proof' || beat.contrast || beat.metric ? 'visual_insert' : 'speaker_primary'));

    if (input.presentationMode === 'faceless-tts' || !hasPresenterMedia) {
      if (beat.metric) {
        return {
          id, start: beat.start, end: beat.end, kind: 'metric_punch',
          title: beat.metric.value,
          subtitle: beat.metric.label
        };
      }
      if (beat.brollClips?.length) {
        return {
          id, start: beat.start, end: beat.end, kind: 'broll_montage',
          badge: beat.badge,
          title: beat.headline,
          subtitle: beat.subtitle,
          contrast: beat.contrast,
          brollClips: beat.brollClips
        };
      }
      if (index === 0 && !beat.contrast && !beat.bullets?.length) {
        return {
          id, start: beat.start, end: beat.end, kind: 'chapter_card',
          stepNumber: beat.badge ?? '观点',
          title: beat.headline,
          subtitle: beat.subtitle
        };
      }
      return {
        id, start: beat.start, end: beat.end, kind: 'kinetic_quote',
        badge: beat.badge,
        title: beat.headline,
        subtitle: beat.subtitle,
        bullets: beat.bullets,
        contrast: beat.contrast
      };
    }

    if (defaultSlot === 'visual_insert') {
      if (beat.metric && input.presentationMode === 'avatar-tts') {
        return {
          id, start: beat.start, end: beat.end, kind: 'metric_punch',
          title: beat.metric.value,
          subtitle: beat.metric.label
        };
      }
      return {
        id, start: beat.start, end: beat.end, kind: 'presenter_pip',
        badge: beat.badge,
        title: beat.headline,
        subtitle: beat.subtitle,
        bullets: beat.bullets,
        contrast: beat.contrast,
        mediaVideoSrc: input.presenterVideoSrc,
        mediaVideoOffset: beat.start,
        mediaDataUrl: input.presenterVideoSrc ? undefined : input.presenterImageDataUrl
      };
    }

    // Jump-cut concealment: alternate base scale between 1.00 and 1.07 on consecutive speaker shots
    const startScale = index % 2 === 1 ? 1.07 : 1.00;
    const pushScale = index % 2 === 1 ? 1.11 : 1.04;
    return {
      id, start: beat.start, end: beat.end, kind: 'presenter_full',
      badge: beat.badge,
      title: beat.headline,
      callout: beat.headline,
      mediaVideoSrc: input.presenterVideoSrc,
      mediaVideoOffset: beat.start,
      mediaDataUrl: input.presenterVideoSrc ? undefined : input.presenterImageDataUrl,
      startScale,
      pushScale
    };
  });

  const defaultTheme =
    input.presentationMode === 'avatar-tts' ? 'night-keynote'
      : input.presentationMode === 'human-on-camera' ? 'warm-editorial'
        : 'kinetic-bold';

  return {
    title: input.title,
    fps: 30,
    duration,
    themeId: input.themeId ?? defaultTheme,
    showHud: false,
    shots,
    captions
  };
}

/**
 * End-to-end opinion short-video producer supporting all three presentation modes:
 * 1. Deterministic script check (reviewVideoDraft with genre: 'opinion')
 * 2. Optional automated talking-head rough cut (human-on-camera)
 * 3. MIT HTML Player rendering + delivery gates (renderDualAspectFilm)
 * 4. Broadcast vocal mastering + sidechain ducked BGM + SFX + -16 LUFS loudness (applySoundDesign)
 */
export async function produceOpinionVideo(input: OpinionProductionInput): Promise<OpinionProductionResult> {
  await mkdir(input.outDir, { recursive: true });

  const draftReview = reviewVideoDraft({
    narration: input.beats.map(b => b.narration),
    visual: input.beats.map(b => b.visual),
    beats: input.beats.map(b => ({
      role: b.role,
      narration: b.narration,
      visual: b.visual,
      visualSlot: b.visualSlot
    })),
    direction: {
      genre: 'opinion',
      audience: input.audience,
      promise: input.promise,
      takeaway: input.takeaway,
      throughline: 'thesis',
      hookPayoff: [Math.min(2, input.beats.length)],
      presentationMode: input.presentationMode,
      basis: `${input.beats.length} 拍观点口播`
    }
  }, { sourced: false });

  const errors = draftReviewErrors(draftReview);
  if (errors.length > 0) {
    throw new Error(`观点口播稿件未通过确定性门禁：${errors.map(e => `${e.code}: ${e.message}`).join('；')}`);
  }

  const teleprompter = input.presentationMode === 'human-on-camera'
    ? buildTeleprompterCueSheet(input.beats)
    : undefined;

  let presenterVideoSrc = input.presenterVideoSrc;
  let audioPath = input.audioPath;
  let roughCutPlan: RoughCutPlan | undefined;
  let roughCutVideoPath: string | undefined;
  let effectiveDuration = input.duration;

  if (input.presentationMode === 'human-on-camera' && input.rawTalkingHead) {
    roughCutPlan = buildTalkingHeadRoughCutPlan(
      input.rawTalkingHead.transcript,
      input.rawTalkingHead.sourceDuration,
      { maxGapSeconds: input.rawTalkingHead.maxGapSeconds ?? 0.35 }
    );
    const roughCutDir = join(input.outDir, 'rough-cut');
    roughCutVideoPath = join(roughCutDir, 'talking-head-clean.mp4');
    await executeTalkingHeadRoughCut({
      sourcePath: input.rawTalkingHead.sourcePath,
      outputPath: roughCutVideoPath,
      workdir: roughCutDir,
      keptRanges: roughCutPlan.keptRanges,
      frameAccurate: input.rawTalkingHead.frameAccurate ?? true,
      signal: input.signal
    });
    presenterVideoSrc = roughCutVideoPath;
    if (!audioPath) {
      audioPath = roughCutVideoPath;
    }
    if (!effectiveDuration) {
      effectiveDuration = roughCutPlan.keptDuration;
    }
  }

  const brollAssets: BrollAssetRecord[] = [];
  let resolvedBeats = input.beats;
  if (input.autoFetchBroll) {
    const brollDir = join(input.outDir, 'broll-assets');
    const usedUrls = new Set<string>();
    const primaryAspect = input.aspectRatios?.[0] ?? '9:16';
    const brollOrientation = primaryAspect === '16:9' ? 'landscape' : 'any';
    const motions: Array<'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right'> = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'];
    let clipCounter = 0;
    resolvedBeats = [];
    for (const beat of input.beats) {
      if (beat.brollClips?.length || !beat.brollQueries?.length) {
        resolvedBeats.push(beat);
        continue;
      }
      const clips: MotionBrollClip[] = [];
      for (const query of beat.brollQueries) {
        const fetched = await fetchBrollAssetsForQuery(query, {
          outDir: brollDir,
          limit: 1,
          orientation: brollOrientation,
          excludeUrls: usedUrls
        });
        for (const asset of fetched) {
          brollAssets.push(asset);
          clips.push({
            id: asset.id,
            kind: asset.kind,
            src: asset.localPath,
            motion: motions[clipCounter % motions.length],
            credit: asset.author ? `${asset.author} (${asset.license})` : asset.license
          });
          clipCounter += 1;
        }
      }
      resolvedBeats.push(clips.length ? { ...beat, brollClips: clips } : beat);
    }
    if (brollAssets.length) {
      await writeFile(join(brollDir, 'broll-manifest.json'), JSON.stringify(brollAssets, null, 2), 'utf8');
    }
  }

  const spec = buildOpinionFilmSpec({
    title: input.title,
    presentationMode: input.presentationMode,
    themeId: input.themeId,
    beats: resolvedBeats,
    duration: effectiveDuration,
    presenterVideoSrc,
    presenterImageDataUrl: input.presenterImageDataUrl
  });

  const shapes: MotionAspectRatio[] = input.aspectRatios?.length ? input.aspectRatios : ['9:16'];
  const renderReport = await renderDualAspectFilm({
    spec,
    outDir: input.outDir,
    shapes,
    language: 'zh',
    audioPath,
    renderMp4: input.renderMp4 ?? true,
    signal: input.signal
  });

  const soundReports: Partial<Record<MotionAspectRatio, SoundDesignReport>> = {};
  if ((input.renderMp4 ?? true) && audioPath) {
    const soundChapters = spec.shots.map(shot => ({
      start: shot.start,
      end: shot.end,
      items: shot.kind === 'kinetic_quote' || shot.kind === 'metric_punch' || shot.kind === 'presenter_pip'
        ? [{ at: 0.15 }]
        : undefined
    }));
    const run = async (binary: string, args: string[], timeout: number) =>
      runControlledProcess(binary, args, { timeout, signal: input.signal });

    for (const shape of shapes) {
      const mp4 = renderReport.shapes[shape]?.mp4Path;
      if (!mp4) continue;
      const soundDir = join(input.outDir, `sound-${shape.replace(':', 'x')}`);
      await mkdir(soundDir, { recursive: true });
      soundReports[shape] = await applySoundDesign({
        video: mp4,
        workdir: soundDir,
        duration: spec.duration,
        chapters: soundChapters,
        themeId: spec.themeId,
        option: input.soundDesign,
        run
      });
    }
  }

  return {
    presentationMode: input.presentationMode,
    draftReview,
    teleprompter,
    roughCutPlan,
    roughCutVideoPath,
    ...(brollAssets.length ? { brollAssets } : {}),
    renderReport,
    soundReports
  };
}
