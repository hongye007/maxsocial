import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { inspectPreparedProject } from './prepared-project-check.js';
import { validatePreparedProjectDirectory } from './prepared-project-path.js';
export { validatePreparedProjectDirectory } from './prepared-project-path.js';
import { productionRecipes } from '@maxsocial/shared';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';

import { runControlledProcess } from './controlled-process.js';

export async function executeGithubTrendingRecipe(task: AgentTask, options: RuntimeExecutionOptions): Promise<RuntimeExecutionResult> {
  const run: typeof runControlledProcess = (command, args, settings = {}) => runControlledProcess(command, args, { ...settings, signal: options.signal });
  const recipe = task.input.recipe as Record<string, unknown>;
  const definition = productionRecipes.find((entry) => entry.id === recipe.id && entry.version === recipe.version);
  if (!definition || typeof recipe.preparedProjectDirectory !== 'string' || !options.cwd) throw new Error('Unsupported recipe version or missing prepared project.');
  const source = await validatePreparedProjectDirectory(recipe.preparedProjectDirectory);

  const templateVersion = 'v2' as const;
  const project = join(options.cwd, 'github-trending-' + templateVersion);
  const skill = process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR ?? join(homedir(), '.codex', 'skills', 'github-trending-video');
  const mode = 'external' as const;
  if (source === project || project.startsWith(`${source}/`)) throw new Error('Prepared project must be outside the task workspace.');
  for (const [filename, expected] of [['build_episode_v2.mjs', definition.builderSha256], ['validate_v2_project.py', definition.validatorSha256]]) {
    const actual = createHash('sha256').update(await readFile(join(skill, 'scripts', filename))).digest('hex');
    if (actual !== expected) throw new Error('Installed Skill implementation differs from this recipe version. Register a new recipe version before upgrading.');
  }
  const before = await inspectPreparedProject(source, false, skill, mode, templateVersion);
  const check = task.input.preparation as { fingerprint?: string; narrationProvider?: string } | undefined;
  if (!check?.fingerprint || !before.ready || before.fingerprint !== check.fingerprint) throw new Error('Prepared project changed or is incomplete. Run preparation preflight again before production.');

  await options.onEvent?.({ level: 'info', message: 'Validating locked GitHub Trending ' + templateVersion + ' project.' });
  await run('python3', [join(skill, 'scripts', 'validate_v2_project.py'), source], { timeout: 30000 });
  await cp(source, project, { recursive: true, filter: (path) => !['node_modules', '.git', '.hyperframes', 'renders'].includes(basename(path)) });
  const copied = await inspectPreparedProject(project, false, skill, mode, templateVersion);
  if (!copied.ready || copied.fingerprint !== before.fingerprint) throw new Error('Prepared project changed during staging. Run preflight again.');
  await cp(join(skill, 'scripts', 'build_episode_v2.mjs'), join(project, 'build-composition.mjs'));
  await run(process.execPath, [join(project, 'build-composition.mjs')], { timeout: 30000 });
  const output = join(options.cwd, 'deliverables');
  await mkdir(output, { recursive: true });
  const compositionCheck = await run('npx', ['--yes', 'hyperframes@0.8.46', 'check', project, '--json'], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
  const checks = JSON.parse(compositionCheck.stdout);
  if (!checks.ok) throw new Error('HyperFrames composition validation failed.');
  const finalPath = join(output, 'final.mp4');
  await options.onEvent?.({ level: 'info', message: 'Rendering real 1440×1920 final video. No dry-run fallback.' });
  await run('npx', ['--yes', 'hyperframes@0.8.46', 'render', project, '--quality', 'delivery', '--output', finalPath], { timeout: definition.timeoutSeconds * 1000, maxBuffer: 8 * 1024 * 1024 });
  const previewPath = join(output, 'preview.mp4');
  await run('ffmpeg', ['-y', '-i', finalPath, '-vf', 'scale=480:640', '-c:v', 'libx264', '-preset', 'fast', '-crf', '28', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', previewPath], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
  const timeline = JSON.parse(await readFile(join(project, 'timeline.json'), 'utf8'));
  const artifacts = [];
  for (const [role, path] of [['preview', previewPath], ['final_video', finalPath]] as const) {
    const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path])).stdout);
    const video = probe.streams.find((stream: { codec_type: string }) => stream.codec_type === 'video');
    const audio = probe.streams.some((stream: { codec_type: string }) => stream.codec_type === 'audio');
    const duration = Number(probe.format.duration);
    if (!video || !audio || Math.abs(duration - timeline.composition_duration) > 0.15) throw new Error('Rendered media failed duration/video/audio QA.');
    if (role === 'final_video' && (video.width !== 1440 || video.height !== 1920)) throw new Error('Unexpected final dimensions.');
    artifacts.push(await artifact(role, path, 'video', 'video/mp4', { width: video.width, height: video.height, duration }));
  }
  // Retain locked script/facts and rendering evidence with this exact recipe run.
  for (const [role, filename] of [['script', 'SCRIPT.md'], ['sources', 'episode.json']] as const) {
    const path = join(output, filename);
    await cp(join(project, filename), path);
    artifacts.push(await artifact(role, path, 'report', filename.endsWith('.json') ? 'application/json' : 'text/markdown'));
  }
  const visualQa = await run('ffmpeg', ['-i', finalPath, '-vf', 'blackdetect=d=0.5:pix_th=0.02', '-af', 'silencedetect=n=-45dB:d=3', '-f', 'null', '-'], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
  const qaFindings = visualQa.stderr.split('\n').filter((line) => /black_start:|silence_start:|silence_end:/.test(line));
  if (qaFindings.some((line) => line.includes('black_start:'))) throw new Error('Final render contains a sustained black frame interval.');
  const reportPath = join(output, 'qa.json');
  await writeFile(reportPath, JSON.stringify({ recipe: definition, inputDirectory: source, templateVersion,
    dryRun: false, checks, qaFindings,
    builderSha256: createHash('sha256').update(await readFile(join(project, 'build-composition.mjs'))).digest('hex'),
    artifacts: artifacts.map((entry) => ({ filename: entry.filename, ...entry.metadata.production })), exportedNotPublished: true }, null, 2));
  artifacts.push(await artifact('qa_report', reportPath, 'report', 'application/json'));
  await options.onEvent?.({ level: 'info', message: 'Real preview and final video passed media QA; awaiting human review.' });
  return { eventMessage: 'GitHub Trending ' + templateVersion + ' rendered real media.', artifact: artifacts[0], artifacts,
    result: { recipe: { id: definition.id, version: definition.version }, templateVersion, dryRun: false, exportedNotPublished: true } };
}

async function artifact(role: string, path: string, kind: string, contentType: string, media = {}) {
  return { filename: path.split('/').at(-1)!, kind, contentType, byteSize: (await stat(path)).size, localFilePath: path,
    metadata: { production: { recipeId: 'github-trending-video', recipeVersion: '1.0.0', role, dryRun: false,
      sha256: createHash('sha256').update(await readFile(path)).digest('hex'), ...media } } };
}
