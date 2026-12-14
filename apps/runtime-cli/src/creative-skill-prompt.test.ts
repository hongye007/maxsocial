import assert from 'node:assert/strict';

import { buildCreativeSkillBaseInstructions } from './creative-skill-prompt.js';

const baseInput = {
  skillName: 'MaxSocial Motion',
  skillDirectory: '/app/skills/maxsocial-motion',
  projectDir: '/tmp/skill-film',
  duration: 30,
  width: 1080,
  height: 1920,
  fps: 30,
  silentFilm: false,
  motionMode: 'open' as const,
  reusableVisualAssetCount: 0,
  autoBrollMaterials: [],
  generatedIllustrations: [],
  totalMaterialCount: 0
};

// 1. maxsocial-html must NEVER leak Remotion JSX tags, and MUST reference guides/interactive-ui-primitives.md
const htmlPrompt = buildCreativeSkillBaseInstructions({
  ...baseInput,
  adapter: 'maxsocial-html'
});
assert.equal(htmlPrompt.includes('guides/html-runtime-guide.md'), true);
assert.equal(htmlPrompt.includes('guides/interactive-ui-primitives.md'), true);
assert.equal(htmlPrompt.includes('MaxSocial.createFilm'), true);
assert.equal(htmlPrompt.includes('window.MAXSOCIAL_PLAYER'), true);
assert.equal(htmlPrompt.includes('<StageBackdrop />'), false);
assert.equal(htmlPrompt.includes('<PromoCaptions>'), false);
assert.equal(htmlPrompt.includes('staticFile('), false);
assert.equal(htmlPrompt.includes('src/index.tsx'), false);

// 2. maxsocial-html includes high-taste-craft-guide.md & zero Remotion JSX
assert.equal(htmlPrompt.includes('guides/high-taste-craft-guide.md'), true);
assert.equal(htmlPrompt.includes('src/index.tsx'), false);

console.log('creative skill prompt isolation tests passed');
