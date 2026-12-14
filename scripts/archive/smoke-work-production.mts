import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { loadServerEnv } from '../../packages/config/dist/index.js';
import { PrismaClient } from '../../packages/db/dist/index.js';
import { executeOpenMontageTask } from '../../apps/runtime-cli/src/openmontage-executor.js';

loadServerEnv();
process.env.MAXSOCIAL_OPENMONTAGE_REAL_PIPELINE_ENABLED = 'false';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const stamp = Date.now();
const db = new PrismaClient();
async function call(path: string, token?: string, body?: unknown, expected = body === undefined ? 200 : 201) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000)
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(result)}`);
  return result;
}
async function register(suffix: string) {
  return call('/auth/register', undefined, { name: 'Work Production Smoke', email: `production-${stamp}-${suffix}@example.com`, password: 'MaxSocial123!', workspaceName: `Production Smoke ${suffix}` });
}
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  const owner = await register('owner');
  const outsider = await register('outsider');
  const viewer = await register('viewer');
  await call(`/workspaces/${owner.workspaceId}/members`, owner.token, { email: `production-${stamp}-viewer@example.com`, role: 'viewer' });
  const topic = await call('/topics', owner.token, { workspaceId: owner.workspaceId, title: 'Production smoke work', angle: 'Verify production handoff', sourceType: 'manual', targetPlatforms: ['telegram'] });
  const project = await call('/content-projects', owner.token, { workspaceId: owner.workspaceId, topicId: topic.id, brief: 'Use the existing work brief without copying context.' });
  const path = `/workspaces/${owner.workspaceId}/content-projects/${project.id}`;
  const input = { workspaceId: owner.workspaceId, projectId: project.id, kind: 'render', script: project.brief, output: 'video', settings: { compositionPath: 'fixtures/index.html' } };
  await call(`${path}/production-preflight`, outsider.token, undefined, 403);
  await call('/content-project-media-tasks', viewer.token, input, 403);
  assert.equal((await call(`${path}/production-preflight`, viewer.token)).canStart, false);
  assert.equal((await call(`${path}/production-preflight`, owner.token)).actions.some((item: { ready: boolean }) => item.ready), false);
  await call('/content-project-media-tasks', owner.token, input, 409);
  const registration = await call('/agent-runtimes', owner.token, { workspaceId: owner.workspaceId, name: 'Production Smoke Runtime', provider: 'local-mock', capabilities: ['render', 'media_pipeline', 'task_lease_v1'] });
  const providers = ['hyperframes', 'openmontage'].map((providerId) => ({ providerId, configured: true, capabilities: [providerId === 'hyperframes' ? 'render' : 'media_pipeline'], credentialMode: 'none', settingKeys: [] }));
  const heartbeat = () => call('/runtime/heartbeat', registration.token, { capabilities: ['render', 'media_pipeline', 'task_lease_v1'], providers });
  await heartbeat();
  assert.equal((await call(`${path}/production-preflight`, owner.token)).actions.find((item: { kind: string }) => item.kind === 'render').ready, true);
  await db.agentRuntime.update({ where: { id: registration.runtime.id }, data: { lastHeartbeatAt: new Date(Date.now() - 121000) } });
  assert.equal((await call(`${path}/production-preflight`, owner.token)).actions.find((item: { kind: string }) => item.kind === 'render').ready, false);
  await call('/content-project-media-tasks', owner.token, input, 409);
  await heartbeat();
  await call('/content-project-media-tasks', owner.token, { ...input, settings: {} }, 400);
  const responses = await Promise.all([0, 1].map(() => fetch(`${apiUrl}/content-project-media-tasks`, { method: 'POST', headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' }, body: JSON.stringify(input) })));
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const created = await responses.find((response) => response.status === 201)!.json();
  assert.equal(created.task.input.compositionPath, 'fixtures/index.html');
  let claim = await call('/runtime/tasks/claim', registration.token, { capabilities: ['render'] });
  assert.equal(claim.task.id, created.task.id);
  await call(`/runtime/tasks/${claim.task.id}/events`, registration.token, { runId: claim.run.id, level: 'info', message: 'Production smoke Runtime started rendering.' });
  await call(`/runtime/tasks/${claim.task.id}/complete`, registration.token, { runId: claim.run.id, status: 'failed', failureReason: 'Intentional smoke failure: composition unavailable.' });
  const detail = await call(`${path}/work-detail`, owner.token);
  assert.equal(detail.mediaTasks[0].failureReason, 'Intentional smoke failure: composition unavailable.');
  console.log('API passed: RBAC, workspace isolation, missing/stale Runtime, required render input, concurrent start, claim, events and failure.');

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(({ token, workspaceId }) => {
    localStorage.setItem('maxsocial.authToken', token);
    localStorage.setItem('maxsocial.workspaceId', workspaceId);
  }, owner);
  await page.goto(`${webUrl}/works?workId=${project.id}`);
  const panel = page.getByRole('region', { name: '作品生产', exact: true });
  await expect(panel).toBeVisible({ timeout: 45000 });
  await expect(panel.getByText('Intentional smoke failure: composition unavailable.', { exact: true })).toBeVisible();
  await panel.getByLabel('产出类型').selectOption('media_pipeline');
  await expect(panel.getByLabel('口播稿／生产说明')).toHaveValue(project.brief);
  await panel.getByLabel('口播稿／生产说明').fill('Smoke pipeline rehearsal from the work console.');
  await expect(panel.getByRole('button', { name: '启动生产', exact: true })).toBeEnabled();
  const started = page.waitForResponse((response) => response.url() === `${apiUrl}/content-project-media-tasks` && response.request().method() === 'POST');
  await panel.getByRole('button', { name: '启动生产', exact: true }).click();
  const result = await (await started).json();
  assert.equal(result.task.projectId, project.id);
  assert.equal(result.task.input.script, 'Smoke pipeline rehearsal from the work console.');
  await expect(panel.getByText(`等待 Runtime · ${result.task.id}`, { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: '启动生产', exact: true })).toBeDisabled();
  claim = await call('/runtime/tasks/claim', registration.token, { capabilities: ['media_pipeline'] });
  assert.equal(claim.task.id, result.task.id);
  await call(`/runtime/tasks/${claim.task.id}/events`, registration.token, { runId: claim.run.id, level: 'info', message: 'Smoke Runtime pipeline progress is visible.' });
  await expect(panel.getByText('Smoke Runtime pipeline progress is visible.', { exact: true })).toBeVisible({ timeout: 15000 });
  const execution = await executeOpenMontageTask(claim.task);
  assert.equal(execution.artifact.metadata.dryRun, true);
  assert.equal((execution.result.report as { requestPreview: { briefChars: number } }).requestPreview.briefChars, result.task.input.script.length);
  await call(`/runtime/tasks/${claim.task.id}/artifacts`, registration.token, { runId: claim.run.id, ...execution.artifact });
  await call(`/runtime/tasks/${claim.task.id}/complete`, registration.token, { runId: claim.run.id, status: 'completed', result: { summary: execution.eventMessage, dryRun: true } });
  await expect(panel.getByText(`已完成 · ${result.task.id}`, { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(panel.getByText('openmontage-pipeline-report.json · application/json', { exact: true })).toBeVisible();
  await expect(panel.getByLabel('口播稿／生产说明')).toHaveValue('Smoke pipeline rehearsal from the work console.');
  await expect(panel.getByRole('button', { name: '启动生产', exact: true })).toBeEnabled({ timeout: 15000 });
  // Preflight errors must block new dispatch while preserving visible task history.
  await page.route('**/production-preflight', (route) => route.abort());
  await panel.getByRole('button', { name: '刷新预检', exact: true }).click();
  await expect(panel.getByRole('button', { name: '启动生产', exact: true })).toBeDisabled();
  await expect(panel.getByRole('alert')).toBeVisible();
  await page.unroute('**/production-preflight');
  await panel.getByRole('button', { name: '刷新预检', exact: true }).click();
  await expect(panel.getByRole('button', { name: '启动生产', exact: true })).toBeEnabled();
  await page.screenshot({ path: '/tmp/maxsocial-work-production.png', fullPage: true });
  assert.deepEqual(pageErrors, []);
  console.log('Browser passed: existing brief, start, duplicate prevention, live events, completion/artifacts, input preservation and network recovery. Actual OpenMontage dry-run executor used; no paid generation or publishing.');
  await call(`${path}/archive`, owner.token, { reason: 'Production smoke finished.' });
  assert.equal((await call(`${path}/production-preflight`, owner.token)).archived, true);
  await call('/content-project-media-tasks', owner.token, input, 409);
} finally {
  await browser?.close();
  await db.$disconnect();
}
