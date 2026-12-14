import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';

import { getFlag, type ParsedArgs } from './args.js';

const catalog = {
  'workspace.creation-tools': { scope: 'workspace', input: 'none', description: 'Read configured creative providers, models and availability.' },
  'project.context': { scope: 'project', input: 'none', description: 'Read revisions, pinned skill, preparations, tasks and files.' },
  'project.voice-preview': { scope: 'project', input: 'none', description: 'Generate a short audition from the current sample subtitles. May use ElevenLabs credits.' },
  'project.voice-preview-history': { scope: 'project', input: '--sample-version-id <id>', description: 'Read recorded voice previews and synthesis parameters for a specific sample version.' },
  'project.github-prepare': { scope: 'project', input: 'GithubPreparationInput', description: 'Queue preparation for a confirmed GitHub project.' },
  'project.production-plan': { scope: 'project', input: 'confirmedRevisionId, skillVersionId, templateVersionId, runtimeId, preparedProjectHandle', description: 'Validate a pinned production plan.' },
  'project.production-authorize': { scope: 'workspace', input: 'planId, planDigest', description: 'Authorize a specific plan after user confirmation (--confirm).' },
  'project.production-start': { scope: 'project', input: 'grantId, planDigest, expectedGeneration', description: 'Queue an authorized render. Returns a task ID.' },
  'task.status': { scope: 'workspace', input: '--task-id <id>', description: 'Read task status, progress and diagnostics.' }
} as const;

type Tool = keyof typeof catalog;
const productionRecipe = 'github-trending-video';

export async function handleProjectCommand(args: ParsedArgs, defaultApiUrl: string) {
  const [area, action, name] = args.command;
  if (area === 'tool' && action === 'list') {
    return Object.entries(catalog).map(([id, tool]) => ({ id, ...tool }));
  }
  if (area === 'tool' && action === 'describe') {
    const tool = requireTool(name);
    return { id: tool, ...catalog[tool] };
  }

  const token = process.env.MAXSOCIAL_USER_TOKEN?.trim();
  if (!token) throw new Error('Set MAXSOCIAL_USER_TOKEN to an authenticated MaxSocial user session token.');
  const apiUrl = new URL(getFlag(args, 'api-url') ?? defaultApiUrl);
  if (apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash ||
      !(apiUrl.protocol === 'https:' || (apiUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(apiUrl.hostname)))) {
    throw new Error('Use an HTTPS API URL or a local HTTP API URL.');
  }

  const workspaceId = requireFlag(args, 'workspace-id');
  const workspace = '/workspaces/' + pathId(workspaceId);
  const request = async (path: string, write?: { body: object; key: string }): Promise<unknown> => {
    const headers = new Headers({ Authorization: 'Bearer ' + token, Accept: 'application/json' });
    if (write) {
      headers.set('Content-Type', 'application/json');
      headers.set('Idempotency-Key', write.key);
    }
    const response = await fetch(apiUrl.href.replace(/\/$/, '') + path, {
      headers, redirect: 'error',
      ...(write ? { method: 'POST', body: JSON.stringify(write.body) } : {})
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = payload?.message;
      throw new Error('MaxSocial API HTTP ' + response.status + (typeof message === 'string' ? ' · ' + message : ''));
    }
    if (payload === null) throw new Error('MaxSocial API returned no JSON.');
    return payload;
  };

  if (area === 'skill' && action === 'list') {
    const [workspaceSkills, builtin] = await Promise.all([
      request(workspace + '/skills'), request(workspace + '/builtin-skills')
    ]) as [unknown[], Array<Record<string, unknown>>];
    return { workspace: workspaceSkills, builtin: builtin.map(skill => Object.fromEntries(
      Object.entries(skill).filter(([field]) => field !== 'content')
    )), executable: [{ id: productionRecipe, workspaceSkillSlug: 'builtin-github-trending-v2-recipe',
      requires: ['project.production-plan', 'project.production-authorize'], tool: 'project.production-start' }] };
  }
  if (area === 'skill' && action === 'show' && name) {
    if (getFlag(args, 'builtin') === 'true') {
      const skills = await request(workspace + '/builtin-skills') as Array<{ id: string }>;
      const skill = skills.find(({ id }) => id === name);
      if (!skill) throw new Error('Unknown built-in skill: ' + name);
      return skill;
    }
    return request(workspace + '/skills/' + pathId(name));
  }

  const skillRun = area === 'skill' && action === 'run' && name === productionRecipe;
  if (!skillRun && !(area === 'tool' && action === 'run')) {
    throw new Error('Unknown command. See --help for available tool and skill commands.');
  }
  const tool = skillRun ? 'project.production-start' : requireTool(name);
  const projectId = catalog[tool].scope === 'project' ? requireFlag(args, 'project-id') : '';
  const project = projectId ? workspace + '/content-projects/' + pathId(projectId) : '';
  const key = getFlag(args, 'idempotency-key') ?? randomUUID();
  switch (tool) {
    case 'workspace.creation-tools':
      return request(workspace + '/creation-channels');
    case 'project.context':
      return request(project + '/context');
    case 'task.status':
      return request(workspace + '/agent-tasks/' + pathId(requireFlag(args, 'task-id')) + '/diagnostics');
    case 'project.voice-preview-history':
      return request(project + '/sample-versions/' + pathId(requireFlag(args, 'sample-version-id')) + '/voice-previews');
    case 'project.voice-preview': {
      const digest = createHash('sha256').update(key).digest('hex');
      const clientMessageId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
      const result = await request(project + '/voice-previews', { key, body: { clientMessageId } }) as { status?: string };
      if (result.status !== 'completed') process.exitCode = result.status === 'pending' ? 2 : 1;
      return { ...result, idempotencyKey: key };
    }
    case 'project.github-prepare':
      return request(project + '/github-preparations', { key, body: await readInput(args) });
    case 'project.production-plan':
      return request(project + '/execution-plans', { key, body: await readInput(args) });
    case 'project.production-authorize':
      if (getFlag(args, 'confirm') !== 'true') throw new Error('Review the plan and supply --confirm to authorize it.');
      return request(workspace + '/capability-grants', { key, body: { ...await readInput(args), explicitConfirmation: true } });
    case 'project.production-start':
      return request('/content-project-media-tasks', { key, body: {
        ...await readInput(args), workspaceId, projectId, contractVersion: 'ms20-domain.v1', requestKey: key,
        ...(skillRun ? { expectedRecipe: productionRecipe } : {})
      } });
  }
}

function requireTool(name: string | undefined): Tool {
  if (!name || !Object.hasOwn(catalog, name)) throw new Error('Unknown tool. Run tool list for available tools.');
  return name as Tool;
}

function requireFlag(args: ParsedArgs, key: string) {
  const value = getFlag(args, key)?.trim();
  if (!value || value === 'true') throw new Error('Missing --' + key + '.');
  return value;
}

function pathId(value: string) {
  if (value === '.' || value === '..') throw new Error('Invalid identifier.');
  return encodeURIComponent(value);
}

async function readInput(args: ParsedArgs): Promise<object> {
  const path = requireFlag(args, 'input');
  const contents = path === '-' ? await text(process.stdin) : await readFile(path, 'utf8');
  let body: unknown;
  try {
    body = JSON.parse(contents);
  } catch {
    throw new Error('--input must contain valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('--input must contain a JSON object.');
  return body;
}
