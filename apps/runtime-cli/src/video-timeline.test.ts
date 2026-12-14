import assert from 'node:assert/strict';
import { remotionNarration } from '@maxsocial/shared';
import { readingPace, readingTiming, timedCaptions } from './video-timeline.js';

// Silent productions: reading-paced timing must match the character layout timedCaptions expects.
const sections = ['刷到一张好看的图，想做同款？', '打开 OpenWeGo。', '看中哪张，直接点开它背后的提示词。'];
const { timing, duration } = readingTiming(sections, 'zh');
assert.equal(timing.length, Array.from(remotionNarration(sections)).length);
for (const [index, entry] of timing.entries()) {
  assert.ok(entry.end > entry.start);
  if (index) assert.ok(Math.abs(entry.start - timing[index - 1].end) < 1e-9);
}
assert.ok(Math.abs(timing[0].start - readingPace.leadInSeconds) < 1e-9);
assert.ok(duration > timing.at(-1)!.end);

const { captions, starts } = timedCaptions(sections, timing, duration, true);
assert.equal(starts.length, sections.length);
assert.ok(captions.length >= sections.length);
assert.ok(captions.every(cue => !/[，,、。；;]$/u.test(cue.text)));
assert.equal(captions.map(cue => cue.text).join('').replace(/[，,、。；;]/gu, ''), sections.join('').replace(/[，,、。；;]/gu, ''));

// Short sections are stretched so each stays on screen long enough to read.
const short = readingTiming(['你好', '再见'], 'zh');
const first = short.timing.slice(0, 2);
assert.ok(first.at(-1)!.end - first[0].start >= readingPace.minimumSectionSeconds - 1e-9);

// English uses its own pace.
const en = readingTiming(['Find a picture you like.', 'Open the prompt behind it.'], 'en');
assert.ok(en.duration > 0 && en.duration < 8);
console.log('remotion-timeline tests passed');

// The real draft from the silent verification run (target 15 s) previously rendered at 22.75 s.
const real = ['你要做新封面，却卡在视觉方向？', 'OpenWeGo，先找视觉参考。', '内容与封面、品牌视觉，按主题浏览。', '看中作品，继续查看完整提示词。', 'OpenWeGo，把灵感带到下一步。'];
const untargeted = readingTiming(real, 'zh');
const targeted = readingTiming(real, 'zh', 15);
console.log('real draft: default', untargeted.duration, 's, target 15 ->', targeted.duration, 's');
assert.ok(Math.abs(targeted.duration - 15) <= 1, 'fits the 15 s target');
assert.equal(targeted.timing.length, Array.from(remotionNarration(real)).length);
// Every caption still respects the fastest readable pace.
for (const cue of timedCaptions(real, targeted.timing, targeted.duration).captions) {
  assert.ok(Array.from(cue.text).length / ((cue.endMs - cue.startMs) / 1000) <= readingPace.zh.maxCharsPerSecond + .6, cue.text);
}
// An impossible target keeps readability instead of the target.
const tight = readingTiming(real, 'zh', 6);
assert.ok(tight.duration > 6);
// A generous target stretches at most maxStretch, no dead air.
const loose = readingTiming(['你好，世界。', '再见。'], 'zh', 60);
assert.ok(loose.duration < 10);
