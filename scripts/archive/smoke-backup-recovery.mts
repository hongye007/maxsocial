/* eslint-disable @typescript-eslint/no-explicit-any -- Integration snapshots preserve the API/DB contracts verbatim. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { loadServerEnv } from '../../packages/config/dist/index.js';
import { restoreBackup, verifyBackup } from '../../apps/api/src/operations/backup.js';
import { fileDigest } from '../../apps/api/src/publishing/offline-bundle.js';
const env = loadServerEnv(), run = promisify(execFile);
const root = process.env.MAXSOCIAL_RECOVERY_ACCEPTANCE_ROOT ?? join(homedir(), 'Documents/MaxSocialContent/acceptance/database-recovery-20261104');
const backup = process.env.MAXSOCIAL_BACKUP_DIRECTORY ?? join(homedir(), 'Documents/MaxSocialContent/backups/recovery-20261104');
const trusted = process.env.MAXSOCIAL_BACKUP_MANIFEST_SHA256 ?? 'f5bfe6626e0923c592f9487a1cc7b35cce79defce3228ef0ae05cbe56b427b9a';
const target = JSON.parse(await readFile(join(root, 'private-target.json'), 'utf8'));
assert.notEqual(target.url, env.DATABASE_URL); assert.notEqual(target.artifactRoot, process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR);
const prior = JSON.parse(await readFile(new URL('../../docs/04-quality/acceptance/offline-handoff-2026-11-04.json', import.meta.url), 'utf8'));
const owner = JSON.parse(await readFile(join(prior.sourceRuntimeRoot, 'private-session.json'), 'utf8'));
const workspaceId = owner.workspaceId, wp = `/workspaces/${workspaceId}`, projectIds = prior.exports.map((x: any) => x.projectId);
const originalApi = env.API_URL, web = env.WEB_URL;
const sourceDb = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } }), restoredDb = new PrismaClient({ datasources: { db: { url: target.url } } });
const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const schemaSha = (await fileDigest(new URL('../../packages/db/prisma/schema.prisma', import.meta.url).pathname)).sha256;
async function cohort(db: PrismaClient) {
  const projects = await db.contentProject.findMany({ where: { workspaceId, id: { in: projectIds } }, orderBy: { id: 'asc' }, include: { topic: true, variants: { include: { versions: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }, assets: { orderBy: { id: 'asc' } }, agentTasks: { orderBy: { id: 'asc' }, include: { artifacts: { orderBy: { id: 'asc' } }, runs: { orderBy: { id: 'asc' } } } }, publishPackages: { orderBy: { id: 'asc' }, include: { jobs: { orderBy: { id: 'asc' } } } } } });
  const batches = await db.productionBatch.findMany({ where: { workspaceId }, orderBy: { id: 'asc' }, include: { items: { orderBy: { id: 'asc' } } } });
  const defaults = await db.productionDefault.findMany({ where: { workspaceId }, orderBy: { id: 'asc' } });
  const audit = await db.auditEvent.findMany({ where: { workspaceId }, orderBy: { id: 'asc' } });
  return JSON.parse(JSON.stringify({ projects, batches, defaults, audit }));
}
async function call(base: string, path: string, body?: unknown, status = body === undefined ? 200 : 201, token = owner.token) {
  const r = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(180000) });
  const value = await r.json(); assert.equal(r.status, status, JSON.stringify(value)); return value;
}
async function business(base: string) {
  const queue = await call(base, `${wp}/production-queue`); assert.equal(queue.counts.completed, 0); assert.equal(queue.counts.publish_ready, 2); assert.ok(queue.batches.every((b: any) => !b.completed));
  const works = [];
  for (const x of prior.exports) {
    const review = await call(base, `${wp}/content-projects/${x.projectId}/review-readiness`), handoff = await call(base, `${wp}/publish-packages/${x.packageId}/manual-handoff`), detail = await call(base, `${wp}/content-projects/${x.projectId}/work-detail`);
    assert.equal(review.ready, true); assert.equal(handoff.snapshotCurrent, true); assert.equal(handoff.complete, false); assert.equal(detail.stageChecklist.find((s: any) => s.key === 'release').completed, false);
    works.push({ projectId: x.projectId, review, handoff, stages: detail.stageChecklist });
  }
  return { queue: { rows: queue.rows.map((r: any) => ({ projectId: r.projectId, state: r.state, task: r.task, packageId: r.packageId, batchId: r.batchId })), batches: queue.batches, counts: queue.counts }, works };
}
const server = createServer(); await new Promise<void>(accept => server.listen(0, '127.0.0.1', accept)); const port = (server.address() as { port: number }).port; await new Promise<void>(accept => server.close(() => accept()));
const restoredApi = `http://127.0.0.1:${port}`, loader = createRequire(new URL('../../apps/api/package.json', import.meta.url)).resolve('tsx/esm');
const report: any = { status: 'in_progress', root, startedAt: new Date().toISOString(), backupDirectory: backup, trustedManifestSha256: trusted, workspaceId, originalApi, restoredApi, restoredPostgresPort: new URL(target.url).port, restoredArtifactRoot: target.artifactRoot, externalPublication: false, stages: [] };
const checkpoint = async (name: string, details: unknown) => { report.stages.push({ name, at: new Date().toISOString(), details }); await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); console.log(`PASS database recovery: ${name}`); };
let child: ReturnType<typeof spawn> | null = null, browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
const sourceRoot = process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR ?? join(homedir(), '.maxsocial/server-artifacts'), sourceWorkspace = join(sourceRoot, workspaceId); let hidden = false;
try {
  const manifest = await verifyBackup(backup, trusted);
  const source = await cohort(sourceDb), restored = await cohort(restoredDb); assert.deepEqual(restored, source);
  await checkpoint('fresh-database-and-managed-store-match-original-cohort', { tables: manifest.tables, migrations: manifest.migrations, managedFiles: manifest.files.length, databaseSha256: manifest.database.sha256, artifactsSha256: manifest.artifacts.sha256, cohortSha256: sha(Buffer.from(JSON.stringify(source))), projectIds, sourceBytesIndependent: true });
  // Refuse source DB, nonempty restore DB and an existing artifact destination.
  const options = { directory: backup, expectedManifestSha256: trusted, applicationSchemaSha256: schemaSha };
  await assert.rejects(restoreBackup({ ...options, url: env.DATABASE_URL, artifactRoot: join(root, 'forbidden-original-target') }), /source database/);
  await assert.rejects(restoreBackup({ ...options, url: target.url, container: target.container, artifactRoot: join(root, 'forbidden-nonempty-target') }), /database must be empty/);
  await assert.rejects(restoreBackup({ ...options, url: target.url, container: target.container, artifactRoot: target.artifactRoot }), /destination must be new/);
  await assert.rejects(verifyBackup(backup, '0'.repeat(64)), /trusted checksum/);
  const dump = join(backup, 'database.dump'), handle = await open(dump, 'r+'), byte = Buffer.alloc(1), position = manifest.database.byteSize - 1; await handle.read(byte, 0, 1, position);
  try { await handle.write(Buffer.from([byte[0] ^ 1]), 0, 1, position); await assert.rejects(verifyBackup(backup, trusted), /archive checksum/); } finally { await handle.write(byte, 0, 1, position); await handle.close(); }
  assert.deepEqual(await cohort(sourceDb), source); assert.deepEqual(await cohort(restoredDb), restored);
  await checkpoint('restore-gates-and-tamper-rejection-preserve-both-databases', { sourceDatabaseRefused: true, nonemptyDatabaseRefused: true, existingStoreRefused: true, trustedManifestRequired: true, damagedDumpRefused: true });
  const sourceBusiness = await business(originalApi);
  const log = createWriteStream(join(root, 'private-restored-api.log'), { mode: 0o600 });
  child = spawn(process.execPath, ['--import', loader, 'src/main.ts'], { cwd: new URL('../../apps/api', import.meta.url), env: { ...process.env, DATABASE_URL: target.url, MAXSOCIAL_SERVER_ARTIFACT_DIR: target.artifactRoot, API_PORT: String(port), API_URL: restoredApi, MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED: 'false', MAXSOCIAL_SLACK_REAL_SEND_ENABLED: 'false', MAXSOCIAL_DISCORD_REAL_SEND_ENABLED: 'false', MAXSOCIAL_SMTP_REAL_SEND_ENABLED: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] }); child.stdout!.pipe(log); child.stderr!.pipe(log);
  const deadline = Date.now() + 30000; let healthy = false;
  while (Date.now() < deadline) { try { const r = await fetch(restoredApi + '/health', { signal: AbortSignal.timeout(1000) }); if (r.ok) { healthy = true; break; } } catch { /* startup */ } await new Promise(accept => setTimeout(accept, 250)); }
  assert.equal(healthy, true); report.restoredApiPid = child.pid;
  const restoredBusiness = await business(restoredApi); assert.deepEqual(restoredBusiness, sourceBusiness);
  const artifacts = [];
  // Hide the original cohort's server bytes. Cloned downloads must still work.
  await rename(sourceWorkspace, sourceWorkspace + '.recovery-hidden'); hidden = true;
  for (const x of prior.exports) {
    const review = await call(restoredApi, `${wp}/content-projects/${x.projectId}/review-readiness`);
    const r = await fetch(`${restoredApi}${wp}/content-projects/${x.projectId}/assets/${review.final.id}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(r.status, 200); const bytes = Buffer.from(await r.arrayBuffer()); assert.equal(sha(bytes), review.final.metadata.production.sha256);
    artifacts.push({ projectId: x.projectId, assetId: review.final.id, sha256: sha(bytes), byteSize: bytes.length });
    const plan = await call(restoredApi, `${wp}/publish-packages/${x.packageId}/manual-handoff`);
    for (const saved of plan.offlineExports) {
      const response = await fetch(`${restoredApi}${wp}/offline-exports/${saved.exportId}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(response.status, 200); const value = Buffer.from(await response.arrayBuffer()); assert.equal(sha(value), saved.sha256);
      if (saved.exportId === x.exportId) { const archive = join(root, saved.filename); await writeFile(archive, value, { mode: 0o600 }); const independent = join(root, 'verified', x.projectId); await mkdir(independent, { recursive: true }); await run('tar', ['-xf', archive, '-C', independent]); const result = await run(process.execPath, [join(independent, 'verify.mjs'), independent, saved.manifestSha256]); assert.equal(JSON.parse(result.stdout).status, 'passed'); }
    }
  }
  await checkpoint('restored-api-queue-review-handoff-and-downloads-match-with-original-bytes-unavailable', { queueCounts: restoredBusiness.queue.counts, artifacts, savedExportsVerified: restoredBusiness.works.reduce((n: number, w: any) => n + w.handoff.offlineExports.length, 0), originalServerWorkspaceHidden: true, platformTargets: restoredBusiness.works.map((w: any) => ({ projectId: w.projectId, targets: w.handoff.targets.map((t: any) => ({ platform: t.platform, jobId: t.job.id, status: t.job.status })) })) });
  browser = await chromium.launch(); const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1640, height: 1200 } }); context.setDefaultTimeout(30000);
  const external: string[] = [], errors: string[] = []; let restoredRequests = 0;
  await context.route('**/*', async route => { const url = new URL(route.request().url()); if (url.origin === new URL(originalApi).origin) { restoredRequests++; const response = await route.fetch({ url: restoredApi + url.pathname + url.search }); return route.fulfill({ response }); } if (url.origin === new URL(web).origin) return route.continue(); external.push(url.href); return route.abort(); });
  await context.addInitScript(({ token, workspaceId }) => { localStorage.setItem('maxsocial.authToken', token); localStorage.setItem('maxsocial.workspaceId', workspaceId); }, { token: owner.token, workspaceId });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && m.text().includes('same key')) errors.push(m.text()); });
  for (const x of prior.exports) {
    await page.goto(`${web}/works?workId=${x.projectId}&workSection=review`);
    const queue = page.getByRole('region', { name: '生产队列', exact: true }); await expect(queue.getByRole('row', { name: `作品 ${x.projectId}`, exact: true }).getByLabel('队列状态', { exact: true })).toHaveText('待发布交接', { timeout: 20000 });
    const panel = page.getByRole('region', { name: '平台发布交接', exact: true }); await panel.locator('details').filter({ has: page.getByText(/已保存离线快照/) }).locator('summary').click();
    const event = page.waitForEvent('download'); await panel.getByRole('button', { name: `下载离线包 ${x.exportId}`, exact: true }).click(); const archive = join(root, `browser-${x.filename}`); await (await event).saveAs(archive); assert.equal(sha(await readFile(archive)), x.sha256);
    await panel.screenshot({ path: join(root, `restored-${x.projectId}.png`) });
  }
  assert.ok(restoredRequests > 0); assert.deepEqual(external, []); assert.deepEqual(errors, []); await context.close();
  await checkpoint('browser-uses-only-restored-api-and-checks-two-real-archive-downloads', { apiRequestsRoutedToRestore: restoredRequests, externalRequests: external.length, browserErrors: errors });
  for (const x of prior.exports) { const fresh = await call(restoredApi, `${wp}/publish-packages/${x.packageId}/offline-exports`, { requestKey: `recovered-${Date.now()}-${x.projectId}` }); const r = await fetch(`${restoredApi}${wp}/offline-exports/${fresh.exportId}/content`, { headers: { authorization: `Bearer ${owner.token}` } }); assert.equal(r.status, 200); assert.equal(sha(Buffer.from(await r.arrayBuffer())), fresh.sha256); }
  const worker = JSON.parse(await readFile(join(prior.sourceRuntimeRoot, 'private-worker.json'), 'utf8')); worker.recoveryOnly = true; worker.proxyUrl = restoredApi; worker.artifactRoot = join(root, 'fresh-runtime'); worker.counterFile = join(root, 'unexpected-executions.txt'); worker.config.apiUrl = restoredApi;
  const privateWorker = join(root, 'private-runtime.json'); await writeFile(privateWorker, JSON.stringify(worker), { mode: 0o600 });
  const runtimeLoader = createRequire(new URL('../../apps/runtime-cli/package.json', import.meta.url)).resolve('tsx/esm'); const tick = await run(process.execPath, ['--import', runtimeLoader, new URL('./helpers/p0-production-worker.mts', import.meta.url).pathname, privateWorker]); assert.equal(JSON.parse(tick.stdout.trim().split('\n').at(-1)!).status, 'idle');
  assert.equal(await restoredDb.publishJob.count({ where: { workspaceId, status: 'published' } }), 0);
  assert.equal(await restoredDb.agentTask.count({ where: { workspaceId, kind: 'render' } }), await sourceDb.agentTask.count({ where: { workspaceId, kind: 'render' } }));
  await rename(sourceWorkspace + '.recovery-hidden', sourceWorkspace); hidden = false;
  assert.deepEqual(await cohort(sourceDb), source);
  await checkpoint('fresh-exports-and-idle-runtime-work-without-production-or-publishing', { originalDatabaseUnchanged: true, originalManagedWorkspaceRestored: true, runtimeStatus: 'idle', additionalRenders: 0, persistedPublishedJobs: 0 });
  report.status = 'passed'; report.completedAt = new Date().toISOString(); report.businessReleaseComplete = false;
  await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); await writeFile('/tmp/maxsocial-backup-recovery-acceptance.json', JSON.stringify(report, null, 2));
  console.log(`PASS independent database + managed file recovery: ${root}`);
} finally {
  if (hidden) await rename(sourceWorkspace + '.recovery-hidden', sourceWorkspace);
  await browser?.close(); if (child) { const stopped = new Promise(accept => child!.once('exit', accept)); child.kill('SIGTERM'); await stopped; }
  await sourceDb.$disconnect(); await restoredDb.$disconnect();
}
