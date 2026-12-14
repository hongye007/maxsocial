/* eslint-disable @typescript-eslint/no-explicit-any -- API fixture snapshots are asserted at runtime. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { loadServerEnv } from '../../packages/config/dist/index.js';
import { managedArtifactPath } from '../../apps/api/src/projects/managed-artifacts.js';
import { offlineExportDirectory } from '../../apps/api/src/publishing/offline-bundle.js';
loadServerEnv();
const mode = process.argv[2]; assert.ok(['before', 'after'].includes(mode), 'Use before, restart API and Web, then after.');
const run = promisify(execFile), api = process.env.API_URL ?? 'http://localhost:4000', web = process.env.WEB_URL ?? 'http://localhost:3000';
const prior = JSON.parse(await readFile(new URL('../../docs/04-quality/acceptance/p1-full-chain-2026-11-04.json', import.meta.url), 'utf8'));
const owner = JSON.parse(await readFile(join(prior.root, 'private-session.json'), 'utf8'));
const workspaceId = owner.workspaceId, wp = `/workspaces/${workspaceId}`;
const packages = prior.stages.find((s: any) => s.name === 'same-production-artifacts-reviewed-and-handed-to-both-platforms').details.currentPackages;
const db = new PrismaClient();
const pointer = '/tmp/maxsocial-offline-handoff-state.json';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
async function call(path: string, body?: unknown, status = body === undefined ? 200 : 201, token = owner.token) {
  const response = await fetch(api + path, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(180000) });
  const value = await response.json(); assert.equal(response.status, status, JSON.stringify(value)); return value;
}
async function download(record: any, token = owner.token, status = 200) {
  const r = await fetch(`${api}${wp}/offline-exports/${record.exportId}/content`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(180000) });
  assert.equal(r.status, status); if (status !== 200) return Buffer.alloc(0);
  assert.equal(r.headers.get('x-content-sha256'), record.sha256); const bytes = Buffer.from(await r.arrayBuffer()); assert.equal(hash(bytes), record.sha256); assert.equal(bytes.length, record.byteSize); return bytes;
}
async function pids() { const value: Record<string, string> = {}; for (const [key, url] of [['api', api], ['web', web]]) value[key] = (await run('lsof', ['-tiTCP:' + new URL(url).port, '-sTCP:LISTEN'])).stdout.trim(); return value; }
async function snapshot() {
  const queue = await call(`${wp}/production-queue`);
  const rows = queue.rows.filter((row: any) => packages.some((p: any) => p.projectId === row.projectId)).map((row: any) => ({ projectId: row.projectId, state: row.state, task: row.task, packageId: row.packageId, batchId: row.batchId }));
  const works = [];
  for (const p of packages) {
    const detail = await call(`${wp}/content-projects/${p.projectId}/work-detail`), review = await call(`${wp}/content-projects/${p.projectId}/review-readiness`), handoff = await call(`${wp}/publish-packages/${p.packageId}/manual-handoff`);
    assert.equal(review.ready, true); assert.equal(handoff.snapshotCurrent, true); assert.equal(handoff.complete, false);
    assert.equal(detail.stageChecklist.find((s: any) => s.key === 'release').completed, false);
    const tasks = await db.agentTask.findMany({ where: { workspaceId, projectId: p.projectId }, orderBy: { id: 'asc' }, select: { id: true, kind: true, status: true, rootTaskId: true, retryOfTaskId: true, retryMode: true, attempt: true, failureCode: true } });
    const assets = await db.asset.findMany({ where: { workspaceId, projectId: p.projectId }, orderBy: { id: 'asc' }, select: { id: true, agentTaskId: true, agentArtifactId: true, role: true, reviewStatus: true, reviewedAt: true, reviewedById: true, reviewNote: true, metadata: true } });
    const audits = await db.auditEvent.findMany({ where: { workspaceId, action: { in: ['asset.reviewed', 'content_variant.approved', 'content_variant.ready_for_review'] }, entityId: { in: [...assets.map(a => a.id), ...review.variants.map((v: any) => v.id)] } }, orderBy: { id: 'asc' } });
    works.push({ projectId: p.projectId, review, tasks, assets, audits, stages: detail.stageChecklist, targets: handoff.targets.map((t: any) => ({ platform: t.platform, item: t.item, job: t.job })) });
  }
  assert.equal(queue.counts.completed, 0); assert.equal(queue.counts.publish_ready, 2); assert.ok(queue.batches.every((b: any) => !b.completed));
  return JSON.parse(JSON.stringify({ rows, works, batches: queue.batches, counts: queue.counts }));
}
async function restoreRuntime() { for (const folder of ['artifacts', 'episodes']) await rename(join(prior.root, folder + '.offline-hidden'), join(prior.root, folder)).catch((e) => { if (e.code !== 'ENOENT') throw e; }); }
const browser = await chromium.launch();
try {
  if (mode === 'before') {
    const root = process.env.MAXSOCIAL_OFFLINE_ACCEPTANCE_ROOT ?? `/Users/admin/Documents/MaxSocialContent/acceptance/offline-${Date.now()}`;
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(pointer, JSON.stringify({ root }), { mode: 0o600 });
    const report: any = { status: 'in_progress', startedAt: new Date().toISOString(), root, sourceAcceptance: 'p1-full-chain-2026-11-04', workspaceId, sourceEpisodes: prior.sourceEpisodes, sourceRuntimeRoot: prior.root, noNewProduction: true, externalPublication: false, exports: [], beforePids: await pids() };
    const outsider = await call('/auth/register', { name: 'Offline outsider', email: `offline-other-${Date.now()}@example.com`, password: randomBytes(24).toString('base64url'), workspaceName: 'Offline outsider' });
    const viewerEmail = `offline-viewer-${Date.now()}@example.com`;
    const viewer = await call('/auth/register', { name: 'Offline viewer', email: viewerEmail, password: randomBytes(24).toString('base64url'), workspaceName: 'Offline viewer' });
    await call(`${wp}/members`, { email: viewerEmail, role: 'viewer' });
    const exportPath = (id: string) => `${wp}/publish-packages/${id}/offline-exports`;
    await call(exportPath(packages[0].packageId), { requestKey: 'denied-viewer' }, 403, viewer.token);
    await call(exportPath(packages[0].packageId), { requestKey: 'denied-other' }, 403, outsider.token);
    const historical = prior.stages.find((s: any) => s.name === 'same-production-artifacts-reviewed-and-handed-to-both-platforms').details.historicalPackages[0];
    await call(exportPath(historical), { requestKey: `stale-${Date.now()}` }, 409);
    const context = await browser.newContext({ viewport: { width: 1640, height: 1200 }, acceptDownloads: true }); context.setDefaultTimeout(30000);
    const external: string[] = [], errors: string[] = [];
    await context.route('**/*', (route) => { if ([new URL(api).origin, new URL(web).origin].includes(new URL(route.request().url()).origin)) return route.continue(); external.push(route.request().url()); return route.abort(); });
    await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, { token: owner.token, workspaceId });
    const page = await context.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && m.text().includes('same key')) errors.push(m.text()); });
    for (const p of packages) {
      await page.goto(`${web}/works?workId=${p.projectId}&workSection=review`);
      const region = page.getByRole('region', { name: '平台发布交接', exact: true }); await expect(region).toBeVisible();
      const event = page.waitForResponse((r) => r.url().endsWith(`/publish-packages/${p.packageId}/offline-exports`) && r.request().method() === 'POST');
      await region.getByRole('button', { name: '导出离线交接包', exact: true }).click(); const response = await event; assert.equal(response.status(), 201, await response.text());
      const record = await response.json(), input = response.request().postDataJSON();
      const copies = await Promise.all([call(exportPath(p.packageId), input), call(exportPath(p.packageId), input)]); assert.ok(copies.every(r => r.exportId === record.exportId));
      const history = region.locator('details').filter({ has: page.getByText(/已保存离线快照/) }); await history.locator('summary').click();
      const downloaded = page.waitForEvent('download'); await region.getByRole('button', { name: `下载离线包 ${record.exportId}`, exact: true }).click();
      const archive = join(root, record.filename); await (await downloaded).saveAs(archive); assert.equal(hash(await readFile(archive)), record.sha256);
      const independent = join(root, 'independent', p.projectId); await mkdir(independent, { recursive: true }); await run('tar', ['-xf', archive, '-C', independent]);
      const verify = () => run(process.execPath, [join(independent, 'verify.mjs'), independent, record.manifestSha256]);
      const verified = JSON.parse((await verify()).stdout), manifest = JSON.parse(await readFile(join(independent, 'manifest.json'), 'utf8'));
      assert.equal(verified.status, 'passed'); assert.equal(manifest.currentProductionTaskId, prior.stages.find((s: any) => s.name === 'same-production-artifacts-reviewed-and-handed-to-both-platforms').details.reviewReceipts.find((r: any) => r.projectId === p.projectId).productionTaskId);
      assert.equal(manifest.businessReleaseComplete, false); assert.equal(manifest.publicationAuthorization, false);
      assert.ok(manifest.assets.every((a: any) => a.role !== 'preview')); assert.equal(manifest.variants.length, 2); assert.equal(manifest.tasks.filter((t: any) => t.kind === 'render' && t.retryMode === 'checkpoint').length, p === packages[1] ? 2 : 0);
      assert.ok(manifest.approvalHistory.some((a: any) => a.action === 'asset.reviewed'));
      for (const target of ['youtube', 'tiktok']) {
        const handoff = JSON.parse(await readFile(join(independent, `platforms/${target}/handoff.json`), 'utf8'));
        assert.equal(await readFile(join(independent, `platforms/${target}/body.txt`), 'utf8'), manifest.variants.find((v: any) => v.platform === target).body);
        assert.equal(handoff.jobs.length, 1); assert.notEqual(handoff.jobs[0].status, 'published');
      }
      const text = join(independent, 'platforms/youtube/title.txt'), title = await readFile(text); await writeFile(text, Buffer.alloc(title.length, 65)); await assert.rejects(verify, /Checksum mismatch/); await writeFile(text, title); await verify();
      await download(record, outsider.token, 403); await download(record, viewer.token);
      await call(exportPath(packages.find((v: any) => v.packageId !== p.packageId).packageId), input, 409);
      report.exports.push({ ...record, independentDirectory: independent, verified, currentTaskId: manifest.currentProductionTaskId, assetIds: manifest.assets.map((a: any) => a.id) });
      await region.screenshot({ path: join(root, `handoff-${p.projectId}.png`) });
    }
    // Missing/corrupt server bytes must block exports, without changing approvals or publishing.
    const asset = await db.asset.findFirstOrThrow({ where: { workspaceId, projectId: packages[0].projectId, role: 'final_video', reviewStatus: 'approved' }, orderBy: { createdAt: 'desc' } });
    const path = managedArtifactPath(workspaceId, asset.agentArtifactId!), bytes = await readFile(path);
    try { const corrupt = Buffer.from(bytes); corrupt[corrupt.length - 1] ^= 1; await writeFile(path, corrupt); await call(exportPath(packages[0].packageId), { requestKey: `corrupt-${Date.now()}` }, 409); } finally { await writeFile(path, bytes); }
    await rename(path, path + '.offline-hidden'); try { await call(exportPath(packages[0].packageId), { requestKey: `missing-${Date.now()}` }, 409); } finally { await rename(path + '.offline-hidden', path); }
    const storedArchive = join(offlineExportDirectory(workspaceId, report.exports[0].exportId), 'handoff.tar'), handle = await open(storedArchive, 'r+');
    const last = Buffer.alloc(1); const position = report.exports[0].byteSize - 1; await handle.read(last, 0, 1, position);
    try { await handle.write(Buffer.from([last[0] ^ 1]), 0, 1, position); await download(report.exports[0], owner.token, 409); } finally { await handle.write(last, 0, 1, position); await handle.close(); }
    assert.deepEqual(external, []); assert.deepEqual(errors, []); await context.close();
    report.baseline = await snapshot(); report.renderTaskCount = await db.agentTask.count({ where: { workspaceId, kind: 'render' } });
    report.negativeChecks = ['viewer export forbidden', 'outsider forbidden', 'stale package rejected', 'request key bound to package', 'same-size payload tamper rejected', 'missing server bytes rejected', 'corrupt server bytes rejected', 'corrupt saved archive rejected'];
    for (const folder of ['artifacts', 'episodes']) await rename(join(prior.root, folder), join(prior.root, folder + '.offline-hidden'));
    report.runtimeDirectoriesHidden = true; report.status = 'awaiting_service_restart';
    await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2));
    console.log(`PASS before restart: two persistent offline exports, independent verification and corruption gates. Restart services, then run after. Evidence: ${root}`);
  } else {
    const { root } = JSON.parse(await readFile(pointer, 'utf8')), report = JSON.parse(await readFile(join(root, 'acceptance.json'), 'utf8'));
    assert.equal(report.status, 'awaiting_service_restart');
    try {
      report.afterPids = await pids(); assert.notEqual(report.afterPids.api, report.beforePids.api); assert.notEqual(report.afterPids.web, report.beforePids.web);
      assert.deepEqual(await snapshot(), report.baseline);
      for (const record of report.exports) {
        await download(record);
        await run(process.execPath, [join(record.independentDirectory, 'verify.mjs'), record.independentDirectory, record.manifestSha256]);
        const plan = await call(`${wp}/publish-packages/${record.packageId}/manual-handoff`); assert.ok(plan.offlineExports.some((v: any) => v.exportId === record.exportId));
        const current = await call(`${wp}/content-projects/${record.projectId}/review-readiness`);
        const finalBytes = await fetch(`${api}${wp}/content-projects/${record.projectId}/assets/${current.final.id}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(finalBytes.status, 200);
        assert.equal(hash(Buffer.from(await finalBytes.arrayBuffer())), current.final.metadata.production.sha256);
        const newExport = await call(`${wp}/publish-packages/${record.packageId}/offline-exports`, { requestKey: `post-restart-${record.exportId}` }); await download(newExport);
      }
      const runtimeConfig = JSON.parse(await readFile(join(prior.root, 'private-worker.json'), 'utf8'));
      runtimeConfig.recoveryOnly = true; runtimeConfig.proxyUrl = api; runtimeConfig.artifactRoot = join(root, 'restarted-runtime'); runtimeConfig.counterFile = join(root, 'unexpected-runtime-executions.txt');
      const runtimeFile = join(root, 'private-runtime.json'); await writeFile(runtimeFile, JSON.stringify(runtimeConfig), { mode: 0o600 });
      const loader = createRequire(new URL('../../apps/runtime-cli/package.json', import.meta.url)).resolve('tsx/esm');
      const restartedRuntime = await run(process.execPath, ['--import', loader, new URL('./helpers/p0-production-worker.mts', import.meta.url).pathname, runtimeFile]);
      assert.equal(JSON.parse(restartedRuntime.stdout.trim().split('\n').at(-1)!).status, 'idle'); report.restartedRuntimeStatus = 'idle';
      assert.equal(await db.agentTask.count({ where: { workspaceId, kind: 'render' } }), report.renderTaskCount);
      assert.equal(await db.publishJob.count({ where: { workspaceId, status: 'published' } }), 0);
      const context = await browser.newContext(); context.setDefaultTimeout(30000); await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, { token: owner.token, workspaceId });
      const page = await context.newPage(), errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && m.text().includes('same key')) errors.push(m.text()); });
      for (const record of report.exports) {
        await page.goto(`${web}/works?workId=${record.projectId}&workSection=review`);
        const region = page.getByRole('region', { name: '平台发布交接', exact: true }); await expect(region).toBeVisible();
        await region.locator('details').filter({ has: page.getByText(/已保存离线快照/) }).locator('summary').click();
        const downloadButton = region.getByRole('button', { name: `下载离线包 ${record.exportId}`, exact: true });
        await expect(downloadButton).toHaveText(`下载离线包 ${record.exportId.slice(0, 8)}`);
        const downloaded = page.waitForEvent('download'); await downloadButton.click();
        const archive = join(root, `after-restart-${record.filename}`); await (await downloaded).saveAs(archive);
        assert.equal(hash(await readFile(archive)), record.sha256);
        await region.screenshot({ path: join(root, `after-restart-${record.projectId}.png`) });
        await expect(page.getByRole('region', { name: '生产队列', exact: true }).getByRole('row', { name: `作品 ${record.projectId}`, exact: true }).getByLabel('队列状态', { exact: true })).toHaveText('待发布交接');
      }
      assert.deepEqual(errors, []); await context.close(); report.status = 'passed'; report.completedAt = new Date().toISOString(); report.serviceRestartVerified = true; report.snapshotUnchanged = true; report.businessReleaseComplete = false; report.persistedPublishedJobs = 0;
    } finally { await restoreRuntime(); report.runtimeDirectoriesRestored = true; await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); }
    await writeFile('/tmp/maxsocial-offline-handoff-acceptance.json', JSON.stringify(report, null, 2));
    console.log(`PASS after restart: same queue, review, assets, job states and task lineage; saved/new exports and final downloads work with Runtime directories unavailable. Evidence: ${root}`);
  }
} catch (error) { await restoreRuntime(); throw error; }
finally { await browser.close(); await db.$disconnect(); }
