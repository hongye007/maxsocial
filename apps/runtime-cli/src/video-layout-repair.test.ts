import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import type { RemotionInput } from '@maxsocial/shared';
import { applyLayoutRepairs, editableExplanationCard, layoutRepairs } from './video-layout-repair.js';
import type { EditorialShots } from './video-editorial-repair.js';
import type { Caption } from './video-timeline.js';

const root = await mkdtemp(join(tmpdir(), 'maxsocial-layout-repair-'));
try {
  await mkdir(join(root, 'assets'));
  const original = Buffer.from('verified fixture pixels'), sha256 = createHash('sha256').update(original).digest('hex');
  await writeFile(join(root, 'assets/screen.jpg'), original);
  const material = { kind: 'official_image' as const, path: 'assets/screen.jpg', title: 'Public interface', description: 'Actual controls', url: 'https://example.com/', sha256 };
  const chapters = [0, 4].map((start, i) => ({ id: 'scene-' + i, start, end: start + 4, title: 'Original', layout: 'single', source: '', summary: '', evidence: [], items: [] }));
  const current: EditorialShots = { chapters, storyboard: chapters.map(scene => ({ shotId: scene.id, start: scene.start, end: scene.end, spoken: '', status: 'template_graphic', materials: [] })), materials: [material], warnings: 0 };
  const captions: Caption[] = [{ startMs: 0, endMs: 4000, text: '共有87项。', section: 0, timestampMs: null, confidence: null },
    { startMs: 4000, endMs: 8000, text: '在这里输入。', section: 1, timestampMs: null, confidence: null }];
  const plan = { narration: captions.map(cue => cue.text), sources: ['https://example.com/'], language: 'zh' } as RemotionInput;
  const manifest = { layouts: [{ id: 'single' }, { id: 'cards' }], palette: { accent: '#575BC5' } };
  const decisions = layoutRepairs.parse({ edits: [
    { first: 0, last: 0, title: '公开数量', reason: '显示准确数据', layout: 'cards', items: [{ caption: 0, label: '参考项', value: '87', detail: '按来源说明浏览' }] },
    { first: 1, last: 1, title: '输入位置', reason: '显示真实控件', layout: 'single', items: [{ caption: 1, label: '输入', asset: material.path, target: { left: .2, top: .1, width: .5, height: .4 } }] }
  ] });
  const updated = await applyLayoutRepairs(current, decisions, captions, plan, manifest, root, 1, async () => ({ width: 1000, height: 800 }));
  assert.deepEqual(updated.chapters.map(scene => [scene.start, scene.end]), [[0, 4], [4, 8]]);
  assert.equal(updated.storyboard[0].materials.length, 0, 'Explanation cards must not be misreported as official product pixels');
  assert.equal(updated.storyboard[1].materials[0].derivedFromSha256, sha256);
  assert.match(await readFile(join(root, updated.chapters[1].items[0].path!), 'utf8'), /viewBox="200 80 500 320"/);
  assert.match(await readFile(join(root, updated.chapters[0].items[0].path!), 'utf8'), /内容示意/);
  assert.equal(current.chapters[0].title, 'Original');
  const bad = structuredClone(decisions); bad.edits[0].items[0].value = '999';
  await assert.rejects(applyLayoutRepairs(current, bad, captions, plan, manifest, root, 2, async () => ({ width: 1000, height: 800 })), /数据卡/);
  const unknown = structuredClone(decisions); unknown.edits[1].items[0].asset = 'assets/unverified.jpg';
  await assert.rejects(applyLayoutRepairs(current, unknown, captions, plan, manifest, root, 2, async () => ({ width: 1000, height: 800 })), /未核验/);
  const wrongTime = structuredClone(decisions); wrongTime.edits[1].items[0].caption = 0;
  await assert.rejects(applyLayoutRepairs(current, wrongTime, captions, plan, manifest, root, 2, async () => ({ width: 1000, height: 800 })), /实际口播/);
  const wrongLayout = structuredClone(decisions); wrongLayout.edits[0].layout = 'unsupported';
  await assert.rejects(applyLayoutRepairs(current, wrongLayout, captions, plan, manifest, root, 2, async () => ({ width: 1000, height: 800 })), /版式/);
  await writeFile(join(root, material.path), 'tampered');
  await assert.rejects(applyLayoutRepairs(current, decisions, captions, plan, manifest, root, 2, async () => ({ width: 1000, height: 800 })), /校验值/);
  assert.doesNotMatch(editableExplanationCard({ label: '<script>', detail: 'A&B' }, { accent: 'url(evil)' }), /<script>|url\(evil\)/);
  console.log('Template repairs preserve timing/style, validate source crops and literal values, and label editable explanations');
} finally { await rm(root, { recursive: true, force: true }); }
