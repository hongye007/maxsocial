import assert from 'node:assert/strict';
import test from 'node:test';
import { builtinFilmThemes, contrastRatio, creativeSkillChoiceSchema, isMotionSkillChoice, motionSkillCandidate, motionSkillIdentity, validateFilmTheme } from '../dist/index.js';

test('built-in themes pass schema and contrast', () => {
  for (const theme of builtinFilmThemes) {
    assert.equal(validateFilmTheme(theme).ok, true, theme.id);
    assert.ok(contrastRatio(theme.color.accent, theme.color.caption) >= 3, `${theme.id} active caption highlight contrast`);
  }
  assert.equal(new Set(builtinFilmThemes.map(theme => theme.id)).size, builtinFilmThemes.length);
});

test('themes reject low contrast, non-whitelisted fonts, unsafe shadows and out-of-range values', () => {
  const base = structuredClone(builtinFilmThemes[0]);
  const cases = [
    ['low contrast', { ...base, color: { ...base.color, ink: '#DDDDDD' } }],
    ['font', { ...base, font: { ...base.font, body: '"Comic Sans MS", sans-serif' } }],
    ['shadow url', { ...base, shadow: { ...base.shadow, card: 'url(https://x)' } }],
    ['radius', { ...base, radius: { ...base.radius, card: 400 } }],
    ['color format', { ...base, color: { ...base.color, accent: 'red' } }],
    ['extra key', { ...base, script: 'alert(1)' }]
  ];
  for (const [name, theme] of cases) assert.equal(validateFilmTheme(theme).ok, false, name);
});

test('built-in candidate carries a valid creative Skill identity', () => {
  const candidate = motionSkillCandidate();
  assert.equal(candidate.adapter, 'maxsocial-html');
  assert.deepEqual(candidate.styles.map(style => style.id), builtinFilmThemes.map(theme => theme.id));
  const choice = creativeSkillChoiceSchema.parse({ ...motionSkillIdentity, reason: 'fits', style: { name: '纸上工作台', description: 'calm' },
    themeId: 'paper-studio', mode: 'constrained' });
  assert.equal(isMotionSkillChoice(choice), true);
  assert.equal(isMotionSkillChoice({ ...choice, skillVersionId: 'other' }), false);
});
