import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { websiteResearchEvidenceSchema, websiteResearchSkill } from '@maxsocial/shared';
import { clipDuration, recordingSegments, remapEvents, trimFilter } from './website-recording.js';
import { WebsiteTools, websiteToolsAvailable, type readWebsiteBytes } from './website-tools.js';
import { stageWebsiteEvidence } from './website-materials.js';
import { recordingHighlights } from './video-timeline.js';
import type { AgentTask } from './runtime-client.js';

// Idle time between agent decisions is removed; events are remapped onto the trimmed clip.
const events = [{ at: 12, action: 'click' as const, label: '查看说明', target: { left: .1, top: .2, width: .2, height: .05 } },
  { at: 13.5, action: 'scroll' as const, label: 'down' }, { at: 40, action: 'click' as const, label: '下一页' }];
const segments = recordingSegments(events, 10, 41);
assert.deepEqual(segments, [{ from: 10, to: 15.3 }, { from: 39.3, to: 41 }]);
assert.equal(clipDuration(segments), 7);
assert.deepEqual(remapEvents(events, segments).map(event => [event.at, event.action]), [[2, 'click'], [3.5, 'scroll'], [6, 'click']]);
assert.match(trimFilter(segments), /concat=n=2:v=1:a=0/);
assert.deepEqual(recordingHighlights({ url: 'u', sha256: 's', path: 'p', title: 't', description: 'd', media: 'video',
  events: remapEvents(events, segments) }, 5), [{ label: '查看说明', at: 1.75, target: events[0]!.target }]);

const root = await mkdtemp(join(tmpdir(), 'maxsocial-recording-test-'));
const origin = 'https://recording-fixture.example.com';
const html = `<html><head><meta charset="utf-8"><title>Recording fixture</title><style>body{font:24px sans-serif;margin:40px}#detail{display:none}
  .open #detail{display:block}main{height:2400px}</style></head><body><main><h1>Public product</h1>
  <p>A public tool for collecting visual references and inspecting useful examples.</p>
  <button type="button" onclick="document.body.classList.add('open')">查看说明</button>
  <p id="detail">Official detail: filters narrow the reference grid.</p></main></body></html>`;
const reader: typeof readWebsiteBytes = async url => ({ status: 200, url, type: 'text/html', headers: { 'content-type': 'text/html' }, bytes: Buffer.from(html) });
try {
  if (!websiteToolsAvailable()) console.log('Optional Chromium recording integration skipped: no browser installed.');
  else {
    const workdir = join(root, 'source/workdir');
    const tools = new WebsiteTools([origin], workdir, undefined, reader);
    const opened = await tools.open(origin);
    await assert.rejects(tools.stopRecording(), /No recording/);
    await tools.startRecording('展开官方说明');
    await assert.rejects(tools.startRecording('again'), /already/);
    await tools.click(opened.controls!.find(control => control.text === '查看说明')!.ref);
    await new Promise(resolve => setTimeout(resolve, 3000)); // the agent thinking between actions
    await tools.scroll('down');
    await tools.stopRecording();
    await tools.close();
    const recording = tools.assets.find(asset => asset.method === 'browser_recording');
    assert.ok(recording, 'a recording asset is produced');
    assert.match(recording.path, /^research\/assets\/[a-f\d]{16}\.mp4$/);
    assert.ok(recording.duration! >= 2.5 && recording.duration! < 6, `idle time trimmed, got ${recording.duration}`);
    const click = recording.events!.find(event => event.action === 'click')!;
    assert.ok(click.target && click.target.width > 0 && click.target.left < 1, 'click target is logged in viewport fractions');
    assert.ok((await stat(join(workdir, recording.path))).size > 1000);
    await assert.rejects(stat(join(workdir, 'research/raw-video')), /ENOENT/);
    const evidence = websiteResearchEvidenceSchema.parse({ workspaceId: 'workspace-a', taskId: 'source',
      skill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 },
      summary: 'fixture', facts: [], assets: tools.assets, gaps: [] });
    await mkdir(join(workdir, 'research'), { recursive: true });
    await writeFile(join(workdir, 'research/research.json'), JSON.stringify({ ...evidence, observations: [], actions: [] }));
    const destination = join(root, 'production/workdir/remotion/public/assets');
    await mkdir(destination, { recursive: true });
    const staged = await stageWebsiteEvidence({ workspaceId: 'workspace-a', input: { websiteEvidence: evidence, websiteResearchTaskId: 'source' } } as unknown as AgentTask,
      join(root, 'production/workdir'), destination);
    assert.equal(staged?.recordings.length, 1);
    assert.equal(staged?.images.length, 0);
    assert.equal(staged?.recordings[0]?.media, 'video');
  }
  assert.ok(!websiteResearchEvidenceSchema.shape.assets.element.safeParse({ path: 'research/assets/abc.mp4', url: origin, document: origin, title: 't',
    description: 'd', sha256: 'a'.repeat(64), capturedAt: new Date().toISOString(), method: 'browser_capture' }).success, 'mp4 requires the recording method');
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log('website recording tests passed');
