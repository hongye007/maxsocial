import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveSoundMood, soundDesignLoudness } from '@maxsocial/shared';
import { runControlledProcess } from './controlled-process.js';
import {
  applySoundDesign,
  buildBeatGrid,
  buildContinuousBgmPrompt,
  bundledSoundPackDir,
  generateContinuousElevenLabsBgm,
  padExpression,
  parseBeatAnalysisOutput,
  planSoundEvents,
  readLoudness,
  readManifestBedTempo,
  snapToNearestBeat,
  vocalMasteringFilterChain
} from './video-sound-design.js';

// Event planning: cuts, motion beats, highlights and keyword cards, with spacing and priority.
const chapters = [
  { start: 0, end: 3, items: [{ path: 'assets/a.png', at: .1 }] },
  { start: 3, end: 6, motions: [{ asset: 'focus-region', at: .5 }, { asset: 'handdraw-circle', at: .6 }], highlights: [{ at: 1.8 }] },
  { start: 6, end: 9, items: [{ label: 'a', at: .2 }, { label: 'b', at: .7 }, { label: 'c', at: 1.2 }].map(({ at }) => ({ at })) }
];
const events = planSoundEvents(chapters, 9);
assert.deepEqual(events.map(event => [event.at, event.cue, event.source]), [
  [2.88, 'tick', 'transition'], [3.5, 'tick', 'motion'], [4.8, 'tick', 'highlight'],
  [5.88, 'pop', 'transition'], [6.7, 'pop', 'card'], [7.2, 'pop', 'card']
]);
assert.ok(events.every((event, index) => !index || event.at - events[index - 1]!.at >= .4));
assert.equal(planSoundEvents(chapters, 2).length, 0);
assert.ok(planSoundEvents(Array.from({ length: 30 }, (_, i) => ({ start: i, end: i + 1, highlights: [{ at: .5 }] })), 30).length <= 27);
assert.ok(!/(?<!\\),/u.test(padExpression()) && padExpression().includes('\\,'));
assert.deepEqual(readLoudness('...\nSummary:\n  Integrated loudness:\n    I:         -16.2 LUFS\n  True peak:\n    Peak:       -1.7 dBFS\n'),
  { integratedLufs: -16.2, truePeakDb: -1.7 });

// Theme mood mapping & cinematic cues.
assert.equal(resolveSoundMood({ themeId: 'night-keynote' }), 'cinematic-tech');
assert.equal(resolveSoundMood({ themeId: 'paper-studio' }), 'warm-editorial');
assert.equal(resolveSoundMood({ themeId: 'product-capture-promo' }), 'upbeat-product');
assert.equal(resolveSoundMood({ mood: 'warm-editorial', themeId: 'night-keynote' }), 'warm-editorial');
assert.ok(bundledSoundPackDir(), 'Curated bundled sound pack should be resolved');
assert.ok(vocalMasteringFilterChain().includes('acompressor='));

// Beat grid generation & snap-to-beat alignment.
const beats120 = buildBeatGrid(120, 4);
assert.deepEqual(beats120, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
assert.deepEqual(snapToNearestBeat(2.88, beats120, 0.18), { at: 3, snapped: true });
assert.deepEqual(snapToNearestBeat(2.70, beats120, 0.15), { at: 2.70, snapped: false });
const manifestTempo = readManifestBedTempo(bundledSoundPackDir()!, 'upbeat-product');
assert.equal(manifestTempo?.bpm, 120);
const snappedEvents = planSoundEvents(chapters, 9, { bpm: 120 });
assert.equal(snappedEvents[0]?.at, 3, 'Transition cue at 2.88s should snap cleanly to 3.0s beat at 120 BPM');
assert.deepEqual(parseBeatAnalysisOutput('{"available":true,"bpm":118.4,"beats":[0.5,1.01,1.52]}'), { bpm: 118.4, beats: [0.5, 1.01, 1.52] });
assert.equal(parseBeatAnalysisOutput('{"available":false,"reason":"librosa_not_installed"}'), undefined);

const cinematicLong = planSoundEvents(
  [{ start: 0, end: 4 }, { start: 4, end: 9 }, { start: 9, end: 14 }],
  14,
  { cinematic: true, mood: 'cinematic-tech' }
);
assert.equal(cinematicLong[0]?.cue, 'boom');
assert.ok(cinematicLong.some(event => event.cue === 'riser'));

// Mixing: curated sound pack + vocal mastering + ducking + loudness compliance.
const directory = await mkdtemp(join(tmpdir(), 'maxsocial-sound-'));
const run = (binary: string, args: string[], timeout: number) => runControlledProcess(binary, args, { cwd: directory, timeout, maxBuffer: 8 * 1024 * 1024 });
try {
  const video = join(directory, 'final.mp4');
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=white:s=320x568:d=9:r=30',
    '-f', 'lavfi', '-i', 'sine=frequency=220:duration=9', '-af', 'volume=0.3,tremolo=f=3:d=0.9',
    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video], 60000);
  const report = await applySoundDesign({ video, workdir: directory, duration: 9, chapters, themeId: 'night-keynote', run });
  assert.equal(report.applied, true, JSON.stringify(report));
  assert.equal(report.events, 6);
  assert.equal(report.mood, 'cinematic-tech');
  assert.equal(report.voiceMastered, true);
  assert.equal(report.soundPack, 'curated');
  assert.ok(Math.abs(report.integratedLufs! - soundDesignLoudness.integratedLufs) <= soundDesignLoudness.tolerance);
  assert.ok(report.truePeakDb! <= soundDesignLoudness.maxTruePeakDb);
  assert.ok((await stat(join(directory, 'voice-only.mp4'))).size > 0);
  const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video], 20000)).stdout) as
    { streams: Array<{ codec_type: string; sample_rate?: string }>; format: { duration: string } };
  assert.ok(Math.abs(Number(probe.format.duration) - 9) <= .15);
  assert.equal(probe.streams.find(stream => stream.codec_type === 'audio')?.sample_rate, '48000');

  // Silent film mode: full music bed without vocal mastering.
  const silentVideo = join(directory, 'silent.mp4');
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x568:d=9:r=30',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '9',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', silentVideo], 60000);
  const silentReport = await applySoundDesign({
    video: silentVideo, workdir: directory, duration: 9, chapters, silent: true, themeId: 'paper-studio', cinematic: true, run
  });
  assert.equal(silentReport.applied, true, JSON.stringify(silentReport));
  assert.equal(silentReport.mood, 'warm-editorial');
  assert.equal(silentReport.voiceMastered, false);
  assert.equal(silentReport.soundPack, 'curated');

  const disabled = await applySoundDesign({ video, workdir: directory, duration: 9, chapters, option: { bgm: false, sfx: false }, run });
  assert.deepEqual(disabled, { applied: false, reason: 'disabled', bgm: false, sfx: false, events: 0 });
} finally {
  await rm(directory, { recursive: true, force: true });
}
// Continuous single-take ElevenLabs BGM prompt & generator (mocked fetch, zero live network).
const prompt = buildContinuousBgmPrompt('cinematic-tech', 120);
assert.match(prompt, /124 seconds/u);
assert.ok(!/bloomberg|vox/iu.test(prompt));
const bgmWorkdir = await mkdtemp(join(tmpdir(), 'maxsocial-bgm-'));
try {
  const skipped = await generateContinuousElevenLabsBgm({ mood: 'warm-editorial', duration: 90, workdir: bgmWorkdir, apiKey: '' });
  assert.equal(skipped, undefined);
  let capturedBody = '';
  const fakeAudio = Buffer.alloc(24000, 7);
  const generated = await generateContinuousElevenLabsBgm({
    mood: 'upbeat-product',
    duration: 90,
    workdir: bgmWorkdir,
    apiKey: 'test-key',
    fetchImpl: (async (_url, init) => {
      capturedBody = String(init?.body ?? '');
      return new Response(fakeAudio, { status: 200 });
    }) as typeof fetch
  });
  assert.ok(generated?.endsWith('elevenlabs-continuous-bgm.mp3'));
  assert.match(capturedBody, /"music_length_ms":94000/u);
  assert.equal((await stat(generated!)).size, 24000);
} finally {
  await rm(bgmWorkdir, { recursive: true, force: true });
}

console.log('remotion sound design tests passed');
