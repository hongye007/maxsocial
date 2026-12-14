import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { isWorkReleaseComplete } from '@maxsocial/shared';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { loadServerEnv } from '../../packages/config/dist/index.js';
loadServerEnv();
const sources = [process.env.MAXSOCIAL_P1_EPISODE_A, process.env.MAXSOCIAL_P1_EPISODE_B];
if (sources.some((source) => !source)) throw new Error('Provide both complete real pilot episode directories. No generation or publishing occurs.');
const api = process.env.API_URL ?? 'http://localhost:4000', web = process.env.WEB_URL ?? 'http://localhost:3000';
const stamp = Date.now(), root = await mkdtemp(join(tmpdir(), 'maxsocial-p1-chain-')), directory = join(root, 'episodes'); await mkdir(directory);
const episodes = [join(directory, 'episode-a'), join(directory, 'episode-b')];
for (const [i, source] of sources.entries()) await cp(source!, episodes[i], { recursive: true, filter: (path) => !['node_modules', '.git', '.hyperframes', 'renders', 'snapshots', 'final-qa'].includes(basename(path)) });
await rm(join(episodes[1], 'assets/HiraginoSansGB.ttc'));
const db = new PrismaClient(); let owner: any;
const report: any = { startedAt: new Date().toISOString(), root, sourceEpisodes: sources, externalPublication: false, stages: [] };
const checkpoint = async (name: string, details: unknown) => { report.stages.push({ name, at: new Date().toISOString(), details }); await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); console.log(`PASS P1 complete chain: ${name}`); };
async function call(path: string, body?: unknown, status = body === undefined ? 200 : 201, token = owner?.token) { const r = await fetch(api + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) }); const j = await r.json(); assert.equal(r.status, status, `${path}: ${JSON.stringify(j)}`); return j; }
let offline = false, loseUpload = false;
const proxy = createServer(async (request, response) => { if (offline) { request.socket.destroy(); return; } try { const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk)); const result = await fetch(api + request.url, { method: request.method, headers: { authorization: String(request.headers.authorization ?? ''), 'content-type': String(request.headers['content-type'] ?? 'application/json') }, ...(['GET', 'HEAD'].includes(request.method!) ? {} : { body: Buffer.concat(chunks) }), signal: AbortSignal.timeout(30000) }); const bytes = Buffer.from(await result.arrayBuffer()); if (loseUpload && request.method === 'PUT' && request.url?.endsWith('/content')) { loseUpload = false; offline = true; request.socket.destroy(); return; } response.writeHead(result.status, { 'content-type': result.headers.get('content-type') ?? 'application/json' }); response.end(bytes); } catch { request.socket.destroy(); } });
await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve)); const proxyUrl = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
const providers = [{ providerId: 'hyperframes', configured: true, capabilities: ['render', 'recipe_github_trending_v1', 'prepared_project_check'], credentialMode: 'none', settingKeys: [] }];
const loader = createRequire(new URL('../../apps/runtime-cli/package.json', import.meta.url)).resolve('tsx/esm'); let config: any;
async function worker(recoveryOnly = false) { const file = join(root, 'private-worker.json'); await writeFile(file, JSON.stringify({ config, providers, recoveryOnly, proxyUrl, directory, artifactRoot: join(root, 'artifacts'), counterFile: join(root, 'execution-count.txt') }), { mode: 0o600 }); const result = await promisify(execFile)(process.execPath, ['--import', loader, new URL('./helpers/p0-production-worker.mts', import.meta.url).pathname, file], { timeout: 20 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }); return JSON.parse(result.stdout.trim().split('\n').at(-1)!); }
const browser = await chromium.launch();
try {
owner = await call('/auth/register', { name: 'P1 complete-chain local assistant', email: `p1-chain-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'P1 complete-chain acceptance — LOCAL ONLY' });
await writeFile(join(root, 'private-session.json'), JSON.stringify(owner), { mode: 0o600 });
const workspaceId = owner.workspaceId, wp = `/workspaces/${workspaceId}`;
const outsider = await call('/auth/register', { name: 'Outsider', email: `p1-chain-other-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Outside queue test' });
const viewer = await call('/auth/register', { name: 'Viewer', email: `p1-chain-viewer-${stamp}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Viewer queue test' }); await call(`${wp}/members`, { email: `p1-chain-viewer-${stamp}@example.com`, role: 'viewer' });
const series = await call('/content-series', { workspaceId, name: 'P1 开源工作流两期 · LOCAL ACCEPTANCE', tags: ['NO PUBLICATION'] });
const projects = [];
for (const dir of episodes) { const e = JSON.parse(await readFile(join(dir, 'episode.json'), 'utf8')); const topic = await call('/topics', { workspaceId, title: e.title, sourceType: 'github', sourceUrl: 'https://github.com/trending', sourceNote: 'Reused real editorial inputs for local queue regression; no release.', targetPlatforms: ['youtube', 'tiktok'] }); const project = await call('/content-projects', { workspaceId, topicId: topic.id, title: e.title, brief: await readFile(join(dir, 'BRIEF.md'), 'utf8'), seriesId: series.id }); await call(`${wp}/content-projects/${project.id}/confirm-production-topic`, { confirmation: 'CONFIRM_PRODUCTION_TOPIC' }); projects.push(project); }
const defaults = await call(`${wp}/production-defaults`, { seriesId: series.id, expectedRevision: 0, recipeId: 'github-trending-video', recipeVersion: '1.0.0', targetPlatforms: ['youtube', 'tiktok'] });
const runtime = await call('/agent-runtimes', { workspaceId, name: 'Queue operations Runtime', provider: 'local-mock', capabilities: ['render'] }); config = { apiUrl: api, runtimeToken: runtime.token, runtimeId: runtime.runtime.id, workspaceId, name: runtime.runtime.name, capabilities: ['render'] }; await call('/runtime/heartbeat', { capabilities: ['render', 'task_lease_v1'], providers }, 201, runtime.token);
const items = projects.map((p, i) => ({ projectId: p.id, preparedProjectDirectory: episodes[i] })), selection = { seriesId: series.id, defaultId: defaults.id, defaultRevision: defaults.revision, items };
await call(`${wp}/production-queue/preparation-checks`, { requestKey: `denied-${stamp}`, items }, 403, viewer.token); await call(`${wp}/production-batches/preview`, selection, 403, outsider.token);
await call(`${wp}/production-queue/preparation-checks`, { requestKey: `foreign-${stamp}`, items: [items[0], { ...items[1], projectId: 'foreign-or-missing' }] }, 404); assert.equal(await db.agentTask.count({ where: { workspaceId } }), 0);
const context = await browser.newContext({ viewport: { width: 1640, height: 1200 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true }); const external: string[] = []; await context.route('**/*', (route) => { if ([new URL(api).origin, new URL(web).origin].includes(new URL(route.request().url()).origin)) return route.continue(); external.push(route.request().url()); return route.fulfill({ status: 200, contentType: 'text/plain', body: 'P1 acceptance: native entry intercepted locally; no platform upload.' }); }); await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, owner);
context.setDefaultTimeout(20000); context.setDefaultNavigationTimeout(20000);
const page = await context.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`${web}/works?workId=${projects[0].id}`); const queue = page.getByRole('region', { name: '生产队列', exact: true }); await expect(queue).toBeVisible({ timeout: 45000 }); await queue.getByRole('combobox', { name: '生产系列', exact: true }).selectOption(series.id); const rowA = queue.getByRole('row', { name: `作品 ${projects[0].id}`, exact: true }), rowB = queue.getByRole('row', { name: `作品 ${projects[1].id}`, exact: true });
for (const [i, row] of [rowA, rowB].entries()) { await row.getByRole('checkbox').check(); await row.getByRole('textbox', { name: `已准备工程目录 ${projects[i].title}`, exact: true }).fill(episodes[i]); }
async function bulkCheck() { const pending = page.waitForResponse((r) => r.url().endsWith('/production-queue/preparation-checks') && r.request().method() === 'POST'); await queue.getByRole('button', { name: '批量检查工程', exact: true }).click(); return (await pending).json(); }
const initialChecks = await bulkCheck(); assert.equal(initialChecks.results.length, 2); for (let i = 0; i < 2; i++) assert.equal((await worker()).status, 'completed');
await expect(queue.getByRole('list', { name: '批量操作结果', exact: true })).toContainText(projects[1].title);
await expect(rowA.getByLabel('工程预检状态', { exact: true })).toContainText('检查通过', { timeout: 20000 }); await expect(rowB.getByLabel('工程预检状态', { exact: true })).toContainText('检查受阻', { timeout: 20000 }); await rowB.getByText('查看工程问题', { exact: true }).click(); await expect(rowB).toContainText('assets/HiraginoSansGB.ttc');
await queue.screenshot({ path: join(root, '01-mixed-preparation.png') });
// Refresh failures retain selection and paths and block all mutating queue actions.
await page.route('**/production-queue', (route) => route.abort()); await queue.getByRole('button', { name: '刷新队列', exact: true }).click(); await expect(queue.getByRole('alert')).toBeVisible(); await expect(rowA.getByRole('checkbox')).toBeChecked(); await expect(rowB.getByRole('textbox')).toHaveValue(episodes[1]); await expect(queue.getByRole('button', { name: '预览通过项', exact: true })).toBeDisabled(); await page.unroute('**/production-queue'); await queue.getByRole('button', { name: '刷新队列', exact: true }).click(); await expect(queue.getByRole('button', { name: '预览通过项', exact: true })).toBeEnabled();
async function preview() { const event = page.waitForResponse((r) => r.url().endsWith('/production-batches/preview')); await queue.getByRole('button', { name: '预览通过项', exact: true }).click(); return (await event).json(); }
const oldPlan = await preview(); assert.equal(oldPlan.included.length, 1); assert.equal(oldPlan.excluded[0].projectId, projects[1].id);
await call(`${wp}/production-queue/preparation-checks`, { requestKey: `new-check-${stamp}`, items: [items[0]] }); assert.equal((await worker()).status, 'completed');
const staleResponse = page.waitForResponse((r) => r.url().endsWith('/production-batches') && r.request().method() === 'POST'); await queue.getByRole('button', { name: '确认仅启动通过项', exact: true }).click(); assert.equal((await staleResponse).status(), 409); assert.equal(await db.productionBatch.count({ where: { workspaceId } }), 0);
const planA = await preview(); assert.equal(planA.included.length, 1); const review = queue.getByRole('region', { name: '核对批量启动范围', exact: true }); await expect(review).toContainText(projects[1].title); await review.screenshot({ path: join(root, '02-explicit-included-excluded.png') });
async function confirmEligible() { const event = page.waitForResponse((r) => r.url().endsWith('/production-batches') && r.request().method() === 'POST'); await queue.getByRole('button', { name: '确认仅启动通过项', exact: true }).click(); const response = await event; assert.equal(response.status(), 201, await response.text()); return { value: await response.json(), input: response.request().postDataJSON() }; }
const firstBatch = await confirmEligible(); assert.equal(firstBatch.value.items.length, 1); assert.equal(firstBatch.value.items[0].projectId, projects[0].id); assert.equal((await call(`${wp}/production-batches`, firstBatch.input)).id, firstBatch.value.id); assert.equal(await db.agentTask.count({ where: { workspaceId, projectId: projects[1].id, kind: 'render' } }), 0);
await checkpoint('mixed-checks-partial-review-stale-confirmation-and-idempotent-enqueue', { workspaceId, seriesId: series.id, defaultId: defaults.id, defaultRevision: defaults.revision, projectIds: projects.map((p) => p.id), firstBatchId: firstBatch.value.id, excludedProjectId: projects[1].id, initialChecks: initialChecks.results, stalePreviewRejected: true, partialBatchSize: 1 });
assert.equal((await worker()).status, 'completed'); const aTaskId = firstBatch.value.items[0].taskId; const aFinal = await db.asset.findFirstOrThrow({ where: { agentTaskId: aTaskId, role: 'final_video' } }); const aHash = (aFinal.metadata as any).production.sha256;
await cp(join(sources[1]!, 'assets/HiraginoSansGB.ttc'), join(episodes[1], 'assets/HiraginoSansGB.ttc')); await rowB.getByRole('checkbox').check(); await bulkCheck(); assert.equal((await worker()).status, 'completed'); await expect(rowB.getByLabel('工程预检状态', { exact: true })).toContainText('检查通过', { timeout: 20000 }); await rowA.getByRole('checkbox').check(); const planB = await preview(); assert.deepEqual(planB.included.map((p: any) => p.projectId), [projects[1].id]); assert.equal(planB.excluded[0].reason, 'existing_production'); const secondBatch = await confirmEligible(); const bRootId = secondBatch.value.items[0].taskId;
// Cancel the waiting B task; then exercise missing-checkpoint and explicit restart separately.
await rowB.getByRole('checkbox').check();
async function recover(action: 'cancel' | 'checkpoint' | 'restart', reason: string) { await queue.getByRole('combobox', { name: '任务处理方式', exact: true }).selectOption(action); await queue.getByRole('textbox', { name: '批量操作原因', exact: true }).fill(reason); const event = page.waitForResponse((r) => r.url().endsWith('/production-queue/recovery') && r.request().method() === 'POST'); await queue.getByRole('button', { name: '确认任务操作', exact: true }).click(); const response = await event; return { result: await response.json(), input: response.request().postDataJSON() }; }
await call(`${wp}/production-queue/recovery`, { confirmation: 'MANAGE_PRODUCTION_TASKS', action: 'cancel', reason: 'deny viewer', taskIds: [bRootId] }, 403, viewer.token);
const cancelled = await recover('cancel', 'Local acceptance: cancel before execution.'); assert.equal(cancelled.result.results[0].status, 'cancelled'); assert.equal((await call(`${wp}/production-queue/recovery`, cancelled.input)).results[0].taskId, bRootId); await expect(rowB.getByLabel('队列状态', { exact: true })).toHaveText('受阻', { timeout: 15000 });
await rowA.getByRole('checkbox').check(); const noCheckpoint = await recover('checkpoint', 'Local acceptance: missing outputs must never silently re-render.'); assert.ok(noCheckpoint.result.results.some((r: any) => r.sourceTaskId === aTaskId && r.outcome === 'blocked')); const missingTaskId = noCheckpoint.result.results.find((r: any) => r.sourceTaskId === bRootId).taskId; assert.equal((await worker(true)).status, 'failed'); const missingTask = await db.agentTask.findUniqueOrThrow({ where: { id: missingTaskId } }); assert.match(missingTask.failureReason!, /No completed local output checkpoint/);
await expect(rowB).toContainText(missingTaskId, { timeout: 15000 }); await rowA.getByRole('checkbox').uncheck(); await bulkCheck(); assert.equal((await worker()).status, 'completed'); await expect(rowB.getByLabel('工程预检状态', { exact: true })).toContainText('检查通过', { timeout: 15000 }); await rowA.getByRole('checkbox').check();
const restarted = await recover('restart', 'Explicit local restart after cancellation; previous attempts retained.'); assert.ok(restarted.result.results.some((r: any) => r.sourceTaskId === aTaskId && r.outcome === 'blocked')); const bRunId = restarted.result.results.find((r: any) => r.sourceTaskId === missingTaskId).taskId; assert.ok(bRunId); assert.equal((await call(`${wp}/production-queue/recovery`, restarted.input)).results.find((r: any) => r.sourceTaskId === missingTaskId).taskId, bRunId);
await checkpoint('cancel-missing-checkpoint-and-explicit-restart-retain-lineage', { cancelledTaskId: bRootId, missingCheckpointTaskId: missingTaskId, restartedTaskId: bRunId, partialActionResults: restarted.result.results, firstFinalSha256: aHash });
loseUpload = true; assert.equal((await worker()).status, 'interrupted'); assert.equal(offline, true); const journal = JSON.parse(await readFile(join(root, 'artifacts', bRunId, 'recovery.json'), 'utf8')); assert.equal(journal.phase, 'computed'); assert.equal(journal.execution.artifacts.length, 5);
offline = false; await db.agentTask.update({ where: { id: bRunId }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } }); await call(`${wp}/production-queue`); await expect(rowB).toContainText(bRunId, { timeout: 15000 }); await expect(rowB.getByLabel('队列状态', { exact: true })).toHaveText('受阻', { timeout: 15000 });
const restored = await recover('checkpoint', 'Restore retained real outputs after a lost committed-upload response; no re-render.'); const recoveredTaskId = restored.result.results.find((r: any) => r.sourceTaskId === bRunId).taskId; assert.ok(recoveredTaskId); assert.equal((await call(`${wp}/production-queue/recovery`, restored.input)).results.find((r: any) => r.sourceTaskId === bRunId).taskId, recoveredTaskId); assert.equal((await worker(true)).status, 'completed');
await expect(rowB.getByLabel('队列状态', { exact: true })).toHaveText('待审批', { timeout: 20000 }); await rowB.getByText('任务尝试与血缘', { exact: true }).click(); for (const id of [bRootId, missingTaskId, bRunId, recoveredTaskId]) await expect(rowB).toContainText(id); await queue.screenshot({ path: join(root, '03-recovered-mixed-queue.png') });
const recovered = await db.agentTask.findUniqueOrThrow({ where: { id: recoveredTaskId }, include: { assets: true, artifacts: true } }); assert.equal(recovered.assets.length, 5); assert.equal(recovered.artifacts.length, 5); assert.equal(recovered.rootTaskId, bRootId); assert.equal(recovered.retryOfTaskId, bRunId); const originalUpload = await db.agentArtifact.findFirstOrThrow({ where: { taskId: bRunId } }); const recoveredPreview = recovered.assets.find((a) => a.role === 'preview')!; assert.equal((recoveredPreview.metadata as any).lineage.sourceArtifactId, originalUpload.id);
const executionIds = (await readFile(join(root, 'execution-count.txt'), 'utf8')).trim().split('\n').map((line) => line.split(':')[0]); const renderExecutions = await db.agentTask.findMany({ where: { id: { in: executionIds }, kind: 'render' } }); assert.deepEqual(renderExecutions.map((t) => t.id).sort(), [aTaskId, bRunId].sort()); assert.equal(executionIds.filter((id) => id === bRunId).length, 1);
const outputs = [];
for (const taskId of [aTaskId, recoveredTaskId]) { const final = await db.asset.findFirstOrThrow({ where: { agentTaskId: taskId, role: 'final_video' } }); const response = await fetch(`${api}${wp}/content-projects/${final.projectId}/assets/${final.id}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(response.status, 200); const bytes = Buffer.from(await response.arrayBuffer()), hash = createHash('sha256').update(bytes).digest('hex'); assert.equal(hash, (final.metadata as any).production.sha256); if (taskId === aTaskId) assert.equal(hash, aHash); outputs.push({ taskId, assetId: final.id, sha256: hash, bytes: bytes.length }); }
assert.equal((await worker(true)).status, 'idle'); const finalQueue = await call(`${wp}/production-queue`); assert.ok(finalQueue.batches.every((b: any) => b.completed === false)); assert.equal(finalQueue.counts.review_ready, 2); assert.equal(finalQueue.counts.completed, 0); assert.equal(await db.publishJob.count({ where: { workspaceId } }), 0); assert.deepEqual(errors, []); assert.deepEqual(external, []);
await checkpoint('committed-upload-loss-checkpoint-recovery-no-extra-render-and-no-false-completion', { rootTaskId: bRootId, sourceTaskId: bRunId, recoveredTaskId, retainedOriginalArtifactId: originalUpload.id, renderExecutionCount: renderExecutions.length, outputs, batches: finalQueue.batches, counts: finalQueue.counts, publishJobs: 0, browserErrors: errors });
// Continue the SAME projects, render tasks, recovered artifacts, series and batches into review/handoff.
const reviewReceipts: any[] = [], handoffChecks: any[] = [];
for (const [index, project] of projects.entries()) {
  const generated = await call('/content-projects/generate-variants', { workspaceId, projectId: project.id, platforms: ['youtube', 'tiktok'] });
  const copy = JSON.parse(await readFile(join(sources[index]!, 'platform-copy.json'), 'utf8'));
  for (const variant of generated.variants) {
    const saved = copy.find((entry: any) => entry.platform === variant.platform);
    await call('/content-versions', { workspaceId, variantId: variant.id, title: saved.title, body: saved.body, editorNote: 'Real dated pilot copy reused in the same P1 production chain; no release authorization.' });
  }
}
const channels = [];
for (const platform of ['youtube', 'tiktok']) channels.push(await call('/channels', { workspaceId, platform, accountName: `${platform} · P1 LOCAL UNBOUND ACCOUNT`, connectionMode: 'manual', publishingMode: 'manual_package' }));
const targets = channels.map((channel) => ({ platform: channel.platform, channelId: channel.id }));
const reviewPath = (id: string) => `${wp}/content-projects/${id}/review-readiness`;
const handoffPath = (id: string) => `${wp}/publish-packages/${id}/manual-handoff`;
let panel: ReturnType<typeof page.getByRole>;
async function openReview(project: any) {
  const row = queue.getByRole('row', { name: `作品 ${project.id}`, exact: true });
  await expect(row.getByRole('button', { name: '审阅并准备发布包', exact: true })).toBeVisible({ timeout: 20000 });
  await row.getByRole('button', { name: '审阅并准备发布包', exact: true }).click();
  await expect(page).toHaveURL(/workSection=review/); panel = page.getByRole('region', { name: '审阅与发布包准备', exact: true });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`workId=${project.id}`));
}
async function approveCopy(platform: string) {
  const card = panel.getByRole('article', { name: `平台文案 ${platform}`, exact: true });
  await expect(card.getByRole('checkbox')).toBeVisible({ timeout: 15000 });
  await card.getByRole('checkbox').check(); await card.getByRole('textbox', { name: '文案审阅说明', exact: true }).fill('Local assistant review of this exact dated copy version only; no public-release authorization.');
  await card.getByRole('button', { name: '提交这一版文案审阅', exact: true }).click();
  await expect(card.getByRole('button', { name: '批准这一版文案', exact: true })).toBeEnabled({ timeout: 15000 });
  const event = page.waitForResponse((r) => r.url().endsWith('/content-variant-review') && r.request().postDataJSON()?.status === 'approved');
  await card.getByRole('button', { name: '批准这一版文案', exact: true }).click(); const response = await event;
  assert.equal(response.status(), 201); assert.ok('expectedVersionId' in response.request().postDataJSON());
  await expect(card.getByRole('heading')).toContainText('approved', { timeout: 15000 });
}
async function decideFinal(assetId: string, status: 'approved' | 'rejected') {
  const article = page.locator(`#work-asset-${assetId}`);
  if (await article.getByRole('button', { name: '载入媒体／文件', exact: true }).count()) {
    await article.getByRole('button', { name: '载入媒体／文件', exact: true }).click();
    await expect.poll(() => article.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20000 }).toBe(1440);
  }
  await article.getByRole('textbox', { name: '审批说明（必填）', exact: true }).fill(status === 'approved' ? 'Explicit local technical/editorial acceptance only; no actual public release is approved.' : 'Local negative case: current final rejected before explicit reconsideration.');
  const event = page.waitForResponse((r) => r.url().endsWith(`/assets/${assetId}/review`));
  await article.getByRole('button', { name: status === 'approved' ? '批准成品' : '驳回', exact: true }).click();
  const response = await event; assert.equal(response.status(), 201); assert.ok(response.request().postDataJSON().expectedTaskId);
}
async function prepareReviewed() {
  await expect(panel.getByRole('button', { name: '准备已审阅发布包', exact: true })).toBeEnabled({ timeout: 20000 });
  const event = page.waitForResponse((r) => r.url().endsWith('/publish-packages') && r.request().method() === 'POST');
  await panel.getByRole('button', { name: '准备已审阅发布包', exact: true }).click();
  const response = await event; assert.equal(response.status(), 201, await response.text()); return { pkg: await response.json(), input: response.request().postDataJSON() };
}
async function prepareHandoff(pkg: any) {
  const region = page.getByRole('region', { name: '平台发布交接', exact: true });
  const event = page.waitForResponse((r) => r.url().endsWith(`/publish-packages/${pkg.id}/manual-handoff`) && r.request().method() === 'POST');
  await expect(region.getByRole('button', { name: '准备各平台人工交接任务', exact: true })).toBeEnabled({ timeout: 15000 });
  await region.getByRole('button', { name: '准备各平台人工交接任务', exact: true }).click();
  assert.equal((await event).status(), 201); const value = await call(handoffPath(pkg.id)); assert.equal(value.complete, false); assert.equal(value.targets.length, 2); return value;
}
const aReviewBefore = await call(reviewPath(projects[0].id));
await call(reviewPath(projects[0].id), undefined, 403, outsider.token);
await call('/content-variant-review', { workspaceId, variantId: aReviewBefore.variants[0].id, status: 'ready_for_review' }, 403, viewer.token);
const currentPackages: any[] = [], historicalPackages: string[] = [];
for (const [index, project] of projects.entries()) {
  await openReview(project);
  const before = await call(reviewPath(project.id)); const expectedTaskId = index === 0 ? aTaskId : recoveredTaskId;
  assert.equal(before.task.id, expectedTaskId); const finalId = before.final.id;
  await expect(panel.getByRole('button', { name: '准备已审阅发布包', exact: true })).toBeDisabled();
  if (index === 1) await decideFinal(finalId, 'rejected');
  await approveCopy('youtube');
  await expect(panel.getByRole('button', { name: '准备已审阅发布包', exact: true })).toBeDisabled();
  const partial = await call(reviewPath(project.id));
  await call('/publish-packages', { workspaceId, projectId: project.id, variantIds: partial.variants.map((v: any) => v.id), reviewDigest: partial.digest, requestKey: `incomplete-review-${stamp}-${index}` }, 409);
  await approveCopy('tiktok'); await decideFinal(finalId, 'approved');
  let prepared = await prepareReviewed(); assert.equal(prepared.pkg.status, 'ready');
  const replays = await Promise.all([call('/publish-packages', prepared.input), call('/publish-packages', prepared.input)]); assert.ok(replays.every((p) => p.id === prepared.pkg.id));
  if (index === 0) {
    await call(handoffPath(prepared.pkg.id), { confirmation: 'PREPARE_MANUAL_HANDOFF', targets: targets.slice(0, 1) }, 400);
    await call(handoffPath(prepared.pkg.id), { confirmation: 'PREPARE_MANUAL_HANDOFF', targets }, 403, viewer.token);
    assert.equal(await db.publishJob.count({ where: { workspaceId } }), 0);
    const oldPlan = await prepareHandoff(prepared.pkg); historicalPackages.push(prepared.pkg.id);
    const firstVersion = (await call(reviewPath(project.id))).variants[0];
    await call('/content-versions', { workspaceId, variantId: firstVersion.id, title: firstVersion.title, body: firstVersion.body, editorNote: 'P1 same-text version replacement: old approvals and jobs must not silently become current.' });
    await call('/content-variant-review', { workspaceId, variantId: firstVersion.id, status: 'approved', expectedVersionId: firstVersion.currentVersionId }, 409);
    await expect(panel.getByRole('article', { name: `平台文案 ${firstVersion.platform}`, exact: true }).getByRole('checkbox')).not.toBeChecked({ timeout: 15000 });
    await approveCopy(firstVersion.platform);
    const afterVersion = await call(reviewPath(project.id)); assert.equal((await call(`${wp}/production-queue`)).rows.find((row: any) => row.projectId === project.id).state, 'review_ready');
    await call('/publish-packages', { ...prepared.input, requestKey: `stale-review-${stamp}` }, 409);
    const stale = await call(handoffPath(prepared.pkg.id)); assert.equal(stale.snapshotCurrent, false);
    const handoff = page.getByRole('region', { name: '平台发布交接', exact: true });
    await expect(handoff.getByRole('link', { name: '打开原生发布入口', exact: true })).toHaveCount(0, { timeout: 15000 });
    for (const target of oldPlan.targets) {
      await call(`${wp}/publish-jobs/${target.job.id}/manual-handoff`, { confirmation: 'RECORD_MANUAL_HANDOFF', action: 'start', note: 'Must reject an obsolete package before any platform action.' }, 409);
      const card = handoff.getByRole('article', { name: `平台 ${target.platform}`, exact: true });
      await card.getByRole('textbox', { name: '交接说明（必填）', exact: true }).fill('Cancel stale P1 handoff; no media upload or actual release occurred.');
      const event = page.waitForResponse((r) => r.url().endsWith(`/publish-jobs/${target.job.id}/manual-handoff`) && r.request().postDataJSON()?.action === 'cancel');
      await card.getByRole('button', { name: '取消此待交接任务', exact: true }).click(); assert.equal((await event).status(), 201);
      await expect(card.getByLabel('平台任务状态', { exact: true })).toHaveText('已取消', { timeout: 15000 });
    }
    assert.equal((await call(handoffPath(prepared.pkg.id))).complete, false);
    prepared = await prepareReviewed(); assert.ok(prepared.pkg.packageItems.some((item: any) => item.variantVersionId !== firstVersion.currentVersionId));
    assert.ok(afterVersion.variants.every((variant: any) => prepared.pkg.packageItems.some((item: any) => item.variantId === variant.id && item.variantVersionId === variant.currentVersionId)));
  }
  const reviewed = await call(reviewPath(project.id));
  assert.ok(prepared.pkg.packageItems.every((item: any) => item.media.length === 1 && item.media[0].assetId === finalId && item.productionTaskId === expectedTaskId));
  assert.ok(reviewed.variants.every((variant: any) => prepared.pkg.packageItems.some((item: any) => item.variantId === variant.id && item.variantVersionId === variant.currentVersionId && item.title === variant.title && item.body === variant.body)));
  await panel.screenshot({ path: join(root, `04-reviewed-${index}.png`) });
  reviewReceipts.push({ projectId: project.id, assetId: finalId, productionTaskId: expectedTaskId, packageId: prepared.pkg.id, variantVersions: reviewed.variants.map((v: any) => ({ id: v.id, versionId: v.currentVersionId, platform: v.platform })) });
  const plan = await prepareHandoff(prepared.pkg); currentPackages.push({ projectId: project.id, packageId: prepared.pkg.id, jobs: plan.targets.map((target: any) => ({ platform: target.platform, id: target.job.id })) });
  const handoff = page.getByRole('region', { name: '平台发布交接', exact: true });
  for (const target of plan.targets) {
    const card = handoff.getByRole('article', { name: `平台 ${target.platform}`, exact: true });
    await expect(card.getByLabel('平台任务状态', { exact: true })).toHaveText('待交接', { timeout: 15000 });
    for (const [key, label] of [['title', '复制标题'], ['body', '复制正文']] as const) {
      await card.getByRole('button', { name: label, exact: true }).click(); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), target.item[key]);
    }
    const downloadEvent = page.waitForEvent('download'); await card.getByRole('button', { name: '下载成品 final.mp4', exact: true }).click();
    const downloaded = join(root, `${project.id}-${target.platform}.mp4`); await (await downloadEvent).saveAs(downloaded);
    const hash = createHash('sha256').update(await readFile(downloaded)).digest('hex'); assert.equal(hash, outputs.find((entry) => entry.taskId === expectedTaskId)!.sha256);
    const popupEvent = page.waitForEvent('popup'); await card.getByRole('link', { name: '打开原生发布入口', exact: true }).click(); const popup = await popupEvent; await popup.waitForLoadState();
    assert.equal(new URL(popup.url()).hostname, target.platform === 'youtube' ? 'studio.youtube.com' : 'www.tiktok.com');
    assert.equal(await popup.locator('body').innerText(), 'P1 acceptance: native entry intercepted locally; no platform upload.'); await popup.close();
    handoffChecks.push({ projectId: project.id, packageId: prepared.pkg.id, platform: target.platform, jobId: target.job.id, sourceTaskId: expectedTaskId, assetId: finalId, sha256: hash, nativeEntryIntercepted: true, accountIsUnboundTestTarget: true });
  }
  if (index === 1) {
    const target = plan.targets.find((t: any) => t.platform === 'youtube'), card = handoff.getByRole('article', { name: '平台 youtube', exact: true });
    await card.getByRole('textbox', { name: '交接说明（必填）', exact: true }).fill('Local state test only; actual platform upload is disabled.');
    await card.getByRole('button', { name: '记录开始交接', exact: true }).click(); await expect(card.getByLabel('平台任务状态', { exact: true })).toHaveText('交接中', { timeout: 15000 });
    await call(`${wp}/publish-jobs/${target.job.id}/manual-handoff`, { confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'Missing evidence must not establish release.' }, 400);
    await card.getByRole('textbox', { name: '失败原因', exact: true }).fill('Local acceptance stopped before any platform upload.');
    await card.getByRole('button', { name: '记录交接失败', exact: true }).click(); await expect(card.getByLabel('平台任务状态', { exact: true })).toHaveText('交接失败', { timeout: 15000 });
    const mixed = await call(handoffPath(prepared.pkg.id)); assert.equal(mixed.complete, false); assert.deepEqual(mixed.targets.map((t: any) => t.job.status).sort(), ['failed', 'scheduled']);
  }
  await handoff.screenshot({ path: join(root, `05-handoff-${index}.png`) });
}
await checkpoint('same-production-artifacts-reviewed-and-handed-to-both-platforms', { reviewReceipts, handoffChecks, historicalPackages, currentPackages, noAdditionalRender: true });
const terminalQueue = await call(`${wp}/production-queue`), allJobs = await db.publishJob.findMany({ where: { workspaceId } });
assert.equal(terminalQueue.counts.publish_ready, 2); assert.equal(terminalQueue.counts.completed, 0); assert.ok(terminalQueue.batches.every((batch: any) => !batch.completed));
assert.equal(allJobs.length, 6); assert.equal(allJobs.filter((job) => job.status === 'cancelled').length, 2);
assert.ok(allJobs.every((job) => job.provider === 'manual_handoff' && job.status !== 'published' && !job.releaseUrl && !job.externalId));
assert.equal(handoffChecks.length, 4); assert.equal(external.length, 4); assert.ok(external.every((url) => ['studio.youtube.com', 'www.tiktok.com'].includes(new URL(url).hostname))); assert.deepEqual(errors, []);
const persistedRenders = await db.agentTask.findMany({ where: { workspaceId, id: { in: (await readFile(join(root, 'execution-count.txt'), 'utf8')).trim().split('\n').map((line) => line.split(':')[0]) }, kind: 'render' } });
assert.deepEqual(persistedRenders.map((task) => task.id).sort(), [aTaskId, bRunId].sort()); assert.equal((await worker(true)).status, 'idle');
for (const project of projects) {
  const detail = await call(`${wp}/content-projects/${project.id}/work-detail`); assert.equal(detail.stageChecklist.find((stage: any) => stage.key === 'package').completed, true); assert.equal(detail.stageChecklist.find((stage: any) => stage.key === 'release').completed, false); assert.equal(detail.readiness.canRunExternalDelivery, false);
}
// Policy-only memory cases do not create fake successful jobs/URLs in the acceptance workspace.
const memorySuccess = { status: 'published', platform: 'youtube', provider: 'manual_handoff', releaseUrl: 'https://evidence.invalid/IN_MEMORY_ONLY' };
assert.equal(isWorkReleaseComplete([memorySuccess, { status: 'failed', platform: 'tiktok' }], ['youtube', 'tiktok']), false);
assert.equal(isWorkReleaseComplete([memorySuccess, { status: 'scheduled', platform: 'tiktok' }], ['youtube', 'tiktok']), false);
await checkpoint('entire-p1-cohort-ready-for-handoff-but-not-released', { workspaceId, seriesId: series.id, projectIds: projects.map((project) => project.id), batchIds: [firstBatch.value.id, secondBatch.value.id], counts: terminalQueue.counts, batches: terminalQueue.batches, actualRenderExecutions: 2, currentTargets: currentPackages, retainedHistoricalJobs: allJobs.filter((job) => job.status === 'cancelled').map((job) => job.id), persistedPublishedJobs: 0, releaseReceipts: 0, externalRequestsDelivered: 0, nativeEntriesIntercepted: external, partialSuccessPolicyCheckedInMemoryOnly: true });
report.status = 'passed'; report.workflowAcceptancePassed = true; report.businessReleaseComplete = false; report.completedAt = new Date().toISOString();
await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); await writeFile('/tmp/maxsocial-p1-chain-acceptance.json', JSON.stringify(report, null, 2));
console.log(`PASS unified P1: same two real projects, batch inspection, eligible-only production, cancellation/checkpoint/restart, committed-upload loss recovery, version-exact individual review and four manual targets. Two actual renders; no external publishing. Evidence: ${root}`);
await context.close();
} finally { await browser.close(); await db.$disconnect(); await new Promise<void>((resolve) => proxy.close(() => resolve())); }
