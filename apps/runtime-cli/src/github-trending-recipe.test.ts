import assert from 'node:assert/strict';
import { mkdtemp, mkdir, symlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePreparedProjectDirectory, executeGithubTrendingRecipe } from './github-trending-recipe.js';
import { buildGithubNarration, type GithubNarration } from './github-v2-narration.js';

const sections = [{ id: 'overview', lines: ['今天分享五个开源项目。现在来看用途！'] },
  { id: 'project-01', lines: ['Chrome DevTools MCP 可以调试网页。'] }];
const narration = sections.flatMap(section => section.lines).join(' ');
const voice: GithubNarration = { audio: '', provenance: {
  provider: 'elevenlabs', model: 'test', voiceName: 'test', providerRequestId: 'test', alignmentSource: 'provider'
}, timing: [...narration].map((_, i) => ({ start: i * 0.125 + 0.25, end: i * 0.125 + 0.375 })) };
const timed = buildGithubNarration(sections, voice, 10);
assert.equal(timed.timing.characters.map(char => char.text).join(''), narration);
assert.equal(timed.captions[0].start, 0.25);
assert.equal(timed.captions[1].text, '现在来看用途！');
assert.equal(timed.timeline.cues[0].end, timed.timeline.cues[1].start);
assert.match(timed.motionSrt, /今天分享五个开源项目。现在来看用途！/);
const spokenEnd = voice.timing.at(-2)!.end;
assert.equal(buildGithubNarration(sections, voice, spokenEnd + 0.025).captions.at(-1)?.end, spokenEnd + 0.025);
assert.throws(() => buildGithubNarration(sections, voice, spokenEnd - 0.025), /时间戳/);
assert.throws(() => buildGithubNarration(sections, { ...voice, timing: voice.timing.slice(1) }, 10), /时间戳/);
assert.throws(() => buildGithubNarration(sections, voice, 2), /时间戳/);
const newVoice = { ...voice, timing: voice.timing.map(({ start, end }) => ({ start: start * 1.25, end: end * 1.25 })) };
const retimed = buildGithubNarration(sections, newVoice, 12);
assert.equal(retimed.timeline.cues[1].start, timed.timeline.cues[1].start * 1.25);
assert.equal(retimed.captions.find(cue => cue.text.startsWith('Chrome'))?.start, retimed.timeline.cues[1].start);
assert.equal(retimed.timeline.cues[0].end, retimed.timeline.cues[1].start);

const directory = await mkdtemp(join(tmpdir(), 'recipe-grants-'));
const previous = process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT;
const previousSkill = process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR;
try {
  delete process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT;
  await assert.rejects(() => validatePreparedProjectDirectory(directory), /Configure/);
  await mkdir(join(directory, 'trusted'));
  await mkdir(join(directory, 'outside'));
  process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT = join(directory, 'trusted');
  await assert.rejects(() => validatePreparedProjectDirectory(join(directory, 'outside')), /outside/);
  assert.ok(await validatePreparedProjectDirectory(join(directory, 'trusted')));
  const skill = join(directory, 'skill');
  await mkdir(join(skill, 'scripts'), { recursive: true });
  await writeFile(join(skill, 'scripts', 'build_episode_v2.mjs'), 'unreviewed implementation');
  process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR = skill;
  await assert.rejects(() => executeGithubTrendingRecipe({ id: 'task', workspaceId: 'workspace', kind: 'render', status: 'running', input: { recipe: { id: 'github-trending-video', version: '1.0.0', preparedProjectDirectory: join(directory, 'trusted') } } }, { cwd: join(directory, 'work') }), /implementation differs/);
  await symlink(join(directory, 'outside'), join(directory, 'trusted', 'escape'));
  await assert.rejects(() => validatePreparedProjectDirectory(join(directory, 'trusted')), /symbolic/);
} finally {
  if (previous === undefined) delete process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT; else process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT = previous;
  if (previousSkill === undefined) delete process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR; else process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR = previousSkill;
  await rm(directory, { recursive: true, force: true });
}
console.log('recipe local directory grant tests passed');
