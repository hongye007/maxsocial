// Hermetic smoke for the video direction chain: the pinned Skill, script checks, Copilot routing
// (mocked model) and the API Skill catalog. Needs a running API; no fixtures, media or local CLIs.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';

const { fetch } = globalThis;

const run = (args) => {
  const result = spawnSync('pnpm', args, { stdio: 'inherit', env: process.env });
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed`);
};

run(['--filter', '@maxsocial/shared', 'build']);
run(['--filter', '@maxsocial/shared', 'exec', 'node', '--test', 'tests/video-direction.test.mjs']);
run(['--filter', '@maxsocial/runtime-cli', 'exec', 'tsx', 'src/project-copilot.test.ts']);

const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const request = async (path, options = {}) => {
  const response = await fetch(apiUrl + path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return body;
};
const auth = await request('/auth/register', { method: 'POST', body: JSON.stringify({
  name: 'Video Direction Smoke', email: `video-direction-${randomUUID()}@maxsocial.local`, password: 'MaxSocial123!', workspaceName: 'Video Direction Smoke'
}) });
const skills = await request(`/workspaces/${auth.workspaceId}/builtin-skills`, { headers: { authorization: `Bearer ${auth.token}` } });
const entry = skills.find((skill) => skill.id === 'video-direction');
const bundled = createHash('sha256').update(readFileSync(new URL('../skills/video-direction/SKILL.md', import.meta.url))).digest('hex');
if (!entry || entry.sha256 !== bundled || entry.execution !== 'runtime') throw new Error('The API does not publish the pinned video direction Skill.');
console.log('video direction smoke passed');
