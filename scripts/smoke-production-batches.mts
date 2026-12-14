import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadServerEnv } from '../packages/config/dist/index.js';
import { PrismaClient } from '../packages/db/dist/index.js';
loadServerEnv();
const api = process.env.API_URL ?? 'http://localhost:4000';
const stamp = Date.now(); const db = new PrismaClient();
async function raw(path: string, token?: string, body?: unknown) { const response = await fetch(`${api}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(25000) }); return { status: response.status, data: await response.json() }; }
async function call(path: string, token?: string, body?: unknown, expected = body === undefined ? 200 : 201) { const result = await raw(path, token, body); assert.equal(result.status, expected, `${path}: ${JSON.stringify(result.data)}`); return result.data; }
try {
  const owner = await call('/auth/register', undefined, { name: 'Batch contract', email: `batch-contract-${stamp}@example.com`, password: 'MaxSocial123!', workspaceName: 'P1 contract NO POST' });
  const outsider = await call('/auth/register', undefined, { name: 'Outside', email: `batch-outside-${stamp}@example.com`, password: 'MaxSocial123!', workspaceName: 'Outside' });
  const prefix = `/workspaces/${owner.workspaceId}`;
  const series = await call('/content-series', owner.token, { workspaceId: owner.workspaceId, name: 'Confirmed series contract' });
  const otherSeries = await call('/content-series', owner.token, { workspaceId: owner.workspaceId, name: 'Wrong series' });
  const projects = [];
  for (let i = 0; i < 2; i++) {
    const topic = await call('/topics', owner.token, { workspaceId: owner.workspaceId, title: `Batch contract ${i}`, sourceType: 'manual', targetPlatforms: ['youtube', 'tiktok'] });
    projects.push(await call('/content-projects', owner.token, { workspaceId: owner.workspaceId, topicId: topic.id, brief: 'Protocol validation only; no Runtime execution.', seriesId: series.id }));
  }
  const defaults = await call(`${prefix}/production-defaults`, owner.token, { expectedRevision: 0, seriesId: series.id, recipeId: 'github-trending-video', recipeVersion: '1.0.0', targetPlatforms: ['youtube'] });
  const input = () => ({ confirmation: 'ENQUEUE_CONFIRMED_WORKS', requestKey: randomUUID(), seriesId: series.id, defaultId: defaults.id, defaultRevision: 1, items: projects.map((project, i) => ({ projectId: project.id, preparedProjectDirectory: `/trusted/episode-${i}` })) });
  await call(`${prefix}/production-batches`, owner.token, input(), 400);
  assert.equal(await db.agentTask.count({ where: { workspaceId: owner.workspaceId } }), 0);
  assert.equal(await db.productionBatch.count({ where: { workspaceId: owner.workspaceId } }), 0);
  for (const project of projects) await call(`${prefix}/content-projects/${project.id}/confirm-production-topic`, owner.token, { confirmation: 'CONFIRM_PRODUCTION_TOPIC' });
  await call(`${prefix}/production-batches`, owner.token, input(), 409);
  // Explicitly simulated completed inspection records exercise transaction semantics only.
  // Real Runtime inspections and renders are covered by smoke:preparation-preflight.
  const inspectionRuntime = await call('/agent-runtimes', owner.token, { workspaceId: owner.workspaceId, name: 'SIMULATED contract inspection only', provider: 'local-mock', capabilities: ['render'] });
  for (const [i, project] of projects.entries()) await db.agentTask.create({ data: { workspaceId: owner.workspaceId, projectId: project.id, runtimeId: inspectionRuntime.runtime.id, kind: 'prepared_project_check', status: 'completed', completedAt: new Date(), input: { preparedProjectDirectory: `/trusted/episode-${i}`, evidence: 'SIMULATED TRANSACTION CONTRACT — NOT REAL INSPECTION' }, result: { preparation: { version: 1, directory: `/trusted/episode-${i}`, checkedAt: new Date().toISOString(), ready: true, fingerprint: 'a'.repeat(64), issues: [], checklist: ['documents', 'resources', 'subtitles', 'recipe'].map((id) => ({ id, status: 'passed' })) } } } });
  await call(`${prefix}/production-batches`, outsider.token, input(), 403);
  await call(`${prefix}/production-batches`, owner.token, { ...input(), defaultRevision: 2 }, 409);
  await call(`${prefix}/production-batches`, owner.token, { ...input(), seriesId: otherSeries.id }, 400);
  const duplicate = input(); duplicate.items[1] = duplicate.items[0]; await call(`${prefix}/production-batches`, owner.token, duplicate, 400);
  const key = input(); const replays = await Promise.all([call(`${prefix}/production-batches`, owner.token, key), call(`${prefix}/production-batches`, owner.token, key)]);
  assert.equal(replays[0].id, replays[1].id); assert.equal(replays[0].items.length, 2);
  assert.equal(await db.productionBatch.count({ where: { workspaceId: owner.workspaceId } }), 1);
  await call(`${prefix}/production-batches`, owner.token, input(), 409);
  assert.equal(await db.productionBatch.count({ where: { workspaceId: owner.workspaceId } }), 1);
  const tasks = await db.agentTask.findMany({ where: { workspaceId: owner.workspaceId, kind: 'render' } });
  assert.equal(tasks.length, 2);
  for (const task of tasks) {
    assert.deepEqual((task.input as any).batchProduction.targetPlatforms, ['youtube', 'tiktok'], 'confirmed platforms win over narrower defaults');
    await call(`${prefix}/agent-tasks/${task.id}/cancel`, owner.token, { confirmation: 'CANCEL_AGENT_TASK', reason: 'No execution in contract test.' });
  }
  // A retry and a new batch cannot create two active render attempts for one work.
  const raced = await Promise.all([raw(`${prefix}/agent-tasks/${tasks[0].id}/retry`, owner.token, { mode: 'restart', reason: 'Concurrency contract; never executed.' }), raw(`${prefix}/production-batches`, owner.token, input())]);
  assert.deepEqual(raced.map((entry) => entry.status).sort(), [201, 409]);
  for (const project of projects) assert.ok(await db.agentTask.count({ where: { projectId: project.id, status: 'pending' } }) <= 1);
  const queue = await call(`${prefix}/production-queue`, owner.token);
  assert.equal(queue.batches.some((entry: any) => entry.completed), false);
  const runtime = await call('/agent-runtimes', owner.token, { workspaceId: owner.workspaceId, name: 'Old incompatible recipe runtime', provider: 'local-mock', capabilities: ['render', 'task_lease_v1'] });
  await call('/runtime/heartbeat', runtime.token, { capabilities: ['render', 'task_lease_v1'], providers: [{ providerId: 'hyperframes', configured: true, capabilities: ['render'], credentialMode: 'none', settingKeys: [] }] });
  assert.equal((await call('/runtime/tasks/claim', runtime.token, { capabilities: ['render'] })).task, null, 'recipe marker is required at claim, not just UI preflight');
  const active = await db.agentTask.findMany({ where: { workspaceId: owner.workspaceId, status: 'pending' } });
  for (const task of active) await call(`${prefix}/agent-tasks/${task.id}/cancel`, owner.token, { confirmation: 'CANCEL_AGENT_TASK', reason: 'Contract acceptance complete; no work executed.' });
  const strategy = await call('/content-strategies/upsert', owner.token, { workspaceId: owner.workspaceId, name: 'Concurrent confirmation', positioning: 'Contract', audience: 'Local QA', audiencePromise: 'No posts', contentPillars: ['Protocol'], voice: 'Clear', targetCadencePerWeek: 1, inventoryBufferDays: 14, contentMix: { reach: 40, trust: 30, identity: 30 } });
  const plan = await call('/content-plans/generate', owner.token, { workspaceId: owner.workspaceId, strategyId: strategy.id });
  const beforeProjects = await db.contentProject.count({ where: { workspaceId: owner.workspaceId } });
  const beforeTopics = await db.topic.count({ where: { workspaceId: owner.workspaceId } });
  const confirmations = await Promise.all([raw(`/content-plans/${plan.id}/confirm`, owner.token, { workspaceId: owner.workspaceId }), raw(`/content-plans/${plan.id}/confirm`, owner.token, { workspaceId: owner.workspaceId })]);
  assert.equal(confirmations.filter((entry) => entry.status === 201).length, 1);
  assert.ok(confirmations.some((entry) => [400, 409].includes(entry.status)));
  assert.equal(await db.contentProject.count({ where: { workspaceId: owner.workspaceId } }), beforeProjects + plan.items.length);
  assert.equal(await db.topic.count({ where: { workspaceId: owner.workspaceId } }), beforeTopics + plan.items.length);
  // Eligible-only confirmation is separately reviewed and stays idempotent under concurrency.
  // These are transaction-only SIMULATED checks; no Runtime executes this fixture.
  const partialProjects = [];
  for (let i = 0; i < 2; i++) {
    const topic = await call('/topics', owner.token, { workspaceId: owner.workspaceId, title: `Eligible-only contract ${i}`, sourceType: 'manual', targetPlatforms: ['youtube'] });
    const project = await call('/content-projects', owner.token, { workspaceId: owner.workspaceId, topicId: topic.id, brief: 'SIMULATED transaction only; no execution.', seriesId: series.id });
    await call(`${prefix}/content-projects/${project.id}/confirm-production-topic`, owner.token, { confirmation: 'CONFIRM_PRODUCTION_TOPIC' });
    const directory = `/trusted/partial-contract-${i}`;
    await db.agentTask.create({ data: { workspaceId: owner.workspaceId, projectId: project.id, runtimeId: inspectionRuntime.runtime.id, kind: 'prepared_project_check', status: 'completed', completedAt: new Date(), input: { preparedProjectDirectory: directory }, result: { preparation: { version: 1, directory, checkedAt: new Date().toISOString(), ready: i === 0, fingerprint: 'b'.repeat(64), issues: i === 0 ? [] : [{ group: 'resources', code: 'missing', path: 'SIMULATED.ttf', message: 'SIMULATED contract blocker' }], checklist: ['documents', 'resources', 'subtitles', 'recipe'].map((id) => ({ id, status: i === 1 && id === 'resources' ? 'blocked' : 'passed' })) } } } });
    partialProjects.push({ projectId: project.id, preparedProjectDirectory: directory });
  }
  const partialSelection = { seriesId: series.id, defaultId: defaults.id, defaultRevision: 1, items: partialProjects };
  const preview = await call(`${prefix}/production-batches/preview`, owner.token, partialSelection);
  assert.equal(preview.included.length, 1); assert.equal(preview.excluded.length, 1);
  const partialInput = { ...partialSelection, confirmation: 'ENQUEUE_CONFIRMED_WORKS', requestKey: randomUUID(), eligibilityDigest: preview.digest };
  const partialBatches = await Promise.all([call(`${prefix}/production-batches`, owner.token, partialInput), call(`${prefix}/production-batches`, owner.token, partialInput)]);
  assert.equal(partialBatches[0].id, partialBatches[1].id); assert.equal(partialBatches[0].items.length, 1); assert.equal(partialBatches[0].items[0].projectId, partialProjects[0].projectId);
  await call(`${prefix}/production-batches`, owner.token, { ...partialInput, requestKey: randomUUID() }, 409);
  assert.equal(await db.agentTask.count({ where: { workspaceId: owner.workspaceId, projectId: partialProjects[0].projectId, kind: 'render' } }), 1);
  assert.equal(await db.agentTask.count({ where: { workspaceId: owner.workspaceId, projectId: partialProjects[1].projectId, kind: 'render' } }), 0);
  await call(`${prefix}/agent-tasks/${partialBatches[0].items[0].taskId}/cancel`, owner.token, { confirmation: 'CANCEL_AGENT_TASK', reason: 'Eligible-only contract complete; never execute.' });
  console.log('PASS: confirmation (including concurrent plan confirmation), isolation, revision conflicts, atomic rollback, platform precedence, duplicate batch replay, retry/enqueue race, incompatible-runtime rejection, eligible-only concurrent confirmation and stale-scope rejection. No render or public publishing in this contract test.');
} finally { await db.$disconnect(); }
