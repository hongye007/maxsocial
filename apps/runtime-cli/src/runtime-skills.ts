import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runtimeSkillCatalog, runtimeSkillSampleRecipe, isLocalCliProviderId, type RuntimeSkillId } from '@maxsocial/shared';
import { resolveConfigPath } from './config.js';
import { runControlledProcess } from './controlled-process.js';
import { executeLocalCliAgentTask } from './local-cli-agent-executor.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';

const skillInstallTimeout = 6 * 60_000;

export async function executeRuntimeSkill(task: AgentTask, options: RuntimeExecutionOptions): Promise<RuntimeExecutionResult> {
  const request = task.input.runtimeSkill as { id?: string; commit?: string; versionId?: string; action?: string };
  if (!request.id || !Object.hasOwn(runtimeSkillCatalog, request.id) || !request.versionId || !options.cwd ||
    !/^[a-z0-9_-]+$/i.test(task.workspaceId)) throw new Error('Invalid Runtime Skill request.');
  const skill = runtimeSkillCatalog[request.id as RuntimeSkillId];
  if (request.commit !== skill.commit) throw new Error('This Runtime does not support the pinned Skill revision.');
  const store = join(dirname(resolveConfigPath()), 'skills');
  const library = join(store, task.workspaceId, skill.id, skill.commit);
  const entry = join(library, skill.path, 'SKILL.md');
  const readyMarker = join(library, '.maxsocial-installed');
  const env = { ...process.env, LEMO_OPUSCAR_HOME: library };
  const command = (binary: string, args: string[], cwd: string, timeout = skillInstallTimeout) =>
    runControlledProcess(binary, args, { cwd, env, timeout, signal: options.signal }).catch(error => {
      options.signal?.throwIfAborted();
      throw new Error(`${binary} failed. ${(error.stderr || error.message || '').trim().slice(-900)}`);
    });
  const installed = await readFile(readyMarker, 'utf8').catch(() => '') === skill.commit;
  const report = { skillId: skill.id, skillVersionId: request.versionId, skillCommit: skill.commit };

  if (!installed && request.action === 'install') {
    await options.onEvent?.({ level: 'info', message: 'Installing the pinned Runtime Skill.' });
    if (!(await stat(entry).catch(() => null))) {
      await mkdir(dirname(library), { recursive: true, mode: 0o700 });
      const temporary = await mkdtemp(join(dirname(library), '.install-'));
      try {
        await command('git', ['init', '-q'], temporary);
        await command('git', ['remote', 'add', 'origin', `https://github.com/${skill.repository}.git`], temporary);
        await command('git', ['config', 'remote.origin.promisor', 'true'], temporary);
        await command('git', ['config', 'remote.origin.partialclonefilter', 'blob:none'], temporary);
        await command('git', ['fetch', '--depth=1', '--filter=blob:none', 'origin', skill.commit], temporary);
        await command('git', ['sparse-checkout', 'set', '--no-cone', '/*', '!/styles/*/demo/', '!/styles/*/poster.jpg', '!/styleboard/', '!/docs/frames/', '!/docs/*.jpg'], temporary);
        await command('git', ['checkout', '--detach', '-q', skill.commit], temporary);
        await stat(join(temporary, skill.path, 'SKILL.md'));
        await rename(temporary, library);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
  } else if (!installed) {
    throw new Error('Install the pinned Skill on this Runtime before running it.');
  }
  const { stdout: head } = await command('git', ['rev-parse', 'HEAD'], library, 15_000);
  if (head.trim() !== skill.commit) throw new Error('The installed Skill revision does not match the task.');
  // The upstream installer auto-updates checkouts marked as managed. Keep the checked-out commit fixed.
  await command('git', ['config', '--local', 'lemo.managed', 'false'], library, 15_000);

  if (request.action === 'install') {
    if (!installed) {
      await command('sh', [join(dirname(entry), 'scripts/setup.sh'), 'deps'], library);
      await command('git', ['restore', '--source=HEAD', '--', 'package-lock.json'], library, 15_000);
      await writeFile(readyMarker, skill.commit, { mode: 0o600 });
    }
    const result = { ...report, installed: true, reused: installed };
    return { eventMessage: installed ? 'Existing Runtime Skill installation verified.' : 'Pinned Runtime Skill installed.',
      artifact: { kind: 'report', filename: 'skill-installation.json', contentType: 'application/json', byteSize: 0 }, result };
  }

  const provider = task.input.preferredProviderId;
  if (request.action !== 'sample' || typeof provider !== 'string' || !isLocalCliProviderId(provider)) {
    throw new Error('A configured CLI is required for a Skill sample.');
  }
  await command('git', ['diff', '--quiet', 'HEAD', '--', skill.path, 'AGENTS.md', 'DIRECTOR.md', 'TECHNIQUE.md', 'styles', 'core'], library, 15_000);
  const agentDirectory = provider === 'claude_cli' ? '.claude' : '.agents';
  const skillDirectory = join(options.cwd, agentDirectory, 'skills', skill.id);
  await mkdir(dirname(skillDirectory), { recursive: true, mode: 0o700 });
  await cp(dirname(entry), skillDirectory, { recursive: true, force: false, errorOnExist: true });
  const skillPath = join(skillDirectory, 'SKILL.md');
  const skillSha256 = createHash('sha256').update(await readFile(skillPath)).digest('hex');
  await options.onEvent?.({ level: 'info', message: 'Pinned Skill loaded into the task workspace.',
    metadata: { ...report, provider, skillSha256, reusedInstall: true } });
  const run = await executeLocalCliAgentTask({ ...task, input: {
    preferredProviderId: provider, cliModels: task.input.cliModels, prompt: task.input.prompt, localAttachments: task.input.localAttachments,
    agentName: skill.name,
    instructions: [
      'Use the bundled, pinned Lemo-Opuscar Skill and its requested style guide. The library is already installed at $LEMO_OPUSCAR_HOME. Read its guides and build the requested sample.',
      'This is an approved sample run in MaxSocial. Make creative decisions from the brief and proceed without questions. Use supplied materials only, or draw the visuals in code.',
      'Save the editable composition to film/index.html in this working directory. Implement the Lemo page contract (window.READY, window.DUR and deterministic window.render(t)).',
      'Make a silent, 960×540 preview of 3–12 seconds. Runtime will render and check it using the pinned Lemo renderer. Deliver the page and any local files it needs. Write only into this task directory.'
    ].join('\n')
  } }, { ...options, agentSkill: { name: skill.id, path: skillPath, env } });
  if (run.artifact.metadata?.dryRun !== false || run.artifact.metadata.provider !== provider) {
    throw new Error('The selected CLI did not complete a real Skill run.');
  }
  const film = join(options.cwd, 'film');
  if (!(await lstat(join(film, 'index.html')).catch(() => null))?.isFile()) throw new Error('The Skill did not produce film/index.html.');
  const video = join(options.cwd, 'sample.mp4');
  await options.onEvent?.({ level: 'info', message: 'Rendering the sample with the pinned Lemo renderer.' });
  await command(process.execPath, ['core/render/video.mjs', film, '--size', '960x540', '--fps', '24', '--workers', '2', '--out', video], library);
  const media = await command('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', video], options.cwd, 30_000);
  const probe = JSON.parse(media.stdout) as { streams?: { width: number; height: number }[]; format?: { duration: string } };
  const dimensions = probe.streams?.[0];
  const duration = Number(probe.format?.duration);
  if (dimensions?.width !== 960 || dimensions.height !== 540 || !(duration >= 3 && duration <= 12.1)) {
    throw new Error('The Skill sample did not meet its preview dimensions or duration.');
  }
  const { size } = await stat(video);
  const sha256 = createHash('sha256').update(await readFile(video)).digest('hex');
  const production = { recipeId: runtimeSkillSampleRecipe, recipeVersion: '1.0.0', role: 'preview', sha256,
    ...dimensions, duration, dryRun: false };
  const result = { ...report, provider, skillSha256, reusedInstall: true, ...dimensions, duration, sha256, displayText: '样片已生成。' };
  return { eventMessage: 'Runtime Skill sample rendered and verified.',
    artifact: { kind: 'video', filename: `${skill.id}-${provider}.mp4`, contentType: 'video/mp4',
      byteSize: size, localFilePath: video, metadata: { ...result, production } }, result };
}
