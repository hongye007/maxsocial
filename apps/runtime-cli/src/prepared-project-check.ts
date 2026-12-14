import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { runControlledProcess } from './controlled-process.js';
import { productionRecipes, type PreparedProjectReport } from '@maxsocial/shared';
import { validatePreparedProjectDirectory } from './prepared-project-path.js';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';

type ProjectInput = { repo: string; slug?: string; display_name?: string; tagline_zh?: string; stars?: number; tags?: unknown[]; media?: Array<{ path?: string; source_url?: string }>; logo?: { path?: string } };
type MotionEntry = { anchor?: string; title?: string };
type Scene = { id: string; start: number; end: number };
type EpisodeInput = { projects?: ProjectInput[]; outro_directions?: unknown[]; intro_voice?: string; outro_voice?: string; episode?: string; week_label?: string };
type MotionInput = { template_version?: string; projects?: Record<string, { highlights?: MotionEntry[]; media?: MotionEntry[] }>; outro?: { direction_anchors?: MotionEntry[]; question_anchor?: string; cta_anchor?: string; finish_anchor?: string } };
type TimelineInput = { cues?: Scene[]; audio_duration: number; composition_duration: number };
type AudioInput = { status?: string; audio_path?: string; srt_path?: string; timestamps_json?: string };
type MetaInput = { templateVersion?: string; templateId?: string; templateCommit?: string; skillCommit?: string; canvas?: { width?: number; height?: number; fps?: number } };

type Group = PreparedProjectReport['issues'][number]['group'];
const ignored = new Set(['node_modules', '.git', '.hyperframes', 'renders', 'snapshots', 'final-qa']);

// Read trusted Runtime-local files only. Never execute project-authored JS during inspection.
export async function inspectPreparedProject(directory: string, enforceGrant = true, skillDirectory?: string, mode: 'external' | 'managed' = 'external', templateVersion: 'v2' | 'v3' = 'v2'): Promise<PreparedProjectReport> {
  const issues: PreparedProjectReport['issues'] = [];
  const issue = (group: Group, code: string, path: string, message: string) => { if (issues.length < 299 && !issues.some((entry) => entry.group === group && entry.code === code && entry.path === path.slice(0, 1500))) issues.push({ group, code, path: path.slice(0, 1500), message: message.slice(0, 1500) }); };
  const root = resolve(directory);
  const report = (fingerprint: string | null): PreparedProjectReport => ({ version: 1, directory, checkedAt: new Date().toISOString(), ready: issues.length === 0 && fingerprint !== null, fingerprint,
    checklist: (['documents', 'resources', 'subtitles', 'recipe'] as const).map((id) => ({ id, status: issues.some((entry) => entry.group === id) ? 'blocked' : 'passed' })), issues });
  try { if (enforceGrant) await validatePreparedProjectDirectory(directory); }
  catch { issue('resources', 'directory_not_authorized', '.', 'Directory is unavailable, outside the Runtime grant, or contains symbolic links.'); return report(null); }
  const files = new Map<string, Buffer>();
  const load = async (path: unknown, group: Group): Promise<Buffer | null> => {
    if (typeof path !== 'string' || !path.trim()) { issue(group, 'path_missing', '.', 'A required local file path is missing.'); return null; }
    const full = resolve(root, path), rel = relative(root, full);
    if (isAbsolute(path) || rel.startsWith('..') || isAbsolute(rel)) { issue(group, 'path_outside_project', path, 'Resource must use a project-relative path.'); return null; }
    if (files.has(rel)) return files.get(rel)!;
    try { const info = await stat(full); if (!info.isFile() || info.size === 0 || info.size > 256 * 1024 * 1024) throw new Error(); const bytes = await readFile(full); files.set(rel, bytes); return bytes; }
    catch { issue(group, 'file_missing_or_empty', path, 'Required file is missing, empty, unreadable or exceeds 256 MB.'); return null; }
  };
  const json = async <T>(name: string, group: Group): Promise<T | null> => { const bytes = await load(name, group); if (!bytes) return null; try { const value = JSON.parse(bytes.toString()); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value as T; } catch { issue(group, 'invalid_json', name, 'Expected a JSON object.'); return null; } };
  const episode = await json<EpisodeInput>('episode.json', 'documents'), motion = await json<MotionInput>('motion-plan.json', 'documents'), timeline = await json<TimelineInput>('timeline.json', 'documents'), audio = await json<AudioInput>('audio_meta.json', 'documents'), meta = await json<MetaInput>('meta.json', 'documents');
  for (const name of ['SCRIPT.md', 'facts.json', 'sources.md']) await load(name, 'documents');
  const template = (await load('template-base.txt', 'documents'))?.toString() ?? '';
  for (const match of template.matchAll(/(?:src=\s*["'](assets\/[^"']+)["']|url\(["']?(assets\/[^)"']+)["']?\))/g)) {
    // Media elements in the base are replaced by the builder; fonts and scripts are retained.
    const path = match[1] ?? match[2]; if (match[2] || /\.(?:js|woff2?|ttf|ttc|otf)$/i.test(path)) await load(path, 'resources');
  }
  await load('assets/gsap.min.js', 'resources');
  for (const name of ['overview-whoosh', 'overview-click', 'highlight-ding']) await load(`assets/audio/sfx/${name}.mp3`, 'resources');
  const rawProjects = Array.isArray(episode?.projects) ? episode.projects : [];
  const projects = rawProjects.filter((p) => p && typeof p === 'object' && !Array.isArray(p));
  if (projects.length !== rawProjects.length) issue('documents', 'project_copy', 'episode.json', 'Project entries must be objects.');
  if (projects.length < 5 || projects.length > 7) issue('documents', 'project_count', 'episode.json', 'This recipe requires 5–7 projects.');
  if (!Array.isArray(episode?.outro_directions) || !episode?.intro_voice || !episode?.outro_voice || !episode?.episode || !episode?.week_label) issue('documents', 'project_copy', 'episode.json', 'Episode intro, outro, identifier, date and directions are required.');
  for (const p of projects) {
    if (!p?.repo || !p.slug || !p.display_name || !p.tagline_zh || !Number.isFinite(p.stars) || !Array.isArray(p.tags)) issue('documents', 'project_copy', 'episode.json', 'Each project needs its repository and Chinese purpose.');
    if (!Array.isArray(p?.media) || p.media.length < 1 || p.media.length > 3) issue('resources', 'project_media', String(p?.repo ?? 'episode.json'), 'Each project needs 1–3 official media items.');
    for (const m of Array.isArray(p?.media) ? p.media : []) { await load(m?.path, 'resources'); if (!m?.source_url) issue('documents', 'source_missing', String(m?.path ?? p.repo), 'Media source URL is required.'); }
    if (p?.logo?.path) await load(p.logo.path, 'resources');
  }
  if (audio?.status !== 'current') issue('documents', 'audio_not_final', 'audio_meta.json', 'Replace structural placeholder audio with the current locked narration.');
  if (audio) { await load(audio.audio_path, 'resources'); await load(audio.timestamps_json, 'subtitles'); }
  const srt = audio ? (await load(audio.srt_path, 'subtitles'))?.toString() : '';
  const time = (s: string) => { const m = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(s); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : NaN; };
  const subtitles: Array<{ start: number; end: number; text: string }> = [];
  let previous = 0;
  for (const block of (srt ?? '').trim().split(/\r?\n\s*\r?\n/).filter(Boolean)) {
    const lines = block.split(/\r?\n/), times = lines[1]?.split(' --> '), start = time(times?.[0] ?? ''), end = time(times?.[1] ?? '');
    if (!Number.isFinite(start + end) || start < previous - .01 || end <= start) issue('subtitles', 'invalid_srt_timing', audio?.srt_path ?? 'audio_meta.json', 'SRT cues must have valid ordered timestamps and positive durations.');
    else subtitles.push({ start, end, text: lines.slice(2).join(' ').trim() }); previous = end;
  }
  if (!subtitles.length) issue('subtitles', 'empty_srt', audio?.srt_path ?? 'audio_meta.json', 'A non-empty final SRT is required.');
  const cues = Array.isArray(timeline?.cues) ? timeline.cues : [];
  const expected = ['overview', ...projects.map((_, i) => `project-${String(i + 1).padStart(2, '0')}`), 'outro'];
  let end = 0;
  for (const id of expected) {
    const matches = cues.filter((c) => c?.id === id), c = matches[0];
    if (matches.length !== 1 || !Number.isFinite(c?.start + c?.end) || c.start < end - .05 || c.end <= c.start) issue('subtitles', 'scene_timing', `timeline.json:${id}`, 'Every scene needs one ordered, non-overlapping interval.');
    if (c) end = c.end;
  }
  const audioDuration = Number(timeline?.audio_duration), compositionDuration = Number(timeline?.composition_duration);
  if (!(audioDuration > 0) || !(compositionDuration >= audioDuration) || Math.abs(end - compositionDuration) > .05 || subtitles.some((s) => s.end > audioDuration + .15)) issue('subtitles', 'duration_mismatch', 'timeline.json', 'SRT, scene bounds and final audio/composition duration must agree.');
  const anchor = (value: unknown, scene: Scene | undefined, path: string) => {
    if (typeof value !== 'string' || !value) { issue('subtitles', 'anchor_missing', path, 'Motion anchor is required.'); return; }
    const matches = subtitles.filter((s) => s.text.includes(value));
    if (!matches.length) issue('subtitles', 'anchor_not_found', path, `Anchor not found within a single SRT cue: ${value}`);
    else if (matches.length !== 1 || !scene || matches[0].start < scene.start - .05 || matches[0].start >= scene.end) issue('subtitles', 'anchor_outside_scene', path, `Anchor is ambiguous or outside its scene: ${value}`);
  };
  projects.forEach((p, i) => {
    const plan = motion?.projects?.[p.repo], scene = cues.find((c) => c?.id === `project-${String(i + 1).padStart(2, '0')}`);
    const minimumCards = mode === 'managed' ? 1 : 3;
    if (!plan || !Array.isArray(plan.highlights) || plan.highlights.length < minimumCards || plan.highlights.length > 5 || !Array.isArray(plan.media) || plan.media.length !== p.media?.length) issue('subtitles', 'motion_plan', `motion-plan.json:${p.repo}`, `Each project needs matching media motions and ${minimumCards}–5 highlight cards.`);
    for (const x of [...(Array.isArray(plan?.media) ? plan.media : []), ...(Array.isArray(plan?.highlights) ? plan.highlights : [])]) anchor(x?.anchor, scene, `motion-plan.json:${p.repo}`);
    for (const x of Array.isArray(plan?.highlights) ? plan.highlights : []) if (typeof x?.title !== 'string' || [...x.title].length > 6) issue('documents', 'highlight_title', p.repo, 'Highlight titles must be at most six characters.');
  });
  const outro = cues.find((c) => c?.id === 'outro');
  for (const x of Array.isArray(motion?.outro?.direction_anchors) ? motion.outro.direction_anchors : []) anchor(x?.anchor, outro, 'motion-plan.json:outro');
  if (motion?.outro?.direction_anchors?.length !== episode?.outro_directions?.length) issue('subtitles', 'outro_count', 'motion-plan.json:outro', 'Outro directions and anchors must match.');
  for (const key of ['question_anchor', 'cta_anchor', 'finish_anchor'] as const) anchor(motion?.outro?.[key], outro, `motion-plan.json:outro.${key}`);
  if (mode === 'managed' && !template.includes('width:1440px; height:1920px')) issue('recipe', 'template_viewport', 'template-base.txt', 'The GitHub template viewport must be 1440×1920.');
  if (meta?.templateVersion !== templateVersion || motion?.template_version !== templateVersion || meta?.canvas?.width !== 1440 || meta?.canvas?.height !== 1920 || meta?.canvas?.fps !== 30 || !template.includes('data-width="1440" data-height="1920"') || !template.includes('.row-logo {') || !template.includes('.detail-media {') || !template.includes('id="design-canvas"') || !template.includes('assets/gsap.min.js')) issue('recipe', 'template_version', 'meta.json', 'Recipe requires the locked 1440×1920 / 30fps template.');
  if (audio?.audio_path && files.has(audio.audio_path)) {
    try {
      const probe: { streams?: Array<{ codec_type?: string }>; format?: { duration?: string } } = JSON.parse((await runControlledProcess('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', resolve(root, audio.audio_path)], { timeout: 15000 })).stdout);
      if (!probe.streams?.some((s) => s.codec_type === 'audio') || Math.abs(Number(probe.format?.duration) - Number(timeline?.audio_duration)) > .15) issue('resources', 'audio_invalid', audio.audio_path, 'Narration must contain audio and match the locked duration.');
    } catch { issue('resources', 'audio_invalid', audio.audio_path, 'Narration could not be probed. Check the audio and Runtime FFprobe installation.'); }
  }
  const definition = productionRecipes.find((r) => r.id === 'github-trending-video' && r.version === '1.0.0')!;
  const skill = skillDirectory ?? process.env.MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR ?? join(homedir(), '.codex', 'skills', 'github-trending-video');
  for (const [file, hash] of [['build_episode_v2.mjs', definition.builderSha256], ['validate_v2_project.py', definition.validatorSha256]]) {
    try { if (createHash('sha256').update(await readFile(join(skill, 'scripts', file))).digest('hex') !== hash) throw new Error(); }
    catch { issue('recipe', 'skill_version', file, 'Installed Skill is missing or differs from this recipe version.'); }
  }
  // Hash the complete staged input tree, excluding outputs and review screenshots.
  const hash = createHash('sha256');
  const walk = async (dir: string) => { for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) { if (ignored.has(entry.name)) continue; const full = join(dir, entry.name); if (entry.isDirectory()) await walk(full); else if (entry.isFile()) { hash.update(relative(root, full)); hash.update('\0'); hash.update(await readFile(full)); hash.update('\0'); } } };
  try { await walk(root); return report(hash.digest('hex')); } catch { issue('resources', 'input_changed', '.', 'Project could not be read consistently. Retry the check.'); return report(null); }
}

export async function executePreparedProjectCheck(task: AgentTask, options: RuntimeExecutionOptions): Promise<RuntimeExecutionResult> {
  options.signal?.throwIfAborted();
  const directory = String(task.input.preparedProjectDirectory ?? '');
  const report = await inspectPreparedProject(directory);
  return { eventMessage: report.ready ? 'Preparation checklist passed; no rendering performed.' : `Preparation blocked by ${report.issues.length} issues; no rendering performed.`, artifacts: [],
    artifact: { kind: 'report', filename: 'preparation.json', contentType: 'application/json', byteSize: 0 }, result: { preparation: report } };
}
