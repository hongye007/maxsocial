/**
 * Pure-MIT deterministic narrative motion primitives for HTML-first video scenes.
 *
 * Replaces linear easing and static-poster cuts with:
 * - Analytical spring physics (`springProgress`)
 * - Automatic old-focus dimming (`focusDimOpacity`)
 * - Word-level short caption slicing (`splitShortCaptions`, 5–10 chars/pill)
 * - Inline pure-JS runtime (`motionPrimitivesRuntimeScript`) for Agent-authored scenes
 */

export interface SpringConfig {
  damping?: number;
  stiffness?: number;
  mass?: number;
}

export interface TimedLine {
  start: number;
  end: number;
  text: string;
}

export interface ShortCaptionPill {
  start: number;
  end: number;
  text: string;
}

/**
 * Analytical damped harmonic oscillator spring (0 -> 1 with natural subtle overshoot).
 * 100% pure function of elapsedSec — zero state, zero frame drift.
 */
export function springProgress(elapsedSec: number, config: SpringConfig = {}): number {
  if (elapsedSec <= 0) return 0;
  const damping = config.damping ?? 16;
  const stiffness = config.stiffness ?? 150;
  const mass = config.mass ?? 1;
  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * elapsedSec);
    const val = 1 - envelope * (Math.cos(omegaD * elapsedSec) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * elapsedSec));
    return Math.abs(1 - val) < 0.001 && elapsedSec > 0.6 ? 1 : val;
  }
  const envelope = Math.exp(-omega0 * elapsedSec);
  const val = 1 - envelope * (1 + omega0 * elapsedSec);
  return Math.abs(1 - val) < 0.001 && elapsedSec > 0.6 ? 1 : val;
}

/**
 * Smoothly dims a previous focal element when the next narrative cue enters,
 * keeping a single clear visual focus (e.g. keyboard dims to 0.36 when voice bar activates).
 */
export function focusDimOpacity(t: number, nextCueSec: number, minOpacity = 0.36, transitionSec = 0.35): number {
  if (t <= nextCueSec) return 1;
  const p = Math.min(1, (t - nextCueSec) / Math.max(0.05, transitionSec));
  const eased = 1 - Math.pow(1 - p, 3);
  return Math.round((1 - (1 - minOpacity) * eased) * 1000) / 1000;
}

/**
 * Splits long narration sentences into punchy 5–10 character short-caption pills
 * proportionally across each sentence's measured timestamp window.
 */
export function splitShortCaptions(lines: readonly TimedLine[], maxChars = 10): ShortCaptionPill[] {
  const pills: ShortCaptionPill[] = [];
  for (const line of lines) {
    const raw = line.text.trim();
    if (!raw || line.end <= line.start) continue;
    const clauses = raw
      .split(/[，。！？、；：,;!?\n]+/u)
      .map(s => s.trim())
      .filter(Boolean);
    const chunks: string[] = [];
    for (const clause of clauses) {
      if (clause.length <= maxChars) {
        chunks.push(clause);
      } else {
        for (let i = 0; i < clause.length; i += maxChars) {
          const slice = clause.slice(i, i + maxChars);
          if (slice.length <= 3 && chunks.length > 0) {
            chunks[chunks.length - 1] += slice;
          } else {
            chunks.push(slice);
          }
        }
      }
    }
    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0) || 1;
    let cursor = line.start;
    for (const chunk of chunks) {
      const dur = (line.end - line.start) * (chunk.length / totalLen);
      pills.push({
        start: Math.round(cursor * 1000) / 1000,
        end: Math.round((cursor + dur) * 1000) / 1000,
        text: chunk
      });
      cursor += dur;
    }
  }
  return pills;
}

/**
 * Pure-JS inline helper snippet that Agent-authored HTML scenes can embed directly inside `<script>`
 * to get identical spring physics, focusDim, and linear interpolation.
 */
export function motionPrimitivesRuntimeScript(): string {
  return `
function spring(t, cueAt, cfg) {
  const dt = t - (cueAt || 0);
  if (dt <= 0) return 0;
  const d = (cfg && cfg.damping) || 16, k = (cfg && cfg.stiffness) || 150, m = (cfg && cfg.mass) || 1;
  const w0 = Math.sqrt(k / m), z = d / (2 * Math.sqrt(k * m));
  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w0 * dt) * (Math.cos(wd * dt) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * dt));
  }
  return 1 - Math.exp(-w0 * dt) * (1 + w0 * dt);
}
function focusDim(t, nextCueAt, minOp, dur) {
  if (t <= nextCueAt) return 1;
  const p = Math.min(1, (t - nextCueAt) / (dur || 0.35));
  return 1 - (1 - (minOp ?? 0.36)) * (1 - Math.pow(1 - p, 3));
}
function lerp(p, a, b) { return a + (b - a) * p; }
`.trim();
}
