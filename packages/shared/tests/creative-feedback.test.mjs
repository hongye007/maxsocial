import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCreativeFeedbackProfile, classifyFeedback, creativeFeedbackFocus, creativeFeedbackProfileSchema } from '../dist/index.js';

const at = new Date().toISOString();

test('free-text change requests map to categories', () => {
  assert.deepEqual(classifyFeedback('开头太平了，前三秒不抓人'), ['opening']);
  assert.deepEqual(classifyFeedback('字幕挡住了按钮，节奏也太慢'), ['pacing', 'overlap']);
  assert.deepEqual(classifyFeedback('The music is too loud'), ['audio']);
  assert.deepEqual(classifyFeedback('挺好的'), []);
});

test('profile weights human requests above automated findings', () => {
  const profile = buildCreativeFeedbackProfile([
    { source: 'human', text: '开场不够抓人，换个钩子', at },
    { source: 'editorial', category: 'static_hold', at },
    { source: 'editorial', category: 'static_hold', at },
    { source: 'script_check', code: 'reported_speech', at },
    { source: 'script_check', code: 'unknown_code', at }
  ], { windowDays: 90, language: 'zh' });
  assert.ok(creativeFeedbackProfileSchema.safeParse(profile).success);
  assert.deepEqual(profile.reviewed, { human: 1, editorial: 2, scriptChecks: 2 });
  assert.deepEqual(profile.categories.map(category => [category.id, category.count, category.human]), [['opening', 1, 1], ['pacing', 2, 0], ['script', 1, 0]]);
  assert.deepEqual(profile.categories[0].examples, ['开场不够抓人，换个钩子']);
  assert.equal(profile.categories[0].label, '开场不抓人');
});

test('writer focus keeps human or recurring categories only', () => {
  const profile = buildCreativeFeedbackProfile([
    { source: 'human', text: '字幕遮挡了主体', at },
    { source: 'editorial', category: 'material_gap', at },
    { source: 'editorial', category: 'material_gap', at },
    { source: 'script_check', code: 'filler', at }
  ], { windowDays: 90, language: 'en' });
  assert.deepEqual(creativeFeedbackFocus(profile).map(item => item.id), ['overlap', 'material']);
  assert.ok(creativeFeedbackFocus(profile).every(item => item.guidance.length > 20 && !('examples' in item)));
  assert.deepEqual(creativeFeedbackFocus(buildCreativeFeedbackProfile([], { windowDays: 90, language: 'zh' })), []);
});
