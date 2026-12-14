import assert from 'node:assert/strict';
import { auditHistoryFiltersSchema } from '@maxsocial/shared';
import { auditHistoryWhere } from './audit-history.js';
import { PublishingService } from './publishing.service.js';

const parsed = auditHistoryFiltersSchema.parse({ page: '2', action: 'agent_task.completed', actorId: 'user-1', entityType: 'AgentTask', search: 'report', fromAt: '2026-11-17T16:00:00Z', beforeAt: '2026-11-18T16:00:00Z' });
const where = auditHistoryWhere('workspace-a', parsed);
assert.equal(where.workspaceId, 'workspace-a');
assert.equal(where.action, 'agent_task.completed');
assert.equal(where.actorUserId, 'user-1');
assert.equal(where.entityType, 'AgentTask');
assert.equal(where.OR?.length, 4);
assert.equal(auditHistoryWhere('workspace-a', { page: 1, search: '任务', searchActions: ['agent_task.completed', 'agent_task.failed'] }).OR?.length, 5);
assert.deepEqual(auditHistoryFiltersSchema.parse({ searchActions: 'agent_task.completed' }).searchActions, ['agent_task.completed']);
assert.equal(auditHistoryFiltersSchema.safeParse({ searchActions: Array(101).fill('action') }).success, false);
assert.deepEqual(where.createdAt, { gte: new Date('2026-11-17T16:00:00Z'), lt: new Date('2026-11-18T16:00:00Z') });
assert.equal(auditHistoryWhere('workspace-a', { page: 1, actorId: '__system__' }).actorUserId, null);
assert.throws(() => auditHistoryWhere('workspace-a', { page: 1, from: '2026-11-19', to: '2026-11-18' }));
assert.throws(() => auditHistoryWhere('workspace-a', { page: 1, fromAt: '2026-11-19T00:00:00Z', beforeAt: '2026-11-18T00:00:00Z' }));
assert.equal(auditHistoryFiltersSchema.safeParse({ fromAt: 'invalid' }).success, false);
assert.equal(auditHistoryFiltersSchema.safeParse({ from: '2026-11-18', beforeAt: '2026-11-18T00:00:00Z' }).success, false);

let queries = 0;
let allowed = true;
const service = {
  workspaceAccess: { async requireRole(userId: string, workspaceId: string, roles: string[]) {
    assert.equal(userId, 'user-1'); assert.equal(workspaceId, 'workspace-a'); assert.deepEqual(roles, ['owner', 'admin']);
    if (!allowed) throw new Error('Access denied');
  } },
  prisma: { auditEvent: { findMany(query: { where: unknown; distinct: string[] }) {
    queries++; assert.deepEqual(query.where, { workspaceId: 'workspace-a' });
    return Promise.resolve(query.distinct[0] === 'action' ? [{ action: 'agent_task.completed' }]
      : query.distinct[0] === 'entityType' ? [{ entityType: 'AgentTask' }] : [{ actorUserId: null, actor: null }]);
  } }, async $transaction(values: Promise<unknown>[]) { return Promise.all(values); } }
} as unknown as PublishingService;
assert.deepEqual(await PublishingService.prototype.auditHistoryOptions.call(service, 'user-1', 'workspace-a'), {
  actions: ['agent_task.completed'], entityTypes: ['AgentTask'], actors: [{ id: null, name: null }]
});
allowed = false;
await assert.rejects(PublishingService.prototype.auditHistoryOptions.call(service, 'user-1', 'workspace-a'), /Access denied/);
assert.equal(queries, 3);
console.log('Audit filters combine correctly; full-workspace options are admin scoped');
