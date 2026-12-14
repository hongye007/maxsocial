import assert from 'node:assert/strict';
import { remotionEditorialReview } from '@maxsocial/shared';
import { checkEditorialRules, computeStaticHoldRatio, evaluateDeliveryGates, eventSampleTimes } from './video-editorial-rules.js';

const target = { left: .1, top: .1, width: .5, height: .3 };
const beat = (at: number, until: number, extra: Partial<typeof target> = {}) =>
  ({ asset: 'focus-region' as const, version: '1.0.0' as const, at, until, label: '开始创作', target: { ...target, ...extra } });
const image = (path: string) => [{ kind: 'official_image', path }];

const storyboard = [
  { start: 0, end: 3, materials: image('a.png'), motionAssets: [beat(.5, 3.8)] },
  { start: 3, end: 6, materials: image('b.png'), motionAssets: [beat(.4, 2, { width: .05, height: .05 })] },
  { start: 6, end: 17, materials: image('c.png') },
  { start: 17, end: 20, materials: image('c.png') },
  { start: 20, end: 23, materials: image('c.png') }
];
const rules = checkEditorialRules({ storyboard, duration: 23, language: 'zh' });
assert.deepEqual(rules.map(rule => [rule.rule, rule.severity, rule.start]), [
  ['motion_overrun', 'revise', 0],
  ['static_hold_ratio', 'revise', 0],
  ['tiny_target', 'note', 3.4],
  ['long_static_shot', 'revise', 6],
  ['repeated_material', 'note', 6]
]);
assert.ok(rules.every(rule => rule.observation.length <= 180 && rule.remedy.length <= 180));

// Tightened anti-PPT threshold: 5s static shot emits note, 7s emits revise.
const midStatic = checkEditorialRules({
  storyboard: [
    { start: 0, end: 5, materials: image('a.png') },
    { start: 5, end: 20, materials: [{ kind: 'official_video', path: 'demo.mp4' }] }
  ],
  duration: 20,
  language: 'zh'
});
assert.deepEqual(midStatic.map(rule => [rule.rule, rule.severity]), [['long_static_shot', 'note']]);

// 9:16 mobile safe-zone check catches top status, bottom caption bar, and right action rail intrusions.
const verticalIntrusions = checkEditorialRules({
  storyboard: [
    { start: 0, end: 3, materials: image('a.png'), motionAssets: [beat(.3, 2, { left: .2, top: .04, width: .4, height: .2 })] },
    { start: 3, end: 6, materials: image('b.png'), motionAssets: [beat(.3, 2, { left: .2, top: .65, width: .4, height: .22 })] },
    { start: 6, end: 9, materials: image('c.png'), motionAssets: [beat(.3, 2, { left: .70, top: .45, width: .22, height: .2 })] }
  ],
  duration: 9,
  language: 'zh',
  aspectRatio: '9:16'
});
assert.deepEqual(verticalIntrusions.map(rule => rule.rule), ['safe_zone_intrusion', 'safe_zone_intrusion', 'safe_zone_intrusion']);

// Static hold ratio merges overlapping intervals cleanly.
assert.equal(computeStaticHoldRatio([{ start: 0, end: 4 }, { start: 3, end: 6 }], 20), 0.3);

// Delivery hard gates keep unmeasured checks explicit and validate against shared schema.
const gates = evaluateDeliveryGates({
  language: 'zh',
  staticHoldRatio: 0.25,
  openingFrameOk: true,
  loudness: { integratedLufs: -15.2, truePeakDb: -1.4 },
  ruleFindings: [],
  aspectRatio: '9:16'
});
assert.equal(gates.length, 5);
assert.ok(gates.every(gate => gate.status === 'pass'));
const unmeasuredGates = evaluateDeliveryGates({ language: 'en', ruleFindings: [] });
assert.equal(unmeasuredGates.find(gate => gate.id === 'loudness')?.status, 'unmeasured');
assert.equal(unmeasuredGates.find(gate => gate.id === 'opening_frame')?.status, 'unmeasured');

const even = Array.from({ length: 6 }, (_, i) => ({ start: i * 3, end: i * 3 + 3, materials: image(`s${i}.png`), motionAssets: [beat(.5, 2)] }));
assert.deepEqual(checkEditorialRules({ storyboard: even, duration: 18, language: 'en' }).map(rule => rule.rule), ['monotone_pacing']);
assert.deepEqual(checkEditorialRules({ storyboard: even.map((shot, i) => ({ ...shot, end: shot.start + (i % 2 ? 4.5 : 1.8), motionAssets: [beat(.3, 1.5)] })), duration: 18, language: 'en' }), []);

const captions = [{ text: '短句', startMs: 0, endMs: 1000 }, { text: '这是这一段里最长的一条字幕文本', startMs: 4000, endMs: 6000 }];
const samples = eventSampleTimes({ storyboard: storyboard.slice(0, 3), captions, window: { start: 0, end: 10 }, fps: 30 });
assert.deepEqual(samples, [
  { time: 2.93, kind: 'before_cut' }, { time: 3.07, kind: 'after_cut' }, { time: 5, kind: 'longest_caption' },
  { time: 5.93, kind: 'before_cut' }, { time: 6.07, kind: 'after_cut' }
]);

// Rule findings may be reported when the visual reviewer is unavailable, visual findings may not.
const base = { policy: 'remotion_editorial_review_v1', candidateSha256: 'a'.repeat(64), summary: 'x' } as const;
const finding = { category: 'motion_gap', severity: 'revise', start: 0, end: 3, observation: 'o', remedy: 'r', subtitle: '' } as const;
assert.ok(remotionEditorialReview.safeParse({ ...base, verdict: 'review_unavailable', findings: [{ ...finding, source: 'rules' }], deliveryGates: gates }).success);
assert.ok(!remotionEditorialReview.safeParse({ ...base, verdict: 'review_unavailable', findings: [{ ...finding, source: 'visual' }] }).success);
assert.ok(remotionEditorialReview.safeParse({ ...base, verdict: 'revision_required', reviewer: 'codex_cli', findings: [finding], deliveryGates: gates }).success);
console.log('remotion editorial rules tests passed');
