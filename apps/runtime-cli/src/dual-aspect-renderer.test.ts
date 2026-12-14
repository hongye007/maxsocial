import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderDualAspectFilm } from './dual-aspect-renderer.js';
import { resolveHtmlPlayerChromePath } from './html-player-adapter.js';
import { resolveRenderAdapter } from './render-adapter.js';

const dir = await mkdtemp(join(tmpdir(), 'maxsocial-dual-aspect-'));
try {
  // 1. Safe-zone gate catches 9:16 bottom-bar intrusion while 16:9 passes cleanly
  const unsafeReport = await renderDualAspectFilm({
    spec: {
      title: 'Safe Zone Check',
      duration: 1.0,
      fps: 10,
      shots: [
        {
          id: 's1',
          start: 0,
          end: 1.0,
          kind: 'stage_card',
          title: '底部演示',
          focus: { left: 0.2, top: 0.72, width: 0.5, height: 0.2, label: '底部按钮' }
        }
      ]
    },
    outDir: join(dir, 'unsafe'),
    shapes: ['16:9', '9:16'],
    renderMp4: false
  });
  assert.equal(unsafeReport.shapes['16:9']?.deliveryGates.find(g => g.id === 'safe_zone')?.status, 'pass');
  assert.equal(unsafeReport.shapes['9:16']?.deliveryGates.find(g => g.id === 'safe_zone')?.status, 'fail');

  // 2. Clean single-source spec passes both 16:9 and 9:16 gates and renders dual MP4s when Chrome is present
  const probe = await resolveRenderAdapter('html-player').probe();
  const canRenderMp4 = Boolean(probe.ok && resolveHtmlPlayerChromePath());
  const cleanReport = await renderDualAspectFilm({
    spec: {
      title: 'MaxSocial 一源双出',
      duration: 0.6,
      fps: 10,
      shots: [
        { id: 's1', start: 0, end: 0.3, kind: 'chapter_card', stepNumber: '01', title: '一源双出' },
        { id: 's2', start: 0.3, end: 0.6, kind: 'metric_punch', title: '16:9 + 9:16', subtitle: '同一工程同时交付横竖屏' }
      ],
      captions: [
        { start: 0, end: 0.6, text: '同一套工程一次输出横屏与竖屏', highlight: '横屏与竖屏' }
      ]
    },
    outDir: join(dir, 'clean'),
    shapes: ['16:9', '9:16'],
    renderMp4: canRenderMp4
  });

  for (const shape of ['16:9', '9:16'] as const) {
    const art = cleanReport.shapes[shape];
    assert.ok(art, `Missing artifact for ${shape}`);
    assert.ok((await stat(art.htmlPath)).size > 500);
    assert.equal(art.deliveryGates.find(g => g.id === 'safe_zone')?.status, 'pass');
    assert.equal(art.deliveryGates.find(g => g.id === 'static_ratio')?.status, 'pass');
    if (canRenderMp4) {
      assert.ok(art.mp4Path && (await stat(art.mp4Path)).size > 1000);
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log('dual-aspect-renderer tests passed');
