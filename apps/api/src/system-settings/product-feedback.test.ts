import assert from 'node:assert/strict';
import { productFeedbackInputSchema } from '@maxsocial/shared';
import { ProductFeedbackService } from './product-feedback.service.js';
import type { PrismaService } from '../prisma.service.js';
import type { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

const input = { category: 'problem' as const, content: 'The preview did not load.', appVersion: '0.0.0', buildId: 'test-build' };
assert.equal(productFeedbackInputSchema.safeParse({ ...input, content: '  ' }).success, false);
assert.equal(productFeedbackInputSchema.safeParse({ ...input, content: 'x'.repeat(5001) }).success, false);
assert.equal(productFeedbackInputSchema.safeParse({ ...input, workspaceId: 'another-workspace' }).success, false);
assert.equal(productFeedbackInputSchema.safeParse({ ...input, category: 'invalid' }).success, false);

let allow = true;
let readCount = 0;
let writeCount = 0;
const access = { async requireMembership(user: string, workspace: string) {
  assert.equal(user, 'user-1'); assert.equal(workspace, 'workspace-1');
  if (!allow) throw new Error('Workspace access denied');
} } as unknown as WorkspaceAccessService;
const record = { id: 'feedback-1', ...input, createdAt: new Date() };
const prisma = {
  productFeedback: { async findMany(query: { where: unknown; take: number }) {
    readCount++; assert.deepEqual(query.where, { userId: 'user-1', workspaceId: 'workspace-1' });
    assert.equal(query.take, 20); return [record];
  } },
  async $transaction(action: (tx: unknown) => Promise<unknown>) {
    return action({ productFeedback: { async create(query: { data: unknown }) {
      writeCount++; assert.deepEqual(query.data, { ...input, userId: 'user-1', workspaceId: 'workspace-1' }); return record;
    } }, auditEvent: { async create(query: { data: { metadata: unknown; entityId: string } }) {
      assert.equal(query.data.entityId, 'feedback-1');
      assert.deepEqual(query.data.metadata, { category: input.category, appVersion: input.appVersion });
    } } });
  }
} as unknown as PrismaService;
const service = new ProductFeedbackService(prisma, access);
assert.deepEqual(await service.list('user-1', 'workspace-1'), [record]);
assert.deepEqual(await service.create('user-1', 'workspace-1', input), record);
allow = false;
await assert.rejects(service.list('user-1', 'workspace-1'), /access denied/);
await assert.rejects(service.create('user-1', 'workspace-1', input), /access denied/);
assert.equal(readCount, 1); assert.equal(writeCount, 1);
console.log('Product feedback validation, privacy, and workspace access passed');
