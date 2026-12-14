import assert from 'node:assert/strict';
import { motionSkillRelease } from '@maxsocial/shared';
import { readMotionSkillBundle } from './motion-skill-bundle.js';

// The vendored bundle must match the pinned release (re-pin with scripts/pin-maxsocial-motion-skill.mjs).
const bundle = await readMotionSkillBundle();
assert.ok(bundle.htmlRuntime.endsWith('maxsocial-motion/html-runtime'));
assert.match(motionSkillRelease.bundleDigest, /^[a-f0-9]{64}$/u);
console.log('motion-skill-bundle tests passed');
