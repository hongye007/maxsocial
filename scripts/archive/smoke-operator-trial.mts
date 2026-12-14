/* eslint-disable @typescript-eslint/no-explicit-any -- Real-work integration snapshots are checked against API identities. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { loadServerEnv } from '../../packages/config/dist/index.js';
loadServerEnv();
const root = process.env.MAXSOCIAL_OPERATOR_TRIAL_ROOT ?? '/Users/admin/Documents/MaxSocialContent/acceptance/operator-trial-20261105';
const candidate = JSON.parse(await readFile(new URL('../../docs/04-quality/acceptance/local-candidate-2026-11-05.json', import.meta.url), 'utf8'));
const prior = candidate.p1, owner = JSON.parse(await readFile(join(prior.root, 'private-session.json'), 'utf8'));
const workspaceId = owner.workspaceId, wp = `/workspaces/${workspaceId}`, api = process.env.API_URL!, web = process.env.WEB_URL!;
assert.ok(api && web); const db = new PrismaClient(), run = promisify(execFile);
const current = prior.stages.find((s: any) => s.name === 'same-production-artifacts-reviewed-and-handed-to-both-platforms').details.currentPackages;
const path = (id: string) => `${wp}/content-projects/${id}`, ready = (id: string) => call(path(id) + '/review-readiness');
let report: any;
try { report = JSON.parse(await readFile(join(root, 'operation-trial.json'), 'utf8')); assert.notEqual(report.status, 'passed', 'Passed trials are immutable. Use a new root/cohort for another run.'); }
catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; report = { startedAt: new Date().toISOString(), status: 'in_progress', root, workspaceId, trialType: 'assistant-driven real UI operation, not an independent human usability study', actions: [], apiChecks: 0, runtimeWaitMs: 0, works: {}, externalPublication: false }; }
const persist = () => writeFile(join(root, 'operation-trial.json'), JSON.stringify(report, null, 2));
async function call(url: string, body?: unknown, status = body === undefined ? 200 : 201) {
  report.apiChecks++;
  const r = await fetch(api + url, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(180000) });
  const value = await r.json(); assert.equal(r.status, status, JSON.stringify(value)); return value;
}
async function action(name: string, operation: () => Promise<unknown>, category = 'normal') { const begin = Date.now(); await operation(); report.actions.push({ name, category, at: new Date().toISOString(), elapsedMs: Date.now() - begin }); await persist(); }
const click = (locator: any, name: string, category?: string) => action(name, () => locator.click(), category);
const fill = (locator: any, value: string, name: string, category?: string) => action(name, () => locator.fill(value), category);
if (!report.runtimeId) {
  const rt = await call('/agent-runtimes', { workspaceId, name: 'Editorial trial replacement Runtime', provider: 'local-mock', capabilities: ['render'] });
  report.runtimeId = rt.runtime.id;
  await writeFile(join(root, 'private-config.json'), JSON.stringify({ apiUrl: api, runtimeToken: rt.token, runtimeId: rt.runtime.id, workspaceId, name: rt.runtime.name, capabilities: ['render'] }), { mode: 0o600 }); await persist();
}
const config = JSON.parse(await readFile(join(root, 'private-config.json'), 'utf8'));
const providers = [{ providerId: 'hyperframes', configured: true, capabilities: ['render', 'recipe_github_trending_v1', 'prepared_project_check'], credentialMode: 'none', settingKeys: [] }];
const loader = createRequire(new URL('../../apps/runtime-cli/package.json', import.meta.url)).resolve('tsx/esm');
async function worker() { const file = join(root, 'private-worker.json'); await writeFile(file, JSON.stringify({ config, providers, recoveryOnly: false, proxyUrl: api, directory: join(root, 'episodes'), artifactRoot: join(root, 'runtime'), counterFile: join(root, 'executions.txt') }), { mode: 0o600 }); const begin = Date.now(); const result = await run(process.execPath, ['--import', loader, new URL('./helpers/p0-production-worker.mts', import.meta.url).pathname, file], { timeout: 20 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }); report.runtimeWaitMs += Date.now() - begin; await persist(); return JSON.parse(result.stdout.trim().split('\n').at(-1)!); }
const heartbeat = async () => { const r = await fetch(api + '/runtime/heartbeat', { method: 'POST', headers: { authorization: `Bearer ${config.runtimeToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ capabilities: ['render', 'task_lease_v1'], providers }) }); assert.equal(r.status, 201); };
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1640, height: 1200 } }); context.setDefaultTimeout(30000);
  const errors: string[] = [], external: string[] = [];
  await context.route('**/*', route => { if ([new URL(api).origin, new URL(web).origin].includes(new URL(route.request().url()).origin)) return route.continue(); external.push(route.request().url()); return route.abort(); });
  await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, { token: owner.token, workspaceId });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  for (const [index, item] of current.entries()) {
    const projectId = item.projectId, slug = index === 0 ? 'agent-workflow' : 'tools-boundaries', directory = join(root, 'episodes', slug), intended = JSON.parse(await readFile(join(directory, 'platform-copy.json'), 'utf8'));
    const before = await ready(projectId);
    report.works[projectId] ??= { projectId, slug, oldTaskId: before.task.id, oldFinalId: before.final.id, oldFinalSha256: before.final.metadata.production.sha256, oldPackageId: item.packageId, originalVersions: before.variants.map((v: any) => ({ id: v.id, versionId: v.currentVersionId })), startedAt: new Date().toISOString() }; await persist();
    const work = report.works[projectId];
    if (!work.newTaskId && before.task.id !== work.oldTaskId) {
      const recovered = await db.agentTask.findUniqueOrThrow({ where: { id: before.task.id } });
      assert.equal((recovered.input as any).supersedesTaskId, work.oldTaskId); assert.equal((recovered.input as any).recipe.preparedProjectDirectory, directory); work.newTaskId = recovered.id; await persist();
    }
    await action(`${slug}:open work review`, () => page.goto(`${web}/works?workId=${projectId}&workSection=review`));
    const panel = page.getByRole('region', { name: '审阅与发布包准备', exact: true }); await expect(panel).toBeVisible({ timeout: 30000 });
    for (const copy of intended) {
      const latest = (await ready(projectId)).variants.find((v: any) => v.platform === copy.platform);
      if (latest.title === copy.title && latest.body === copy.body) continue;
      const card = panel.getByRole('article', { name: `平台文案 ${copy.platform}`, exact: true });
      await click(card.getByRole('button', { name: '修改平台文案', exact: true }), `${slug}/${copy.platform}:edit`);
      await fill(card.getByRole('textbox', { name: '修改后标题', exact: true }), copy.title, `${slug}/${copy.platform}:title`);
      await fill(card.getByRole('textbox', { name: '修改后正文', exact: true }), copy.body, `${slug}/${copy.platform}:body`);
      await fill(card.getByRole('textbox', { name: '本次修改原因', exact: true }), '存档定位修正：明确观察日期，保留原星数快照；仅助手本地内容检查，未授权公开发布。', `${slug}/${copy.platform}:revision reason`);
      if (index === 0 && copy.platform === 'youtube' && !work.concurrentEditVerified) {
        await call('/content-versions', { workspaceId, variantId: latest.id, title: latest.title, body: latest.body, editorNote: 'Concurrent editor test only: no new content claim.', expectedVersionId: latest.currentVersionId });
        await expect(card.getByRole('alert')).toBeVisible({ timeout: 15000 });
        const failed = page.waitForResponse(r => r.url().endsWith('/content-versions') && r.request().method() === 'POST');
        await click(card.getByRole('button', { name: '保存新文案版本', exact: true }), `${slug}/${copy.platform}:stale save`, 'negative'); assert.equal((await failed).status(), 409);
        await expect(card.getByRole('textbox', { name: '修改后正文', exact: true })).toHaveValue(copy.body);
        await click(card.getByRole('button', { name: '取消编辑', exact: true }), `${slug}/${copy.platform}:cancel stale draft`, 'negative');
        await click(card.getByRole('button', { name: '修改平台文案', exact: true }), `${slug}/${copy.platform}:reload current editor`, 'negative');
        await fill(card.getByRole('textbox', { name: '修改后标题', exact: true }), copy.title, 'restore intended title', 'negative');
        await fill(card.getByRole('textbox', { name: '修改后正文', exact: true }), copy.body, 'restore intended body', 'negative');
        await fill(card.getByRole('textbox', { name: '本次修改原因', exact: true }), '明确 11-04 存档，已核对并发版本，保留助手审阅范围。', 'restore intended edit note', 'negative');
        work.concurrentEditVerified = true; await persist();
      }
      const saved = page.waitForResponse(r => r.url().endsWith('/content-versions') && r.request().method() === 'POST');
      await click(card.getByRole('button', { name: '保存新文案版本', exact: true }), `${slug}/${copy.platform}:save version`); const response = await saved; assert.equal(response.status(), 201); assert.ok('expectedVersionId' in response.request().postDataJSON());
      await expect(card.getByRole('heading')).toContainText('editing', { timeout: 15000 });
      await call('/content-variant-review', { workspaceId, variantId: latest.id, status: 'approved', expectedVersionId: latest.currentVersionId }, 409);
    }
    const edited = await ready(projectId); assert.equal(edited.ready, false); assert.ok(edited.blockers.some((b: any) => b.code === 'copy_unapproved'));
    await call(`${wp}/publish-packages/${item.packageId}/offline-exports`, { requestKey: `stale-trial-${projectId}` }, 409);
    const oldPlan = await call(`${wp}/publish-packages/${item.packageId}/manual-handoff`); assert.equal(oldPlan.snapshotCurrent, false);
    const handoff = page.getByRole('region', { name: '平台发布交接', exact: true });
    for (const target of oldPlan.targets) {
      if (target.job.status === 'cancelled') continue;
      await call(`${wp}/publish-jobs/${target.job.id}/manual-handoff`, { confirmation: 'RECORD_MANUAL_HANDOFF', action: 'start', note: 'Old version must not start after edit.' }, 409);
      const card = handoff.getByRole('article', { name: `平台 ${target.platform}`, exact: true });
      await fill(card.getByRole('textbox', { name: '交接说明（必填）', exact: true }), '内容已改为存档修订版；取消旧版待交接，保留历史。未上传平台。', `${slug}/${target.platform}:cancel old reason`);
      await click(card.getByRole('button', { name: '取消此待交接任务', exact: true }), `${slug}/${target.platform}:cancel old handoff`);
      await expect(card.getByLabel('平台任务状态', { exact: true })).toHaveText('已取消', { timeout: 15000 });
    }
    if (!work.newTaskId) {
      await heartbeat(); const production = page.getByRole('region', { name: '作品生产', exact: true });
      await action(`${slug}:select recipe`, () => production.getByRole('combobox', { name: '产出类型', exact: true }).selectOption('github_trending_video'));
      await fill(production.getByRole('textbox', { name: 'Runtime 上已准备好的 V2 工程目录', exact: true }), directory, `${slug}:revised project directory`);
      await expect(production.getByRole('button', { name: '检查工程准备', exact: true })).toBeEnabled({ timeout: 20000 });
      await click(production.getByRole('button', { name: '检查工程准备', exact: true }), `${slug}:check revised project`); assert.equal((await worker()).status, 'completed');
      await expect(production.getByRole('button', { name: '启动生产', exact: true })).toBeEnabled({ timeout: 20000 });
      const created = page.waitForResponse(r => r.url().endsWith('/content-project-media-tasks') && r.request().method() === 'POST');
      await click(production.getByRole('button', { name: '启动生产', exact: true }), `${slug}:start replacement`); const r = await created; assert.equal(r.status(), 201, await r.text()); work.newTaskId = (await r.json()).task.id; await persist();
    }
    const pending = await ready(projectId); if (pending.task.status !== 'completed') {
      assert.equal(pending.task.id, work.newTaskId); assert.equal(pending.final, null); assert.ok(pending.blockers.some((b: any) => b.code === 'production_unfinished'));
      await call(path(projectId) + `/assets/${work.oldFinalId}/review`, { status: 'approved', expectedTaskId: work.oldTaskId, note: 'Old final must not pass for replacement.' }, 409);
      assert.equal((await worker()).status, 'completed');
    }
    const replacement = await ready(projectId); assert.equal(replacement.task.id, work.newTaskId); assert.notEqual(replacement.final.id, work.oldFinalId); assert.notEqual(replacement.final.metadata.production.sha256, work.oldFinalSha256);
    const persisted = await db.agentTask.findUniqueOrThrow({ where: { id: work.newTaskId } }); assert.equal((persisted.input as any).supersedesTaskId, work.oldTaskId);
    work.newFinalId = replacement.final.id; work.newFinalSha256 = replacement.final.metadata.production.sha256; await persist();
    await expect(page.locator(`#work-task-${work.newTaskId}`)).toContainText(work.oldTaskId, { timeout: 20000 });
    for (const variant of replacement.variants) {
      if (variant.status === 'approved') continue;
      const card = panel.getByRole('article', { name: `平台文案 ${variant.platform}`, exact: true });
      await action(`${slug}/${variant.platform}:acknowledge current version`, () => card.getByRole('checkbox').check());
      await fill(card.getByRole('textbox', { name: '文案审阅说明', exact: true }), '已核对日期、仓库来源与文案限制；仅助手本地检查，未授权发布。', `${slug}/${variant.platform}:review note`);
      await click(card.getByRole('button', { name: '提交这一版文案审阅', exact: true }), `${slug}/${variant.platform}:submit review`);
      await expect(card.getByRole('button', { name: '批准这一版文案', exact: true })).toBeEnabled({ timeout: 15000 });
      await click(card.getByRole('button', { name: '批准这一版文案', exact: true }), `${slug}/${variant.platform}:approve version`);
      await expect(card.getByRole('heading')).toContainText('approved', { timeout: 15000 });
    }
    const asset = page.locator(`#work-asset-${work.newFinalId}`);
    await click(asset.getByRole('button', { name: '载入媒体／文件', exact: true }), `${slug}:load revised final`);
    await expect.poll(() => asset.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20000 }).toBe(1440);
    await action(`${slug}:play revised final`, () => asset.locator('video').evaluate(async (v: HTMLVideoElement) => { v.muted = true; await v.play(); }));
    await expect.poll(() => asset.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.3);
    await asset.locator('video').evaluate((v: HTMLVideoElement) => v.pause());
    await fill(asset.getByRole('textbox', { name: '审批说明（必填）', exact: true }), '存档标签替代版；来源与原字幕/配音哈希已核对，本地全音轨 ASR 已检查。尚无真人完整听审和发布授权。', `${slug}:final review note`);
    await click(asset.getByRole('button', { name: '批准成品', exact: true }), `${slug}:approve current final`);
    await expect(panel.getByRole('button', { name: '准备已审阅发布包', exact: true })).toBeEnabled({ timeout: 20000 });
    const prepared = page.waitForResponse(r => r.url().endsWith('/publish-packages') && r.request().method() === 'POST');
    await click(panel.getByRole('button', { name: '准备已审阅发布包', exact: true }), `${slug}:prepare replacement package`); const pkg = await (await prepared).json(); work.newPackageId = pkg.id; await persist();
    assert.notEqual(pkg.id, item.packageId); assert.equal(pkg.status, 'ready'); assert.ok(pkg.packageItems.every((v: any) => v.productionTaskId === work.newTaskId && v.media.length === 1 && v.media[0].assetId === work.newFinalId));
    const hp = page.getByRole('region', { name: '平台发布交接', exact: true });
    await expect(hp.getByRole('button', { name: '导出离线交接包', exact: true })).toBeEnabled({ timeout: 15000 });
    const exported = page.waitForResponse(r => r.url().endsWith(`/publish-packages/${pkg.id}/offline-exports`) && r.request().method() === 'POST');
    await click(hp.getByRole('button', { name: '导出离线交接包', exact: true }), `${slug}:export reviewed bundle`); const bundle = await (await exported).json();
    await click(hp.locator('details').filter({ has: page.getByText(/已保存离线快照/) }).locator('summary'), `${slug}:open saved exports`);
    const download = page.waitForEvent('download'); await click(hp.getByRole('button', { name: `下载离线包 ${bundle.exportId}`, exact: true }), `${slug}:download revised bundle`); const file = join(root, bundle.filename); await (await download).saveAs(file);
    assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), bundle.sha256);
    const independent = join(root, 'exports', slug); await mkdir(independent, { recursive: true }); await run('tar', ['-xf', file, '-C', independent]);
    const verified = await run(process.execPath, [join(independent, 'verify.mjs'), independent, bundle.manifestSha256]); assert.equal(JSON.parse(verified.stdout).status, 'passed');
    const manifest = JSON.parse(await readFile(join(independent, 'manifest.json'), 'utf8')); assert.equal(manifest.currentProductionTaskId, work.newTaskId); assert.equal(manifest.tasks.find((t: any) => t.id === work.newTaskId).supersedesTaskId, work.oldTaskId); assert.ok(manifest.assets.every((a: any) => a.role !== 'preview'));
    for (const variant of (await ready(projectId)).variants) assert.equal(await readFile(join(independent, `platforms/${variant.platform}/body.txt`), 'utf8'), variant.body);
    const oldAsset = await db.asset.findUniqueOrThrow({ where: { id: work.oldFinalId } }); assert.equal(oldAsset.reviewStatus, 'approved'); assert.equal((oldAsset.metadata as any).production.sha256, work.oldFinalSha256);
    work.export = { ...bundle, localArchive: file, independentDirectory: independent }; work.completedAt = new Date().toISOString(); await persist();
    await hp.screenshot({ path: join(root, `trial-handoff-${slug}.png`) });
  }
  assert.deepEqual(errors, []); assert.deepEqual(external, []); assert.equal((await worker()).status, 'idle');
  const taskIds = Object.values(report.works).map((w: any) => w.newTaskId); assert.equal(await db.agentTask.count({ where: { id: { in: taskIds }, status: 'completed' } }), 2);
  assert.equal(await db.publishJob.count({ where: { workspaceId, status: 'published' } }), 0);
  report.status = 'passed'; report.completedAt = new Date().toISOString(); report.businessReleaseComplete = false; report.fullHumanListeningCompleted = false; report.operatorHumanStudyCompleted = false;
  report.cost = { normalUiActions: report.actions.filter((a: any) => a.category === 'normal').length, negativeUiActions: report.actions.filter((a: any) => a.category !== 'normal').length, scriptedActionElapsedMs: report.actions.reduce((n: number, a: any) => n + a.elapsedMs, 0), runtimeWaitMs: report.runtimeWaitMs, apiVerificationCalls: report.apiChecks, databaseWritesOutsideProductApi: 0, note: 'Machine-observed assistant UI action counts, not human reading time or benchmarked productivity.' };
  await persist(); await writeFile('/tmp/maxsocial-operator-trial-acceptance.json', JSON.stringify(report, null, 2)); console.log(`PASS actual two-work revision/review/offline loop. ${root}`); await context.close();
} finally { await browser.close(); await db.$disconnect(); }
