import assert from 'node:assert/strict';

import {
  getRuntimeSwitchesSnapshot,
  resolveAutoBrollEnabled,
  resolveGenericRenderEngine,
  resolveMotionSkillMode,
  resolveSkillMaxRounds,
  resolveSkillRenderEngine
} from './runtime-switches.js';

// Built-in skill render engine defaults to maxsocial-html
assert.equal(resolveSkillRenderEngine({}, {}), 'maxsocial-html');
assert.equal(resolveSkillRenderEngine({ renderEngine: 'remotion' }, {}), 'maxsocial-html');
assert.equal(resolveSkillRenderEngine({}, { MAXSOCIAL_SKILL_ENGINE: 'remotion' }), 'maxsocial-html');
assert.equal(resolveSkillRenderEngine({}, { MAXSOCIAL_SKILL_ENGINE: 'html' }), 'maxsocial-html');

// Motion skill mode defaults to open unless explicitly constrained
assert.equal(resolveMotionSkillMode(undefined, {}), 'open');
assert.equal(resolveMotionSkillMode({ mode: 'constrained' }, {}), 'constrained');
assert.equal(resolveMotionSkillMode({ mode: 'open' }, { MAXSOCIAL_MOTION_MODE: 'constrained' }), 'open');
assert.equal(resolveMotionSkillMode(undefined, { MAXSOCIAL_MOTION_MODE: 'constrained' }), 'constrained');

// Skill max rounds clamped to 1..4 (defaults to 2 so editorial review actually triggers repair)
assert.equal(resolveSkillMaxRounds({}), 2);
assert.equal(resolveSkillMaxRounds({ MAXSOCIAL_SKILL_MAX_ROUNDS: '3' }), 3);
assert.equal(resolveSkillMaxRounds({ MAXSOCIAL_SKILL_MAX_ROUNDS: '1' }), 1);
assert.equal(resolveSkillMaxRounds({ MAXSOCIAL_SKILL_MAX_ROUNDS: '99' }), 2);
assert.equal(resolveSkillMaxRounds({ MAXSOCIAL_SKILL_MAX_ROUNDS: '0' }), 2);

// Auto B-roll defaults to true and respects false/0
assert.equal(resolveAutoBrollEnabled({}), true);
assert.equal(resolveAutoBrollEnabled({ MAXSOCIAL_AUTO_BROLL_ENABLED: 'false' }), false);
assert.equal(resolveAutoBrollEnabled({ MAXSOCIAL_AUTO_BROLL_ENABLED: '0' }), false);
assert.equal(resolveAutoBrollEnabled({ MAXSOCIAL_AUTO_BROLL_ENABLED: 'true' }), true);

// Generic render engine honors explicit flags and default override
assert.equal(resolveGenericRenderEngine({ htmlPlayerProduction: true }, {}), 'html-player');
assert.equal(resolveGenericRenderEngine({ renderEngine: 'html-player' }, {}), 'html-player');
assert.equal(resolveGenericRenderEngine({ providerId: 'hyperframes' }, { MAXSOCIAL_DEFAULT_RENDER_ENGINE: 'html-player' }), 'hyperframes');
assert.equal(resolveGenericRenderEngine({}, { MAXSOCIAL_DEFAULT_RENDER_ENGINE: 'html-player' }), 'html-player');

const snapshot = getRuntimeSwitchesSnapshot({});
assert.deepEqual(snapshot, {
  skillEngine: 'maxsocial-html',
  defaultMotionMode: 'open',
  skillMaxRounds: 2,
  autoBrollEnabled: true,
  defaultGenericRenderEngine: 'hyperframes'
});

console.log('runtime switches tests passed');
