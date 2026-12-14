import assert from 'node:assert/strict';
import {
  detectFlickerPulses,
  detectOpeningBlankFrame,
  parseSignalstatsLuminance,
  resolveRemotionConcurrency,
  resolveRemotionGlBackend,
  type FrameLuminanceSample
} from './video-render-qa.js';

// 1. Detects single-frame and multi-frame GPU tile-corruption flicker pulses
const samples: FrameLuminanceSample[] = [
  { frame: 18, ptsSec: 0.6, yAvg: 235.3 },
  { frame: 19, ptsSec: 0.63, yAvg: 219.0 },
  { frame: 20, ptsSec: 0.67, yAvg: 235.3 },
  // Normal scene cut (stays at new brightness, must NOT be flagged)
  { frame: 100, ptsSec: 3.33, yAvg: 215.4 },
  { frame: 101, ptsSec: 3.37, yAvg: 238.5 },
  { frame: 102, ptsSec: 3.4, yAvg: 238.4 },
  { frame: 103, ptsSec: 3.43, yAvg: 238.2 },
  { frame: 104, ptsSec: 3.47, yAvg: 238.0 },
  { frame: 105, ptsSec: 3.5, yAvg: 237.9 },
  { frame: 106, ptsSec: 3.53, yAvg: 237.8 },
  { frame: 107, ptsSec: 3.57, yAvg: 237.6 },
  // 2-frame flicker pulse
  { frame: 535, ptsSec: 17.83, yAvg: 234.1 },
  { frame: 536, ptsSec: 17.87, yAvg: 217.7 },
  { frame: 537, ptsSec: 17.9, yAvg: 217.8 },
  { frame: 538, ptsSec: 17.93, yAvg: 234.1 }
];

const events = detectFlickerPulses(samples);
assert.equal(events.length, 2, 'Should detect exactly the 2 flicker pulses and ignore the scene cut');
assert.equal(events[0]?.startFrame, 19);
assert.equal(events[0]?.endFrame, 19);
assert.equal(events[1]?.startFrame, 536);
assert.equal(events[1]?.endFrame, 537);

// 2. Parses ffmpeg signalstats output cleanly (including YMIN/YMAX)
const parsed = parseSignalstatsLuminance([
  'frame:0    pts:0       pts_time:0',
  'lavfi.signalstats.YMIN=16',
  'lavfi.signalstats.YMAX=18',
  'lavfi.signalstats.YAVG=17.0',
  'frame:1    pts:512     pts_time:0.033333',
  'lavfi.signalstats.YMIN=16',
  'lavfi.signalstats.YMAX=240',
  'lavfi.signalstats.YAVG=68.5'
].join('\n'));
assert.equal(parsed.length, 2);
assert.equal(parsed[0]?.yMin, 16);
assert.equal(parsed[0]?.yMax, 18);
assert.equal(parsed[1]?.yAvg, 68.5);

// 3. Detects solid/blank opening frame on dark or light theme
const blankOpening = detectOpeningBlankFrame([
  { frame: 0, ptsSec: 0, yAvg: 17, yMin: 16, yMax: 18 },
  ...Array.from({ length: 20 }, (_, i) => ({ frame: i + 1, ptsSec: (i + 1) / 30, yAvg: 65, yMin: 16, yMax: 235 }))
]);
assert.equal(blankOpening?.kind, 'blank_opening_frame');
assert.equal(blankOpening?.startFrame, 0);

const clearOpening = detectOpeningBlankFrame(
  Array.from({ length: 20 }, (_, i) => ({ frame: i, ptsSec: i / 30, yAvg: 65, yMin: 16, yMax: 235 }))
);
assert.equal(clearOpening, null);

// 4. Default uses hardware-accelerated ANGLE + multi-core concurrency; presets and safeMode behave cleanly
assert.ok(resolveRemotionConcurrency(false, 'darwin') >= 2);
assert.equal(resolveRemotionConcurrency(true, 'darwin'), 1);
assert.equal(resolveRemotionConcurrency(true, 'linux'), 1);
assert.equal(resolveRemotionGlBackend(false), 'angle');
assert.equal(resolveRemotionGlBackend(true), 'swangle');
assert.equal(resolveRemotionConcurrency(false, 'darwin', { mode: 'balanced' }), 2);
assert.equal(resolveRemotionConcurrency(false, 'darwin', { mode: 'safe' }), 1);
assert.equal(resolveRemotionConcurrency(false, 'darwin', { mode: 'fast', concurrency: 3 }), 3);
assert.equal(resolveRemotionGlBackend(false, { mode: 'safe' }), 'swangle');

console.log('remotion-render-qa tests passed');
