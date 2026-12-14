import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { WebsiteRecordingEvent } from '@maxsocial/shared';

export type SessionEvent = { at: number; action: WebsiteRecordingEvent['action']; label: string; target?: WebsiteRecordingEvent['target'] };
export type Segment = { from: number; to: number };

const lead = .7;
const tail = 1.8;
const opening = 1.2;

/**
 * Keeps a short opening and a window around each action, removing the idle time spent
 * while the research agent decides its next step. Times are seconds on the session video.
 */
export function recordingSegments(events: readonly SessionEvent[], start: number, end: number): Segment[] {
  const windows = [{ from: start, to: Math.min(end, start + opening) },
    ...events.map(event => ({ from: Math.max(start, event.at - lead), to: Math.min(end, event.at + tail) }))]
    .filter(window => window.to > window.from).sort((a, b) => a.from - b.from);
  const merged: Segment[] = [];
  for (const window of windows) {
    const last = merged.at(-1);
    if (last && window.from <= last.to + .15) last.to = Math.max(last.to, window.to);
    else merged.push({ ...window });
  }
  return merged.map(segment => ({ from: Math.round(segment.from * 1000) / 1000, to: Math.round(segment.to * 1000) / 1000 }));
}

/** Maps session-time events onto the trimmed clip timeline. */
export function remapEvents(events: readonly SessionEvent[], segments: readonly Segment[]): WebsiteRecordingEvent[] {
  return events.flatMap(event => {
    let offset = 0;
    for (const segment of segments) {
      if (event.at >= segment.from && event.at <= segment.to) {
        return [{ at: Math.round((offset + event.at - segment.from) * 1000) / 1000, action: event.action, label: event.label.slice(0, 100),
          ...(event.target ? { target: event.target } : {}) }];
      }
      offset += segment.to - segment.from;
    }
    return [];
  });
}

export function clipDuration(segments: readonly Segment[]) {
  return Math.round(segments.reduce((sum, segment) => sum + segment.to - segment.from, 0) * 1000) / 1000;
}

export function trimFilter(segments: readonly Segment[]) {
  const parts = segments.map((segment, index) => `[0:v]trim=start=${segment.from}:end=${segment.to},setpts=PTS-STARTPTS[v${index}]`);
  return `${parts.join(';')};${segments.map((_, index) => `[v${index}]`).join('')}concat=n=${segments.length}:v=1:a=0,fps=30,scale=1440:-2,format=yuv420p[out]`;
}

/** Encodes the trimmed segments of a raw Playwright session video into an H.264 clip. */
export async function encodeRecording(raw: string, segments: readonly Segment[], output: string, signal?: AbortSignal) {
  await promisify(execFile)('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', raw, '-filter_complex', trimFilter(segments),
    '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-movflags', '+faststart', output],
  { timeout: 120000, signal, maxBuffer: 4 * 1024 * 1024 });
}
