import assert from 'node:assert/strict';
import type { Prisma } from '@maxsocial/db';
import { requirePreparedProjectCheck, preparationCheckLifetimeMs } from './prepared-project-gate.js';
const report = { version: 1, directory: '/trusted/episode', checkedAt: new Date().toISOString(), ready: true, fingerprint: 'a'.repeat(64), issues: [], checklist: ['documents', 'resources', 'subtitles', 'recipe'].map((id) => ({ id, status: 'passed' })) };
const task = { id: 'check', status: 'completed', runtimeId: 'runtime', completedAt: new Date(), input: { preparedProjectDirectory: report.directory }, result: { preparation: report } };
async function check(value: unknown, directory = report.directory, checkId?: string) { return requirePreparedProjectCheck({ agentTask: { findFirst: async (query: { where: { workspaceId: string; projectId: string; kind: string } }) => { assert.equal(query.where.workspaceId, 'workspace'); assert.equal(query.where.projectId, 'project'); assert.equal(query.where.kind, 'prepared_project_check'); return value; } } } as unknown as Pick<Prisma.TransactionClient, 'agentTask'>, 'workspace', 'project', directory, checkId); }
assert.equal((await check(task)).fingerprint, report.fingerprint);
for (const invalid of [null, { ...task, status: 'running' }, { ...task, runtimeId: null }, { ...task, completedAt: new Date(Date.now() - preparationCheckLifetimeMs - 1) }, { ...task, result: { preparation: { ...report, issues: [{ group: 'resources', code: 'missing', path: '.', message: 'missing' }] } } }]) await assert.rejects(() => check(invalid));
await assert.rejects(() => check(task, '/another/project'));
console.log('prepared-project server gate rejects unchecked, stale, wrong-directory and inconsistent reports');

await assert.rejects(() => check(task, report.directory, 'superseded-check'));
