import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureHtmlSnapshots, resolveHtmlPlayerChromePath } from './html-player-adapter.js';
import { buildMotionHtmlDocument, measuredEasings, resolveDimensions } from './html-scene-kit.js';
import { compareFrameHashes, hashVideoFrames, resolveRenderAdapter } from './render-adapter.js';

// 1. Dimensions & measured easings sanity
assert.deepEqual(resolveDimensions('16:9'), { width: 1920, height: 1080 });
assert.deepEqual(resolveDimensions('9:16'), { width: 1080, height: 1920 });
assert.ok(measuredEasings.snapSettle.startsWith('cubic-bezier('));

// 2. Generated HTML passes strict determinism static contract (no Math.random / Date.now / setInterval)
const html16x9 = buildMotionHtmlDocument({
  title: 'MaxSocial Motion Engine',
  aspectRatio: '16:9',
  fps: 10,
  duration: 1.0,
  shots: [
    { id: 's1', start: 0, end: 0.4, kind: 'chapter_card', stepNumber: '01', title: '开场亮点', subtitle: 'Pure MIT HTML Engine' },
    { id: 's2', start: 0.4, end: 1.0, kind: 'stage_card', stepNumber: '02', badge: 'DEMO', title: '录屏容器化展示', subtitle: '带 3D 倾斜与局部聚焦' }
  ],
  captions: [
    { start: 0, end: 1.0, text: '一条视频掌握无授权顾虑的代码动效引擎', secondary: 'Pure MIT deterministic motion engine', highlight: '代码动效引擎' }
  ]
});
assert.ok(html16x9.includes('window.MAXSOCIAL_PLAYER'));
assert.ok(html16x9.includes('window.renderAt'));
assert.ok(html16x9.includes('dbg-scrub'));
assert.ok(!/Math\.random|Date\.now|setInterval/u.test(html16x9), 'Generated HTML must be strictly deterministic');

const html9x16 = buildMotionHtmlDocument({
  title: 'Vertical Demo',
  aspectRatio: '9:16',
  duration: 1.0,
  shots: [{ id: 's1', start: 0, end: 1.0, kind: 'metric_punch', title: '30%', subtitle: '静止画面红线' }]
});
assert.ok(html9x16.includes('width: 1080px;') && html9x16.includes('height: 1920px;'));

// 3. RenderAdapter registry resolves html-player cleanly
const adapter = resolveRenderAdapter('html-player');
assert.equal(adapter.id, 'html-player');
const probe = await adapter.probe();
assert.equal(typeof probe.ok, 'boolean');

// 4. Real end-to-end snapshot + deterministic MP4 render when Chrome is installed locally
if (probe.ok && resolveHtmlPlayerChromePath()) {
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-html-player-'));
  try {
    const entry = join(dir, 'index.html');
    const mp4A = join(dir, 'out-a.mp4');
    const mp4B = join(dir, 'out-b.mp4');
    await writeFile(entry, html16x9, 'utf8');

    const snapped = await captureHtmlSnapshots({ entry, timesSec: [0.1, 0.6], outDir: join(dir, 'shots') });
    assert.equal(snapped.meta.width, 1920);
    assert.equal(snapped.meta.height, 1080);
    assert.equal(snapped.snapshots.length, 2);
    assert.ok((await stat(snapped.snapshots[0]!.path)).size > 1000);

    // Verify default hardware-accelerated render succeeds
    const mp4Hw = join(dir, 'out-hw.mp4');
    const resHw = await adapter.render({ entry, outputPath: mp4Hw });
    assert.ok(resHw.byteSize > 1000);

    // Verify safeMode produces bit-for-bit deterministic output across runs
    const resA = await adapter.render({ entry, outputPath: mp4A, safeMode: true });
    const resB = await adapter.render({ entry, outputPath: mp4B, safeMode: true });
    assert.ok(resA.byteSize > 1000 && resB.byteSize > 1000);

    const hashesA = await hashVideoFrames(mp4A, [0.1, 0.6]);
    const hashesB = await hashVideoFrames(mp4B, [0.1, 0.6]);
    const det = compareFrameHashes('html-player', hashesA, hashesB);
    assert.equal(det.ok, true, `Determinism mismatch: ${JSON.stringify(det.mismatches)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

console.log('html-player-adapter tests passed');
