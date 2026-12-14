import { existsSync, readFileSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  motionSoundCues,
  resolveSoundMood,
  soundCueIds,
  soundDesignLoudness,
  soundMoodLabels,
  type SoundCueId,
  type SoundDesignOption,
  type SoundMoodId
} from '@maxsocial/shared';

export type SoundEvent = { at: number; cue: SoundCueId; source: 'explicit' | 'transition' | 'motion' | 'highlight' | 'card' };
type SoundChapter = {
  start: number; end: number;
  motions?: ReadonlyArray<{ asset: string; at: number }>;
  highlights?: ReadonlyArray<{ at: number }>;
  items?: ReadonlyArray<{ at?: number; path?: string | null }>;
  sfx?: ReadonlyArray<{ at: number; cue: SoundCueId }>;
};
export type SoundDesignReport = {
  applied: boolean; reason?: string; bgm: boolean; sfx: boolean; events: number;
  mood?: SoundMoodId; moodLabel?: string; customBgmName?: string; voiceMastered?: boolean; soundPack?: 'curated' | 'synthesized' | 'custom';
  cues?: Partial<Record<SoundCueId, number>>; integratedLufs?: number; truePeakDb?: number;
  bpm?: number; beatSnapped?: number;
};

/** Generates a deterministic beat grid (seconds) from BPM and optional initial offset. */
export function buildBeatGrid(bpm: number, duration: number, offsetSeconds = 0): number[] {
  if (!(bpm > 0) || !(duration > 0)) return [];
  const interval = 60 / bpm;
  const beats: number[] = [];
  for (let t = Math.max(0, offsetSeconds); t <= duration + 1e-6; t += interval) {
    beats.push(Math.round(t * 1000) / 1000);
  }
  return beats;
}

/** Snaps a cue timestamp to the closest beat within maxShiftSeconds, preserving visual alignment if no beat is nearby. */
export function snapToNearestBeat(at: number, beats: readonly number[], maxShiftSeconds = 0.18): { at: number; snapped: boolean } {
  if (!beats.length || !(maxShiftSeconds > 0)) return { at, snapped: false };
  let best = at;
  let bestDist = Infinity;
  for (const beat of beats) {
    const dist = Math.abs(beat - at);
    if (dist < bestDist) {
      bestDist = dist;
      best = beat;
    } else if (beat > at && dist > bestDist) {
      break;
    }
  }
  if (bestDist <= maxShiftSeconds) return { at: best, snapped: Math.abs(best - at) > 0.001 };
  return { at, snapped: false };
}

/** Parses JSON output from beat-analysis.py, returning tempo + beat grid when valid. */
export function parseBeatAnalysisOutput(stdout: string): { bpm: number; beats: number[] } | undefined {
  try {
    const data = JSON.parse(stdout.trim()) as { available?: boolean; bpm?: unknown; beats?: unknown };
    if (!data.available || typeof data.bpm !== 'number' || !(data.bpm > 0) || !Array.isArray(data.beats)) return undefined;
    const beats = data.beats.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0);
    return beats.length ? { bpm: Math.round(data.bpm * 100) / 100, beats } : undefined;
  } catch {
    return undefined;
  }
}

/** Optional librosa beat extraction for custom BGM files; returns undefined gracefully when unavailable. */
export async function detectCustomBgmBeats(audioPath: string, duration: number, run: Run): Promise<{ bpm: number; beats: number[] } | undefined> {
  const candidates = [
    new URL('./beat-analysis.py', import.meta.url),
    new URL('../src/beat-analysis.py', import.meta.url)
  ];
  const script = candidates.map(url => fileURLToPath(url)).find(path => existsSync(path));
  if (!script) return undefined;
  try {
    const result = await run('python3', [script, audioPath, String(Math.ceil(Math.max(10, duration)))], 30000);
    return parseBeatAnalysisOutput(result.stdout);
  } catch {
    return undefined;
  }
}

/** Reads optional BPM metadata for a curated bed from manifest.json. */
export function readManifestBedTempo(packDir: string, mood: SoundMoodId): { bpm: number; beatOffsetSeconds: number } | undefined {
  try {
    const raw = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8')) as {
      beds?: Record<string, { bpm?: number; beatOffsetSeconds?: number }>;
    };
    const bed = raw.beds?.[mood];
    if (bed && typeof bed.bpm === 'number' && bed.bpm > 0) {
      return { bpm: bed.bpm, beatOffsetSeconds: typeof bed.beatOffsetSeconds === 'number' ? bed.beatOffsetSeconds : 0 };
    }
  } catch {
    // Ignore malformed or missing manifest metadata.
  }
  return undefined;
}
type Run = (binary: string, args: string[], timeout: number) => Promise<{ stdout: string; stderr: string }>;

const priority: Record<SoundEvent['source'], number> = { explicit: -1, motion: 0, highlight: 1, transition: 2, card: 3 };
const minimumGap = .4;

const cueMixVolume: Record<SoundCueId, number> = {
  boom: 0.16,
  riser: 0.14,
  whoosh: 0.13,
  chime: 0.18,
  pop: 0.16,
  tick: 0.14,
  pen: 0.15
};

/**
 * Broadcast documentary / cinema vocal mastering chain:
 * first normalizes raw TTS voice to a consistent -16 LUFS reference level so BGM/SFX gain staging
 * stays balanced even on quiet voices (-25 LUFS), then removes sub-rumble, adds warm chest resonance,
 * scoops nasal mud, lifts speech clarity, gently de-esses sibilance, adds condenser air, and glues peaks.
 */
export function vocalMasteringFilterChain() {
  return [
    'highpass=f=75',
    'loudnorm=I=-16:TP=-1.5:LRA=7',
    'equalizer=f=150:width_type=o:width=1.2:g=2.0',
    'equalizer=f=420:width_type=o:width=1.0:g=-1.8',
    'equalizer=f=3200:width_type=o:width=1.3:g=1.8',
    'equalizer=f=7200:width_type=o:width=0.9:g=-1.6',
    'equalizer=f=11500:width_type=o:width=1.5:g=1.0',
    'acompressor=threshold=-18dB:ratio=2.4:attack=12:release=140:makeup=1.5',
    'aecho=0.90:0.88:12|22:0.04|0.02',
    'alimiter=limit=0.89:attack=3:release=40'
  ].join(',');
}

/** Locates the bundled curated sound pack in source checkouts or packaged desktop Runtime builds. */
export function bundledSoundPackDir(): string | undefined {
  const candidates = [
    new URL('./sound-pack', import.meta.url),
    new URL('../src/sound-pack', import.meta.url)
  ];
  for (const candidate of candidates) {
    const dir = fileURLToPath(candidate);
    if (existsSync(join(dir, 'manifest.json'))) return dir;
  }
  return undefined;
}

/** Places restrained cues on structural events: cuts, motion beats, highlights and keyword cards. */
export function planSoundEvents(
  chapters: readonly SoundChapter[],
  duration: number,
  options?: { cinematic?: boolean; mood?: SoundMoodId; bpm?: number; beatOffsetSeconds?: number; beatGrid?: readonly number[]; maxBeatShiftSeconds?: number }
): SoundEvent[] {
  const candidates: SoundEvent[] = [];
  const cinematic = Boolean(options?.cinematic);
  const mood = options?.mood ?? 'cinematic-tech';
  const beats = options?.beatGrid ?? (options?.bpm ? buildBeatGrid(options.bpm, duration, options.beatOffsetSeconds ?? 0) : []);
  const maxShift = options?.maxBeatShiftSeconds ?? 0.18;
  const align = (at: number, allowSnap: boolean) => (allowSnap && beats.length ? snapToNearestBeat(at, beats, maxShift).at : at);

  if (cinematic && duration >= 6 && chapters.length > 0) {
    candidates.push({ at: 0.15, cue: mood === 'cinematic-tech' ? 'boom' : 'chime', source: 'highlight' });
  }

  chapters.forEach((chapter, index) => {
    if (index > 0) {
      const isFinalClimax = cinematic && chapters.length >= 3 && index === chapters.length - 1 && duration >= 12;
      if (isFinalClimax && chapter.start >= 1.4) {
        candidates.push({ at: chapter.start - 0.9, cue: 'riser', source: 'transition' });
        candidates.push({ at: align(chapter.start - 0.04, true), cue: mood === 'cinematic-tech' ? 'boom' : 'chime', source: 'highlight' });
      } else {
        // Restrained cinema transitions: avoid repetitive whoosh spam on every cut
        const transitionPalette: SoundCueId[] = mood === 'warm-editorial'
          ? ['pen', 'tick', 'pop', 'chime']
          : mood === 'upbeat-product'
            ? ['pop', 'tick', 'chime', 'whoosh']
            : ['tick', 'pop', 'pen', 'whoosh'];
        if (index % 2 === 1 || chapters.length <= 4) {
          const cue = transitionPalette[(index - 1) % transitionPalette.length] ?? 'tick';
          candidates.push({ at: align(chapter.start - .12, true), cue, source: 'transition' });
        }
      }
    }
    for (const explicit of chapter.sfx ?? []) {
      if (soundCueIds.includes(explicit.cue) && Number.isFinite(explicit.at)) {
        const at = explicit.at >= chapter.start - 0.05 && explicit.at <= chapter.end + 0.05
          ? explicit.at
          : chapter.start + explicit.at;
        candidates.push({ at, cue: explicit.cue, source: 'explicit' });
      }
    }
    for (const beat of chapter.motions ?? []) {
      const cue = motionSoundCues[beat.asset as keyof typeof motionSoundCues];
      if (cue) candidates.push({ at: chapter.start + beat.at, cue, source: 'motion' });
    }
    for (const mark of chapter.highlights ?? []) candidates.push({ at: align(chapter.start + mark.at, true), cue: 'tick', source: 'highlight' });
    (chapter.items ?? []).filter(item => !item.path && typeof item.at === 'number').slice(0, 4)
      .forEach(item => candidates.push({ at: align(chapter.start + item.at!, true), cue: 'pop', source: 'card' }));
  });
  const kept: SoundEvent[] = [];
  for (const event of candidates.filter(event => event.at >= .15 && event.at <= duration - .3).sort((a, b) => a.at - b.at)) {
    const last = kept.at(-1);
    const gap = event.source === 'explicit' && last?.source === 'explicit' ? 0.22 : minimumGap;
    if (!last || event.at - last.at >= gap) kept.push(event);
    else if (priority[event.source] < priority[last.source]) kept[kept.length - 1] = event;
  }
  const cap = Math.max(4, Math.floor(duration / 1.1));
  if (kept.length <= cap) return kept.map(event => ({ ...event, at: Math.round(event.at * 1000) / 1000 }));
  return [...kept].sort((a, b) => priority[a.source] - priority[b.source] || a.at - b.at).slice(0, cap)
    .sort((a, b) => a.at - b.at).map(event => ({ ...event, at: Math.round(event.at * 1000) / 1000 }));
}

const chords = [[261.63, 329.63, 392], [220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66]];
/** A soft four-chord pad that swells per chord and is silent at chord boundaries, so the loop never clicks. */
export function padExpression() {
  const voices = chords.map((chord, index) => `eq(mod(floor(t/4)\\,4)\\,${index})*(` +
    `sin(2*PI*${chord[0]}*t)+0.8*sin(2*PI*${chord[1]}*t)+0.7*sin(2*PI*${chord[2]}*t)+0.5*sin(2*PI*${chord[0] / 2}*t))`).join('+');
  return `0.11*(0.5-0.5*cos(2*PI*mod(t\\,4)/4))*(${voices})`;
}

const cueRecipes: Record<SoundCueId, string[]> = {
  tick: ['-f', 'lavfi', '-i', 'sine=frequency=1760:duration=0.07', '-af', 'afade=t=out:st=0:d=0.07,volume=0.55'],
  pop: ['-f', 'lavfi', '-i', 'sine=frequency=660:duration=0.14', '-af', 'afade=t=in:d=0.006,afade=t=out:st=0.02:d=0.12,volume=0.6'],
  chime: ['-f', 'lavfi', '-i', 'aevalsrc=exprs=0.42*sin(2*PI*1318.5*t)*exp(-5*t)+0.26*sin(2*PI*1975.5*t)*exp(-6*t):d=0.8:s=48000'],
  whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:duration=0.5:amplitude=0.7', '-af',
    'highpass=f=350,lowpass=f=3800,afade=t=in:d=0.24:curve=qsin,afade=t=out:st=0.24:d=0.26:curve=qsin,volume=0.45'],
  pen: ['-f', 'lavfi', '-i', 'anoisesrc=color=brown:duration=0.36:amplitude=0.6', '-af',
    'highpass=f=1500,lowpass=f=5200,tremolo=f=18:d=0.6,afade=t=in:d=0.03,afade=t=out:st=0.2:d=0.16,volume=0.4'],
  boom: ['-f', 'lavfi', '-i', 'aevalsrc=exprs=0.65*sin(2*PI*(36+54*exp(-8*t))*t)*exp(-3.4*t):d=0.9:s=48000', '-af', 'lowpass=f=240'],
  riser: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:duration=0.9:amplitude=0.6', '-af',
    'highpass=f=300,lowpass=f=3600,afade=t=in:d=0.85:curve=qsin,afade=t=out:st=0.86:d=0.04,volume=0.45']
};

/** Fallback synthesizer when the bundled curated sound pack is unavailable. */
export async function synthesizeSoundLibrary(directory: string, run: Run) {
  const output = (name: string) => join(directory, name + '.wav');
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs=${padExpression()}:d=16:s=48000`,
    '-af', 'lowpass=f=1700,aecho=0.8:0.6:70:0.22', '-ac', '2', output('bed')], 60000);
  for (const [cue, recipe] of Object.entries(cueRecipes)) {
    await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...recipe, '-ar', '48000', '-ac', '2', output(cue)], 30000);
  }
  return { bed: output('bed'), cue: (id: SoundCueId) => output(id), source: 'synthesized' as const };
}

/** Builds a copyright-safe, mood-matched prompt for ElevenLabs single-take continuous BGM generation. */
export function buildContinuousBgmPrompt(mood: SoundMoodId, durationSeconds: number): string {
  const sec = Math.min(180, Math.max(20, Math.ceil(durationSeconds + 4)));
  if (mood === 'warm-editorial') {
    return `Refined editorial film soundtrack, warm intimate felt piano chords, soft acoustic cello sustain, subtle analog tape warmth, steady calm breathing progression, zero sudden silence gaps, ${sec} seconds seamless continuous instrumental piece`;
  }
  if (mood === 'upbeat-product') {
    return `Ultra-clean modern design showcase soundtrack, crisp warm wooden marimba arpeggio, subtle muted sub bass pulse, delicate soft rhythmic clicks, refined contemporary studio energy, zero sudden silence gaps, ${sec} seconds seamless continuous instrumental piece`;
  }
  return `Modern documentary cinema underscore, atmospheric muted upright bass pulse, warm restrained cello swells, subtle analog synth texture, sophisticated investigative tone, zero sudden silence gaps, ${sec} seconds seamless continuous instrumental piece`;
}

/**
 * Generates a single-take continuous BGM track via ElevenLabs /v1/music matching the exact film duration
 * (up to 180s) so long-form videos never suffer mid-track silence gaps or awkward loop restarts.
 * Returns the saved file path on success, or undefined gracefully when unavailable.
 */
export async function generateContinuousElevenLabsBgm({
  mood,
  duration,
  workdir,
  apiKey = process.env.ELEVENLABS_API_KEY,
  fetchImpl = fetch
}: {
  mood: SoundMoodId;
  duration: number;
  workdir: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<string | undefined> {
  if (!apiKey?.trim() || !(duration > 0) || duration > 180) return undefined;
  const musicLengthMs = Math.min(180000, Math.max(20000, Math.ceil((duration + 4) * 1000)));
  try {
    const response = await fetchImpl('https://api.elevenlabs.io/v1/music', {
      method: 'POST',
      headers: { 'xi-api-key': apiKey.trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: buildContinuousBgmPrompt(mood, duration),
        music_length_ms: musicLengthMs
      })
    });
    if (!response.ok) return undefined;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength < 16000) return undefined;
    const outPath = join(workdir, 'elevenlabs-continuous-bgm.mp3');
    await writeFile(outPath, buffer);
    return outPath;
  } catch {
    return undefined;
  }
}

/** Prefers the bundled curated cinematic sound pack and falls back to ffmpeg synthesis if missing. */
export async function resolveSoundLibrary(directory: string, mood: SoundMoodId, run: Run) {
  const packDir = bundledSoundPackDir();
  if (packDir) {
    const bed = join(packDir, `bed-${mood}.m4a`);
    const allCuesPresent = soundCueIds.every(id => existsSync(join(packDir, `${id}.wav`)));
    if (existsSync(bed) && allCuesPresent) {
      return { bed, cue: (id: SoundCueId) => join(packDir, `${id}.wav`), source: 'curated' as const };
    }
  }
  return synthesizeSoundLibrary(directory, run);
}

export function readLoudness(text: string) {
  const summary = text.slice(text.lastIndexOf('Summary:'));
  const integrated = Number(/I:\s+(-?[\d.]+) LUFS/u.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/u.exec(summary)?.[1]);
  return Number.isFinite(integrated) && Number.isFinite(peak) ? { integratedLufs: integrated, truePeakDb: peak } : undefined;
}

/** Masters narration voice, mixes a theme-matched or custom ducked BGM bed & cinematic SFX, normalizes loudness, and replaces video in place. */
export async function applySoundDesign({ video, workdir, duration, chapters, option, silent = false, themeId, styleName, topicHint, cinematic = false, customBgmPath, customBgmName, run }: {
  video: string; workdir: string; duration: number; chapters: readonly SoundChapter[];
  option?: SoundDesignOption; silent?: boolean; themeId?: string; styleName?: string; topicHint?: string; cinematic?: boolean;
  customBgmPath?: string; customBgmName?: string; run: Run;
}): Promise<SoundDesignReport> {
  const bgm = option?.bgm ?? true;
  const sfx = option?.sfx ?? true;
  const voiceMastered = !silent && (option?.voiceMaster ?? true);
  if (process.env.MAXSOCIAL_SOUND_DESIGN === 'off' || (!bgm && !sfx && option?.voiceMaster !== true)) {
    return { applied: false, reason: 'disabled', bgm: false, sfx: false, events: 0 };
  }
  const mood = resolveSoundMood({ mood: option?.mood, themeId, styleName, topicHint });
  const library = await resolveSoundLibrary(workdir, mood, run);
  const useCustomBgm = Boolean(bgm && customBgmPath && existsSync(customBgmPath));
  // For videos >=20s and <=180s, prefer a single-take continuous ElevenLabs score when API key is configured.
  const continuousBgmPath = bgm && !useCustomBgm && process.env.MAXSOCIAL_CONTINUOUS_BGM !== 'off' && duration >= 20 && duration <= 180
    ? await generateContinuousElevenLabsBgm({ mood, duration, workdir })
    : undefined;
  const packDir = bundledSoundPackDir();
  const customBeats = useCustomBgm ? await detectCustomBgmBeats(customBgmPath!, duration, run) : undefined;
  const tempo = !useCustomBgm && !continuousBgmPath && bgm && packDir ? readManifestBedTempo(packDir, mood) : undefined;
  const effectiveBpm = customBeats?.bpm ?? tempo?.bpm;
  const events = sfx ? planSoundEvents(chapters, duration, {
    cinematic,
    mood,
    ...(customBeats ? { beatGrid: customBeats.beats } : tempo ? { bpm: tempo.bpm, beatOffsetSeconds: tempo.beatOffsetSeconds } : {})
  }) : [];
  const bedPath = useCustomBgm ? customBgmPath! : (continuousBgmPath ?? library.bed);
  const soundPackSource = useCustomBgm ? 'custom' as const : library.source;
  const inputs = ['-i', video];
  const graph: string[] = [
    voiceMastered
      ? `[0:a]${vocalMasteringFilterChain()},asplit=2[voice][key]`
      : '[0:a]asplit=2[voice][key]'
  ];
  const mixes = ['[voice]'];
  if (bgm) {
    if (continuousBgmPath) inputs.push('-i', bedPath);
    else inputs.push('-stream_loop', '-1', '-i', bedPath);
    const fadeOutStart = Math.max(0, duration - (silent ? 2 : 1.8)).toFixed(3);
    const customNorm = useCustomBgm ? 'loudnorm=I=-16:TP=-2:LRA=9,' : '';
    if (silent) {
      graph.push(
        `[1:a]atrim=0:${duration.toFixed(3)},${customNorm}afade=t=in:d=0.8,afade=t=out:st=${fadeOutStart}:d=2,volume=0.85[bed]`,
        '[key]anullsink'
      );
    } else {
      // Pre-level BGM ~17 dB below the -16 LUFS mastered voice, tame sub-bass boominess, carve vocal pocket,
      // and duck smoothly under speech without loud pumping during natural pauses.
      graph.push(
        `[1:a]atrim=0:${duration.toFixed(3)},${customNorm}highpass=f=65,equalizer=f=2200:width_type=o:width=1.6:g=-4,afade=t=in:d=0.6,afade=t=out:st=${fadeOutStart}:d=1.8,volume=0.14[bedraw]`,
        '[bedraw][key]sidechaincompress=threshold=0.04:ratio=4:attack=30:release=450:makeup=1[bed]'
      );
    }
    mixes.push('[bed]');
  } else {
    graph.push('[key]anullsink');
  }
  const offset = bgm ? 2 : 1;
  const sfxScale = silent ? 1.5 : 1.0;
  events.forEach((event, index) => {
    inputs.push('-i', library.cue(event.cue));
    const delay = Math.round(event.at * 1000);
    const gain = (cueMixVolume[event.cue] * sfxScale).toFixed(3);
    graph.push(`[${offset + index}:a]highpass=f=45,adelay=${delay}|${delay},volume=${gain}[s${index}]`);
    mixes.push(`[s${index}]`);
  });
  graph.push(`${mixes.join('')}amix=inputs=${mixes.length}:normalize=0:duration=first:dropout_transition=0[mix]`,
    `[mix]loudnorm=I=${soundDesignLoudness.integratedLufs}:TP=-1.5:LRA=11,aresample=48000[out]`);
  const mixed = join(workdir, 'sound-design.mp4');
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...inputs, '-filter_complex', graph.join(';'),
    '-map', '0:v', '-map', '[out]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', duration.toFixed(3),
    '-movflags', '+faststart', mixed], 240000);
  const measured = await run('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-i', mixed, '-af', 'ebur128=peak=true', '-f', 'null', '-'], 120000);
  const loudness = readLoudness(measured.stderr + measured.stdout);
  const cues = events.reduce<Partial<Record<SoundCueId, number>>>((counts, event) => ({ ...counts, [event.cue]: (counts[event.cue] ?? 0) + 1 }), {});
  const within = loudness && Math.abs(loudness.integratedLufs - soundDesignLoudness.integratedLufs) <= soundDesignLoudness.tolerance &&
    loudness.truePeakDb <= soundDesignLoudness.maxTruePeakDb;
  if (!within) {
    await rm(mixed, { force: true });
    return {
      applied: false, reason: 'loudness_out_of_range', bgm, sfx, events: events.length,
      mood, moodLabel: useCustomBgm ? (customBgmName ?? '自定义配乐') : soundMoodLabels[mood].zh,
      ...(useCustomBgm && customBgmName ? { customBgmName } : {}),
      voiceMastered, soundPack: soundPackSource,
      cues, ...(loudness ?? {})
    };
  }
  await rename(video, join(workdir, 'voice-only.mp4'));
  await rename(mixed, video);
  return {
    applied: true, bgm, sfx, events: events.length,
    mood, moodLabel: useCustomBgm ? (customBgmName ?? '自定义配乐') : soundMoodLabels[mood].zh,
    ...(useCustomBgm && customBgmName ? { customBgmName } : {}),
    voiceMastered, soundPack: soundPackSource,
    ...(effectiveBpm ? { bpm: effectiveBpm } : {}),
    cues, ...loudness
  };
}
