import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMotionHtmlDocument } from './html-scene-kit.js';
import { buildOpinionFilmSpec, buildTeleprompterCueSheet, type OpinionBeatInput } from './opinion-video-pipeline.js';

const sampleBeats: OpinionBeatInput[] = [
  {
    role: 'hook',
    narration: '很多人做短视频不火，不是不会剪辑，而是前三秒都在自嗨。',
    visual: '大字反差钩子',
    headline: '短视频不火，错在自嗨',
    badge: '反常识',
    highlight: '前三秒'
  },
  {
    role: 'proof',
    narration: '平台看的是前两秒划走率，不是你准备了多华丽的片头。',
    visual: '数据对比卡',
    headline: '留存比画质更重要',
    metric: { value: '3 秒', label: '决定 70% 的自然流量生死' },
    visualSlot: 'visual_insert'
  },
  {
    role: 'claim',
    narration: '把自我介绍全删掉，第一句直接抛结论或者踩痛点。',
    visual: '前后对比卡',
    headline: '删掉废话，直给结论',
    contrast: {
      beforeLabel: '常见误区',
      beforeText: '大家好我是XX，今天分享三个技巧',
      afterLabel: '高留存改法',
      afterText: '别再做自我介绍了，直接抛反差结论'
    },
    visualSlot: 'visual_insert'
  },
  {
    role: 'cta',
    narration: '你刷到过最让人立刻划走的开头是哪一句？评论区聊聊。',
    visual: '互动收尾',
    headline: '评论区聊聊你的观察',
    visualSlot: 'speaker_primary'
  }
];

test('buildOpinionFilmSpec maps faceless-tts to chapter, metric, and kinetic_quote shots', () => {
  const spec = buildOpinionFilmSpec({
    title: '观点测试',
    presentationMode: 'faceless-tts',
    beats: sampleBeats
  });
  assert.equal(spec.themeId, 'kinetic-bold');
  assert.equal(spec.showHud, false);
  assert.equal(spec.shots[0]?.kind, 'chapter_card');
  assert.equal(spec.shots[1]?.kind, 'metric_punch');
  assert.equal(spec.shots[2]?.kind, 'kinetic_quote');
  assert.ok(spec.captions && spec.captions.length >= 4);
  const html = buildMotionHtmlDocument({ ...spec, aspectRatio: '9:16' });
  assert.ok(html.includes('kinetic-quote'));
  assert.ok(html.includes('MAXSOCIAL_PLAYER'));
});

test('buildOpinionFilmSpec alternates presenter_full and visual inserts in avatar-tts mode', () => {
  const spec = buildOpinionFilmSpec({
    title: '数字人观点',
    presentationMode: 'avatar-tts',
    beats: sampleBeats,
    presenterVideoSrc: 'avatar.mp4'
  });
  assert.equal(spec.themeId, 'night-keynote');
  assert.equal(spec.showHud, false);
  assert.equal(spec.shots[0]?.kind, 'presenter_full');
  assert.equal(spec.shots[1]?.kind, 'metric_punch');
  assert.equal(spec.shots[2]?.kind, 'presenter_pip');
  assert.equal(spec.shots[3]?.kind, 'presenter_full');
  const html = buildMotionHtmlDocument({ ...spec, aspectRatio: '9:16' });
  assert.ok(html.includes('presenter-full'));
  assert.ok(html.includes('presenter-split'));
});

test('buildOpinionFilmSpec alternates jump-cut scales for human-on-camera and builds teleprompter cues', () => {
  const cues = buildTeleprompterCueSheet(sampleBeats);
  assert.equal(cues.length, 4);
  assert.equal(cues[0]?.emphasisKeyword, '前三秒');
  assert.ok(cues[0]!.estimatedSeconds >= 2);

  const humanBeats: OpinionBeatInput[] = sampleBeats.map((b, i) => ({
    ...b,
    visualSlot: i === 2 ? 'visual_insert' : 'speaker_primary'
  }));
  const spec = buildOpinionFilmSpec({
    title: '真人实拍观点',
    presentationMode: 'human-on-camera',
    beats: humanBeats,
    presenterVideoSrc: 'human.mp4'
  });
  assert.equal(spec.themeId, 'warm-editorial');
  assert.equal(spec.shots[0]?.kind, 'presenter_full');
  assert.equal(spec.shots[1]?.kind, 'presenter_full');
  assert.notEqual(spec.shots[0]?.startScale, spec.shots[1]?.startScale);
  assert.equal(spec.shots[2]?.kind, 'presenter_pip');
});

test('buildOpinionFilmSpec renders broll_montage when faceless-tts beats carry real footage clips', () => {
  const brollBeats: OpinionBeatInput[] = [
    {
      ...sampleBeats[0]!,
      brollClips: [
        { id: 'c1', kind: 'image', src: 'desk.jpg', motion: 'zoom-in' },
        { id: 'c2', kind: 'video', src: 'typing.mp4', motion: 'pan-right' }
      ]
    },
    sampleBeats[1]!
  ];
  const spec = buildOpinionFilmSpec({
    title: '真实素材混剪',
    presentationMode: 'faceless-tts',
    beats: brollBeats
  });
  assert.equal(spec.shots[0]?.kind, 'broll_montage');
  assert.equal(spec.shots[0]?.brollClips?.length, 2);
  assert.equal(spec.shots[1]?.kind, 'metric_punch');
  const html = buildMotionHtmlDocument({ ...spec, aspectRatio: '9:16' });
  assert.ok(html.includes('broll-stage'));
  assert.ok(html.includes('broll-vid-beat-01-c2'));
});
