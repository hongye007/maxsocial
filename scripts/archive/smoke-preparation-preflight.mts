import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, mkdtemp, mkdir, cp, rm, appendFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { loadServerEnv } from '../../packages/config/dist/index.js';
loadServerEnv();
const sources = [process.env.MAXSOCIAL_PREPARATION_EPISODE_A, process.env.MAXSOCIAL_PREPARATION_EPISODE_B];
if (sources.some((s) => !s)) throw new Error('Provide both real prepared episode directories. No TTS or publishing is performed.');
const api = process.env.API_URL ?? 'http://localhost:4000', web = process.env.WEB_URL ?? 'http://localhost:3000';
const root = await mkdtemp(join(tmpdir(), 'maxsocial-preparation-e2e-')), directory = join(root, 'episodes'); await mkdir(directory);
const episodes = [join(directory, 'episode-a'), join(directory, 'episode-b')];
for (const [i, source] of sources.entries()) await cp(source!, episodes[i], { recursive: true, filter: (p) => !['node_modules', '.git', '.hyperframes', 'renders', 'snapshots', 'final-qa'].includes(basename(p)) });
const db = new PrismaClient(); const stamp = Date.now(); let owner: any;
const evidence: any = { root, startedAt: new Date().toISOString(), externalPublication: false, sourceEpisodes: sources, stages: [] };
const checkpoint = async (name: string, details: unknown) => { evidence.stages.push({ name, at: new Date().toISOString(), details }); await writeFile(join(root, 'acceptance.json'), JSON.stringify(evidence, null, 2)); console.log(`PASS preparation: ${name}`); };
async function call(path: string, body?: unknown, status = body === undefined ? 200 : 201, token = owner?.token) { const r = await fetch(api + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) }); const j = await r.json(); assert.equal(r.status, status, `${path}: ${JSON.stringify(j)}`); return j; }
const providers = [{ providerId: 'hyperframes', configured: true, capabilities: ['render', 'recipe_github_trending_v1', 'prepared_project_check'], credentialMode: 'none', settingKeys: [] }];
const loader = createRequire(new URL('../../apps/runtime-cli/package.json', import.meta.url)).resolve('tsx/esm');
let config: any; const counterFile = join(root, 'executions.txt');
async function worker() { const file = join(root, 'private-worker.json'); await writeFile(file, JSON.stringify({ config, providers, recoveryOnly: false, proxyUrl: api, directory, artifactRoot: join(root, 'artifacts'), counterFile }), { mode: 0o600 }); const { stdout } = await promisify(execFile)(process.execPath, ['--import', loader, new URL('./helpers/p0-production-worker.mts', import.meta.url).pathname, file], { timeout: 20 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }); return JSON.parse(stdout.trim().split('\n').at(-1)!); }
const browser = await chromium.launch();
try {
owner = await call('/auth/register', { name: 'Preparation acceptance assistant', email: `preparation-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Preparation real-input acceptance — LOCAL ONLY' });
const workspaceId = owner.workspaceId, wp = `/workspaces/${workspaceId}`;
const outsider = await call('/auth/register', { name: 'Other workspace', email: `preparation-other-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Other acceptance workspace' }, 201, undefined);
const viewer = await call('/auth/register', { name: 'Viewer', email: `preparation-viewer-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Viewer workspace' }, 201, undefined);
await call(`${wp}/members`, { email: `preparation-viewer-${stamp}@example.com`, role: 'viewer' });
const projects = [];
for (const [i, dir] of episodes.entries()) { const episode = JSON.parse(await readFile(join(dir, 'episode.json'), 'utf8')); const topic = await call('/topics', { workspaceId, title: episode.title, sourceType: 'github', sourceUrl: 'https://github.com/trending', sourceNote: 'Reuses the two real editorial pilot inputs; local regression only.', targetPlatforms: ['youtube', 'tiktok'] }); const project = await call('/content-projects', { workspaceId, topicId: topic.id, title: episode.title, brief: await readFile(join(dir, 'BRIEF.md'), 'utf8') }); await call(`${wp}/content-projects/${project.id}/confirm-production-topic`, { confirmation: 'CONFIRM_PRODUCTION_TOPIC' }); projects.push({ ...project, directory: dir, index: i }); }
const defaults = await call(`${wp}/production-defaults`, { expectedRevision: 0, recipeId: 'github-trending-video', recipeVersion: '1.0.0', targetPlatforms: ['youtube', 'tiktok'] });
const runtime = await call('/agent-runtimes', { workspaceId, name: 'Preparation acceptance Runtime', provider: 'local-mock', capabilities: ['render'] });
config = { apiUrl: api, runtimeToken: runtime.token, runtimeId: runtime.runtime.id, workspaceId, name: runtime.runtime.name, capabilities: ['render'] };
await call('/runtime/heartbeat', { capabilities: ['render', 'task_lease_v1', 'prepared_project_check'], providers }, 201, runtime.token);
const project = projects[0], base = `${wp}/content-projects/${project.id}`;
const startPayload = (p: any, key: string, checkId?: string) => ({ workspaceId, projectId: p.id, kind: 'render', script: 'Render locked real pilot project.', output: 'video', requestKey: key, recipe: { id: 'github-trending-video', version: '1.0.0', preparedProjectDirectory: p.directory, ...(checkId ? { preflightTaskId: checkId } : {}) } });
await call('/content-project-media-tasks', startPayload(project, `unchecked-${stamp}`), 409);
assert.equal(await db.agentTask.count({ where: { workspaceId, kind: 'render' } }), 0);
await call(base + '/preparation-checks', { preparedProjectDirectory: project.directory, requestKey: `viewer-${stamp}` }, 403, viewer.token);
await call(base + '/preparation-checks', { preparedProjectDirectory: project.directory, requestKey: `foreign-${stamp}` }, 403, outsider.token);
await checkpoint('unchecked-and-unauthorized-starts-blocked', { workspaceId, projectIds: projects.map((p) => p.id) });
// Deliberately break only isolated copies, preserving both original editorial projects.
await rm(join(episodes[0], 'assets', 'gsap.min.js')); await rm(join(episodes[0], 'assets', 'HiraginoSansGB.ttc')); await rm(join(episodes[0], 'SCRIPT.md'));
const motionFile = join(episodes[0], 'motion-plan.json'), motion = JSON.parse(await readFile(motionFile, 'utf8')); Object.values(motion.projects as Record<string, any>)[0].highlights[1].anchor = 'THIS_ANCHOR_DOES_NOT_EXIST'; await writeFile(motionFile, JSON.stringify(motion));
const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
const attemptedExternal: string[] = []; await context.route('**/*', (route) => { if ([new URL(api).origin, new URL(web).origin].includes(new URL(route.request().url()).origin)) return route.continue(); attemptedExternal.push(route.request().url()); return route.fulfill({ status: 200, body: 'External access disabled.' }); });
await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, owner);
const page = await context.newPage(); const browserErrors: string[] = []; page.on('pageerror', (e) => browserErrors.push(e.message));
await page.goto(`${web}/works?workId=${project.id}`); const production = page.getByRole('region', { name: '作品生产', exact: true }); await expect(production).toBeVisible({ timeout: 45000 });
await production.getByRole('combobox', { name: '产出类型', exact: true }).selectOption('github_trending_video');
await production.getByRole('textbox', { name: 'Runtime 上已准备好的 V2 工程目录', exact: true }).fill(project.directory);
const preparation = production.getByRole('region', { name: '工程准备清单', exact: true }); const start = production.getByRole('button', { name: '启动生产', exact: true });
await expect(start).toBeDisabled();
const requested = page.waitForResponse((r) => r.url().endsWith('/preparation-checks') && r.request().method() === 'POST'); await preparation.getByRole('button', { name: '检查工程准备', exact: true }).click(); const brokenTask = await (await requested).json();
assert.equal((await worker()).status, 'completed');
await expect(preparation.getByRole('status')).toHaveText('工程准备受阻', { timeout: 20000 });
for (const text of ['assets/gsap.min.js', 'assets/HiraginoSansGB.ttc', 'SCRIPT.md', 'THIS_ANCHOR_DOES_NOT_EXIST']) await expect(preparation.getByRole('list', { name: '工程问题清单' })).toContainText(text);
await expect(start).toBeDisabled(); await preparation.screenshot({ path: join(root, '01-grouped-blockers.png') });
const blocked = await db.agentTask.findUniqueOrThrow({ where: { id: brokenTask.id } }); assert.equal((blocked.result as any).preparation.ready, false);
assert.equal((blocked.result as any).preparation.issues.filter((i: any) => i.path === 'assets/gsap.min.js').length, 1, 'Repeated references produce one issue.');
await call('/content-project-media-tasks', startPayload(project, `broken-${stamp}`, brokenTask.id), 409);
const batchInput = { confirmation: 'ENQUEUE_CONFIRMED_WORKS', requestKey: `batch-${stamp}`, defaultId: defaults.id, defaultRevision: defaults.revision, items: projects.map((p) => ({ projectId: p.id, preparedProjectDirectory: p.directory })) };
await call(`${wp}/production-batches`, batchInput, 409); assert.equal(await db.productionBatch.count({ where: { workspaceId } }), 0); assert.equal(await db.agentTask.count({ where: { workspaceId, kind: 'render' } }), 0);
await checkpoint('aggregated-blockers-visible-and-single-batch-gates-enforced', { checkTaskId: brokenTask.id, issues: (blocked.result as any).preparation.issues });
// Repair the same copy, then test request idempotency and a post-check file edit.
await cp(sources[0]!, episodes[0], { recursive: true, filter: (p) => !['node_modules', '.git', '.hyperframes', 'renders', 'snapshots', 'final-qa'].includes(basename(p)) });
const goodRequest = { preparedProjectDirectory: project.directory, requestKey: `repaired-${stamp}` };
const checkA = await call(base + '/preparation-checks', goodRequest); assert.equal((await call(base + '/preparation-checks', goodRequest)).id, checkA.id); assert.equal((await worker()).status, 'completed');
await call('/content-project-media-tasks', startPayload(projects[1], `wrong-work-${stamp}`, checkA.id), 409);
const checkPath = `${wp}/content-projects/${projects[1].id}/preparation-checks`;
const checkB = await call(checkPath, { preparedProjectDirectory: projects[1].directory, requestKey: `second-${stamp}` }); assert.equal((await worker()).status, 'completed');
await db.agentTask.update({ where: { id: checkB.id }, data: { completedAt: new Date(Date.now() - 16 * 60 * 1000) } }); await call('/content-project-media-tasks', startPayload(projects[1], `expired-${stamp}`, checkB.id), 409); await db.agentTask.update({ where: { id: checkB.id }, data: { completedAt: new Date() } });
const guarded = await call('/content-project-media-tasks', startPayload(project, `changed-${stamp}`, checkA.id));
const otherRuntime = await call('/agent-runtimes', { workspaceId, name: 'Other Runtime cannot reuse the inspection', provider: 'local-mock', capabilities: ['render'] });
await call('/runtime/heartbeat', { capabilities: ['render', 'task_lease_v1', 'prepared_project_check'], providers }, 201, otherRuntime.token);
const wrongClaim = await call('/runtime/tasks/claim', { capabilities: ['render', 'prepared_project_check'], requestKey: `other-runtime-${stamp}` }, 201, otherRuntime.token); assert.equal(wrongClaim.task, null);
await appendFile(join(project.directory, 'SCRIPT.md'), '\nChanged after preparation check.\n'); assert.equal((await worker()).status, 'failed');
const stopped = await db.agentTask.findUniqueOrThrow({ where: { id: guarded.task.id }, include: { artifacts: true, assets: true } }); assert.equal(stopped.artifacts.length, 0); assert.equal(stopped.assets.length, 0); assert.match(stopped.failureReason!, /changed|incomplete/);
await checkpoint('freshness-workspace-binding-and-post-check-change-fenced-before-render', { expiredCheckRejected: true, otherRuntimeClaimRejected: true, changedTaskId: stopped.id, changedTaskArtifacts: 0, originalInputsPreserved: true });
// Fix the edit, recheck from the UI, start one real render from the work, then render the other through the batch gate.
await cp(join(sources[0]!, 'SCRIPT.md'), join(project.directory, 'SCRIPT.md'));
await page.reload(); const production2 = page.getByRole('region', { name: '作品生产', exact: true }); await production2.getByRole('combobox', { name: '产出类型', exact: true }).selectOption('github_trending_video'); await production2.getByRole('textbox', { name: 'Runtime 上已准备好的 V2 工程目录', exact: true }).fill(project.directory);
const prep2 = production2.getByRole('region', { name: '工程准备清单', exact: true }); const nextCheckResponse = page.waitForResponse((r) => r.url().endsWith('/preparation-checks') && r.request().method() === 'POST'); await prep2.getByRole('button', { name: '检查工程准备', exact: true }).click(); const finalCheck = await (await nextCheckResponse).json(); assert.equal((await worker()).status, 'completed');
await call('/content-project-media-tasks', startPayload(project, `superseded-check-${stamp}`, checkA.id), 409); await expect(prep2.getByRole('status')).toHaveText('工程准备通过', { timeout: 20000 });
await prep2.screenshot({ path: join(root, '02-ready-checklist.png') }); const start2 = production2.getByRole('button', { name: '启动生产', exact: true }); await expect(start2).toBeEnabled();
// Failed preflight refresh disables starting without erasing the directory.
await page.route('**/production-preflight', (route) => route.abort()); await production2.getByRole('button', { name: '刷新预检', exact: true }).click(); await expect(start2).toBeDisabled(); await expect(production2.getByRole('textbox', { name: 'Runtime 上已准备好的 V2 工程目录', exact: true })).toHaveValue(project.directory); await page.unroute('**/production-preflight'); await production2.getByRole('button', { name: '刷新预检', exact: true }).click(); await expect(start2).toBeEnabled({ timeout: 15000 });
const started = page.waitForResponse((r) => r.url().endsWith('/content-project-media-tasks') && r.request().method() === 'POST'); await start2.click(); const firstProduction = await (await started).json(); assert.equal((await worker()).status, 'completed');
const validBatchInput = { ...batchInput, requestKey: `valid-batch-${stamp}`, items: [{ projectId: projects[1].id, preparedProjectDirectory: projects[1].directory, preflightTaskId: checkB.id }] };
const batch = await call(`${wp}/production-batches`, validBatchInput); assert.equal((await call(`${wp}/production-batches`, validBatchInput)).id, batch.id); assert.equal((await worker()).status, 'completed');
const realTaskIds = [firstProduction.task.id, batch.items[0].taskId]; const outputs = [];
for (const id of realTaskIds) { const t = await db.agentTask.findUniqueOrThrow({ where: { id }, include: { assets: true, artifacts: true } }); assert.equal(t.status, 'completed'); assert.equal(t.artifacts.length, 5); assert.equal(t.assets.length, 5); assert.equal((t.result as any).dryRun, false); const f = t.assets.find((a) => a.role === 'final_video')!; const response = await fetch(`${api}${wp}/content-projects/${t.projectId}/assets/${f.id}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(createHash('sha256').update(bytes).digest('hex'), (f.metadata as any).production.sha256); outputs.push({ taskId: id, preparation: (t.input as any).preparation, artifactCount: t.artifacts.length, finalAssetId: f.id, bytes: bytes.length }); }
assert.equal((await worker()).status, 'idle'); assert.equal(await db.publishJob.count({ where: { workspaceId } }), 0); assert.equal(await db.asset.count({ where: { workspaceId, agentTask: { kind: 'prepared_project_check' } } }), 0); assert.deepEqual(browserErrors, []); assert.deepEqual(attemptedExternal, []);
await checkpoint('two-real-episodes-render-through-work-and-batch-with-no-publication', { outputs, finalCheckId: finalCheck.id, supersededCheckRejected: true, batchReplaySameId: true, idleAfterQueue: true, browserErrors, publishJobs: 0, preparationAssetCount: 0 });
evidence.status = 'passed'; evidence.completedAt = new Date().toISOString(); await writeFile(join(root, 'acceptance.json'), JSON.stringify(evidence, null, 2)); await writeFile('/tmp/maxsocial-preparation-acceptance.json', JSON.stringify(evidence, null, 2)); console.log(`PASS: work preparation preflight, aggregate blockers, server/batch gates, file-change fence, real renders. Evidence: ${root}`);
await context.close();
} finally { await browser.close(); await db.$disconnect(); }
