import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  artCheckpointKey,
  loadArtCheckpoint,
  loadVoiceCheckpoint,
  projectCheckpointKey,
  restoreProjectCheckpoint,
  saveArtCheckpoint,
  saveProjectCheckpoint,
  saveVoiceCheckpoint,
  voiceCheckpointKey
} from './creative-skill-checkpoint.js';

test('creative skill 3-stage checkpoint saves and restores voice, art, and project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ms-checkpoint-test-'));
  const cacheRoot = join(root, 'cache');
  const workA = join(root, 'run-a');
  const workB = join(root, 'run-b');
  await mkdir(join(workA, 'src', 'scenes'), { recursive: true });
  await mkdir(join(workA, 'assets'), { recursive: true });
  await mkdir(join(workB, 'src'), { recursive: true });
  await mkdir(join(workB, 'assets'), { recursive: true });

  try {
    // 1. Voice checkpoint
    const script = '你好世界';
    const vKey = voiceCheckpointKey({ workspaceId: 'ws1', projectId: 'proj1', script, voice: 'v1', language: 'zh' });
    const srcMp3 = join(workA, 'narration.mp3');
    await writeFile(srcMp3, Buffer.alloc(2048, 0x55));
    await saveVoiceCheckpoint('proj1', vKey, srcMp3, {
      timing: [{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }, { start: 1, end: 1.5 }, { start: 1.5, end: 2 }],
      provenance: { provider: 'elevenlabs', providerRequestId: 'req-1' },
      duration: 2.0
    }, cacheRoot);

    const restoredMp3 = join(workB, 'narration.mp3');
    const restoredVoice = await loadVoiceCheckpoint('proj1', vKey, Array.from(script).length, restoredMp3, cacheRoot);
    assert.ok(restoredVoice);
    assert.equal(restoredVoice.duration, 2.0);
    assert.equal((await readFile(restoredMp3)).length, 2048);

    // Mismatched char length should miss
    const missVoice = await loadVoiceCheckpoint('proj1', vKey, 99, restoredMp3, cacheRoot);
    assert.equal(missVoice, null);

    // 2. Art checkpoint
    const pngBytes = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(128, 0xaa)]);
    const pngSha = createHash('sha256').update(pngBytes).digest('hex');
    await writeFile(join(workA, 'assets', 'theme-art-0.png'), pngBytes);
    const aKey = artCheckpointKey({
      workspaceId: 'ws1',
      projectId: 'proj1',
      themeName: '轻漫手账',
      prompts: [{ idx: 0, visual: '封面', narration: '开场' }]
    });
    await saveArtCheckpoint('proj1', aKey, join(workA, 'assets'), [{
      path: 'assets/theme-art-0.png',
      title: '插图',
      description: 'desc',
      url: 'generated-illustration:section-0',
      sha256: pngSha
    }], cacheRoot);

    const restoredArt = await loadArtCheckpoint('proj1', aKey, join(workB, 'assets'), cacheRoot);
    assert.ok(restoredArt);
    assert.equal(restoredArt.length, 1);
    assert.deepEqual(await readFile(join(workB, 'assets', 'theme-art-0.png')), pngBytes);

    // 3. Authored project checkpoint
    await writeFile(join(workA, 'shots.json'), JSON.stringify({ shots: [{ id: 's1', start: 0, end: 2 }] }));
    await writeFile(join(workA, 'design.md'), '# Design');
    await writeFile(join(workA, 'src', 'index.tsx'), 'export const Film = () => null;');
    await writeFile(join(workA, 'src', 'scenes', 'Intro.tsx'), 'export const Intro = () => null;');

    const pKey = projectCheckpointKey({
      workspaceId: 'ws1',
      projectId: 'proj1',
      adapter: 'maxsocial-remotion',
      skillCommit: 'abc123',
      motionMode: 'constrained',
      themeId: 'comic',
      aspect: '9:16',
      duration: 2.0,
      script,
      materials: [{ path: 'assets/theme-art-0.png', sha256: pngSha }],
      reusableAssetIds: []
    });
    await saveProjectCheckpoint('proj1', pKey, 'maxsocial-remotion', workA, cacheRoot);

    const restoredProject = await restoreProjectCheckpoint('proj1', pKey, 'maxsocial-remotion', workB, cacheRoot);
    assert.equal(restoredProject, true);
    assert.equal(await readFile(join(workB, 'src', 'index.tsx'), 'utf8'), 'export const Film = () => null;');
    assert.equal(await readFile(join(workB, 'src', 'scenes', 'Intro.tsx'), 'utf8'), 'export const Intro = () => null;');
    assert.equal(await readFile(join(workB, 'design.md'), 'utf8'), '# Design');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
