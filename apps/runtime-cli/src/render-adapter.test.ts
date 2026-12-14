import assert from 'node:assert/strict';
import {
  compareFrameHashes,
  createRemotionRenderAdapter,
  resolveRenderAdapter
} from './render-adapter.js';
import {
  buildChromiumLaunchArgs,
  buildFfmpegVideoEncodeArgs,
  createHtmlPlayerRenderAdapter
} from './html-player-adapter.js';

// 1. Both adapters build deterministic CLI commands under the same contract
const fakeRun = async (binary: string, args: string[]) => ({ stdout: `${binary} ${args.join(' ')}`, stderr: '' });
const remotion = createRemotionRenderAdapter(fakeRun);
const htmlPlayer = createHtmlPlayerRenderAdapter();

assert.equal(remotion.id, 'remotion');
assert.equal(htmlPlayer.id, 'html-player');
assert.ok(remotion.describe().length > 10);
assert.ok(htmlPlayer.describe().length > 10);

const remotionCmd = remotion.buildCommand({
  entry: 'src/index.ts',
  composition: 'Episode',
  outputPath: 'out/final.mp4',
  safeMode: true
});
assert.equal(remotionCmd.binary, 'npx');
assert.ok(remotionCmd.args.includes('render'));
assert.ok(remotionCmd.args.includes('--concurrency=1'));
assert.ok(remotionCmd.args.includes('--gl=swangle'));

const htmlCmd = htmlPlayer.buildCommand({
  entry: 'index.html',
  outputPath: 'out/film.mp4'
});
assert.equal(htmlCmd.binary, 'html-player');
assert.deepEqual(htmlCmd.args, ['--entry', 'index.html', '--output', 'out/film.mp4']);

// 2. Hardware acceleration helpers produce GPU + VideoToolbox/NVENC/x264 args cleanly
assert.ok(buildChromiumLaunchArgs(true).includes('--enable-gpu-rasterization'));
assert.ok(buildChromiumLaunchArgs(false).includes('--disable-gpu'));
assert.ok(buildFfmpegVideoEncodeArgs('h264_videotoolbox').includes('h264_videotoolbox'));
assert.ok(buildFfmpegVideoEncodeArgs('h264_nvenc').includes('h264_nvenc'));
assert.ok(buildFfmpegVideoEncodeArgs('libx264').includes('libx264'));

// 3. Probe reports structured availability without throwing
const okProbe = await remotion.probe();
assert.equal(okProbe.ok, true);
const failingAdapter = resolveRenderAdapter('remotion', async () => { throw new Error('not installed'); });
const failProbe = await failingAdapter.probe();
assert.equal(failProbe.ok, false);
assert.ok(failProbe.why.includes('not installed'));

// 4. Determinism frame-hash comparison catches mismatches and empty samples
const passReport = compareFrameHashes(
  'html-player',
  [{ timeSec: 0, sha256: 'aaa', bytes: 100 }, { timeSec: 2.5, sha256: 'bbb', bytes: 100 }],
  [{ timeSec: 0, sha256: 'aaa', bytes: 100 }, { timeSec: 2.5, sha256: 'bbb', bytes: 100 }]
);
assert.equal(passReport.ok, true);
assert.equal(passReport.checkedFrames, 2);
assert.equal(passReport.mismatches.length, 0);

const failReport = compareFrameHashes(
  'html-player',
  [{ timeSec: 0, sha256: 'aaa', bytes: 100 }, { timeSec: 2.5, sha256: 'bbb', bytes: 100 }],
  [{ timeSec: 0, sha256: 'aaa', bytes: 100 }, { timeSec: 2.5, sha256: 'ccc', bytes: 100 }]
);
assert.equal(failReport.ok, false);
assert.equal(failReport.mismatches.length, 1);
assert.equal(failReport.mismatches[0]?.timeSec, 2.5);

assert.equal(compareFrameHashes('html-player', [], []).ok, false, 'Empty samples must never pass determinism gate');

console.log('render-adapter tests passed');
