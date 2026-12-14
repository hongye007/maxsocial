/**
 * Pure-MIT deterministic HTML/CSS/JS motion scene kit.
 *
 * - Natively consumes MaxSocial's WCAG-validated FilmTheme presets (paper-studio, night-keynote, etc.)
 * - Supports timeline-locked <video> footage layers (mediaVideoSrc) alongside images/SVGs
 * - Measured easing curves, optional editorial HUD, containerized 3D tilt & focus highlights
 * - Light/dark theme-aware caption styling respecting 9:16 mobile safe zones
 * - Built-in ?debug=1 scrub bar and ?clean=1 deterministic headless render mode
 * - Zero Math.random() / Date.now() / setInterval — every pixel is a pure function of t.
 */
import { builtinFilmThemes, type FilmTheme } from '@maxsocial/shared';

export type MotionAspectRatio = '16:9' | '9:16';

export interface MotionCaptionCue {
  start: number;
  end: number;
  text: string;
  secondary?: string;
  highlight?: string;
}

export interface MotionFocusBox {
  left: number;   // 0..1
  top: number;    // 0..1
  width: number;  // 0..1
  height: number; // 0..1
  label?: string;
}

export interface MotionBrollClip {
  id: string;
  kind: 'image' | 'video';
  /** Relative path, file:// URL, or data: URL for the real image/video clip. */
  src: string;
  /** Optional source trim offset (seconds) for video clips. */
  videoOffset?: number;
  /** Ken Burns camera motion style for image clips or subtle push for videos. */
  motion?: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
  /** Optional source attribution shown subtly when needed. */
  credit?: string;
}

export interface MotionShotSpec {
  id: string;
  start: number;
  end: number;
  kind: 'chapter_card' | 'stage_card' | 'metric_punch' | 'kinetic_quote' | 'presenter_full' | 'presenter_pip' | 'broll_montage';
  stepNumber?: string;
  title: string;
  subtitle?: string;
  badge?: string;
  /** Optional bullet points for kinetic_quote / opinion cards. */
  bullets?: string[];
  /** Optional before/after contrast block for opinion reversals. */
  contrast?: { beforeLabel: string; beforeText: string; afterLabel: string; afterText: string };
  /** Optional floating callout tag for presenter shots (placed in top safe zone away from face). */
  callout?: string;
  /** Real B-roll footage/photography clips cut sequentially inside a broll_montage shot. */
  brollClips?: MotionBrollClip[];
  /** Optional source offset (seconds) when multiple presenter shots share one continuous video clip. */
  mediaVideoOffset?: number;
  mediaDataUrl?: string;
  /** Relative or file:// URL to a recorded demo or presenter MP4 clip, locked to the shot's local timeline. */
  mediaVideoSrc?: string;
  /** Optional aspect ratio for media frame (e.g. '16 / 9', '4 / 5', '9 / 14'). */
  mediaAspect?: string;
  focus?: MotionFocusBox;
  tiltDeg?: number;
  pushScale?: number;
  /** Optional starting scale for presenter jump-cut concealment (e.g. 1.00 vs 1.07). */
  startScale?: number;
}

export interface PresenterLayerSpec {
  mode: 'none' | 'cartoon-ip' | 'digital-human';
  name?: string;
  position?: 'bottom-left' | 'bottom-right';
  /** Optional multi-frame custom IP artwork (like Xilo / 周惊蛰); if omitted, renders built-in expressive animated SVG mascot. */
  frames?: { idle: string; talk: string; blink?: string; emphasize?: string };
  /** Optional digital human video URL for mode === 'digital-human'. */
  videoSrc?: string;
}

export interface MotionStepTab {
  code: string;
  label: string;
}

export interface MotionFilmSpec {
  title: string;
  aspectRatio: MotionAspectRatio;
  fps?: number;
  duration: number;
  /** Built-in MaxSocial FilmTheme id (e.g. 'paper-studio', 'night-keynote', 'warm-editorial', 'financial-brief'). */
  themeId?: string;
  /** Or pass a custom validated FilmTheme directly. */
  theme?: FilmTheme;
  palette?: {
    bg?: string;
    surface?: string;
    accent?: string;
    text?: string;
    muted?: string;
  };
  showHud?: boolean;
  /** Optional top breadcrumb step tabs (e.g. [{ code: '01', label: '想' }, { code: '02', label: '听' }]). */
  stepTabs?: MotionStepTab[];
  /** Unified pluggable presenter layer: pure faceless ('none'), animated multi-frame virtual IP ('cartoon-ip'), or digital human PiP ('digital-human'). */
  presenterLayer?: PresenterLayerSpec;
  shots: MotionShotSpec[];
  captions?: MotionCaptionCue[];
}

/** Measured motion-designer cubic-bezier presets (no linear slop). */
export const measuredEasings = {
  snapSettle: 'cubic-bezier(0.22, 1, 0.36, 1)',
  softLand: 'cubic-bezier(0.16, 1, 0.3, 1)',
  punchIn: 'cubic-bezier(0.34, 1.35, 0.64, 1)',
  editorialOut: 'cubic-bezier(0.19, 1, 0.22, 1)',
  crispCut: 'cubic-bezier(0.4, 0, 0.2, 1)'
} as const;

export function resolveDimensions(aspectRatio: MotionAspectRatio): { width: number; height: number } {
  return aspectRatio === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}

export function resolveFilmTheme(spec: Pick<MotionFilmSpec, 'themeId' | 'theme'>): FilmTheme {
  if (spec.theme) return spec.theme;
  const id = spec.themeId ?? 'paper-studio';
  return (builtinFilmThemes.find(t => t.id === id) ?? builtinFilmThemes[0]!) as FilmTheme;
}

function isLightHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/<\//gu, '<\\/');
}

/**
 * Generates a self-contained, zero-build, deterministic HTML motion film styled by a MaxSocial FilmTheme.
 * Exposes `window.MAXSOCIAL_PLAYER = { width, height, fps, duration, ready, seek(t) }`.
 */
export function buildMotionHtmlDocument(spec: MotionFilmSpec): string {
  const { width, height } = resolveDimensions(spec.aspectRatio);
  const fps = spec.fps ?? 30;
  const isVertical = spec.aspectRatio === '9:16';
  const theme = resolveFilmTheme(spec);

  const colors = {
    ground: spec.palette?.bg ?? theme.color.ground,
    paper: spec.palette?.surface ?? theme.color.paper,
    ink: spec.palette?.text ?? theme.color.ink,
    muted: spec.palette?.muted ?? theme.color.muted,
    line: theme.color.line,
    accent: spec.palette?.accent ?? theme.color.accent,
    accentSoft: theme.color.accentSoft,
    onAccent: theme.color.onAccent,
    caption: theme.color.caption,
    captionInk: theme.color.captionInk
  };
  const light = isLightHex(colors.ground);
  const showHud = spec.showHud ?? true;

  const backdropCss = theme.backdrop === 'grid'
    ? `background-color: var(--ground); background-image: linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px); background-size: 48px 48px;`
    : theme.backdrop === 'spotlight'
      ? `background: radial-gradient(110% 85% at 50% 15%, var(--accent-soft) 0%, var(--ground) 68%);`
      : theme.backdrop === 'dots'
        ? `background-color: var(--ground); background-image: radial-gradient(var(--line) 1.5px, transparent 1.5px); background-size: 28px 28px;`
        : theme.backdrop === 'grain'
          ? `background: radial-gradient(120% 90% at 50% 10%, var(--paper) 0%, var(--ground) 100%);`
          : `background-color: var(--ground);`;

  const videoSlotsHtml = [
    ...(spec.presenterLayer?.mode === 'digital-human' && spec.presenterLayer.videoSrc
      ? [`<video id="presenter-dh-video" src="${escapeHtml(spec.presenterLayer.videoSrc)}" muted playsinline preload="metadata" style="display:none;width:100%;height:100%;object-fit:cover;"></video>`]
      : []),
    ...spec.shots
      .filter(s => Boolean(s.mediaVideoSrc))
      .map(s => `<video id="vid-${escapeHtml(s.id)}" src="${escapeHtml(s.mediaVideoSrc!)}" muted playsinline preload="metadata" style="display:none;width:100%;height:100%;object-fit:cover;"></video>`),
    ...spec.shots.flatMap(s =>
      (s.brollClips ?? [])
        .filter(c => c.kind === 'video')
        .map(c => `<video id="broll-vid-${escapeHtml(s.id)}-${escapeHtml(c.id)}" src="${escapeHtml(c.src)}" muted playsinline preload="metadata" style="display:none;width:100%;height:100%;object-fit:cover;"></video>`)
    )
  ].join('\n  ');

  const runtimeData = {
    width,
    height,
    fps,
    duration: spec.duration,
    isVertical,
    showHud,
    stepTabs: spec.stepTabs ?? null,
    presenterLayer: spec.presenterLayer ?? { mode: 'none' as const },
    title: spec.title,
    themeName: theme.name,
    shots: spec.shots,
    captions: spec.captions ?? []
  };

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(spec.title)}</title>
<style>
  :root {
    --ground: ${colors.ground};
    --paper: ${colors.paper};
    --ink: ${colors.ink};
    --muted: ${colors.muted};
    --line: ${colors.line};
    --accent: ${colors.accent};
    --accent-soft: ${colors.accentSoft};
    --on-accent: ${colors.onAccent};
    --caption-bg: ${colors.caption};
    --caption-ink: ${colors.captionInk};
    --card-radius: ${Math.max(8, theme.radius.card)}px;
    --ease-snap: ${measuredEasings.snapSettle};
    --text-heading: ${isVertical ? '44px' : '38px'};
    --text-body: ${isVertical ? '28px' : '22px'};
    --text-sm: ${isVertical ? '22px' : '17px'};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: ${light ? '#E7E5DF' : '#050608'};
    font-family: ${theme.font.body};
    color: var(--ink);
    display: flex; align-items: center; justify-content: center;
  }
  #stage {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    ${backdropCss}
    overflow: hidden;
    transform-origin: center center;
  }
  .hud {
    position: absolute; inset: ${isVertical ? '106px 44px auto 44px' : '28px 48px auto 48px'};
    display: flex; align-items: center; justify-content: space-between;
    font-size: ${isVertical ? '22px' : '17px'}; letter-spacing: 0.04em;
    color: var(--muted); z-index: 30; pointer-events: none;
    padding: 10px 18px; border-radius: 999px;
    background: ${light ? 'rgba(255,255,255,0.88)' : 'rgba(15,17,21,0.78)'};
    border: 1px solid var(--line);
  }
  .hud-title { font-weight: 700; color: var(--ink); }
  .hud-steps { display: flex; gap: 7px; align-items: center; }
  .hud-step { width: ${isVertical ? '26px' : '32px'}; height: 5px; border-radius: 99px; background: var(--line); }
  .hud-step.active { background: var(--accent); }
  .hud-tc { font-variant-numeric: tabular-nums; font-weight: 600; letter-spacing: -0.01em; }
  .scene-layer {
    position: absolute; inset: 0;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: ${isVertical ? '205px 52px 350px 52px' : '96px 110px 158px 110px'};
    perspective: 1400px;
  }
  .chapter-card {
    position: absolute; inset: 0;
    background: var(--ground); color: var(--ink);
    display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 28px;
    padding: ${isVertical ? '180px 72px 360px 72px' : '110px 120px 160px 120px'};
    overflow: hidden;
  }
  .chapter-card::before {
    content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 16px; background: var(--accent);
  }
  .chapter-kicker {
    display: inline-flex; align-items: center; gap: 14px;
    font-size: ${isVertical ? '26px' : '22px'}; font-weight: 800; letter-spacing: 0.14em;
    color: var(--accent); text-transform: uppercase;
  }
  .chapter-kicker-line { width: 52px; height: 4px; background: var(--accent); display: inline-block; }
  .chapter-num-bg {
    position: absolute; right: -24px; top: ${isVertical ? '140px' : '40px'};
    font-family: ${theme.font.display}; font-size: ${isVertical ? '380px' : '300px'};
    font-weight: 900; line-height: 0.85; letter-spacing: -0.06em;
    color: var(--accent); opacity: ${light ? '0.10' : '0.13'}; pointer-events: none;
  }
  .chapter-title {
    position: relative; z-index: 2;
    font-family: ${theme.font.display}; font-size: ${isVertical ? '96px' : '78px'};
    font-weight: 900; line-height: 1.12; letter-spacing: -0.03em; text-align: left; color: var(--ink);
  }
  .chapter-rule { width: 140px; height: 10px; background: var(--accent); position: relative; z-index: 2; }
  .chapter-sub {
    position: relative; z-index: 2;
    font-size: ${isVertical ? '36px' : '28px'}; color: var(--muted); font-weight: 600; line-height: 1.4; text-align: left;
  }
  .stage-card {
    width: 100%; max-width: ${isVertical ? '960px' : '1360px'};
    background: var(--paper);
    border: 1.5px solid var(--line);
    border-radius: var(--card-radius);
    padding: ${isVertical ? '34px' : '32px 38px'};
    box-shadow: ${light ? '0 22px 54px rgba(21,21,21,0.09)' : '0 28px 72px rgba(0,0,0,0.55)'};
    transform-style: preserve-3d;
    position: relative; overflow: hidden;
  }
  .stage-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .stage-badge {
    display: inline-block; padding: 5px 13px; border-radius: 999px;
    background: var(--accent-soft); color: var(--accent);
    font-size: ${isVertical ? '22px' : '17px'}; font-weight: 700; margin-bottom: 12px;
  }
  .stage-title { font-family: ${theme.font.display}; font-size: ${isVertical ? '48px' : '40px'}; font-weight: 800; line-height: 1.18; letter-spacing: -0.02em; color: var(--ink); }
  .stage-sub { font-size: ${isVertical ? '26px' : '21px'}; color: var(--muted); margin-top: 8px; line-height: 1.4; }
  .stage-media-wrap {
    margin-top: 22px; position: relative; border-radius: ${Math.max(8, theme.radius.small + 6)}px; overflow: hidden;
    border: 1.5px solid var(--line); background: ${light ? '#FAFAF8' : '#090b10'};
    width: 100%; max-height: ${isVertical ? '920px' : '540px'};
    display: flex; align-items: center; justify-content: center;
  }
  .stage-media-wrap img, .stage-media-wrap video {
    width: 100%; height: 100%; object-fit: contain; display: block; transform-origin: center center;
  }
  .focus-ring {
    position: absolute; border: 3px solid var(--accent); border-radius: 10px;
    box-shadow: 0 0 0 9999px ${light ? 'rgba(21,21,21,0.16)' : 'rgba(0,0,0,0.42)'};
    pointer-events: none;
  }
  .focus-label {
    position: absolute; top: -36px; left: 0;
    background: var(--accent); color: var(--on-accent);
    font-size: 17px; font-weight: 700; padding: 4px 12px; border-radius: 6px; white-space: nowrap;
  }
  .metric-punch {
    width: 100%; max-width: ${isVertical ? '960px' : '1320px'};
    padding: ${isVertical ? '0 32px' : '0 64px'};
    display: flex; flex-direction: column; align-items: flex-start; gap: 28px;
  }
  .metric-val {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '248px' : '196px'};
    font-weight: 900; color: var(--accent); letter-spacing: -0.055em; line-height: 0.92;
  }
  .metric-rule { width: 100%; height: 2px; background: var(--line); position: relative; }
  .metric-rule::after { content: ''; position: absolute; left: 0; top: -2px; width: 160px; height: 6px; background: var(--accent); }
  .metric-label {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '52px' : '42px'};
    font-weight: 800; color: var(--ink); line-height: 1.28; letter-spacing: -0.02em;
  }
  .kinetic-quote {
    width: 100%; max-width: ${isVertical ? '960px' : '1360px'};
    padding: ${isVertical ? '0 24px' : '0 48px'};
    display: flex; flex-direction: column; gap: 34px;
  }
  .kq-kicker {
    display: flex; align-items: center; gap: 16px;
    font-size: ${isVertical ? '24px' : '20px'}; font-weight: 800; letter-spacing: 0.12em;
    color: var(--accent); padding-bottom: 18px; border-bottom: 1.5px solid var(--line);
  }
  .kq-kicker-dot { width: 10px; height: 10px; background: var(--accent); display: inline-block; }
  .kq-title {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '88px' : '68px'};
    font-weight: 900; line-height: 1.12; letter-spacing: -0.03em; color: var(--ink);
  }
  .kq-accent-bar { width: 120px; height: 8px; background: var(--accent); }
  .kq-sub { font-size: ${isVertical ? '36px' : '26px'}; color: var(--muted); line-height: 1.45; font-weight: 500; }
  .kq-bullets { display: flex; flex-direction: column; border-top: 2px solid var(--line); margin-top: 8px; }
  .kq-bullet {
    display: flex; align-items: baseline; gap: 22px;
    padding: 28px 0; border-bottom: 1.5px solid var(--line);
    font-size: ${isVertical ? '38px' : '28px'}; font-weight: 700; line-height: 1.38; color: var(--ink);
  }
  .kq-bullet-num {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '34px' : '26px'};
    font-weight: 900; color: var(--accent); flex-shrink: 0; font-variant-numeric: tabular-nums;
  }
  .kq-contrast { display: flex; flex-direction: column; gap: 24px; margin-top: 6px; }
  .kq-box { padding: 28px 32px; border-left: 8px solid var(--line); }
  .kq-box.before {
    background: ${light ? 'rgba(21,21,21,0.035)' : 'rgba(255,255,255,0.04)'};
    border-left-color: var(--muted);
  }
  .kq-box.after {
    background: var(--accent-soft);
    border-left-color: var(--accent);
  }
  .kq-box-label {
    font-size: 22px; font-weight: 800; letter-spacing: 0.1em; color: var(--muted); margin-bottom: 10px;
  }
  .kq-box.after .kq-box-label { color: var(--accent); }
  .kq-box.before .kq-box-text { text-decoration: line-through; text-decoration-thickness: 2px; opacity: 0.72; }
  .kq-box-text { font-size: ${isVertical ? '38px' : '28px'}; font-weight: 800; line-height: 1.34; color: var(--ink); }
  .presenter-full { position: absolute; inset: 0; overflow: hidden; background: #090b10; }
  .presenter-full img, .presenter-full video {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform-origin: 50% 30%;
  }
  .presenter-vignette {
    position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(180deg, rgba(6,8,12,0.68) 0%, rgba(6,8,12,0.18) 20%, rgba(6,8,12,0.0) 36%, rgba(6,8,12,0.0) 58%, rgba(6,8,12,0.55) 78%, rgba(6,8,12,0.88) 100%);
  }
  .presenter-callout {
    position: absolute; top: ${isVertical ? '148px' : '72px'}; left: ${isVertical ? '64px' : '72px'}; right: ${isVertical ? '64px' : '72px'};
    z-index: 12; display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
  }
  .presenter-callout-badge {
    display: inline-flex; align-items: center; gap: 10px;
    font-size: 22px; font-weight: 800; letter-spacing: 0.12em; color: var(--accent);
    text-shadow: 0 2px 14px rgba(0,0,0,0.85);
  }
  .presenter-callout-badge::before { content: ''; width: 28px; height: 4px; background: var(--accent); display: inline-block; }
  .presenter-callout-text {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '54px' : '42px'};
    font-weight: 900; line-height: 1.18; letter-spacing: -0.02em; color: #FFFFFF;
    text-shadow: 0 4px 24px rgba(0,0,0,0.82), 0 1px 4px rgba(0,0,0,0.9);
  }
  .presenter-split {
    position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--ground);
  }
  .presenter-split-media {
    position: relative; width: 100%; height: ${isVertical ? '42%' : '48%'};
    overflow: hidden; background: #090b10; flex-shrink: 0;
    border-bottom: 5px solid var(--accent);
  }
  .presenter-split-media img, .presenter-split-media video {
    width: 100%; height: 100%; object-fit: cover; object-position: 50% 24%; display: block;
  }
  .presenter-split-panel {
    flex: 1; padding: ${isVertical ? '52px 64px 360px 64px' : '40px 84px 150px 84px'};
    display: flex; flex-direction: column; justify-content: center; gap: 26px;
  }
  .broll-stage {
    position: absolute; inset: 0; overflow: hidden; background: #08090C;
  }
  .broll-media-layer {
    position: absolute; inset: 0; overflow: hidden;
  }
  .broll-media-layer img, .broll-media-layer video {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    filter: contrast(1.07) saturate(0.92) brightness(0.82);
    transform-origin: center center;
  }
  .broll-grade {
    position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(180deg, rgba(6,8,12,0.72) 0%, rgba(6,8,12,0.22) 26%, rgba(6,8,12,0.16) 54%, rgba(6,8,12,0.68) 78%, rgba(6,8,12,0.92) 100%);
  }
  .broll-overlay {
    position: absolute; left: ${isVertical ? '64px' : '96px'}; right: ${isVertical ? '64px' : '96px'};
    top: ${isVertical ? '170px' : '92px'};
    z-index: 12; display: flex; flex-direction: column; align-items: flex-start; gap: 18px;
  }
  .broll-kicker {
    display: inline-flex; align-items: center; gap: 12px;
    font-size: ${isVertical ? '24px' : '20px'}; font-weight: 800; letter-spacing: 0.14em;
    color: var(--accent); text-shadow: 0 2px 14px rgba(0,0,0,0.9);
  }
  .broll-kicker::before { content: ''; width: 32px; height: 4px; background: var(--accent); display: inline-block; }
  .broll-headline {
    font-family: ${theme.font.display}; font-size: ${isVertical ? '76px' : '62px'};
    font-weight: 900; line-height: 1.14; letter-spacing: -0.025em; color: #FFFFFF;
    text-shadow: 0 6px 28px rgba(0,0,0,0.88), 0 2px 6px rgba(0,0,0,0.95);
  }
  .broll-rule { width: 108px; height: 7px; background: var(--accent); box-shadow: 0 2px 12px rgba(0,0,0,0.5); }
  .broll-sub {
    font-size: ${isVertical ? '32px' : '24px'}; font-weight: 600; line-height: 1.4; color: rgba(255,255,255,0.88);
    text-shadow: 0 2px 16px rgba(0,0,0,0.92);
  }
  .broll-contrast {
    position: absolute; left: ${isVertical ? '64px' : '96px'}; right: ${isVertical ? '64px' : '96px'};
    bottom: ${isVertical ? '450px' : '150px'};
    display: flex; flex-direction: column; gap: 16px; z-index: 12;
  }
  .broll-contrast-row {
    padding: 20px 26px; border-left: 7px solid var(--muted);
    background: rgba(10,12,16,0.74); backdrop-filter: blur(8px);
  }
  .broll-contrast-row.after { border-left-color: var(--accent); background: rgba(14,16,20,0.86); }
  .broll-contrast-label { font-size: 20px; font-weight: 800; letter-spacing: 0.1em; color: rgba(255,255,255,0.62); margin-bottom: 6px; }
  .broll-contrast-row.after .broll-contrast-label { color: var(--accent); }
  .broll-contrast-text { font-size: ${isVertical ? '34px' : '26px'}; font-weight: 800; color: #FFFFFF; line-height: 1.3; }
  .broll-contrast-row.before .broll-contrast-text { text-decoration: line-through; opacity: 0.72; }
  .caption-box {
    position: absolute; left: ${isVertical ? '60px' : '120px'}; right: ${isVertical ? '60px' : '120px'};
    bottom: ${isVertical ? '300px' : '44px'};
    display: flex; justify-content: center; z-index: 25; pointer-events: none;
  }
  .caption-pill {
    display: inline-block; text-align: center; max-width: ${isVertical ? '880px' : '1320px'};
    padding: 8px 18px;
    color: var(--ink);
  }
  .caption-pill.on-video {
    color: #FFFFFF;
    text-shadow: 0 3px 18px rgba(0,0,0,0.95), 0 1px 4px rgba(0,0,0,0.95);
  }
  .caption-main { font-family: ${theme.font.display}; font-size: ${isVertical ? '48px' : '36px'}; font-weight: 900; line-height: 1.3; letter-spacing: -0.01em; }
  .caption-main mark {
    background: transparent; color: var(--accent);
    box-shadow: inset 0 -10px 0 ${light ? 'rgba(221,74,18,0.18)' : 'rgba(255,210,10,0.22)'};
    padding: 0 4px;
  }
  .caption-pill.on-video .caption-main mark {
    background: var(--accent); color: var(--on-accent);
    box-shadow: none; padding: 2px 10px; border-radius: 6px; text-shadow: none;
  }
  .caption-sub { font-size: ${isVertical ? '24px' : '20px'}; color: var(--muted); margin-top: 8px; font-weight: 600; }
  #video-pool { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
  .hud-tabs { display: flex; align-items: center; gap: 8px; }
  .hud-tab {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 5px 12px; border-radius: 999px; font-size: ${isVertical ? '18px' : '15px'}; font-weight: 800;
    background: ${light ? 'rgba(20,20,19,0.06)' : 'rgba(255,255,255,0.08)'};
    color: var(--muted); border: 1px solid var(--line);
  }
  .hud-tab.active {
    background: var(--accent); color: var(--on-accent); border-color: var(--accent);
    box-shadow: 0 4px 14px rgba(0,0,0,0.16);
  }
  .hud-tab.done { color: var(--ink); border-color: var(--accent); }
  .hud-progress-rail {
    position: absolute; left: 0; right: 0; top: 0; height: 5px;
    background: ${light ? 'rgba(20,20,19,0.08)' : 'rgba(255,255,255,0.1)'}; z-index: 35;
  }
  .hud-progress-fill { height: 100%; background: var(--accent); width: 0%; }
  .presenter-layer {
    position: absolute; z-index: 28; pointer-events: none;
    bottom: ${isVertical ? '485px' : '115px'};
    display: none; flex-direction: column; align-items: center; gap: 8px;
  }
  .presenter-layer.pos-left { left: ${isVertical ? '44px' : '48px'}; }
  .presenter-layer.pos-right { right: ${isVertical ? '44px' : '48px'}; }
  .presenter-ip-wrap {
    width: ${isVertical ? '196px' : '180px'}; height: ${isVertical ? '196px' : '180px'};
    border-radius: 28px; position: relative;
    background: ${light ? 'rgba(255,253,248,0.92)' : 'rgba(18,22,30,0.9)'};
    border: 2.5px solid var(--accent);
    box-shadow: 0 18px 42px rgba(0,0,0,0.22);
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .presenter-ip-wrap img { width: 100%; height: 100%; object-fit: cover; }
  .presenter-dh-wrap {
    width: ${isVertical ? '210px' : '196px'}; height: ${isVertical ? '210px' : '196px'};
    border-radius: 999px; overflow: hidden;
    border: 4px solid var(--accent); box-shadow: 0 18px 44px rgba(0,0,0,0.34);
    background: #0B0D12;
  }
  .presenter-name-tag {
    padding: 4px 14px; border-radius: 999px; font-size: ${isVertical ? '18px' : '15px'}; font-weight: 850;
    background: var(--ink); color: var(--ground); letter-spacing: 0.04em;
    box-shadow: 0 6px 16px rgba(0,0,0,0.18);
  }
  #debug-bar {
    position: fixed; left: 16px; right: 16px; bottom: 16px; z-index: 100;
    background: rgba(21,21,21,0.92); border: 1px solid rgba(255,255,255,0.18);
    border-radius: 12px; padding: 10px 14px; display: none; gap: 12px; align-items: center;
    color: #fff; font: 13px ui-monospace, monospace;
  }
  #debug-bar input[type=range] { flex: 1; }
  #debug-bar button { background: var(--accent); color: var(--on-accent); border: 0; border-radius: 6px; padding: 4px 10px; font-weight: 700; cursor: pointer; }
</style>
</head>
<body>
<div id="stage">
  <div class="hud-progress-rail"><div id="hud-progress-fill" class="hud-progress-fill"></div></div>
  <div id="hud" class="hud"></div>
  <div id="scene" class="scene-layer"></div>
  <div id="presenter-layer" class="presenter-layer"></div>
  <div id="caption" class="caption-box"></div>
  <div id="video-pool">
  ${videoSlotsHtml}
  </div>
</div>
<div id="debug-bar">
  <button id="dbg-toggle" type="button">Pause</button>
  <input id="dbg-scrub" type="range" min="0" max="${spec.duration}" step="0.01" value="0" />
  <span id="dbg-time">0.00 / ${spec.duration.toFixed(2)}s</span>
</div>
<script>
(() => {
  const DATA = ${safeJsonForScript(runtimeData)};
  const stage = document.getElementById('stage');
  const hudEl = document.getElementById('hud');
  const hudFillEl = document.getElementById('hud-progress-fill');
  const sceneEl = document.getElementById('scene');
  const presenterEl = document.getElementById('presenter-layer');
  const captionEl = document.getElementById('caption');
  const videoPool = document.getElementById('video-pool');
  const params = new URLSearchParams(location.search);
  const isClean = params.get('clean') === '1';
  const isDebug = params.get('debug') === '1' && !isClean;

  function fitStage() {
    if (isClean) { stage.style.transform = 'none'; return; }
    const scale = Math.min(window.innerWidth / DATA.width, window.innerHeight / DATA.height);
    stage.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }
  window.addEventListener('resize', fitStage);
  fitStage();

  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
  const fmtTc = (t) => {
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(Math.floor(t % 60)).padStart(2, '0');
    const ff = String(Math.floor((t % 1) * DATA.fps)).padStart(2, '0');
    return 'TC ' + mm + ':' + ss + ':' + ff;
  };
  const esc = (s) => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  let mountedShotId = null;

  async function syncVideoToTime(videoEl, localSec) {
    if (!videoEl) return;
    if (videoEl.readyState < 1) {
      await new Promise((resolve) => {
        const done = () => { videoEl.removeEventListener('loadedmetadata', done); resolve(); };
        videoEl.addEventListener('loadedmetadata', done, { once: true });
        videoEl.load();
      });
    }
    const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 60;
    const target = Math.max(0, Math.min(dur - 0.04, localSec));
    if (Math.abs(videoEl.currentTime - target) > 0.015) {
      await new Promise((resolve) => {
        const done = () => { videoEl.removeEventListener('seeked', done); resolve(); };
        videoEl.addEventListener('seeked', done, { once: true });
        videoEl.currentTime = target;
      });
    }
  }

  function returnActiveVideosToPool() {
    sceneEl.querySelectorAll('video').forEach((v) => {
      v.style.display = 'none';
      videoPool.appendChild(v);
    });
  }

  async function renderAt(tRaw) {
    const t = Math.max(0, Math.min(DATA.duration, Number(tRaw) || 0));
    const idx = DATA.shots.findIndex((s) => t >= s.start && t < s.end);
    const activeIdx = idx >= 0 ? idx : Math.max(0, DATA.shots.length - 1);
    const shot = DATA.shots[activeIdx];

    if (hudFillEl) {
      hudFillEl.style.width = ((t / Math.max(0.1, DATA.duration)) * 100).toFixed(2) + '%';
    }
    if (DATA.showHud && shot) {
      hudEl.style.display = shot.kind === 'chapter_card' ? 'none' : 'flex';
      if (DATA.stepTabs && DATA.stepTabs.length) {
        const tabsHtml = DATA.stepTabs.map((tab, i) => {
          const cls = i === activeIdx ? 'hud-tab active' : (i < activeIdx ? 'hud-tab done' : 'hud-tab');
          return '<span class="' + cls + '"><span>' + esc(tab.code) + '</span><span>' + esc(tab.label) + '</span></span>';
        }).join('');
        hudEl.innerHTML = '<span class="hud-title">' + esc(DATA.title) + '</span><div class="hud-tabs">' + tabsHtml + '</div>';
      } else {
        const stepsHtml = DATA.shots.map((_, i) => '<span class="hud-step' + (i <= activeIdx ? ' active' : '') + '"></span>').join('');
        hudEl.innerHTML = '<span class="hud-title">' + esc(DATA.title) + (shot.stepNumber ? ' // ' + esc(shot.stepNumber) : '') + '</span>' +
          '<div class="hud-steps">' + stepsHtml + '</div>' +
          '<span class="hud-tc">' + fmtTc(t) + '</span>';
      }
    } else {
      hudEl.style.display = 'none';
    }

    if (shot) {
      const local = Math.max(0, t - shot.start);
      const len = Math.max(0.1, shot.end - shot.start);
      const enter = easeOutCubic(local / Math.min(0.42, len * 0.35));
      const progress = clamp01(local / len);

      if (shot.kind === 'chapter_card') {
        if (mountedShotId !== shot.id) { returnActiveVideosToPool(); mountedShotId = shot.id; }
        const y = (1 - enter) * 34;
        const ruleScale = Math.min(1, enter * 1.15);
        sceneEl.innerHTML = '<div class="chapter-card" style="opacity:' + enter.toFixed(3) + '">' +
          '<div class="chapter-num-bg">01</div>' +
          (shot.stepNumber ? '<div class="chapter-kicker"><span class="chapter-kicker-line"></span><span>' + esc(shot.stepNumber) + '</span></div>' : '') +
          '<div class="chapter-title" style="transform:translateY(' + (y * 0.7).toFixed(1) + 'px)">' + esc(shot.title) + '</div>' +
          '<div class="chapter-rule" style="transform-origin:left center;transform:scaleX(' + ruleScale.toFixed(3) + ')"></div>' +
          (shot.subtitle ? '<div class="chapter-sub">' + esc(shot.subtitle) + '</div>' : '') +
          '</div>';
      } else if (shot.kind === 'metric_punch') {
        if (mountedShotId !== shot.id) { returnActiveVideosToPool(); mountedShotId = shot.id; }
        const scale = 0.92 + 0.08 * enter + 0.02 * progress;
        sceneEl.innerHTML = '<div class="metric-punch" style="opacity:' + enter.toFixed(3) + ';transform:scale(' + scale.toFixed(3) + ');transform-origin:left center">' +
          '<div class="metric-val">' + esc(shot.title) + '</div>' +
          '<div class="metric-rule"></div>' +
          (shot.subtitle ? '<div class="metric-label">' + esc(shot.subtitle) + '</div>' : '') +
          '</div>';
      } else if (shot.kind === 'kinetic_quote') {
        if (mountedShotId !== shot.id) { returnActiveVideosToPool(); mountedShotId = shot.id; }
        const y = (1 - enter) * 28;
        const barScale = Math.min(1, enter * 1.15);
        const bulletsHtml = Array.isArray(shot.bullets) && shot.bullets.length
          ? '<div class="kq-bullets">' + shot.bullets.map((b, bi) => {
              const bEnter = easeOutCubic((local - bi * 0.22) / 0.35);
              const by = (1 - bEnter) * 16;
              return '<div class="kq-bullet" style="opacity:' + bEnter.toFixed(3) + ';transform:translateY(' + by.toFixed(1) + 'px)"><span class="kq-bullet-num">0' + (bi + 1) + '</span><span>' + esc(b) + '</span></div>';
            }).join('') + '</div>'
          : '';
        const contrastHtml = shot.contrast
          ? (() => {
              const cEnter = easeOutCubic((local - 0.28) / 0.38);
              return '<div class="kq-contrast">' +
                '<div class="kq-box before"><div class="kq-box-label">' + esc(shot.contrast.beforeLabel) + '</div><div class="kq-box-text">' + esc(shot.contrast.beforeText) + '</div></div>' +
                '<div class="kq-box after" style="opacity:' + cEnter.toFixed(3) + ';transform:translateY(' + ((1 - cEnter) * 16).toFixed(1) + 'px)"><div class="kq-box-label">' + esc(shot.contrast.afterLabel) + '</div><div class="kq-box-text">' + esc(shot.contrast.afterText) + '</div></div>' +
                '</div>';
            })()
          : '';
        sceneEl.innerHTML = '<div class="kinetic-quote" style="opacity:' + enter.toFixed(3) + ';transform:translateY(' + y.toFixed(1) + 'px)">' +
          (shot.badge ? '<div class="kq-kicker"><span class="kq-kicker-dot"></span><span>' + esc(shot.badge) + '</span></div>' : '') +
          '<div class="kq-title">' + esc(shot.title) + '</div>' +
          '<div class="kq-accent-bar" style="transform-origin:left center;transform:scaleX(' + barScale.toFixed(3) + ')"></div>' +
          (shot.subtitle ? '<div class="kq-sub">' + esc(shot.subtitle) + '</div>' : '') +
          contrastHtml +
          bulletsHtml +
          '</div>';
      } else if (shot.kind === 'presenter_full') {
        const baseScale = shot.startScale ?? 1.0;
        const endScale = shot.pushScale ?? (baseScale + 0.045);
        const curScale = baseScale + (endScale - baseScale) * easeOutCubic(progress);
        if (mountedShotId !== shot.id) {
          returnActiveVideosToPool();
          mountedShotId = shot.id;
          const calloutHtml = (shot.callout || shot.title)
            ? '<div class="presenter-callout" id="presenter-callout">' +
              (shot.badge ? '<div class="presenter-callout-badge">' + esc(shot.badge) + '</div>' : '') +
              '<div class="presenter-callout-text">' + esc(shot.callout || shot.title) + '</div>' +
              '</div>'
            : '';
          sceneEl.innerHTML = '<div class="presenter-full" id="presenter-full">' +
            (shot.mediaDataUrl ? '<img id="presenter-img" src="' + shot.mediaDataUrl + '" />' : '') +
            '<div class="presenter-vignette"></div>' +
            calloutHtml +
            '</div>';
          if (shot.mediaVideoSrc) {
            const vid = document.getElementById('vid-' + shot.id);
            const wrap = document.getElementById('presenter-full');
            if (vid && wrap) {
              vid.style.display = 'block';
              wrap.prepend(vid);
            }
          }
        }
        const pImg = document.getElementById('presenter-img');
        if (pImg) pImg.style.transform = 'scale(' + curScale.toFixed(3) + ')';
        const calloutEl = document.getElementById('presenter-callout');
        if (calloutEl) {
          const cIn = easeOutCubic((local - 0.1) / 0.34);
          calloutEl.style.opacity = cIn.toFixed(3);
          calloutEl.style.transform = 'translateY(' + ((1 - cIn) * 16).toFixed(1) + 'px)';
        }
        if (shot.mediaVideoSrc) {
          const vid = document.getElementById('vid-' + shot.id);
          if (vid) {
            vid.style.transform = 'scale(' + curScale.toFixed(3) + ')';
            await syncVideoToTime(vid, (shot.mediaVideoOffset ?? 0) + local);
          }
        }
      } else if (shot.kind === 'presenter_pip') {
        const y = (1 - enter) * 22;
        if (mountedShotId !== shot.id) {
          returnActiveVideosToPool();
          mountedShotId = shot.id;
          const bulletsHtml = Array.isArray(shot.bullets) && shot.bullets.length
            ? '<div class="kq-bullets">' + shot.bullets.map((b, bi) => '<div class="kq-bullet" style="padding:20px 0;font-size:' + (DATA.isVertical ? '34px' : '24px') + '"><span class="kq-bullet-num">0' + (bi + 1) + '</span><span>' + esc(b) + '</span></div>').join('') + '</div>'
            : '';
          const contrastHtml = shot.contrast
            ? '<div class="kq-contrast" style="gap:18px">' +
              '<div class="kq-box before" style="padding:20px 26px"><div class="kq-box-label">' + esc(shot.contrast.beforeLabel) + '</div><div class="kq-box-text" style="font-size:' + (DATA.isVertical ? '34px' : '24px') + '">' + esc(shot.contrast.beforeText) + '</div></div>' +
              '<div class="kq-box after" style="padding:20px 26px"><div class="kq-box-label">' + esc(shot.contrast.afterLabel) + '</div><div class="kq-box-text" style="font-size:' + (DATA.isVertical ? '34px' : '24px') + '">' + esc(shot.contrast.afterText) + '</div></div>' +
              '</div>'
            : '';
          sceneEl.innerHTML = '<div class="presenter-split">' +
            '<div class="presenter-split-media" id="pip-slot">' +
              (shot.mediaDataUrl ? '<img id="pip-img" src="' + shot.mediaDataUrl + '" />' : '') +
            '</div>' +
            '<div class="presenter-split-panel" id="pip-card">' +
              (shot.badge ? '<div class="kq-kicker" style="padding-bottom:12px"><span class="kq-kicker-dot"></span><span>' + esc(shot.badge) + '</span></div>' : '') +
              '<div class="kq-title" style="font-size:' + (DATA.isVertical ? '64px' : '48px') + '">' + esc(shot.title) + '</div>' +
              (shot.subtitle ? '<div class="kq-sub" style="font-size:' + (DATA.isVertical ? '30px' : '22px') + '">' + esc(shot.subtitle) + '</div>' : '') +
              contrastHtml +
              bulletsHtml +
            '</div>' +
          '</div>';
          if (shot.mediaVideoSrc) {
            const vid = document.getElementById('vid-' + shot.id);
            const slot = document.getElementById('pip-slot');
            if (vid && slot) {
              vid.style.display = 'block';
              slot.prepend(vid);
            }
          }
        }
        const pipCard = document.getElementById('pip-card');
        if (pipCard) {
          pipCard.style.opacity = enter.toFixed(3);
          pipCard.style.transform = 'translateY(' + y.toFixed(1) + 'px)';
        }
        if (shot.mediaVideoSrc) {
          const vid = document.getElementById('vid-' + shot.id);
          if (vid) await syncVideoToTime(vid, (shot.mediaVideoOffset ?? 0) + local);
        }
      } else if (shot.kind === 'broll_montage') {
        const clips = Array.isArray(shot.brollClips) && shot.brollClips.length ? shot.brollClips : [];
        const clipCount = Math.max(1, clips.length);
        const clipLen = len / clipCount;
        const clipIdx = Math.min(clipCount - 1, Math.floor(local / clipLen));
        const activeClip = clips[clipIdx];
        const clipLocal = Math.max(0, local - clipIdx * clipLen);
        const clipProg = clamp01(clipLocal / Math.max(0.1, clipLen));
        const mountKey = shot.id + ':' + clipIdx;

        if (mountedShotId !== mountKey) {
          returnActiveVideosToPool();
          mountedShotId = mountKey;
          const contrastHtml = shot.contrast
            ? '<div class="broll-contrast">' +
              '<div class="broll-contrast-row before"><div class="broll-contrast-label">' + esc(shot.contrast.beforeLabel) + '</div><div class="broll-contrast-text">' + esc(shot.contrast.beforeText) + '</div></div>' +
              '<div class="broll-contrast-row after"><div class="broll-contrast-label">' + esc(shot.contrast.afterLabel) + '</div><div class="broll-contrast-text">' + esc(shot.contrast.afterText) + '</div></div>' +
              '</div>'
            : '';
          sceneEl.innerHTML = '<div class="broll-stage">' +
            '<div class="broll-media-layer" id="broll-media-slot">' +
              (activeClip && activeClip.kind === 'image' ? '<img id="broll-img" src="' + activeClip.src + '" />' : '') +
            '</div>' +
            '<div class="broll-grade"></div>' +
            '<div class="broll-overlay" id="broll-overlay">' +
              (shot.badge ? '<div class="broll-kicker">' + esc(shot.badge) + '</div>' : '') +
              '<div class="broll-headline">' + esc(shot.title) + '</div>' +
              '<div class="broll-rule"></div>' +
              (shot.subtitle ? '<div class="broll-sub">' + esc(shot.subtitle) + '</div>' : '') +
            '</div>' +
            contrastHtml +
          '</div>';
          if (activeClip && activeClip.kind === 'video') {
            const vid = document.getElementById('broll-vid-' + shot.id + '-' + activeClip.id);
            const slot = document.getElementById('broll-media-slot');
            if (vid && slot) {
              vid.style.display = 'block';
              slot.prepend(vid);
            }
          }
        }

        const motion = (activeClip && activeClip.motion) || (clipIdx % 2 === 0 ? 'zoom-in' : 'pan-right');
        const easeP = easeOutCubic(clipProg);
        let mediaTransform = 'scale(' + (1.03 + 0.08 * easeP).toFixed(3) + ')';
        if (motion === 'zoom-out') mediaTransform = 'scale(' + (1.13 - 0.07 * easeP).toFixed(3) + ')';
        else if (motion === 'pan-left') mediaTransform = 'scale(1.12) translateX(' + (18 - 36 * easeP).toFixed(1) + 'px)';
        else if (motion === 'pan-right') mediaTransform = 'scale(1.12) translateX(' + (-18 + 36 * easeP).toFixed(1) + 'px)';

        const bImg = document.getElementById('broll-img');
        if (bImg) bImg.style.transform = mediaTransform;
        if (activeClip && activeClip.kind === 'video') {
          const vid = document.getElementById('broll-vid-' + shot.id + '-' + activeClip.id);
          if (vid) {
            vid.style.transform = 'scale(' + (1.02 + 0.04 * easeP).toFixed(3) + ')';
            await syncVideoToTime(vid, (activeClip.videoOffset ?? 0) + clipLocal);
          }
        }
        const bOverlay = document.getElementById('broll-overlay');
        if (bOverlay) {
          bOverlay.style.opacity = enter.toFixed(3);
          bOverlay.style.transform = 'translateY(' + ((1 - enter) * 20).toFixed(1) + 'px)';
        }
      } else {
        const tilt = (shot.tiltDeg ?? -1.6) * (1 - 0.35 * progress);
        const push = 1 + ((shot.pushScale ?? 1.03) - 1) * easeOutCubic(progress);
        const y = (1 - enter) * 30;
        if (mountedShotId !== shot.id) {
          returnActiveVideosToPool();
          mountedShotId = shot.id;
          const aspectStyle = shot.mediaAspect ? 'aspect-ratio:' + shot.mediaAspect + ';' : '';
          const mediaHtml = (shot.mediaVideoSrc || shot.mediaDataUrl)
            ? '<div class="stage-media-wrap" id="media-slot" style="' + aspectStyle + '">' +
              (shot.mediaDataUrl ? '<img id="media-img" src="' + shot.mediaDataUrl + '" />' : '') +
              (shot.focus ? '<div class="focus-ring" id="focus-ring" style="left:' + (shot.focus.left * 100).toFixed(1) + '%;top:' + (shot.focus.top * 100).toFixed(1) + '%;width:' + (shot.focus.width * 100).toFixed(1) + '%;height:' + (shot.focus.height * 100).toFixed(1) + '%">' + (shot.focus.label ? '<span class="focus-label">' + esc(shot.focus.label) + '</span>' : '') + '</div>' : '') +
              '</div>'
            : '';
          sceneEl.innerHTML = '<div class="stage-card" id="stage-card">' +
            (shot.badge ? '<span class="stage-badge">' + esc(shot.badge) + '</span>' : '') +
            '<div class="stage-title">' + esc(shot.title) + '</div>' +
            (shot.subtitle ? '<div class="stage-sub">' + esc(shot.subtitle) + '</div>' : '') +
            mediaHtml +
            '</div>';
          if (shot.mediaVideoSrc) {
            const vid = document.getElementById('vid-' + shot.id);
            const slot = document.getElementById('media-slot');
            if (vid && slot) {
              vid.style.display = 'block';
              slot.prepend(vid);
            }
          }
        }
        const card = document.getElementById('stage-card');
        if (card) {
          card.style.opacity = enter.toFixed(3);
          card.style.transform = 'translateY(' + y.toFixed(1) + 'px) rotateY(' + tilt.toFixed(2) + 'deg)';
        }
        const img = document.getElementById('media-img');
        if (img) img.style.transform = 'scale(' + push.toFixed(3) + ')';
        const ring = document.getElementById('focus-ring');
        if (ring) ring.style.opacity = easeOutCubic((local - 0.25) / 0.35).toFixed(3);
        if (shot.mediaVideoSrc) {
          const vid = document.getElementById('vid-' + shot.id);
          if (vid) {
            vid.style.transform = 'scale(' + push.toFixed(3) + ')';
            await syncVideoToTime(vid, local);
          }
        }
      }
    }

    const cue = DATA.captions.find((c) => t >= c.start && t <= c.end);
    if (cue) {
      const cleanCueText = String(cue.text || '').replace(/[，,、。；;]+$/u, '');
      const mainText = cue.highlight && cleanCueText.includes(cue.highlight)
        ? esc(cleanCueText).replace(esc(cue.highlight), '<mark>' + esc(cue.highlight) + '</mark>')
        : esc(cleanCueText);
      const onVideoClass = shot && (shot.kind === 'presenter_full' || shot.kind === 'broll_montage') ? ' on-video' : '';
      captionEl.innerHTML = '<div class="caption-pill' + onVideoClass + '"><div class="caption-main">' + mainText + '</div>' +
        (cue.secondary ? '<div class="caption-sub">' + esc(cue.secondary) + '</div>' : '') + '</div>';
    } else {
      captionEl.innerHTML = '';
    }

    // Unified 3-mode PresenterLayer ('none' | 'cartoon-ip' | 'digital-human')
    const pCfg = DATA.presenterLayer || { mode: 'none' };
    if (presenterEl && pCfg.mode && pCfg.mode !== 'none') {
      presenterEl.style.display = 'flex';
      presenterEl.className = 'presenter-layer ' + (pCfg.position === 'bottom-right' ? 'pos-right' : 'pos-left');
      const isSpeaking = Boolean(cue);
      const localShot = shot ? Math.max(0, t - shot.start) : 0;
      const isEmphasize = localShot < 0.75;
      const blinkCycle = t % 3.1;
      const isBlink = blinkCycle > 2.94;
      const talkOpen = isSpeaking && (Math.floor(t * 7.5) % 2 === 0);
      const bobY = isSpeaking ? (Math.sin(t * 9.5) * 4.5) : (Math.sin(t * 2.4) * 2.0);
      const tilt = isEmphasize ? -3.5 : (isSpeaking ? Math.sin(t * 4.2) * 2.2 : 0);

      if (pCfg.mode === 'cartoon-ip') {
        if (pCfg.frames && pCfg.frames.idle && pCfg.frames.talk) {
          const frameSrc = isBlink && pCfg.frames.blink ? pCfg.frames.blink
            : isEmphasize && pCfg.frames.emphasize ? pCfg.frames.emphasize
              : talkOpen ? pCfg.frames.talk : pCfg.frames.idle;
          presenterEl.innerHTML = '<div class="presenter-ip-wrap" style="transform:translate3d(0,' + bobY.toFixed(1) + 'px,0) rotate(' + tilt.toFixed(2) + 'deg)">' +
            '<img src="' + esc(frameSrc) + '" alt="IP" /></div>' +
            (pCfg.name ? '<div class="presenter-name-tag">' + esc(pCfg.name) + '</div>' : '');
        } else {
          const eyeH = isBlink ? 2.5 : 14;
          const mouthD = isEmphasize
            ? 'M 78 122 Q 98 144 118 122 Q 98 134 78 122 Z'
            : talkOpen
              ? 'M 80 123 Q 98 140 116 123 Z'
              : 'M 84 125 Q 98 131 112 125';
          const sparkOpacity = isEmphasize ? '1' : '0';
          const mascotSvg = '<svg viewBox="0 0 196 196" width="180" height="180">'
            + '<circle cx="98" cy="108" r="64" fill="var(--ground)" stroke="var(--ink)" stroke-width="5"/>'
            + '<line x1="98" y1="44" x2="98" y2="24" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/>'
            + '<circle cx="98" cy="20" r="10" fill="var(--accent)" stroke="var(--ink)" stroke-width="4"/>'
            + '<rect x="52" y="76" width="92" height="58" rx="26" fill="var(--paper)" stroke="var(--ink)" stroke-width="4.5"/>'
            + '<ellipse cx="78" cy="101" rx="8" ry="' + eyeH + '" fill="var(--ink)"/>'
            + '<ellipse cx="118" cy="101" rx="8" ry="' + eyeH + '" fill="var(--ink)"/>'
            + '<circle cx="64" cy="114" r="6" fill="var(--accent)" opacity="0.35"/>'
            + '<circle cx="132" cy="114" r="6" fill="var(--accent)" opacity="0.35"/>'
            + '<path d="' + mouthD + '" fill="' + (talkOpen || isEmphasize ? 'var(--accent)' : 'none') + '" stroke="var(--ink)" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>'
            + '<g opacity="' + sparkOpacity + '" stroke="var(--accent)" stroke-width="4.5" stroke-linecap="round">'
            + '<line x1="158" y1="36" x2="170" y2="26"/><line x1="166" y1="54" x2="180" y2="54"/><line x1="146" y1="26" x2="148" y2="14"/>'
            + '</g></svg>';
          presenterEl.innerHTML = '<div class="presenter-ip-wrap" style="transform:translate3d(0,' + bobY.toFixed(1) + 'px,0) rotate(' + tilt.toFixed(2) + 'deg)">' +
            mascotSvg + '</div>' +
            (pCfg.name ? '<div class="presenter-name-tag">' + esc(pCfg.name) + '</div>' : '');
        }
      } else if (pCfg.mode === 'digital-human') {
        const dhVid = document.getElementById('presenter-dh-video');
        if (dhVid) {
          if (!presenterEl.querySelector('#presenter-dh-video')) {
            presenterEl.innerHTML = '<div class="presenter-dh-wrap"></div>' + (pCfg.name ? '<div class="presenter-name-tag">' + esc(pCfg.name) + '</div>' : '');
            dhVid.style.display = 'block';
            presenterEl.querySelector('.presenter-dh-wrap').appendChild(dhVid);
          }
          await syncVideoToTime(dhVid, t);
        }
      }
    } else if (presenterEl) {
      presenterEl.style.display = 'none';
    }
  }

  let currentTime = 0;
  let playing = !isClean;
  let lastFrameTs = null;

  const debugBar = document.getElementById('debug-bar');
  const scrub = document.getElementById('dbg-scrub');
  const timeLabel = document.getElementById('dbg-time');
  const toggleBtn = document.getElementById('dbg-toggle');
  if (isDebug) {
    debugBar.style.display = 'flex';
    scrub.addEventListener('input', () => {
      playing = false;
      toggleBtn.textContent = 'Play';
      currentTime = Number(scrub.value);
      void renderAt(currentTime);
      timeLabel.textContent = currentTime.toFixed(2) + ' / ' + DATA.duration.toFixed(2) + 's';
    });
    toggleBtn.addEventListener('click', () => {
      playing = !playing;
      toggleBtn.textContent = playing ? 'Pause' : 'Play';
      lastFrameTs = null;
    });
  }

  function loop(ts) {
    if (playing) {
      if (lastFrameTs !== null) {
        currentTime += Math.min(0.1, (ts - lastFrameTs) / 1000);
        if (currentTime >= DATA.duration) currentTime = 0;
      }
      lastFrameTs = ts;
      void renderAt(currentTime);
      if (isDebug) {
        scrub.value = String(currentTime);
        timeLabel.textContent = currentTime.toFixed(2) + ' / ' + DATA.duration.toFixed(2) + 's';
      }
    }
    requestAnimationFrame(loop);
  }

  window.MAXSOCIAL_PLAYER = {
    width: DATA.width,
    height: DATA.height,
    fps: DATA.fps,
    duration: DATA.duration,
    ready: true,
    async seek(t) {
      playing = false;
      currentTime = Math.max(0, Math.min(DATA.duration, Number(t) || 0));
      await renderAt(currentTime);
    }
  };
  window.renderAt = window.MAXSOCIAL_PLAYER.seek;

  void renderAt(0);
  if (!isClean) requestAnimationFrame(loop);
})();
</script>
</body>
</html>`;
}
