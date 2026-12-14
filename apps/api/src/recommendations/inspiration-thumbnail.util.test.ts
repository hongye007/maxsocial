import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inferInspirationIntent } from '@maxsocial/shared';
import {
  computeCandidateTimestamps,
  extractKeyframesFromVideo,
  scoreCandidateFrame
} from './inspiration-thumbnail.util.js';

test('inferInspirationIntent distinguishes subject replication vs style breakdown', () => {
  assert.equal(
    inferInspirationIntent({
      title: '纯欲辣妹街拍穿搭 OOTD 氛围感热舞',
      tags: ['模特', '穿搭']
    }),
    'replicate_subject'
  );

  assert.equal(
    inferInspirationIntent({
      title: '3分钟深度科普：为什么这个开源产品爆了？商业逻辑拆解',
      tags: ['科普', '复盘']
    }),
    'deconstruct_style'
  );

  assert.equal(
    inferInspirationIntent({
      title: '随便记个想法',
      explicitIntent: 'raw_broll'
    }),
    'raw_broll'
  );
});

test('computeCandidateTimestamps skips black intro and outro and adapts by intent', () => {
  const repTs = computeCandidateTimestamps(20, 'replicate_subject', 6);
  const decTs = computeCandidateTimestamps(20, 'deconstruct_style', 6);
  assert.equal(repTs.length, 6);
  assert.equal(decTs.length, 6);
  assert.ok(repTs[0]! > decTs[0]!, 'deconstruct_style captures earlier opening hook than replicate_subject');
  assert.ok(repTs[5]! < 20, 'last timestamp stays inside video duration');
});

test('scoreCandidateFrame rejects near-blank frames and rewards sharp rich frames', () => {
  assert.equal(scoreCandidateFrame(800, 2, 6, 'replicate_subject'), 0);
  const sharpMid = scoreCandidateFrame(36000, 2, 6, 'replicate_subject');
  const blurryEdge = scoreCandidateFrame(9000, 5, 6, 'replicate_subject');
  assert.ok(sharpMid > blurryEdge);
});

test('extractKeyframesFromVideo extracts 6 real candidate frames and picks best frame', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-thumb-test-'));
  try {
    const videoPath = join(dir, 'sample.mp4');
    // Generate a hermetic 4-second synthetic test video (no external files)
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f', 'lavfi',
        '-i', 'testsrc2=size=640x360:rate=24:duration=4',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        videoPath
      ],
      { stdio: 'ignore' }
    );

    const candidatePaths = Array.from({ length: 6 }, (_, i) => join(dir, `cand-${i}.jpg`));
    const result = await extractKeyframesFromVideo({
      videoPath,
      candidatePaths,
      intent: 'replicate_subject'
    });

    assert.equal(result.candidates.length, 6);
    assert.ok(result.selectedIndex >= 0 && result.selectedIndex < 6);
    assert.ok(result.selectedTimestampMs > 0);
    assert.ok(statSync(candidatePaths[result.selectedIndex]!).size > 1500);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
