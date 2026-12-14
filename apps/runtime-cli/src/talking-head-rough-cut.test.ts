import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditFactLedger, factLedgerSchema } from '@maxsocial/shared';
import { runControlledProcess } from './controlled-process.js';
import { buildTalkingHeadRoughCutPlan, executeTalkingHeadRoughCut } from './talking-head-rough-cut.js';

// 1. FactLedger schema & audit catches ungrounded verified claims
const validLedger = factLedgerSchema.parse({
  version: 1,
  projectId: 'proj_123',
  about: 'Demo launch video claims',
  claims: [
    { id: 'c1', claim: 'GitHub 3.2k stars', where: 'on-screen', provenance: 'verified', sourceUrl: 'https://github.com/example/repo' },
    { id: 'c2', claim: '一条视频教会你 AI 剪辑', where: 'narration', provenance: 'generated' }
  ]
});
const passAudit = auditFactLedger(validLedger, 'zh');
assert.equal(passAudit.ok, true);
assert.equal(passAudit.verifiedCount, 1);
assert.equal(passAudit.generatedCount, 1);

const badLedger = factLedgerSchema.parse({
  version: 1,
  about: 'Missing evidence test',
  claims: [
    { id: 'c1', claim: 'Speed improved 10x', where: 'on-screen', provenance: 'verified' }
  ]
});
const failAudit = auditFactLedger(badLedger, 'en');
assert.equal(failAudit.ok, false);
assert.deepEqual(failAudit.ungroundedIds, ['c1']);

// 2. Talking-head rough-cut drops fillers, stumbled tails, and earlier repeated takes (keeps last take)
const plan = buildTalkingHeadRoughCutPlan([
  { start: 0.0, end: 3.8, text: 'AI 可视化剪辑器，一条视频教会你使用 AI 剪辑' },
  { start: 4.0, end: 5.5, text: '我就不自己亲自给，呃——' },
  { start: 6.0, end: 7.2, text: '嗯...' },
  { start: 7.5, end: 10.2, text: '因为都教 AI 剪辑了，我就不亲自讲完了' },
  { start: 10.5, end: 13.6, text: '因为都教 AI 剪辑了，我就不亲自讲完了，让我小助手来' }
], 16.0);

assert.equal(plan.decisions[0]?.action, 'keep');
assert.equal(plan.decisions[1]?.action, 'drop');
assert.equal(plan.decisions[1]?.reason, 'filler_or_stumble');
assert.equal(plan.decisions[2]?.action, 'drop');
assert.equal(plan.decisions[2]?.reason, 'filler_or_stumble');
assert.equal(plan.decisions[3]?.action, 'drop');
assert.equal(plan.decisions[3]?.reason, 'repeated_take');
assert.equal(plan.decisions[4]?.action, 'keep');
assert.equal(plan.keptRanges.length, 2);
assert.ok(plan.keptDuration < 8 && plan.droppedDuration > 8);

// 3. End-to-end hermetic FFmpeg lossless rough-cut execution on a synthetic clip
const dir = await mkdtemp(join(tmpdir(), 'maxsocial-roughcut-'));
try {
  const src = join(dir, 'raw.mp4');
  const out = join(dir, 'cut.mp4');
  await runControlledProcess('ffmpeg', [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=6:r=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
    '-c:v', 'libx264', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    src
  ], { timeout: 60000 });
  const res = await executeTalkingHeadRoughCut({
    sourcePath: src,
    outputPath: out,
    workdir: join(dir, 'segs'),
    keptRanges: [{ start: 0, end: 2 }, { start: 4, end: 6 }]
  });
  assert.equal(res.segmentCount, 2);
  assert.ok((await stat(out)).size > 0);
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log('talking-head-rough-cut and fact-ledger tests passed');
