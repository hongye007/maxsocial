import assert from 'node:assert/strict';
import { resolveFilmMotionSpring, starterCreationTemplates } from '@maxsocial/shared';
import {
  focusDimOpacity,
  motionPrimitivesRuntimeScript,
  splitShortCaptions,
  springProgress
} from './motion-primitives.js';

// 1. Analytical spring starts at 0, overshoots subtly when under-damped, and settles cleanly at 1
assert.equal(springProgress(-0.1), 0);
assert.equal(springProgress(0), 0);
const mid = springProgress(0.25, resolveFilmMotionSpring('punchy'));
assert.ok(mid > 0.7 && mid < 1.25, `Expected punchy spring overshoot near 1, got ${mid}`);
assert.equal(springProgress(1.5, resolveFilmMotionSpring('crisp')), 1);

// 2. Focus dimming holds 1 before nextCue and smoothly dims to minOpacity
assert.equal(focusDimOpacity(2.0, 3.0, 0.36), 1);
assert.equal(focusDimOpacity(4.0, 3.0, 0.36), 0.36);

// 3. Short caption slicer breaks long sentences into 5–13 char punchy pills covering the full window
const pills = splitShortCaptions([
  { start: 0, end: 6, text: '从提需求、聊方案到验收、修改、上线，我全程就用语音跟 Codex 聊' }
], 10);
assert.ok(pills.length >= 4);
assert.equal(pills[0]?.start, 0);
assert.equal(pills.at(-1)?.end, 6);
assert.ok(pills.every(p => p.text.length <= 13));

// 4. All starter creation templates default to pure-MIT html-player engine
assert.ok(starterCreationTemplates.length >= 4);
assert.ok(starterCreationTemplates.every(t => t.production.renderEngine === 'html-player'));
assert.ok(motionPrimitivesRuntimeScript().includes('function spring('));

console.log('motion-primitives tests passed');
